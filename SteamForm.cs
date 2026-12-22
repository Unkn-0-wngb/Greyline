using System.Runtime.InteropServices;
using System.Text.Json;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;
using SteamKit2;
using SteamKit2.Authentication;
using SteamKit2.Internal;

namespace Wallpaper;

class SteamForm : Form, IAuthenticator
{
    static readonly Color Back = Color.FromArgb(9, 13, 20);
    readonly WebView2 web = new() { Dock = DockStyle.Fill, DefaultBackgroundColor = Back };
    readonly Steam steam;
    string step = "account";
    string mail = "";
    string link = "";
    CredentialsAuthSession? session;
    CancellationTokenSource? polling;
    TaskCompletionSource<string>? code;

    public SteamForm(CoreWebView2Environment env, Steam steam)
    {
        this.steam = steam;
        Text = "Steam";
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
            core.DOMContentLoaded += (_, _) => Settle();
            core.SetVirtualHostNameToFolderMapping("wp.local", Path.GetDirectoryName(Library.Globe.Path)!, CoreWebView2HostResourceAccessKind.Allow);
            core.Navigate("https://wp.local/steamsignin.html");
            web.Focus();
        };
        steam.Changed += OnChanged;
        FormClosed += (_, _) =>
        {
            steam.Changed -= OnChanged;
            polling?.Cancel();
            code?.TrySetCanceled();
        };
    }

    string State() => steam.Name != null ? "done" : steam.Saved ? "wait" : "qr";

    void Settle()
    {
        if (State() == "qr") _ = Scan();
        else Go(State());
    }

    void OnChanged()
    {
        if (IsHandleCreated) BeginInvoke(() =>
        {
            if (step is "done" or "wait") Settle();
        });
    }

    void Go(string next, string error = "")
    {
        step = next;
        web.CoreWebView2?.PostWebMessageAsJson(JsonSerializer.Serialize(new { step = next, name = steam.Name ?? "", mail, url = link, error }));
    }

    void Later(string next, string error = "")
    {
        if (IsHandleCreated && !IsDisposed) BeginInvoke(() => Go(next, error));
    }

    public Task<bool> AcceptDeviceConfirmationAsync()
    {
        Later("phone");
        return Task.FromResult(true);
    }

    public Task<string> GetDeviceCodeAsync(bool wrong)
    {
        code = new(TaskCreationOptions.RunContinuationsAsynchronously);
        Later("code", wrong ? "That code isn't right. Use the newest one in the Steam app." : "");
        return code.Task;
    }

    public Task<string> GetEmailCodeAsync(string email, bool wrong)
    {
        code = new(TaskCreationOptions.RunContinuationsAsynchronously);
        mail = email ?? "";
        Later("email", wrong ? "That code isn't right. Check the newest email from Steam." : "");
        return code.Task;
    }

    async void OnMessage(JsonElement m)
    {
        var what = m.GetProperty("do").GetString();
        string Field(string name) => m.TryGetProperty(name, out var v) ? v.GetString() ?? "" : "";
        if (what == "close")
        {
            Close();
            return;
        }
        if (what == "signout")
        {
            steam.SignOut();
            Settle();
            return;
        }
        if (what == "qr")
        {
            await Scan();
            return;
        }
        if (what == "password")
        {
            polling?.Cancel();
            Go("account");
            return;
        }
        if (what == "back")
        {
            polling?.Cancel();
            code?.TrySetCanceled();
            Go("account");
            return;
        }
        if (step == "account")
        {
            await SignIn(Field("name"), Field("password"));
            return;
        }
        var value = new string(Field("value").Where(char.IsLetterOrDigit).ToArray()).ToUpperInvariant();
        if (step is "code" or "email")
        {
            code?.TrySetResult(value);
            return;
        }
        if (step == "phone" && session != null)
        {
            try
            {
                await session.SendSteamGuardCodeAsync(value, EAuthSessionGuardType.k_EAuthSessionGuardType_DeviceCode);
                Go("phone", "");
            }
            catch (AuthenticationException e) when (e.Result is EResult.InvalidLoginAuthCode or EResult.TwoFactorCodeMismatch)
            {
                Go("phone", "That code isn't right. Use the newest one in the Steam app.");
            }
            catch (Exception e)
            {
                Go("phone", Explain(e));
            }
        }
    }

    async Task Scan()
    {
        polling?.Cancel();
        code?.TrySetCanceled();
        var mine = polling = new CancellationTokenSource();
        link = "";
        Go("qr");
        try
        {
            for (var fresh = 0; ; fresh++)
            {
                var qr = await steam.BeginQr();
                if (mine.IsCancellationRequested) return;
                qr.ChallengeURLChanged = () =>
                {
                    if (mine.IsCancellationRequested) return;
                    link = qr.ChallengeURL;
                    Later("qr");
                };
                link = qr.ChallengeURL;
                Go("qr");
                try
                {
                    var result = await qr.PollingWaitForResultAsync(mine.Token);
                    steam.Finish(result);
                    Go(State());
                    return;
                }
                catch (AuthenticationException e) when (e.Result is EResult.Expired or EResult.FileNotFound && fresh < 5) { }
            }
        }
        catch (Exception e) when (e is OperationCanceledException && mine.IsCancellationRequested) { }
        catch (Exception e)
        {
            if (mine.IsCancellationRequested) return;
            Program.Log("Steam QR sign-in " + (e is AuthenticationException a ? a.Result.ToString() : e.GetType().Name));
            link = "";
            Go("qr", Explain(e));
        }
    }

    async Task SignIn(string name, string password)
    {
        polling?.Cancel();
        var mine = polling = new CancellationTokenSource();
        try
        {
            session = await steam.Begin(name, password, this);
            var result = await session.PollingWaitForResultAsync(mine.Token);
            steam.Finish(result);
            Go(State());
        }
        catch (Exception e) when (e is OperationCanceledException && mine.IsCancellationRequested) { }
        catch (Exception e)
        {
            if (mine.IsCancellationRequested) return;
            Program.Log("Steam sign-in " + (e is AuthenticationException a ? a.Result.ToString() : e.GetType().Name));
            Go("account", Explain(e));
        }
    }

    static string Explain(Exception e) => e switch
    {
        AuthenticationException { Result: EResult.InvalidPassword or EResult.InvalidName or EResult.AccountNotFound } => "That account name or password isn't right. Use your Steam account name, not your email or profile name.",
        AuthenticationException { Result: EResult.RateLimitExceeded or EResult.AccountLoginDeniedThrottle or EResult.LimitExceeded } => "Steam wants you to wait a while before trying again.",
        AuthenticationException { Result: EResult.Expired or EResult.FileNotFound } => "That sign-in took too long. Try again.",
        AuthenticationException { Result: EResult.AccessDenied } => "The sign-in was turned down in the Steam app.",
        AuthenticationException a => "Steam said no (" + a.Result + "). Try again.",
        TimeoutException or TaskCanceledException => "Couldn't reach Steam. Check your connection and try again.",
        NotImplementedException or NotSupportedException => "Steam wants you to approve this from an email link, which the wallpaper can't do. Set up Steam Guard in the Steam app on your phone, then try again.",
        _ => "Couldn't sign in to Steam. Try again.",
    };
}
