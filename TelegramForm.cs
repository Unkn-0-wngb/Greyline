using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Text.Json;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;
using TL;

namespace Wallpaper;

class TelegramForm : Form
{
    static readonly Color Back = Color.FromArgb(9, 13, 20);
    readonly WebView2 web = new() { Dock = DockStyle.Fill, DefaultBackgroundColor = Back };
    readonly Telegram telegram;
    string step = "api";
    int apiId;
    string apiHash = "";

    public TelegramForm(CoreWebView2Environment env, Telegram telegram)
    {
        this.telegram = telegram;
        Text = "Telegram";
        Icon = Program.Icon(32);
        BackColor = Back;
        AutoScaleMode = AutoScaleMode.Dpi;
        ClientSize = new Size(LogicalToDeviceUnits(460), LogicalToDeviceUnits(540));
        FormBorderStyle = FormBorderStyle.FixedSingle;
        MaximizeBox = false;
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
            core.Settings.IsPasswordAutosaveEnabled = false;
            core.Settings.IsGeneralAutofillEnabled = false;
            core.WebMessageReceived += (_, e) => OnMessage(JsonDocument.Parse(e.WebMessageAsJson).RootElement);
            core.DOMContentLoaded += (_, _) => Go(State());
            core.SetVirtualHostNameToFolderMapping("wp.local", Path.GetDirectoryName(Library.Globe.Path)!, CoreWebView2HostResourceAccessKind.Allow);
            core.Navigate("https://wp.local/telegram.html");
            web.Focus();
        };
        telegram.Changed += OnChanged;
        FormClosed += (_, _) =>
        {
            telegram.Changed -= OnChanged;
            telegram.Cancel();
        };
    }

    string State() => telegram.Name != null ? "done" : telegram.Saved ? "wait" : "api";

    void OnChanged()
    {
        if (IsHandleCreated) BeginInvoke(() =>
        {
            if (step is "done" or "wait") Go(State());
        });
    }

    void Go(string next, string error = "")
    {
        step = next;
        web.CoreWebView2?.PostWebMessageAsJson(JsonSerializer.Serialize(new { step = next, name = telegram.Name ?? "", error }));
    }

    async void OnMessage(JsonElement m)
    {
        var what = m.GetProperty("do").GetString();
        if (what == "close")
        {
            Close();
            return;
        }
        if (what == "site")
        {
            Process.Start(new ProcessStartInfo("https://my.telegram.org/apps") { UseShellExecute = true });
            return;
        }
        try
        {
            if (what == "signout")
            {
                await telegram.SignOut();
                Go("api");
            }
            else if (what == "back")
            {
                telegram.Prepare(apiId, apiHash);
                Go("phone");
            }
            else if (step == "api")
            {
                apiId = int.Parse(m.GetProperty("id").GetString()!);
                apiHash = m.GetProperty("hash").GetString()!.ToLowerInvariant();
                telegram.Prepare(apiId, apiHash);
                Go("phone");
            }
            else
            {
                var value = m.GetProperty("value").GetString() ?? "";
                if (step is "phone" or "code") value = new string(value.Where(c => char.IsDigit(c) || c == '+').ToArray());
                var next = await telegram.SignIn(value);
                Go(next switch
                {
                    null => "done",
                    "verification_code" => "code",
                    "password" => "password",
                    "name" => throw new InvalidOperationException("No Telegram account uses this number."),
                    _ => throw new InvalidOperationException("Telegram wants an email address set up first. Add one in the Telegram app, then try again."),
                });
            }
        }
        catch (Exception e)
        {
            Program.Log("Telegram sign-in " + e.Message);
            Go(step, Explain(e));
        }
    }

    static string Explain(Exception e) => e switch
    {
        RpcException { Message: "API_ID_INVALID" or "API_ID_PUBLISHED_FLOOD" } => "Telegram didn't accept that API ID and hash. Copy them again from my.telegram.org.",
        RpcException { Message: "PHONE_NUMBER_INVALID" } => "That number isn't right. Include the country code, like +44.",
        RpcException { Message: "PHONE_NUMBER_BANNED" } => "Telegram has banned this number.",
        RpcException { Message: "PHONE_CODE_INVALID" or "PHONE_CODE_EMPTY" } => "That code isn't right. Check it and try again.",
        RpcException { Message: "PHONE_CODE_EXPIRED" } => "That code has expired. Choose Use a different number, then enter yours again for a new code.",
        RpcException { Message: "PASSWORD_HASH_INVALID" } => "That password isn't right.",
        RpcException { Message: var text } r when text.Contains("FLOOD") => $"Telegram wants you to wait {(r.X < 120 ? r.X + " seconds" : r.X / 60 + " minutes")} before trying again.",
        RpcException r => "Telegram said " + r.Message.Replace('_', ' ').ToLowerInvariant() + ".",
        InvalidOperationException or FormatException => e.Message,
        _ => "Couldn't reach Telegram. Check your connection and try again.",
    };
}
