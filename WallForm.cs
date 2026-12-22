using System.ComponentModel;
using System.Runtime.InteropServices;
using System.Text.Json;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

namespace Wallpaper;

class WallForm : Form
{
    const string Fill = "style=\"width:100vw;height:100vh;object-fit:cover\"";
    const string Listener = "chrome.webview.addEventListener('message', e => { const m = JSON.parse(e.data), v = document.querySelector('video'); if (m.t === 'rest') m.v ? v?.pause() : v?.play(); })";

    readonly WebView2 web = new() { Dock = DockStyle.Fill, DefaultBackgroundColor = Color.Black };
    readonly CoreWebView2Environment env;
    readonly Queue<string> waiting = new();
    public readonly bool Primary;
    public Screen Screen { get; private set; }
    public string ScreenId => Monitors.Id(Screen);
    public Item? Current => item;
    [DesignerSerializationVisibility(DesignerSerializationVisibility.Hidden)]
    public string Style { get; set; } = "auto";
    Item? item;
    string inset = "";
    bool muted;
    bool ready;
    bool loaded;
    bool raised;
    bool closing;
    long began;
    IntPtr parent;
    IntPtr icons;

    public event Action<string>? MapStyleChanged;
    public event Action<string>? ProxyChanged;
    public event Action<bool>? SearchChanged;
    public event Action? InfoWanted;
    public event Action<string, int>? SetWanted;
    public event Action<string>? DoWanted;
    public event Action<string, string>? KeyWanted;
    public event Action<string, JsonElement>? Told;
    public event Action<string, string>? PluginWanted;
    public event Action<string, string>? SpotifyWanted;
    public event Action<string>? BackupWanted;
    public event Action? PageFailed;
    public event Action<string, double>? MusicWanted;
    public event Action<string, string, string, string>? ChatWanted;
    public event Action<string, string, string>? SteamWanted;
    public event Action? Loaded;
    public event Action? Crashed;

    public bool Paused { get; private set; }
    public bool Live => !Paused && item?.Kind == Kind.Web;
    public bool Globe => item == Library.Globe;
    public bool Lost => IsDisposed || !IsHandleCreated || parent != IntPtr.Zero && !Native.IsWindow(parent);

    public WallForm(Screen screen, CoreWebView2Environment env)
    {
        Screen = screen;
        Primary = screen.Primary;
        this.env = env;
        AutoScaleMode = AutoScaleMode.None;
        FormBorderStyle = FormBorderStyle.None;
        ShowInTaskbar = false;
        StartPosition = FormStartPosition.Manual;
        BackColor = Color.Black;
        Bounds = new Rectangle(-32000, -32000, screen.Bounds.Width, screen.Bounds.Height);
        Controls.Add(web);
        Shown += async (_, _) =>
        {
            Attach();
            try
            {
                await web.EnsureCoreWebView2Async(env);
                Setup(web.CoreWebView2);
            }
            catch (Exception e)
            {
                Program.Log(e);
                Crashed?.Invoke();
            }
        };
    }

    void Setup(CoreWebView2 core)
    {
        core.Settings.AreDefaultContextMenusEnabled = false;
        core.Settings.AreDevToolsEnabled = false;
        core.Settings.IsStatusBarEnabled = false;
        core.IsMuted = muted;
        core.NavigationStarting += (_, _) =>
        {
            loaded = false;
            SearchChanged?.Invoke(false);
        };
        core.DOMContentLoaded += (_, _) =>
        {
            loaded = true;
            if (Paused) Post("{\"t\":\"rest\",\"v\":true}");
            while (waiting.TryDequeue(out var note)) Post(note);
            Loaded?.Invoke();
        };
        core.NavigationCompleted += (_, _) =>
        {
            if (item != Library.Globe) Raise();
        };
        core.WebMessageReceived += (_, e) =>
        {
            if (!e.Source.StartsWith("https://wp.local/")) return;
            try
            {
                using var doc = JsonDocument.Parse(e.TryGetWebMessageAsString());
                OnMessage(doc.RootElement);
            }
            catch (Exception x) when (x is JsonException or ArgumentException or InvalidOperationException or KeyNotFoundException) { }
        };
        core.AddWebResourceRequestedFilter(Proxy.Address + "*", CoreWebView2WebResourceContext.All);
        core.AddWebResourceRequestedFilter(Plugins.Host + "*", CoreWebView2WebResourceContext.All, CoreWebView2WebResourceRequestSourceKinds.All);
        core.WebResourceRequested += (_, e) =>
        {
            if (e.Request.Uri.StartsWith(Plugins.Host)) Plugins.Answer(env, e);
            else Proxy.Answer(env, e);
        };
        core.ProcessFailed += (_, e) =>
        {
            if (closing) return;
            var browser = e.ProcessFailedKind == CoreWebView2ProcessFailedKind.BrowserProcessExited;
            var page = e.ProcessFailedKind is CoreWebView2ProcessFailedKind.RenderProcessExited or CoreWebView2ProcessFailedKind.RenderProcessUnresponsive;
            if (!browser && !page) return;
            Program.Log("WebView2 " + e.ProcessFailedKind);
            if (browser) Crashed?.Invoke();
            else
            {
                PageFailed?.Invoke();
                Navigate();
            }
        };
        ready = true;
        Navigate();
    }

