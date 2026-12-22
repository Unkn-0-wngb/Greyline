using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Text.Json;
using Windows.ApplicationModel;
using Windows.Media;
using Windows.Media.Control;
using Windows.Storage.Streams;
using Manager = Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager;
using Session = Windows.Media.Control.GlobalSystemMediaTransportControlsSession;
using Status = Windows.Media.Control.GlobalSystemMediaTransportControlsSessionPlaybackStatus;

namespace Wallpaper;

class Music
{
    const string Nothing = "{\"t\":\"music\",\"v\":{}}";
    const string Failed = "{\"t\":\"music\",\"v\":{\"failed\":true}}";

    static readonly (string Id, string Name, string Process)[] Players =
    {
        ("Spotify", "Spotify", "Spotify"),
        ("MSEdge", "Edge", "msedge"),
        ("Chrome", "Chrome", "chrome"),
        ("308046B0AF4A39CB", "Firefox", "firefox"),
        ("Brave", "Brave", "brave"),
        ("Opera", "Opera", "opera"),
        ("Discord", "Discord", "Discord"),
        ("ZuneMusic", "Media Player", "Microsoft.Media.Player"),
    };

    readonly System.Threading.Timer timer;
    readonly SemaphoreSlim turn = new(1, 1);
    readonly List<Session> sessions = new();
    Manager? manager;
    Session? current;
    string cover = "";
    string coverId = "";
    string sent = "";
    HashSet<string> heard = new();
    long lastHeard;
    bool others = true;
    bool only;
    bool changed;
    bool newCover = true;
    bool starting;

    public event Action<string>? Changed;

    public bool Others
    {
        set
        {
            others = value;
            Soon();
        }
    }

    public Music() => timer = new(_ => _ = Read());

    public async void Start()
    {
        for (var i = 0; i < 10 && manager == null; i++)
        {
            try
            {
                manager = await Manager.RequestAsync();
                manager.SessionsChanged += (_, _) => Hook();
                Hook();
            }
            catch (Exception e)
            {
                Program.Log("Music " + e.Message);
                await Task.Delay(30000);
            }
        }
    }

    public void Share()
    {
        if (cover != "") Changed?.Invoke(cover);
        sent = "";
        Soon();
    }

    void Soon(int wait = 80)
    {
        changed = true;
        timer.Change(wait, Timeout.Infinite);
    }

    void Hook()
    {
        lock (sessions)
        {
            foreach (var s in sessions)
            {
                try
                {
                    s.MediaPropertiesChanged -= OnMedia;
                    s.PlaybackInfoChanged -= OnPlayback;
                    s.TimelinePropertiesChanged -= OnTimeline;
                }
                catch (COMException) { }
            }
            sessions.Clear();
            sessions.AddRange(manager!.GetSessions());
            foreach (var s in sessions)
            {
                s.MediaPropertiesChanged += OnMedia;
                s.PlaybackInfoChanged += OnPlayback;
                s.TimelinePropertiesChanged += OnTimeline;
            }
        }
        newCover = true;
        Soon();
    }

    void OnMedia(Session s, MediaPropertiesChangedEventArgs e)
    {
        newCover = true;
        Soon();
    }

    void OnPlayback(Session s, PlaybackInfoChangedEventArgs e) => Soon();

    void OnTimeline(Session s, TimelinePropertiesChangedEventArgs e) => Soon();

    static bool IsSpotify(Session s) => s.SourceAppUserModelId.Contains("Spotify");

    static bool IsPlaying(Session s) => s.GetPlaybackInfo()?.PlaybackStatus == Status.Playing;

