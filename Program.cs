using System.Text.Json;
using System.Text.RegularExpressions;
using Microsoft.Web.WebView2.Core;
using Microsoft.Win32;

namespace Wallpaper;

static class Program
{
    public static readonly int OpenMessage = Native.RegisterWindowMessage("Greyline.Open");
    public static readonly int ExplorerMessage = Native.RegisterWindowMessage("TaskbarCreated");
    public static readonly int QuitMessage = Native.RegisterWindowMessage("Greyline.Quit");

    [STAThread]
    static void Main(string[] args)
    {
        Application.SetHighDpiMode(HighDpiMode.PerMonitorV2);
        Application.EnableVisualStyles();
        if (Updates.Released)
        {
            if (args is ["--uninstall"])
            {
                Updates.Uninstall();
                return;
            }
            if (args is ["--apply", var target])
            {
                Updates.Apply(target);
                return;
            }
            if (!Updates.Installed)
            {
                Updates.Install();
                return;
            }
        }
        using var mutex = new Mutex(true, "Greyline.Single.Instance", out var created);
        if (!created)
        {
            Native.PostMessage(0xFFFF, OpenMessage, 0, 0);
            return;
        }
        if (Updates.Released && Updates.Waiting()) return;
        Application.SetUnhandledExceptionMode(UnhandledExceptionMode.CatchException);
        Application.ThreadException += (_, e) => Log(e.Exception);
        AppDomain.CurrentDomain.UnhandledException += (_, e) => Log(e.ExceptionObject);
        Application.Run(new TrayApp());
    }

    public static void Log(object what)
    {
        try { File.AppendAllText(Path.Combine(Config.DataDir, "error.log"), $"{DateTime.Now} {what}{Environment.NewLine}"); } catch { }
    }

    public static Icon Icon(int size) => new(typeof(Program).Assembly.GetManifestResourceStream("app.ico")!, size, size);
}

class Ears : Form
{
    public event Action<int>? Heard;

    public Ears() => _ = Handle;

    protected override void WndProc(ref Message m)
    {
        if (m.Msg == Program.OpenMessage || m.Msg == Program.ExplorerMessage || m.Msg == Program.QuitMessage) Heard?.Invoke(m.Msg);
        base.WndProc(ref m);
    }
}

class TrayApp : ApplicationContext
{
    const string RunKey = @"Software\Microsoft\Windows\CurrentVersion\Run";
    const int FirstWait = 1500;
    readonly Config config = Load();
    readonly NotifyIcon tray = new();
    readonly System.Windows.Forms.Timer watch = new() { Interval = 1000 };
    readonly System.Windows.Forms.Timer cycle = new();
    readonly System.Windows.Forms.Timer rebuild = new() { Interval = FirstWait };
    readonly List<WallForm> forms = new();
    readonly NoteServer notes = new();
    readonly Telegram telegram = new();
    readonly Steam steam = new();
    readonly Spotify spotify = new();
    readonly Music music = new();
    readonly Cover cover = new();
    readonly Ears ears = new();
    readonly Input input;
    readonly Random random = new();
    List<Item> items = new();
    LibraryForm? library;
    TelegramForm? signin;
    SteamForm? steamin;
    FileSystemWatcher? gamelog;
    readonly List<FileSystemWatcher> manifests = new();
    readonly System.Windows.Forms.Timer games = new() { Interval = 2500 };
    readonly System.Windows.Forms.Timer updates = new() { Interval = 120000 };
    CoreWebView2Environment? env;
    WallForm? searching;
    WallForm? dragging;
    WallForm? hovering;
    long hovered;
    bool locked;
    bool picking;
    bool unplugged = OnBatteryNow();
    bool linked;
    DateTime asked;
    readonly Dictionary<string, long> popped = new();
    readonly List<DateTime> failures = new();
    string tried = "";