    protected override void OnFormClosing(FormClosingEventArgs e)
    {
        closing = true;
        base.OnFormClosing(e);
    }

    protected override void Dispose(bool disposing)
    {
        closing = true;
        base.Dispose(disposing);
    }

    void OnMessage(JsonElement m)
    {
        if (item != Library.Globe) return;
        var value = m.TryGetProperty("v", out var v) ? v : default;
        switch (m.GetProperty("t").GetString())
        {
            case "ready":
                Raise();
                break;
            case "search":
                SearchChanged?.Invoke(value.GetBoolean());
                break;
            case "launch":
                Apps.Open(value.GetString() ?? "");
                break;
            case "music":
                MusicWanted?.Invoke(value.GetString() ?? "", m.TryGetProperty("n", out var n) ? n.GetDouble() : 0);
                break;
            case "chat":
                string Text(string name) => m.GetProperty(name).GetString() ?? "";
                ChatWanted?.Invoke(value.GetString() ?? "", Text("channel"), Text("mid"), Text("text"));
                break;
            case "steam":
                string Part(string name) => m.TryGetProperty(name, out var p) && p.ValueKind == JsonValueKind.String ? p.GetString() ?? "" : "";
                SteamWanted?.Invoke(value.GetString() ?? "", Part("id"), Part("text"));
                break;
            case "callact":
                if (value.GetString() is "answer" or "decline" or "callback" or "mute" or "deafen" or "leave") NoteServer.Push(value.GetString()!, m.GetProperty("id").GetString() ?? "");
                break;
            case "style":
                Style = value.GetString() ?? Style;
                MapStyleChanged?.Invoke(Style);
                break;
            case "proxy":
                SetProxy(value.GetString() ?? "");
                break;
            case "hostinfo":
                InfoWanted?.Invoke();
                break;
            case "set":
                var number = value.ValueKind == JsonValueKind.Number ? value.GetInt32() : value.ValueKind == JsonValueKind.True ? 1 : 0;
                SetWanted?.Invoke(m.GetProperty("k").GetString() ?? "", number);
                break;
            case "do":
                DoWanted?.Invoke(value.GetString() ?? "");
                break;
            case "backup":
                if (value.ValueKind == JsonValueKind.Object) BackupWanted?.Invoke(value.GetRawText());
                break;
            case "spotify":
                SpotifyWanted?.Invoke(value.GetString() ?? "", m.TryGetProperty("q", out var sq) ? sq.GetString() ?? "" : "");
                break;
            case "plugin":
                PluginWanted?.Invoke(value.GetString() ?? "", m.TryGetProperty("id", out var pid) ? pid.GetString() ?? "" : "");
                break;
            case "home":
            case "passes":
                Told?.Invoke(m.GetProperty("t").GetString()!, value);
                break;
            case "key":
                var name = m.TryGetProperty("name", out var k) ? k.GetString() ?? "" : "";
                if (Vault.Allowed.Contains(name) && value.ValueKind == JsonValueKind.String) KeyWanted?.Invoke(name, value.GetString() ?? "");
                break;
        }
    }

    async void SetProxy(string text)
    {
        var state = await Proxy.SetUs(text);
        ProxyChanged?.Invoke(state);
    }

    void Attach()
    {
        parent = Native.FindDesktopParent(out icons);
        if (parent == IntPtr.Zero) return;
        var style = Native.GetWindowLong(Handle, Native.GWL_STYLE);
        Native.SetWindowLong(Handle, Native.GWL_STYLE, (style & ~unchecked((int)0x80000000)) | 0x40000000);
        Native.SetParent(Handle, parent);
        Place();
    }