    Session? Pick()
    {
        lock (sessions)
        {
            var playing = sessions.Where(IsPlaying).Select(s => s.SourceAppUserModelId).ToHashSet();
            var started = playing.Except(heard).ToList();
            heard = playing;
            if (!starting && started.Exists(id => !id.Contains("Spotify"))) only = false;

            var best = sessions.Where(s => IsSpotify(s) || others && !only).OrderByDescending(s => (IsPlaying(s) ? 2 : 0) + (IsSpotify(s) ? 1 : 0)).FirstOrDefault();
            var same = sessions.Find(s => s.SourceAppUserModelId == current?.SourceAppUserModelId);
            if (same == null || best == null || !IsSpotify(same) && (only || !others)) return best;
            if (IsPlaying(same)) lastHeard = Environment.TickCount64;
            var quiet = Environment.TickCount64 - lastHeard > 60000;
            return IsPlaying(best) && (quiet || started.Contains(best.SourceAppUserModelId)) ? best : same;
        }
    }

    async Task Read()
    {
        if (manager == null) return;
        await turn.WaitAsync();
        changed = false;
        var playing = false;
        try
        {
            var s = Pick();
            if (s?.SourceAppUserModelId != current?.SourceAppUserModelId) newCover = true;
            current = s;
            playing = s != null && IsPlaying(s);
            var now = s == null ? Nothing : await Describe(s);
            if (now != sent)
            {
                sent = now;
                Changed?.Invoke(now);
            }
        }
        catch (Exception e) when (e is COMException or TimeoutException) { }
        catch (Exception e)
        {
            Program.Log("Music " + e.Message);
        }
        finally
        {
            turn.Release();
            if (!changed) timer.Change(current == null ? Timeout.Infinite : playing ? 2500 : 10000, Timeout.Infinite);
        }
    }

    async Task<string> Describe(Session s)
    {
        var media = await s.TryGetMediaPropertiesAsync().AsTask().WaitAsync(TimeSpan.FromSeconds(3));
        if (string.IsNullOrEmpty(media.Title)) return Nothing;
        if (newCover)
        {
            newCover = false;
            await Paint(media.Thumbnail, IsSpotify(s));
        }
        var info = s.GetPlaybackInfo();
        var can = info.Controls;
        var line = s.GetTimelineProperties();
        var (app, process) = AppOf(s.SourceAppUserModelId);
        var sound = Audio.Get(process);
        return JsonSerializer.Serialize(new
        {
            t = "music",
            v = new
            {
                spotify = IsSpotify(s),
                app,
                title = media.Title,
                artist = string.IsNullOrEmpty(media.Artist) ? media.AlbumArtist : media.Artist,
                playing = info.PlaybackStatus == Status.Playing,
                position = (long)(line.Position - line.StartTime).TotalMilliseconds,
                length = (long)(line.EndTime - line.StartTime).TotalMilliseconds,
                at = line.LastUpdatedTime.ToUnixTimeMilliseconds(),
                rate = info.PlaybackRate ?? 1,
                seek = can.IsPlaybackPositionEnabled,
                next = can.IsNextEnabled,
                prev = can.IsPreviousEnabled,
                shuffle = can.IsShuffleEnabled ? info.IsShuffleActive ?? false : (bool?)null,
                repeat = can.IsRepeatEnabled ? (int)(info.AutoRepeatMode ?? MediaPlaybackAutoRepeatMode.None) : (int?)null,
                volume = sound?.Level,
                muted = sound?.Muted ?? false,
                cover = coverId,
            },
        });
    }

    async Task Paint(IRandomAccessStreamReference? source, bool spotify)
    {
        coverId = "";
        if (source == null) return;
        try
        {
            using var stream = await source.OpenReadAsync();
            using var data = new MemoryStream();
            await stream.AsStreamForRead().CopyToAsync(data);
            using var image = new Bitmap(data);
            var area = spotify ? Frame(image) : new Rectangle(0, 0, image.Width, image.Height);
            var k = Math.Min(1, 320f / Math.Min(area.Width, area.Height));
            using var small = new Bitmap((int)(area.Width * k), (int)(area.Height * k));
            using (var g = Graphics.FromImage(small))
            {
                g.InterpolationMode = InterpolationMode.HighQualityBicubic;
                g.PixelOffsetMode = PixelOffsetMode.Half;
                g.DrawImage(image, new Rectangle(0, 0, small.Width, small.Height), area, GraphicsUnit.Pixel);
            }
            using var done = new MemoryStream();
            small.Save(done, ImageFormat.Jpeg);
            var bytes = done.ToArray();
            coverId = Convert.ToHexString(SHA1.HashData(bytes))[..12];
            var next = JsonSerializer.Serialize(new { t = "cover", id = coverId, v = "data:image/jpeg;base64," + Convert.ToBase64String(bytes) });
            if (next == cover) return;
            cover = next;
            Changed?.Invoke(cover);
        }
        catch (Exception e) when (e is ArgumentException or COMException or IOException) { }
    }