    public TrayApp()
    {
        tray.Icon = Program.Icon(SystemInformation.SmallIconSize.Width);
        tray.Text = "Greyline";
        MoveAutostart();
        tray.Visible = true;
        tray.ContextMenuStrip = BuildMenu();
        tray.DoubleClick += (_, _) => ShowLibrary();

        SystemEvents.SessionSwitch += (_, e) =>
        {
            if (e.Reason is SessionSwitchReason.SessionLock or SessionSwitchReason.ConsoleDisconnect or SessionSwitchReason.RemoteDisconnect) locked = true;
            else if (e.Reason is SessionSwitchReason.SessionUnlock or SessionSwitchReason.ConsoleConnect or SessionSwitchReason.RemoteConnect or SessionSwitchReason.SessionLogon) locked = false;
            Check();
        };
        SystemEvents.PowerModeChanged += (_, e) =>
        {
            if (e.Mode == PowerModes.StatusChange)
            {
                if (unplugged == OnBatteryNow()) return;
                unplugged = !unplugged;
                ears.BeginInvoke(() =>
                {
                    Check();
                    Share();
                });
                return;
            }
            locked = e.Mode == PowerModes.Suspend;
            Check();
        };
        SystemEvents.DisplaySettingsChanged += (_, _) => Later();

        watch.Tick += (_, _) =>
        {
            Check();
            if (asked != default) FindProton();
            if (linked != NoteServer.Linked)
            {
                linked = !linked;
                Vencord.Forget();
                Share();
            }
        };
        cycle.Tick += (_, _) => Shuffle();
        rebuild.Tick += (_, _) =>
        {
            rebuild.Stop();
            Arrange();
        };
        ears.Heard += m =>
        {
            if (m == Program.QuitMessage) Quit();
            else if (m == Program.OpenMessage) ShowLibrary();
            else Later();
        };
        if (Updates.Released && Updates.Installed)
        {
            Updates.Changed += () => ears.BeginInvoke(Share);
            updates.Tick += (_, _) =>
            {
                updates.Interval = 12 * 3600000;
                _ = Updates.Check();
            };
            updates.Start();
        }
        cover.Changed += Check;
        cover.Fronted += h =>
        {
            if (searching != null && !Native.IsDesktop(h)) EndSearch();
        };
        notes.Received += note => ears.BeginInvoke(() => Arrived(note));
        telegram.Received += note => ears.BeginInvoke(() => Arrived(note));
        telegram.Changed += () => ears.BeginInvoke(Share);
        steam.Received += note => ears.BeginInvoke(() => Arrived(note));
        Toaster.Picked += pop =>
        {
            if (pop.App != "alert") Chat("open", pop.Channel, pop.Mid, pop.Link);
        };
        spotify.Changed += () => ears.BeginInvoke(Share);
        spotify.Told += v => ears.BeginInvoke(() =>
        {
            var json = JsonSerializer.Serialize(new { t = "spotify", v });
            foreach (var f in forms) f.Post(json);
        });
        Alerts.Raised += pop => Pop(pop, true);
        Alerts.Start(config.Alerts);
        config.Crashes = Plugins.Started() == 1 ? config.Crashes + 1 : 0;
        if (config.Crashes >= 2 && config.PluginsOn.Count > 0) config.SafeMode = true;
        config.Save();
        Plugins.Allowed = p => !config.SafeMode && config.PluginsOn.TryGetValue(p.Id, out var hash) && hash == p.Hash;
        Plugins.Scan();
        SystemEvents.SessionEnding += (_, _) => Plugins.Stopped();
        steam.Changed += () => ears.BeginInvoke(() =>
        {
            Share();
            ShareSteam();
        });
        steam.Watch(config.SteamFriends);
        Games.Named += () => ears.BeginInvoke(ShareSteam);
        games.Tick += (_, _) =>
        {
            games.Stop();
            ShareSteam();
        };
        WatchSteam();
        music.Changed += v => ears.BeginInvoke(() => forms.Find(f => f.Primary && f.Globe)?.Post(v));
        music.Others = config.OtherPlayers;
        Proxy.Changed += state => ears.BeginInvoke(() => ShowProxy(state));

        input = new Input(ears);
        input.Pressed += OnPressed;
        input.Moved += OnMoved;
        input.Released += OnReleased;
        input.Scrolled += OnScrolled;
        input.Typed += k => searching?.Post($"{{\"t\":\"key\",\"k\":{JsonSerializer.Serialize(k)}}}");
        input.Pasted += () =>
        {
            if (Clipboard.ContainsText()) searching?.Post($"{{\"t\":\"paste\",\"v\":{JsonSerializer.Serialize(Clipboard.GetText())}}}");
        };

        ApplyCycle();
        notes.Start();
        music.Start();
        Start();
    }

    async void Start()
    {
        _ = Rescan();
        await Launch();
        BuildForms();
        watch.Start();
        steam.Start();
        await telegram.Start();
        await spotify.Start();
    }

    async Task Launch()
    {
        var options = new CoreWebView2EnvironmentOptions("--autoplay-policy=no-user-gesture-required --disable-features=CalculateNativeWinOcclusion");
        for (var tries = 1; ; tries++)
        {
            try
            {
                env = await CoreWebView2Environment.CreateAsync(null, Path.Combine(Config.DataDir, "webview"), options);
                return;
            }
            catch (WebView2RuntimeNotFoundException)
            {
                tray.Visible = false;
                MessageBox.Show("Greyline needs the Microsoft Edge WebView2 Runtime. Install it from microsoft.com, then start Greyline again.", "Greyline");
                Environment.Exit(1);
            }
            catch (Exception e)
            {
                Program.Log(e);
                await Task.Delay(Math.Min(tries * 2000, 60000));
            }
        }
    }

    async Task Rescan()
    {
        var roots = config.Roots.ToList();
        items = await Task.Run(() => Library.Scan(roots));
        library?.Fill(items);
    }

    void Later()
    {
        rebuild.Stop();
        rebuild.Start();
    }

    void Arrange()
    {
        var screens = Screen.AllScreens;
        if (forms.Count == screens.Length && forms.All(f => !f.Lost && screens.Any(s => s.DeviceName == f.Screen.DeviceName && s.Primary == f.Primary)))
        {
            foreach (var f in forms) f.Fit(screens.First(s => s.DeviceName == f.Screen.DeviceName));
            return;
        }
        BuildForms();
    }

    void CloseForms()
    {
        searching = dragging = hovering = null;
        var old = forms.ToList();
        forms.Clear();
        foreach (var f in old)
        {
            try { f.Close(); }
            catch (InvalidOperationException) { }
        }
    }

    async void Recover()
    {
        env = null;
        CloseForms();
        library?.Close();
        signin?.Close();
        steamin?.Close();
        await Task.Delay(rebuild.Interval);
        rebuild.Interval = Math.Min(rebuild.Interval * 2, 60000);
        await Launch();
        BuildForms();
    }

