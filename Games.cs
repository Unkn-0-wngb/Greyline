using System.Globalization;
using System.Net.Http.Json;
using System.Text.Json;
using System.Text.RegularExpressions;
using Microsoft.Win32;

namespace Wallpaper;

record Game(uint Id, string Name, string Cover, long Last, double Hours, bool Playing, long Started);

record Load(uint Id, string Name, string Cover, string State, long Done, long Total);

static class Games
{
    const int Shown = 4;
    const double Longest = 12;
    static readonly Regex Added = new(@"^\[(.+?)\] AppID (\d+) adding PID \d+ as a tracked process ""(.*)""\s*$", RegexOptions.Compiled);
    static readonly Regex Removed = new(@"^\[(.+?)\] Remove (\d+) from running list", RegexOptions.Compiled);
    static readonly Regex Restarted = new(@"^\[(.+?)\] Client version:", RegexOptions.Compiled);
    static readonly string[] Tools = { "achievement", "sam.game", "python", "wallpaperui", "steamwebhelper", "steamerrorreporter", "crashhandler" };
    static readonly HashSet<uint> NotGames = new() { 228980, 250820, 431960, 1905180, 1070560, 1391110, 1628350 };
    static readonly string NameFile = Path.Combine(Config.DataDir, "steamnames.json");
    static readonly HttpClient Http = Create();
    static readonly object gate = new();
    static readonly HashSet<uint> asking = new();
    static Dictionary<uint, string>? names;
    static (DateTime, long) read;
    static (List<Game> Recent, List<Game> Most) last = (new(), new());
    static List<Load> loads = new();
    static long loadsAt = -10000;

    public static event Action? Named;

    public static string? Root
    {
        get
        {
            using var key = Registry.CurrentUser.OpenSubKey(@"Software\Valve\Steam");
            var path = (key?.GetValue("SteamPath") as string)?.Replace('/', '\\');
            if (string.IsNullOrEmpty(path)) path = @"C:\Program Files (x86)\Steam";
            return Directory.Exists(path) ? path : null;
        }
    }

    public static string? Art => Root is { } root && Directory.Exists(Path.Combine(root, "appcache", "librarycache")) ? Path.Combine(root, "appcache", "librarycache") : null;

    static HttpClient Create()
    {
        var c = new HttpClient { Timeout = TimeSpan.FromSeconds(20) };
        c.DefaultRequestHeaders.UserAgent.ParseAdd(Updates.Agent);
        return c;
    }

    public static object List()
    {
        lock (gate)
        {
            var (recent, most) = Read();
            var downloads = Downloads().Select(d => new { id = d.Id.ToString(), name = d.Name, cover = d.Cover, state = d.State, done = d.Done, total = d.Total });
            return new { recent = recent.Select(Describe), most = most.Select(Describe), downloads };
        }
    }

    public static bool Busy
    {
        get
        {
            lock (gate) return Downloads().Any(d => d.State is "downloading" or "installing");
        }
    }

    static object Describe(Game g) => new { id = g.Id.ToString(), name = g.Name, cover = g.Cover, last = g.Last, hours = Math.Round(g.Hours, 1), playing = g.Playing, started = g.Started };

    static List<Load> Downloads()
    {
        if (Environment.TickCount64 - loadsAt < 1500) return loads;
        loadsAt = Environment.TickCount64;
        var list = new List<Load>();
        if (Root is not { } root) return loads = list;
        foreach (var dir in Libraries(root))
        {
            foreach (var file in Directory.EnumerateFiles(dir, "appmanifest_*.acf"))
            {
                string text;
                try
                {
                    text = File.ReadAllText(file);
                }
                catch (Exception e) when (e is IOException or UnauthorizedAccessException)
                {
                    continue;
                }
                var flags = Field(text, "StateFlags");
                if ((flags & (256 | 512 | 1024)) == 0) continue;
                var id = (uint)Field(text, "appid");
                var staging = (flags & 512) == 0 && (flags & 256) != 0 && Field(text, "BytesToStage") > 0 && Field(text, "BytesDownloaded") >= Field(text, "BytesToDownload");
                var state = (flags & 512) != 0 ? "paused" : (flags & 256) == 0 ? "queued" : staging ? "installing" : "downloading";
                var name = Regex.Match(text, @"""name""\s+""(.+?)""");
                list.Add(new Load(id, name.Success ? name.Groups[1].Value.Replace("\\\"", "\"") : "", Cover(root, id), state, Field(text, staging ? "BytesStaged" : "BytesDownloaded"), Field(text, staging ? "BytesToStage" : "BytesToDownload")));
            }
        }
        return loads = list.OrderBy(l => l.State switch { "downloading" or "installing" => 0, "queued" => 1, _ => 2 }).ToList();
    }