    void Place()
    {
        var p = new Native.POINT { X = Screen.Bounds.X, Y = Screen.Bounds.Y };
        Native.ScreenToClient(parent, ref p);
        Native.SetWindowPos(Handle, raised ? icons : Native.HWND_BOTTOM, p.X, p.Y, Screen.Bounds.Width, Screen.Bounds.Height, Native.SWP_NOACTIVATE | Native.SWP_SHOWWINDOW);
    }

    void Raise()
    {
        if (raised) return;
        raised = true;
        if (parent != IntPtr.Zero) Place();
    }

    string Inset()
    {
        var b = Screen.Bounds;
        var w = Screen.WorkingArea;
        return $"{w.Left - b.Left},{w.Top - b.Top},{b.Right - w.Right},{b.Bottom - w.Bottom}";
    }

    public void Check()
    {
        if (parent == IntPtr.Zero) Attach();
        if (!Paused && ready && Environment.TickCount64 - began > 8000) Raise();
        var now = Inset();
        if (now == inset) return;
        inset = now;
        Post($"{{\"t\":\"inset\",\"v\":[{now}]}}");
    }

    public void Fit(Screen screen)
    {
        var moved = screen.Bounds != Screen.Bounds;
        Screen = screen;
        if (moved && parent != IntPtr.Zero) Place();
    }

    public void Post(string json)
    {
        if (!loaded || IsDisposed) return;
        try { web.CoreWebView2?.PostWebMessageAsString(json); } catch (Exception e) when (e is InvalidOperationException or COMException) { }
    }

    public void Note(string json)
    {
        if (item?.Kind != Kind.Web) return;
        if (loaded) Post(json);
        else waiting.Enqueue(json);
    }

    public void SetStyle(string style)
    {
        Style = style;
        Post($"{{\"t\":\"style\",\"v\":\"{style}\"}}");
    }

    public void SetMuted(bool value)
    {
        muted = value;
        if (ready) web.CoreWebView2.IsMuted = value;
    }

    public void Play(Item next)
    {
        item = next;
        waiting.Clear();
        Navigate();
    }

    public void Navigate()
    {
        if (!ready || item == null) return;
        var core = web.CoreWebView2;
        began = Environment.TickCount64;
        inset = Inset();
        core.SetVirtualHostNameToFolderMapping("wp.local", Path.GetDirectoryName(item.Path)!, CoreWebView2HostResourceAccessKind.Allow);
        if (item == Library.Globe)
        {
            Directory.CreateDirectory(Telegram.Faces);
            core.SetVirtualHostNameToFolderMapping("faces.local", Telegram.Faces, CoreWebView2HostResourceAccessKind.Allow);
            if (Games.Art is { } art) core.SetVirtualHostNameToFolderMapping("steam.local", art, CoreWebView2HostResourceAccessKind.Allow);
        }
        var url = "https://wp.local/" + Uri.EscapeDataString(Path.GetFileName(item.Path));
        if (item == Library.Globe) core.Navigate(url + "?style=" + Style + "&inset=" + inset + "&screen=" + Uri.EscapeDataString(ScreenId) + (Primary ? "&main" : ""));
        else if (item.Kind == Kind.Web) core.Navigate(url);
        else core.NavigateToString($"<html><body style=\"margin:0;background:#000;overflow:hidden\">{(item.Kind == Kind.Video ? $"<video src=\"{url}\" autoplay loop playsinline {Fill}></video>" : $"<img src=\"{url}\" {Fill}>")}<script>{Listener}</script></body></html>");
    }

    public async void SetPaused(bool value)
    {
        if (!ready || value == Paused) return;
        Paused = value;
        Post($"{{\"t\":\"rest\",\"v\":{(value ? "true" : "false")}}}");
        try
        {
            web.CoreWebView2.MemoryUsageTargetLevel = value ? CoreWebView2MemoryUsageTargetLevel.Low : CoreWebView2MemoryUsageTargetLevel.Normal;
        }
        catch (Exception e) when (e is InvalidOperationException or COMException) { }
        if (item?.Kind != Kind.Web || item == Library.Globe) return;
        try
        {
            web.Visible = !value;
            if (value) await web.CoreWebView2.TrySuspendAsync();
            if (!Paused && web.CoreWebView2.IsSuspended) web.CoreWebView2.Resume();
        }
        catch (Exception e) when (e is InvalidOperationException or COMException) { }
    }
}