    void BuildForms()
    {
        if (env == null) return;
        CloseForms();
        config.Current = (Library.Find(config.Current) ?? Library.Globe).Path;
        foreach (var (screen, path) in config.Screens.ToList())
        {
            if (Library.Find(path) is { } item) config.Screens[screen] = item.Path;
        }
        foreach (var s in Screen.AllScreens)
        {
            var f = new WallForm(s, env) { Style = config.MapStyle };
            f.MapStyleChanged += SetStyle;
            f.ProxyChanged += ShowProxy;
            f.SearchChanged += on =>
            {
                if (on) searching = f;
                else if (searching == f) searching = null;
                Listen();
            };
            f.InfoWanted += () => f.Post(State());
            f.SetWanted += (key, value) => ears.BeginInvoke(() => Set(key, value));
            f.DoWanted += what => ears.BeginInvoke(() => Do(what));
            f.KeyWanted += (name, value) => ears.BeginInvoke(() =>
            {
                var changed = Vault.Get(name) != value.Trim();
                Vault.Set(name, value);
                if (name == "spotifyid" && changed && spotify.Saved) spotify.SignOut();
                Share();
            });
            f.BackupWanted += page => ears.BeginInvoke(() => SaveBackup(page));
            f.SpotifyWanted += (what, text) => ears.BeginInvoke(() =>
            {
                if (what == "signin") _ = spotify.SignIn();
                else if (what == "signout") spotify.SignOut();
                else _ = spotify.Do(what, text);
            });
            f.Told += Told;
            f.PluginWanted += (what, id) => ears.BeginInvoke(() => OnPlugin(what, id));
            f.PageFailed += () => ears.BeginInvoke(() =>
            {
                failures.Add(DateTime.UtcNow);
                failures.RemoveAll(t => DateTime.UtcNow - t > TimeSpan.FromMinutes(10));
                if (failures.Count < 2 || config.SafeMode || !Plugins.All.Any(Plugins.Allowed)) return;
                config.SafeMode = true;
                config.Save();
                Program.Log("Plugins paused after the page failed twice");
                Share();
            });
            f.MusicWanted += music.Do;
            f.ChatWanted += Chat;
            f.SteamWanted += OnSteam;
            f.Loaded += () =>
            {
                rebuild.Interval = FirstWait;
                f.Post(State());
                if (asked != default) ShowProxy("asked");
                if (!f.Primary) return;
                NoteServer.Push("sync", "");
                music.Share();
                ShareSteam();
                _ = telegram.Refresh();
                _ = steam.CatchUp();
            };
            f.Crashed += () =>
            {
                if (forms.Contains(f)) Recover();
            };
            f.SetMuted(config.Muted || !f.Primary);
            f.Play(ItemFor(f.ScreenId));
            forms.Add(f);
            f.Show();
        }
        Check();
    }

    void Check()
    {
        if (env != null && (forms.Count == 0 || forms.Any(f => f.Lost)))
        {
            if (!rebuild.Enabled) rebuild.Start();
            return;
        }
        var covered = config.PauseWhenCovered && !locked ? Cover.Screens() : new HashSet<string>();
        foreach (var f in forms)
        {
            f.Check();
            f.SetPaused(config.PauseWhenCovered && locked || covered.Contains(f.Screen.DeviceName) || config.OnBattery == 2 && unplugged);
        }
        if (searching is { Paused: true }) EndSearch();
        if (dragging is { Paused: true }) OnReleased();
        if (hovering != null && Under(Cursor.Position) != hovering)
        {
            hovering.Post("{\"t\":\"leave\"}");
            hovering = null;
        }
        Listen();
    }

    void Listen() => input.Listen(forms.Any(f => f.Live), searching != null);

    void EndSearch()
    {
        searching?.Post("{\"t\":\"searchclose\"}");
        searching = null;
        Listen();
    }

    WallForm? Under(Point p) => Native.IsDesktop(Native.WindowFromPoint(p)) ? forms.Find(f => f.Live && f.Screen.Bounds.Contains(p)) : null;

    static string Spot(string kind, WallForm f, Point p) => $"{{\"t\":\"{kind}\",\"x\":{p.X - f.Screen.Bounds.X},\"y\":{p.Y - f.Screen.Bounds.Y}";

    void OnPressed(Point p)
    {
        dragging = Under(p);
        if (searching != dragging) EndSearch();
        dragging?.Post(Spot("down", dragging, p) + "}");
    }

    void OnMoved(Point p)
    {
        if (dragging != null)
        {
            dragging.Post(Spot("move", dragging, p) + "}");
            return;
        }
        if (Environment.TickCount64 - hovered < 15) return;
        hovered = Environment.TickCount64;
        var form = Under(p);
        if (hovering != form) hovering?.Post("{\"t\":\"leave\"}");
        hovering = form;
        form?.Post(Spot("hover", form, p) + "}");
    }

    void OnReleased()
    {
        dragging?.Post("{\"t\":\"up\"}");
        dragging = null;
    }

    void OnScrolled(Point p, int turn)
    {
        if (Under(p) is { } form) form.Post(Spot("wheel", form, p) + $",\"d\":{turn}}}");
    }

    Item ItemFor(string screen) => config.Screens.TryGetValue(screen, out var path) && Library.Find(path) is { } item ? item : Library.Find(config.Current) ?? Library.Globe;

    void Apply(Item item, string screen = "")
    {
        if (screen == "")
        {
            config.Current = item.Path;
            config.Screens.Clear();
        }
        else config.Screens[screen] = item.Path;
        config.Save();
        foreach (var f in forms)
            if ((screen == "" || f.ScreenId == screen) && f.Current?.Path != item.Path) f.Play(item);
        library?.Fill(items);
        Listen();
        Share();
    }

    void Shuffle()
    {
        if (config.Screens.Count == 0)
        {
            var others = items.Where(i => i.Path != config.Current).ToList();
            if (others.Count > 0) Apply(others[random.Next(others.Count)]);
            return;
        }
        foreach (var f in forms.ToList())
        {
            var others = items.Where(i => i.Path != f.Current?.Path).ToList();
            if (others.Count > 0) Apply(others[random.Next(others.Count)], f.ScreenId);
        }
    }

    void ApplyCycle()
    {
        cycle.Stop();
        if (config.CycleMinutes <= 0) return;
        cycle.Interval = config.CycleMinutes * 60 * 1000;
        cycle.Start();
    }