    static long Field(string text, string name) => Regex.Match(text, $@"""{name}""\s+""(\d+)""") is { Success: true } m && long.TryParse(m.Groups[1].Value, out var n) ? n : 0;

    public static List<string> Libraries(string root)
    {
        var list = new List<string> { Path.Combine(root, "steamapps") };
        try
        {
            var vdf = File.ReadAllText(Path.Combine(root, "steamapps", "libraryfolders.vdf"));
            list.AddRange(Regex.Matches(vdf, @"""path""\s+""(.+?)""").Select(m => Path.Combine(m.Groups[1].Value.Replace(@"\\", @"\"), "steamapps")));
        }
        catch (IOException) { }
        return list.Distinct(StringComparer.OrdinalIgnoreCase).Where(Directory.Exists).ToList();
    }

    static (List<Game>, List<Game>) Read()
    {
        if (Root is not { } root) return (new(), new());
        var file = Path.Combine(root, "logs", "gameprocess_log.txt");
        var info = new FileInfo(file);
        if (!info.Exists) return (new(), new());
        var stamp = (info.LastWriteTimeUtc, info.Length);
        if (stamp == read) return last;

        var lines = new List<string>();
        foreach (var name in new[] { "gameprocess_log.previous.txt", "gameprocess_log.txt" })
        {
            try
            {
                using var stream = new FileStream(Path.Combine(root, "logs", name), FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete);
                using var reader = new StreamReader(stream);
                while (reader.ReadLine() is { } line) lines.Add(line);
            }
            catch (IOException) { }
            catch (UnauthorizedAccessException) { }
        }

        var open = new Dictionary<uint, DateTime>();
        var played = new Dictionary<uint, DateTime>();
        var hours = new Dictionary<uint, double>();
        var since = DateTime.Now.AddDays(-90);
        void Close(uint app, DateTime end)
        {
            if (!open.Remove(app, out var start)) return;
            var span = Math.Clamp((end - start).TotalHours, 0, Longest);
            if (end > since) hours[app] = hours.GetValueOrDefault(app) + span;
            played[app] = end;
        }
        foreach (var line in lines)
        {
            if (Added.Match(line) is { Success: true } a)
            {
                if (!When(a.Groups[1].Value, out var at) || !uint.TryParse(a.Groups[2].Value, out var app)) continue;
                var what = a.Groups[3].Value.ToLowerInvariant();
                if (NotGames.Contains(app) || Tools.Any(what.Contains)) continue;
                open.TryAdd(app, at);
                played[app] = at;
            }
            else if (Removed.Match(line) is { Success: true } r)
            {
                if (When(r.Groups[1].Value, out var at) && uint.TryParse(r.Groups[2].Value, out var app)) Close(app, at);
            }
            else if (Restarted.Match(line) is { Success: true } s && When(s.Groups[1].Value, out var restart))
            {
                foreach (var app in open.Keys.ToList()) Close(app, restart < open[app].AddHours(Longest) ? restart : open[app].AddHours(Longest));
            }
        }
        var running = Running(open.Keys).ToHashSet();
        foreach (var app in open.Keys.ToList())
        {
            if (running.Contains(app)) hours[app] = hours.GetValueOrDefault(app) + Math.Clamp((DateTime.Now - open[app]).TotalHours, 0, Longest);
            else Close(app, open[app]);
        }

        var known = Names();
        Game Make(uint id) => new(id, known.TryGetValue(id, out var n) ? n : "", Cover(root, id), new DateTimeOffset(played[id]).ToUnixTimeMilliseconds(), hours.GetValueOrDefault(id), running.Contains(id), running.Contains(id) && open.TryGetValue(id, out var began) ? new DateTimeOffset(began).ToUnixTimeMilliseconds() : 0);
        var recent = played.Keys.OrderByDescending(id => running.Contains(id)).ThenByDescending(id => played[id]).Take(Shown).Select(Make).ToList();
        var most = hours.Where(h => h.Value >= 0.2 && recent.All(g => g.Id != h.Key)).OrderByDescending(h => h.Value).Take(Shown).Select(h => Make(h.Key)).ToList();
        var missing = recent.Concat(most).Where(g => g.Name == "").Select(g => g.Id).ToList();
        if (missing.Count > 0) _ = Ask(missing);
        read = stamp;
        last = (recent, most);
        return last;
    }

    static IEnumerable<uint> Running(IEnumerable<uint> ids)
    {
        foreach (var id in ids)
        {
            using var key = Registry.CurrentUser.OpenSubKey($@"Software\Valve\Steam\Apps\{id}");
            if (key?.GetValue("Running") is int on && on != 0) yield return id;
        }
    }

    static bool When(string text, out DateTime at) => DateTime.TryParseExact(text, "yyyy-MM-dd HH:mm:ss", CultureInfo.InvariantCulture, DateTimeStyles.AssumeLocal, out at);

    static string Cover(string root, uint id)
    {
        var dir = Path.Combine(root, "appcache", "librarycache", id.ToString());
        if (!Directory.Exists(dir)) return "";
        var file = Directory.EnumerateFiles(dir, "library_600x900.jpg", SearchOption.AllDirectories).FirstOrDefault() ?? Directory.EnumerateFiles(dir, "library_capsule.jpg", SearchOption.AllDirectories).FirstOrDefault();
        return file == null ? "" : "https://steam.local/" + Path.GetRelativePath(Path.Combine(root, "appcache", "librarycache"), file).Replace('\\', '/');
    }

    public static string? Name(uint id)
    {
        lock (gate)
        {
            if (Names().TryGetValue(id, out var n)) return n;
        }
        _ = Ask(new[] { id });
        return null;
    }

    static Dictionary<uint, string> Names()
    {
        if (names != null) return names;
        names = new();
        try
        {
            if (File.Exists(NameFile))
                foreach (var (k, v) in JsonSerializer.Deserialize<Dictionary<string, string>>(File.ReadAllText(NameFile)) ?? new())
                    if (uint.TryParse(k, out var id)) names[id] = v;
        }
        catch (Exception e) when (e is IOException or JsonException) { }
        if (Root is not { } root) return names;
        foreach (var dir in Libraries(root))
        {
            foreach (var manifest in Directory.EnumerateFiles(dir, "appmanifest_*.acf"))
            {
                try
                {
                    var text = File.ReadAllText(manifest);
                    var id = Regex.Match(text, @"""appid""\s+""(\d+)""");
                    var name = Regex.Match(text, @"""name""\s+""(.+?)""");
                    if (id.Success && name.Success && uint.TryParse(id.Groups[1].Value, out var app)) names[app] = name.Groups[1].Value.Replace("\\\"", "\"");
                }
                catch (IOException) { }
            }
        }
        return names;
    }

    static async Task Ask(IEnumerable<uint> ids)
    {
        var todo = new List<uint>();
        lock (gate)
        {
            foreach (var id in ids)
                if (asking.Add(id)) todo.Add(id);
        }
        var found = false;
        foreach (var id in todo.Take(6))
        {
            try
            {
                using var doc = await Http.GetFromJsonAsync<JsonDocument>($"https://store.steampowered.com/api/appdetails?appids={id}&filters=basic");
                if (doc != null && doc.RootElement.TryGetProperty(id.ToString(), out var app) && app.TryGetProperty("data", out var data) && data.TryGetProperty("name", out var name) && name.GetString() is { Length: > 0 } text)
                {
                    lock (gate)
                    {
                        Names()[id] = text;
                        read = default;
                    }
                    found = true;
                }
            }
            catch (Exception e) when (e is HttpRequestException or TaskCanceledException or JsonException) { }
            await Task.Delay(1500);
        }
        if (!found) return;
        lock (gate)
        {
            try
            {
                var saved = new Dictionary<string, string>();
                if (File.Exists(NameFile)) saved = JsonSerializer.Deserialize<Dictionary<string, string>>(File.ReadAllText(NameFile)) ?? new();
                foreach (var id in todo)
                    if (names!.TryGetValue(id, out var n)) saved[id.ToString()] = n;
                File.WriteAllText(NameFile, JsonSerializer.Serialize(saved));
            }
            catch (Exception e) when (e is IOException or JsonException) { }
        }
        Named?.Invoke();
    }

    public static void Forget()
    {
        lock (gate) read = default;
    }
}
