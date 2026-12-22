using System.Runtime.InteropServices;
using System.Text.Json;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

namespace Wallpaper;

class LibraryForm : Form
{
    static readonly Color Back = Color.FromArgb(9, 13, 20);
    readonly WebView2 web = new() { Dock = DockStyle.Fill, DefaultBackgroundColor = Back };
    readonly Config config;
    readonly Func<string, Item?> showing;
    readonly List<string> engineRoots = Library.EngineRoots();
    List<Item> items;
    List<Item> engine = new();
    int scenes;
    int mapped;
    string target = "";
    readonly HashSet<int> copying = new();

    public event Action<Item, string>? Picked;
    public event Action<string>? FolderAdded;
    public event Action? Copied;

    public LibraryForm(CoreWebView2Environment env, Config config, List<Item> items, Func<string, Item?> showing)
    {
        this.config = config;
        this.items = items;
        this.showing = showing;
        Text = "Wallpapers";
        Icon = Program.Icon(32);
        BackColor = Back;
        AutoScaleMode = AutoScaleMode.Dpi;
        ClientSize = new Size(LogicalToDeviceUnits(1060), LogicalToDeviceUnits(700));
        MinimumSize = new Size(LogicalToDeviceUnits(420), LogicalToDeviceUnits(360));
        StartPosition = FormStartPosition.CenterScreen;
        Controls.Add(web);
        HandleCreated += (_, _) =>
        {
            int on = 1, color = ColorTranslator.ToWin32(Back);
            Native.DwmSetWindowAttribute(Handle, 20, ref on, 4);
            Native.DwmSetWindowAttribute(Handle, 35, ref color, 4);
        };
        Shown += async (_, _) =>
        {
            try { await web.EnsureCoreWebView2Async(env); }
            catch (COMException e) when (e.HResult == unchecked((int)0x80004004)) { return; }
            var core = web.CoreWebView2;
            core.Settings.AreDefaultContextMenusEnabled = false;
            core.Settings.AreDevToolsEnabled = false;
            core.Settings.IsStatusBarEnabled = false;
            core.WebMessageReceived += (_, e) =>
            {
                try { OnMessage(JsonDocument.Parse(e.WebMessageAsJson).RootElement); }
                catch (Exception x) when (x is JsonException or InvalidOperationException or KeyNotFoundException or ArgumentOutOfRangeException) { }
            };
            core.DOMContentLoaded += (_, _) => Fill(this.items);
            Open(core);
            web.Focus();
        };
    }

    void Open(CoreWebView2 core)
    {
        mapped = config.Roots.Count;
        core.SetVirtualHostNameToFolderMapping("wp.local", Path.GetDirectoryName(Library.Globe.Path)!, CoreWebView2HostResourceAccessKind.Allow);
        for (var i = 0; i < mapped; i++)
            if (Directory.Exists(config.Roots[i])) core.SetVirtualHostNameToFolderMapping($"folder{i}.local", config.Roots[i], CoreWebView2HostResourceAccessKind.Allow);
        for (var i = 0; i < engineRoots.Count; i++)
            core.SetVirtualHostNameToFolderMapping($"engine{i}.local", engineRoots[i], CoreWebView2HostResourceAccessKind.Allow);
        core.Navigate("https://wp.local/library.html");
    }

    void OnMessage(JsonElement m)
    {
        if (m.TryGetProperty("pick", out var i)) Picked?.Invoke(items[i.GetInt32()], target);
        else if (m.TryGetProperty("screen", out var s))
        {
            target = s.GetString() ?? "";
            Fill(items);
        }
        else if (m.TryGetProperty("close", out _)) Close();
        else if (m.TryGetProperty("engine", out _)) _ = LookAtEngine();
        else if (m.TryGetProperty("copy", out var c)) _ = Copy(c.GetInt32());
        else if (m.TryGetProperty("add", out _))
        {
            using var dialog = new FolderBrowserDialog { Description = "Choose a folder of wallpapers", UseDescriptionForTitle = true };
            if (dialog.ShowDialog(this) == DialogResult.OK) FolderAdded?.Invoke(dialog.SelectedPath);
        }
    }

    async Task LookAtEngine()
    {
        var roots = engineRoots.ToList();
        (engine, scenes) = await Task.Run(() =>
        {
            try { return Library.EngineItems(roots); }
            catch (Exception e) when (e is IOException or UnauthorizedAccessException) { return (new List<Item>(), 0); }
        });
        Fill(items);
    }

    async Task Copy(int index)
    {
        if (index < 0 || index >= engine.Count || !copying.Add(index)) return;
        Fill(items);
        var item = engine[index];
        try
        {
            await Task.Run(() => Library.Copy(item));
            if (!config.Roots.Contains(Config.Own))
            {
                config.Roots.Add(Config.Own);
                config.Save();
            }
            Copied?.Invoke();
        }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException)
        {
            Program.Log("Copying a wallpaper: " + e.Message);
        }
        copying.Remove(index);
        Fill(items);
    }

    public void Fill(List<Item> list)
    {
        items = list;
        if (web.CoreWebView2 is not { } core) return;
        if (mapped != config.Roots.Count)
        {
            Open(core);
            return;
        }
        var screens = Screen.AllScreens.OrderBy(s => s.Bounds.Left).ThenBy(s => s.Bounds.Top).ToList();
        var ids = screens.Select(Monitors.Id).ToList();
        if (target != "" && !ids.Contains(target)) target = "";
        var on = ids.Select(id => showing(id)?.Path ?? "").ToList();
        var mine = new HashSet<string>(items.Select(i => i.Title), StringComparer.CurrentCultureIgnoreCase);
        core.PostWebMessageAsJson(JsonSerializer.Serialize(new
        {
            target,
            screens = screens.Select((s, n) => new
            {
                id = ids[n],
                name = $"Screen {n + 1}",
                size = $"{s.Bounds.Width} × {s.Bounds.Height}",
                main = s.Primary,
                x = s.Bounds.Left,
                y = s.Bounds.Top,
                w = s.Bounds.Width,
                h = s.Bounds.Height,
                image = items.Find(i => i.Path == on[n]) is { } shown ? Address(shown.Preview) : "",
            }),
            items = items.Select(i => new
            {
                title = i.Title,
                kind = i.Kind.ToString(),
                image = Address(i.Preview),
                video = i.Kind == Kind.Video ? Address(i.Path) : "",
                on = on.Select((p, n) => p == i.Path ? n + 1 : 0).Where(n => n > 0),
            }),
            engine = engine.Select((i, n) => new
            {
                title = i.Title,
                kind = i.Kind.ToString(),
                image = Address(i.Preview),
                copied = mine.Contains(i.Title),
                busy = copying.Contains(n),
            }),
            scenes,
            hasEngine = engineRoots.Count > 0,
        }));
    }

    string Address(string path)
    {
        if (path == "") return "";
        if (path == Library.Globe.Preview) return "preview.jpg";
        var i = config.Roots.FindIndex(r => path.StartsWith(r, StringComparison.OrdinalIgnoreCase));
        if (i >= 0) return $"https://folder{i}.local/" + Relative(config.Roots[i], path);
        i = engineRoots.FindIndex(r => path.StartsWith(r, StringComparison.OrdinalIgnoreCase));
        return i < 0 ? "" : $"https://engine{i}.local/" + Relative(engineRoots[i], path);
    }

    static string Relative(string root, string path) => string.Join("/", Path.GetRelativePath(root, path).Split('\\').Select(Uri.EscapeDataString));
}