    string State()
    {
        return JsonSerializer.Serialize(new
        {
            t = "host",
            v = new
            {
                cycle = config.CycleMinutes,
                muted = config.Muted,
                pause = config.PauseWhenCovered,
                metric = System.Globalization.RegionInfo.CurrentRegion.IsMetric,
                clock12 = System.Globalization.CultureInfo.CurrentCulture.DateTimeFormat.ShortTimePattern.Contains('h'),
                hasBattery = HasBattery(),
                battery = unplugged,
                onbattery = config.OnBattery,
                autostart = IsAutostart(),
                wallpaper = forms.Find(f => f.Primary)?.Current?.Title ?? Library.Find(config.Current)?.Title ?? "",
                screens = forms.Count,
                telegram = telegram.Name ?? "",
                telegramSaved = telegram.Saved,
                steam = steam.Name ?? "",
                steamSaved = steam.Saved,
                steamFriends = config.SteamFriends,
                discord = NoteServer.Linked,
                vencord = NoteServer.Linked ? "ready" : Vencord.Look().State,
                vencordSetup = Vencord.CanSetUp,
                others = config.OtherPlayers,
                popwhen = config.PopWhen,
                popcorner = config.PopCorner,
                popscreen = config.PopScreen,
                quiet = config.QuietFollow,
                quiethours = config.QuietHours,
                quietfrom = config.QuietFrom,
                quietto = config.QuietTo,
                aurora = config.Alerts.Aurora,
                quakes = config.Alerts.Quakes,
                iss = config.Alerts.Iss,
                squawks = config.Alerts.Squawks,
                home = config.Alerts.Home.Length == 2,
                plugins = Plugins.All.Select(p => new
                {
                    id = p.Id,
                    name = p.Name,
                    version = p.Version,
                    author = p.Author,
                    about = p.About,
                    entry = p.Entry,
                    w = p.Width,
                    h = p.Height,
                    sites = p.Sites.Select(s => new Uri(s).Authority),
                    messages = p.Messages,
                    theme = p.Theme,
                    hash = p.Hash,
                    problem = p.Problem,
                    on = config.PluginsOn.TryGetValue(p.Id, out var hash) && hash == p.Hash,
                }),
                safe = config.SafeMode,
                tunnel = Tunnel.Available,
                proton = Proxy.Tunnelled,
                keys = Vault.Names(),
                spotify = spotify.Name,
                spotifySaved = spotify.Saved,
                spotifyWaiting = spotify.Waiting,
                premium = spotify.Premium,
                version = Updates.Current.ToString(),
                released = Updates.Released,
                update = Updates.Ready?.ToString() ?? "",
            },
        });
    }

    void Share()
    {
        var state = State();
        foreach (var f in forms) f.Post(state);
    }

    void Set(string key, int value)
    {
        switch (key)
        {
            case "cycle":
                config.CycleMinutes = Math.Clamp(value, 0, 1440);
                ApplyCycle();
                break;
            case "muted":
                config.Muted = value != 0;
                foreach (var f in forms) f.SetMuted(config.Muted || !f.Primary);
                break;
            case "pause":
                config.PauseWhenCovered = value != 0;
                Check();
                break;
            case "autostart":
                SetAutostart(value != 0);
                break;
            case "others":
                config.OtherPlayers = music.Others = value != 0;
                break;
            case "popwhen":
                config.PopWhen = Math.Clamp(value, 0, 2);
                break;
            case "popcorner":
                config.PopCorner = Math.Clamp(value, 0, 3);
                break;
            case "popscreen":
                config.PopScreen = Math.Clamp(value, 0, 1);
                break;
            case "popapps":
                if (config.PopApps == (value & 31)) return;
                config.PopApps = value & 31;
                break;
            case "quiet":
                config.QuietFollow = value != 0;
                break;
            case "quiethours":
                config.QuietHours = value != 0;
                break;
            case "quietfrom":
                config.QuietFrom = (value % 24 + 24) % 24;
                break;
            case "quietto":
                config.QuietTo = (value % 24 + 24) % 24;
                break;
            case "aurora":
                config.Alerts.Aurora = value != 0;
                break;
            case "quakes":
                config.Alerts.Quakes = value is 5 or 6 or 7 ? value : 0;
                break;
            case "iss":
                config.Alerts.Iss = value != 0;
                break;
            case "squawks":
                config.Alerts.Squawks = value != 0;
                break;
            case "onbattery":
                config.OnBattery = Math.Clamp(value, 0, 2);
                Check();
                break;
            case "miles":
                if (config.Alerts.Miles == (value != 0)) return;
                config.Alerts.Miles = value != 0;
                break;
            default:
                return;
        }
        config.Save();
        Share();
    }

    void Do(string what)
    {
        if (what == "library") ShowLibrary();
        else if (what == "shuffle") Shuffle();
        else if (what == "reload") forms.ForEach(f => f.Navigate());
        else if (what == "telegram") ShowTelegram();
        else if (what == "steam") ShowSteam();
        else if (what == "proton") AskProton();
        else if (what == "protonfile") PickProton();
        else if (what == "protonstop") ShowProxy("off");
        else if (what == "retry") Retry();
        else if (what == "restore") LoadBackup();
        else if (what == "vencordsetup") Vencord.SetUp();
        else if (what == "vencordfolder") Vencord.Show();
        else if (what == "vencordcheck")
        {
            Vencord.Forget();
            Share();
        }
        else if (what == "copyredirect")
        {
            try
            {
                Clipboard.SetText(Spotify.Redirect);
            }
            catch (System.Runtime.InteropServices.ExternalException)
            {
            }
        }
        else if (what == "poptest") Toaster.Show(new Pop("alert", "Pop-ups show up here", "", "They stay for about three seconds. Point at one to keep it open.", "test", "", "", ""), config.PopScreen == 1 ? Screen.FromPoint(Cursor.Position) : forms.Find(f => f.Primary)?.Screen ?? Screen.PrimaryScreen!, config.PopCorner);
        else if (what == "update" && Updates.Ready != null)
        {
            Updates.Restart();
            Quit();
        }
    }

    void ShowProxy(string state)
    {
        if (state is not ("asked" or "abroad" or "blank" or "alien")) asked = default;
        Share();
        foreach (var f in forms) f.Post($"{{\"t\":\"proxy\",\"v\":\"{state}\"}}");
    }