    static Rectangle Frame(Bitmap b)
    {
        var whole = new Rectangle(0, 0, b.Width, b.Height);
        if (b.Width != 300 || b.Height != 300) return whole;
        for (var y = 10; y < 230; y += 20)
            if (b.GetPixel(4, y).A > 0 || b.GetPixel(295, y).A > 0) return whole;
        return new Rectangle(33, 0, 234, 234);
    }

    static (string Name, string Process) AppOf(string id)
    {
        foreach (var p in Players)
            if (id.Contains(p.Id, StringComparison.OrdinalIgnoreCase)) return (p.Name, p.Process);
        if (!id.Contains('!')) return (Path.GetFileNameWithoutExtension(id), Path.GetFileNameWithoutExtension(id));
        try { return (AppInfo.GetFromAppUserModelId(id).DisplayInfo.DisplayName, ""); } catch { return ("", ""); }
    }

    public async void Do(string what, double n)
    {
        try
        {
            if (what == "only") only = n != 0;
            else if (what == "app") ShowApp();
            else if (current is { } s) await Control(s, what, n);
            else if (what == "toggle") await Begin();
        }
        catch (Exception e)
        {
            Program.Log($"Music {what}: {e.Message}");
        }
        sent = "";
        Soon(what == "only" ? 0 : 600);
    }

    void ShowApp()
    {
        if (current is { } s && !IsSpotify(s))
        {
            var process = AppOf(s.SourceAppUserModelId).Process;
            if (process != "") Native.Focus(process, "", false);
        }
        else Apps.Open("spotify");
    }

    static async Task Control(Session s, string what, double n)
    {
        var process = AppOf(s.SourceAppUserModelId).Process;
        switch (what)
        {
            case "toggle":
                await (IsPlaying(s) ? s.TryPauseAsync() : s.TryPlayAsync());
                break;
            case "next":
                await s.TrySkipNextAsync();
                break;
            case "prev":
                await s.TrySkipPreviousAsync();
                break;
            case "seek":
                await s.TryChangePlaybackPositionAsync(s.GetTimelineProperties().StartTime.Ticks + (long)(n * TimeSpan.TicksPerMillisecond));
                break;
            case "shuffle":
                await s.TryChangeShuffleActiveAsync(n != 0);
                break;
            case "repeat":
                await s.TryChangeAutoRepeatModeAsync((MediaPlaybackAutoRepeatMode)(int)n);
                break;
            case "volume":
                await Task.Run(() => Audio.Set(process, (int)n));
                break;
            case "mute":
                await Task.Run(() => Audio.Mute(process, n != 0));
                break;
        }
    }

    async Task Begin()
    {
        if (starting) return;
        starting = true;
        try
        {
            if (Native.WindowOf("Spotify", "", true) == IntPtr.Zero) Apps.StartSpotify();
            for (var i = 1; i <= 25; i++)
            {
                await Task.Delay(1000);
                Session? s;
                lock (sessions) s = sessions.Find(IsSpotify);
                if (s != null && IsPlaying(s)) return;
                if (i % 6 != 3) continue;
                if (s != null) await s.TryPlayAsync();
                else if (Native.WindowOf("Spotify", "", true) is var h && h != IntPtr.Zero) Native.PostMessage(h, 0x319, h, 14 << 16);
            }
            Changed?.Invoke(Failed);
        }
        finally
        {
            starting = false;
        }
    }
}