    async void Retry()
    {
        ShowProxy("wait");
        ShowProxy(await Proxy.Check());
    }

    void Tell(string title, string text) => tray.ShowBalloonTip(10000, title, text, ToolTipIcon.None);

    void AskProton()
    {
        var ready = Tunnel.Downloaded(DateTime.UtcNow.AddHours(-1));
        if (ready != tried && Tunnel.Fault(ready) == "")
        {
            _ = UseProton(ready);
            return;
        }
        asked = DateTime.UtcNow;
        ShowProxy("asked");
        Apps.Run(Tunnel.Page);
        Tell("Getting your Proton file", "Sign in, press Create next to a United States server, then Download. The wallpaper does the rest.");
    }

    async void FindProton()
    {
        if (DateTime.UtcNow - asked > TimeSpan.FromMinutes(20))
        {
            ShowProxy("off");
            return;
        }
        var text = Tunnel.Downloaded(asked);
        if (text == "" || text == tried) return;
        switch (await UseProton(text))
        {
            case "on":
                Tell("US cameras are live", "Colorado and Indiana now play through Proton VPN. You can delete the file you downloaded.");
                break;
            case "down":
                Tell("Proton VPN did not answer", "The file is saved. Open Cameras in the wallpaper settings to try again.");
                break;
            case "abroad":
                Tell("That file is for another country", "Press Create next to a United States server, then Download.");
                break;
            case "blank":
                Tell("That file has no key in it", "Press Create to make a new one, then Download.");
                break;
        }
    }

    async Task<string> UseProton(string text)
    {
        tried = text;
        var state = Tunnel.Fault(text);
        if (state == "")
        {
            ShowProxy("wait");
            state = await Proxy.SetUs(text);
        }
        if (state == "on") tried = "";
        ShowProxy(state);
        return state;
    }

    void PickProton()
    {
        if (picking) return;
        picking = true;
        var text = "";
        using (var top = new Form { TopMost = true })
        using (var dialog = new OpenFileDialog { Title = "Choose the WireGuard file from Proton", Filter = "WireGuard file|*.conf", InitialDirectory = Tunnel.Downloads })
        {
            try
            {
                if (dialog.ShowDialog(top) == DialogResult.OK) text = File.ReadAllText(dialog.FileName);
            }
            catch (Exception e) when (e is IOException or UnauthorizedAccessException)
            {
                Program.Log(e);
            }
        }
        picking = false;
        if (text.Trim() != "") _ = UseProton(text);
    }

    void Arrived(string note)
    {
        forms.Find(f => f.Primary)?.Note(note);
        if (config.PopWhen == 0) return;
        try
        {
            using var doc = JsonDocument.Parse(note);
            var m = doc.RootElement;
            string Text(string name) => m.TryGetProperty(name, out var v) && v.ValueKind == JsonValueKind.String ? v.GetString() ?? "" : "";
            var kind = Text("kind");
            var app = Text("app");
            var bit = app switch { "discord" => 1, "telegram" => 2, "steam" => 4, _ => 0 };
            if (kind is not ("" or "call" or "missed") || (config.PopApps & bit) == 0) return;
            if (m.TryGetProperty("bot", out var bot) && bot.ValueKind == JsonValueKind.True && (config.PopApps & 8) == 0) return;
            var now = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
            if (m.TryGetProperty("at", out var at) && at.ValueKind == JsonValueKind.Number && now - at.GetInt64() > 120000) return;
            var key = app + Text("channel") + Text("mid") + kind + Text("id");
            foreach (var old in popped.Where(p => now - p.Value > 600000).Select(p => p.Key).ToList()) popped.Remove(old);
            if (!popped.TryAdd(key, now)) return;
            var body = kind switch
            {
                "call" => "Calling you",
                "missed" => "Missed call",
                _ => (config.PopApps & 16) == 0 ? "" : Text("body") is { Length: > 0 } said ? said : Text("mtype") switch
                {
                    "photo" => "Sent a photo",
                    "video" or "round" => "Sent a video",
                    "gif" => "Sent a GIF",
                    "sticker" => "Sent a sticker",
                    "" => "",
                    _ => "Sent a file",
                },
            };
            var sub = Text("sub") is "Direct message" ? "" : Text("sub").Replace(" - ", " in ");
            Pop(new Pop(app, Text("title"), sub, body, Text("avatar"), Text("channel"), Text("mid"), Text("link")), false);
        }
        catch (JsonException)
        {
        }
    }

    void Pop(Pop pop, bool alert)
    {
        var main = forms.Find(f => f.Primary)?.Screen ?? Screen.PrimaryScreen!;
        var screen = config.PopScreen == 1 ? Screen.FromPoint(Cursor.Position) : main;
        if (!alert && config.PopWhen == 1 && !locked && !Cover.Screens().Contains(main.DeviceName)) return;
        if (locked || config.QuietFollow && (Quiet.Busy() || Quiet.Focus())) return;
        if (config.QuietHours && Quiet.Hours(config.QuietFrom, config.QuietTo)) return;
        Toaster.Show(pop, screen, config.PopCorner);
    }

    void OnPlugin(string what, string id)
    {
        var p = Plugins.All.Find(x => x.Id == id);
        if (what == "allow" && p is { Problem: "" }) config.PluginsOn[id] = p.Hash;
        else if (what == "off") config.PluginsOn.Remove(id);
        else if (what == "safeoff")
        {
            config.SafeMode = false;
            config.Crashes = 0;
            failures.Clear();
        }
        else if (what == "folder")
        {
            Directory.CreateDirectory(Plugins.Dir);
            Apps.Folder(Plugins.Dir);
            return;
        }
        else if (what == "sample") Plugins.AddSample();
        else if (what != "reload") return;
        config.Save();
        Plugins.Scan();
        Share();
    }

    void Told(string what, JsonElement v)
    {
        if (what == "home")
        {
            var home = v.ValueKind == JsonValueKind.Array && v.GetArrayLength() == 2 && v[0].ValueKind == JsonValueKind.Number && v[1].ValueKind == JsonValueKind.Number
                ? new[] { Math.Round(Math.Clamp(v[0].GetDouble(), -90, 90), 3), Math.Round(Math.Clamp(v[1].GetDouble(), -180, 180), 3) }
                : Array.Empty<double>();
            if (home.SequenceEqual(config.Alerts.Home)) return;
            config.Alerts.Home = home;
            config.Save();
            Share();
        }
        else if (what == "passes" && v.ValueKind == JsonValueKind.Array)
        {
            var list = new List<Pass>();
            foreach (var p in v.EnumerateArray().Take(20))
            {
                if (p.ValueKind != JsonValueKind.Object || !p.TryGetProperty("at", out var at) || !at.TryGetInt64(out var ms)) continue;
                var high = p.TryGetProperty("high", out var h) && h.TryGetInt32(out var deg) ? Math.Clamp(deg, 0, 90) : 0;
                var rise = p.TryGetProperty("rise", out var r) && r.TryGetInt32(out var up) ? Math.Clamp(up, 0, 90) : 0;
                string Way(string name) => p.TryGetProperty(name, out var w) && w.GetString() is { } s && Regex.IsMatch(s, "^(north|south|east|west|north-east|north-west|south-east|south-west)$") ? s : "";
                list.Add(new Pass(ms, high, rise, Way("from"), Way("to")));
            }
            Alerts.Passes(list);
        }
    }

    void Chat(string what, string channel, string mid, string text)
    {
        if (channel.StartsWith("tg:"))
        {
            int.TryParse(mid, out var id);
            if (what == "open") telegram.Open(channel, id);
            else if (what == "read") telegram.Read(channel, id);
            else if (what == "reply") telegram.Reply(channel, id, text);
        }
        else if (channel.StartsWith("st:"))
        {
            if (what == "open" && ulong.TryParse(channel[3..], out var friend)) Apps.Run("steam://friends/message/" + friend);
            else if (what == "read") steam.Read(channel, mid);
            else if (what == "reply") _ = steam.Send(channel, text);
        }
        else if (what == "open" && text.StartsWith("discord://")) Apps.Run(text, "", "Discord", "Discord");
        else if (what == "open" && Regex.IsMatch(text, @"^steam://friends/message/\d+$")) Apps.Run(text);
        else if (what is "read" or "reply") NoteServer.Push(what, channel, mid, text);
    }

    void SetStyle(string style)
    {
        config.MapStyle = style;
        config.Save();
        foreach (var f in forms) if (f.Style != style) f.SetStyle(style);
    }

    void ShowLibrary()
    {
        if (env == null) return;
        if (library == null)
        {
            library = new LibraryForm(env, config, items, ItemFor);
            library.Picked += Apply;
            library.Copied += () => _ = Rescan();
            library.FolderAdded += root =>
            {
                if (!config.Roots.Contains(root)) config.Roots.Add(root);
                config.Save();
                _ = Rescan();
            };
            library.FormClosed += (_, _) => library = null;
            _ = Rescan();
        }
        library.Show();
        if (library.WindowState == FormWindowState.Minimized) library.WindowState = FormWindowState.Normal;
        library.Activate();
    }

    void WatchSteam()
    {
        if (Games.Root is not { } root) return;
        void Soon() => ears.BeginInvoke(() =>
        {
            games.Stop();
            games.Start();
        });
        if (Directory.Exists(Path.Combine(root, "logs")))
        {
            gamelog = new FileSystemWatcher(Path.Combine(root, "logs"), "gameprocess_log*.txt") { NotifyFilter = NotifyFilters.LastWrite | NotifyFilters.Size };
            gamelog.Changed += (_, _) => Soon();
            gamelog.EnableRaisingEvents = true;
        }
        foreach (var dir in Games.Libraries(root))
        {
            try
            {
                var w = new FileSystemWatcher(dir, "appmanifest_*.acf") { NotifyFilter = NotifyFilters.LastWrite | NotifyFilters.Size | NotifyFilters.FileName };
                w.Changed += (_, _) => Soon();
                w.Created += (_, _) => Soon();
                w.Deleted += (_, _) => Soon();
                w.Renamed += (_, _) => Soon();
                w.EnableRaisingEvents = true;
                manifests.Add(w);
            }
            catch (Exception e) when (e is ArgumentException or IOException)
            {
                Program.Log(e.Message);
            }
        }
    }

    void ShareSteam()
    {
        forms.Find(f => f.Primary && f.Globe)?.Post(JsonSerializer.Serialize(new { t = "steam", v = steam.Panel(config.SteamFriends), games = Games.List() }));
        if (Games.Busy && !games.Enabled) games.Start();
    }

    void OnSteam(string what, string id, string text)
    {
        var number = ulong.TryParse(id, out var n) ? n : 0;
        switch (what)
        {
            case "look":
                ShareSteam();
                _ = steam.Look();
                break;
            case "open":
                Apps.Open("steam");
                break;
            case "play" when number != 0:
                Apps.Run("steam://rungameid/" + number);
                break;
            case "chat" when number != 0:
                Apps.Run("steam://friends/message/" + number, "", "steamwebhelper", text.Length > 1 ? text : "Friends List");
                break;
            case "send" when number != 0 && text.Trim() != "":
                _ = steam.Send("st:" + number, text.Trim());
                break;
            case "pal" when number != 0:
                if (!config.SteamFriends.Remove(id)) config.SteamFriends.Add(id);
                config.Save();
                steam.Watch(config.SteamFriends);
                Share();
                ShareSteam();
                break;
            case "everyone":
                forms.Find(f => f.Primary && f.Globe)?.Post(JsonSerializer.Serialize(new { t = "steamall", v = steam.Everyone() }));
                break;
            case "signin":
                ShowSteam();
                break;
            case "join" when number != 0 && Regex.IsMatch(text, $@"^steam://joinlobby/\d{{1,10}}/\d{{1,20}}/{number}$"):
                Apps.Run(text);
                break;
            case "downloads":
                Apps.Run("steam://open/downloads");
                break;
        }
    }

    void ShowSteam()
    {
        if (env == null) return;
        if (steamin == null)
        {
            steamin = new SteamForm(env, steam);
            steamin.FormClosed += (_, _) => steamin = null;
        }
        steamin.Show();
        if (steamin.WindowState == FormWindowState.Minimized) steamin.WindowState = FormWindowState.Normal;
        steamin.Activate();
    }

    void ShowTelegram()
    {
        if (env == null) return;
        if (signin == null)
        {
            signin = new TelegramForm(env, telegram);
            signin.FormClosed += (_, _) => signin = null;
        }
        signin.Show();
        if (signin.WindowState == FormWindowState.Minimized) signin.WindowState = FormWindowState.Normal;
        signin.Activate();
    }

    ContextMenuStrip BuildMenu()
    {
        var menu = new ContextMenuStrip();
        menu.Opening += (_, _) => Populate(menu);
        Populate(menu);
        return menu;
    }

    static ToolStripMenuItem Tick(string text, bool on, Action<bool> changed)
    {
        var item = new ToolStripMenuItem(text) { Checked = on };
        item.Click += (_, _) => changed(!on);
        return item;
    }

    static ToolStripMenuItem Choices<T>(string text, T current, (T, string)[] options, Action<T> chosen)
    {
        var menu = new ToolStripMenuItem(text);
        foreach (var (value, label) in options) menu.DropDownItems.Add(Tick(label, Equals(value, current), _ => chosen(value)));
        return menu;
    }

    void Populate(ContextMenuStrip menu)
    {
        menu.Items.Clear();
        menu.Items.Add("Choose a wallpaper...", null, (_, _) => ShowLibrary());
        menu.Items.Add("Pick one at random", null, (_, _) => Shuffle());
        menu.Items.Add("Reload this wallpaper", null, (_, _) => forms.ForEach(f => f.Navigate()));
        menu.Items.Add(new ToolStripSeparator());
        menu.Items.Add(Choices("Map style", config.MapStyle, new[] { ("auto", "Auto, satellite when zoomed in"), ("dark", "Dark"), ("satellite", "Satellite") }, SetStyle));
        menu.Items.Add(Choices("Change automatically", config.CycleMinutes, new[] { (0, "Off"), (5, "Every 5 minutes"), (15, "Every 15 minutes"), (30, "Every 30 minutes"), (60, "Every hour") }, m => Set("cycle", m)));
        menu.Items.Add(Tick("Mute", config.Muted, on => Set("muted", on ? 1 : 0)));
        menu.Items.Add(Tick("Pause when covered or locked", config.PauseWhenCovered, on => Set("pause", on ? 1 : 0)));
        menu.Items.Add(Tick("Start with Windows", IsAutostart(), on => Set("autostart", on ? 1 : 0)));
        menu.Items.Add(new ToolStripSeparator());
        menu.Items.Add(new ToolStripMenuItem(telegram.Saved ? "Telegram..." : "Connect Telegram...", null, (_, _) => ShowTelegram()) { Checked = telegram.Name != null });
        menu.Items.Add(new ToolStripMenuItem(steam.Saved ? "Steam..." : "Connect Steam...", null, (_, _) => ShowSteam()) { Checked = steam.Name != null });
        menu.Items.Add(new ToolStripSeparator());
        menu.Items.Add("Quit", null, (_, _) => Quit());
    }

    static bool HasBattery()
    {
        var status = SystemInformation.PowerStatus.BatteryChargeStatus;
        return !status.HasFlag(BatteryChargeStatus.NoSystemBattery) && status != BatteryChargeStatus.Unknown;
    }

    static bool OnBatteryNow() => SystemInformation.PowerStatus.PowerLineStatus == PowerLineStatus.Offline;

    void SaveBackup(string page)
    {
        if (picking) return;
        JsonElement saved;
        try
        {
            using var doc = JsonDocument.Parse(page);
            saved = doc.RootElement.Clone();
        }
        catch (JsonException)
        {
            return;
        }
        var data = new
        {
            app = "Greyline",
            version = Updates.Current.ToString(),
            saved = DateTime.Now.ToString("s"),
            config = new
            {
                config.Roots,
                config.Current,
                config.Screens,
                config.Muted,
                config.PauseWhenCovered,
                config.OnBattery,
                config.CycleMinutes,
                config.MapStyle,
                config.OtherPlayers,
                config.SteamFriends,
                config.PopWhen,
                config.PopCorner,
                config.PopScreen,
                config.PopApps,
                config.QuietFollow,
                config.QuietHours,
                config.QuietFrom,
                config.QuietTo,
                config.Alerts,
                Autostart = IsAutostart(),
            },
            page = saved,
        };
        picking = true;
        try
        {
            using var top = new Form { TopMost = true };
            using var dialog = new SaveFileDialog { Title = "Save your Greyline settings", Filter = "Greyline settings|*.json", FileName = $"Greyline settings {DateTime.Now:yyyy-MM-dd}.json", InitialDirectory = Environment.GetFolderPath(Environment.SpecialFolder.MyDocuments) };
            if (dialog.ShowDialog(top) == DialogResult.OK) File.WriteAllText(dialog.FileName, JsonSerializer.Serialize(data, new JsonSerializerOptions { WriteIndented = true }));
        }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException)
        {
            Program.Log(e);
        }
        finally
        {
            picking = false;
        }
    }

    void LoadBackup()
    {
        if (picking) return;
        picking = true;
        var file = "";
        var text = "";
        try
        {
            using var top = new Form { TopMost = true };
            using var dialog = new OpenFileDialog { Title = "Load Greyline settings", Filter = "Greyline settings|*.json", InitialDirectory = Environment.GetFolderPath(Environment.SpecialFolder.MyDocuments) };
            if (dialog.ShowDialog(top) == DialogResult.OK) file = dialog.FileName;
            if (file != "" && new FileInfo(file).Length < 4_000_000) text = File.ReadAllText(file);
        }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException)
        {
            Program.Log(e);
        }
        finally
        {
            picking = false;
        }
        if (file == "") return;
        try
        {
            using var doc = JsonDocument.Parse(text);
            var root = doc.RootElement;
            if (root.ValueKind != JsonValueKind.Object || !root.TryGetProperty("config", out var saved) || saved.ValueKind != JsonValueKind.Object || saved.Deserialize<Config>() is not { } c)
            {
                NotBackup();
                return;
            }
            config.Roots = config.Roots.Concat(c.Roots.Where(Directory.Exists)).Distinct(StringComparer.OrdinalIgnoreCase).ToList();
            if (Library.Find(c.Current) is { } current) config.Current = current.Path;
            config.Screens = c.Screens.Select(s => (s.Key, Item: Library.Find(s.Value))).Where(s => s.Item != null).ToDictionary(s => s.Key, s => s.Item!.Path);
            config.Muted = c.Muted;
            config.PauseWhenCovered = c.PauseWhenCovered;
            config.OnBattery = Math.Clamp(c.OnBattery, 0, 2);
            config.CycleMinutes = Math.Clamp(c.CycleMinutes, 0, 1440);
            config.MapStyle = c.MapStyle is "auto" or "dark" or "satellite" ? c.MapStyle : config.MapStyle;
            config.OtherPlayers = music.Others = c.OtherPlayers;
            config.SteamFriends = c.SteamFriends.Where(id => id.Length == 17 && id.All(char.IsAsciiDigit)).Take(12).ToList();
            config.PopWhen = Math.Clamp(c.PopWhen, 0, 2);
            config.PopCorner = Math.Clamp(c.PopCorner, 0, 3);
            config.PopScreen = Math.Clamp(c.PopScreen, 0, 1);
            config.PopApps = c.PopApps & 31;
            config.QuietFollow = c.QuietFollow;
            config.QuietHours = c.QuietHours;
            config.QuietFrom = Math.Clamp(c.QuietFrom, 0, 23);
            config.QuietTo = Math.Clamp(c.QuietTo, 0, 23);
            config.Alerts.Aurora = c.Alerts.Aurora;
            config.Alerts.Quakes = c.Alerts.Quakes is 0 or 5 or 6 or 7 ? c.Alerts.Quakes : 0;
            config.Alerts.Iss = c.Alerts.Iss;
            config.Alerts.Squawks = c.Alerts.Squawks;
            config.Alerts.Home = c.Alerts.Home is [var lat, var lon] && Math.Abs(lat) <= 90 && Math.Abs(lon) <= 180 ? [lat, lon] : Array.Empty<double>();
            if (saved.TryGetProperty("Autostart", out var auto) && auto.ValueKind is JsonValueKind.True or JsonValueKind.False) SetAutostart(auto.GetBoolean());
            config.Save();
            ApplyCycle();
            foreach (var f in forms)
            {
                f.SetMuted(config.Muted || !f.Primary);
                if (ItemFor(f.ScreenId) is var item && f.Current?.Path != item.Path) f.Play(item);
            }
            Check();
            var page = root.TryGetProperty("page", out var p) && p.ValueKind == JsonValueKind.Object ? p.GetRawText() : "{}";
            forms.Find(f => f.Primary)?.Post($"{{\"t\":\"restore\",\"v\":{page}}}");
        }
        catch (Exception e) when (e is JsonException or NotSupportedException or InvalidOperationException)
        {
            Program.Log("Backup file: " + e.Message);
            NotBackup();
        }
        Share();
    }

    void NotBackup() => Toaster.Show(new Pop("alert", "That file isn't a Greyline backup", "", "Pick a file saved from Settings > Wallpaper > Backup.", "test", "", "", ""), Screen.FromPoint(Cursor.Position), config.PopCorner);

    static bool IsAutostart()
    {
        using var k = Registry.CurrentUser.OpenSubKey(RunKey);
        return k?.GetValue("Greyline") != null;
    }

    static void MoveAutostart()
    {
        using var k = Registry.CurrentUser.OpenSubKey(RunKey, true);
        if (k?.GetValue("Wallpaper") is not string old) return;
        var path = old.Trim('"');
        if (!Path.GetFileName(path).Equals("Wallpaper.exe", StringComparison.OrdinalIgnoreCase)) return;
        var here = string.Equals(Path.GetDirectoryName(path), AppContext.BaseDirectory.TrimEnd('\\'), StringComparison.OrdinalIgnoreCase);
        if (!here && File.Exists(path)) return;
        k.DeleteValue("Wallpaper", false);
        k.SetValue("Greyline", $"\"{Environment.ProcessPath}\"");
    }

    static Config Load()
    {
        var c = Config.Load();
        Proxy.PersonalUse = c.PersonalUse;
        return c;
    }

    static void SetAutostart(bool on)
    {
        using var k = Registry.CurrentUser.OpenSubKey(RunKey, true);
        if (k == null) return;
        if (on) k.SetValue("Greyline", $"\"{Environment.ProcessPath}\"");
        else k.DeleteValue("Greyline", false);
    }

    void Quit()
    {
        Plugins.Stopped();
        tray.Visible = false;
        updates.Stop();
        rebuild.Stop();
        watch.Stop();
        cover.Stop();
        notes.Stop();
        telegram.Stop();
        steam.Stop();
        gamelog?.Dispose();
        manifests.ForEach(w => w.Dispose());
        Tunnel.Stop();
        signin?.Close();
        steamin?.Close();
        input.Listen(false, false);
        CloseForms();
        Native.SystemParametersInfo(0x14, 0, null, 3);
        ExitThread();
    }
}
