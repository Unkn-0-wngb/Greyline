using System.Text.Json;

namespace Wallpaper;

class Watch
{
    public bool Aurora { get; set; }
    public int Quakes { get; set; }
    public bool Iss { get; set; }
    public bool Squawks { get; set; }
    public double[] Home { get; set; } = Array.Empty<double>();
    public bool Miles { get; set; }
}

record Pass(long At, int High, int Rise, string From, string To);

static class Alerts
{
    static readonly HttpClient Http = new() { Timeout = TimeSpan.FromSeconds(20) };
    static readonly System.Windows.Forms.Timer clock = new() { Interval = 60000 };
    static readonly Dictionary<string, DateTime> told = new();
    static readonly Dictionary<string, int> heard = new();
    static readonly string[] Points = { "north", "north-east", "east", "south-east", "south", "south-west", "west", "north-west" };
    static List<Pass> passes = new();
    static Watch watch = new();
    static DateTime auroraAt, quakesAt;
    static bool first = true;
    static bool busy;

    public static event Action<Pop>? Raised;

    public static void Start(Watch w)
    {
        watch = w;
        Http.DefaultRequestHeaders.UserAgent.ParseAdd(Updates.Agent);
        clock.Tick += async (_, _) => await Tick();
        clock.Start();
    }

    public static void Passes(List<Pass> list) => passes = list;

    static async Task Tick()
    {
        if (busy) return;
        busy = true;
        var now = DateTime.UtcNow;
        var home = watch.Home.Length == 2 ? watch.Home : null;
        if (home != null && watch.Iss) Sky();
        if (home != null && watch.Squawks) await Try(() => Planes(home[0], home[1]));
        if (watch.Quakes > 0 && now - quakesAt > TimeSpan.FromMinutes(5))
        {
            quakesAt = now;
            await Try(() => Quakes(home));
        }
        if (home != null && watch.Aurora && now - auroraAt > TimeSpan.FromMinutes(30) && SunHeight(home[0], home[1], now) < -8)
        {
            auroraAt = now;
            await Try(() => Aurora(home[0], home[1]));
        }
        busy = false;
    }

    static async Task Try(Func<Task> job)
    {
        try
        {
            await job();
        }
        catch (Exception e) when (e is HttpRequestException or TaskCanceledException or JsonException or InvalidOperationException or KeyNotFoundException or FormatException or IndexOutOfRangeException)
        {
        }
    }

    static bool Fresh(string key, TimeSpan quiet)
    {
        var now = DateTime.UtcNow;
        if (told.TryGetValue(key, out var at) && now - at < quiet) return false;
        told[key] = now;
        return true;
    }

    static void Raise(string kind, string title, string sub, string body) => Raised?.Invoke(new Pop("alert", title, sub, body, kind, "", "", ""));

    static void Sky()
    {
        var now = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
        foreach (var p in passes)
        {
            var wait = (p.At - now) / 60000.0;
            if (wait <= 0 || wait > 5 || !Fresh("iss" + p.At / 60000, TimeSpan.FromHours(2))) continue;
            var minutes = Math.Max(1, (int)Math.Round(wait));
            var how = p.Rise >= p.High - 3 ? $"It appears {p.High}° up in the {p.From} and heads off to the {p.To}." : $"Look {p.From}. It climbs to {p.High}° and heads off to the {p.To}.";
            Raise("iss", $"The ISS passes over in {minutes} {(minutes == 1 ? "minute" : "minutes")}", "", how);
        }
    }

    static async Task Planes(double lat, double lon)
    {
        var text = await Proxy.Fetch("fi", FormattableString.Invariant($"v3/lat/{lat:F3}/lon/{lon:F3}/dist/100"));
        if (text == null) return;
        using var doc = JsonDocument.Parse(text);
        var seen = new HashSet<string>();
        if (doc.RootElement.TryGetProperty("ac", out var list) && list.ValueKind == JsonValueKind.Array)
        {
            foreach (var a in list.EnumerateArray())
            {
                var hex = Text(a, "hex");
                var code = Text(a, "squawk");
                var what = Text(a, "emergency") switch
                {
                    "general" => "an emergency",
                    "nordo" => "a radio failure",
                    "unlawful" => "unlawful interference",
                    "downed" => "a downed aircraft",
                    _ => code switch { "7700" => "an emergency", "7600" => "a radio failure", "7500" => "unlawful interference", _ => "" },
                };
                if (hex == "" || what == "" || !a.TryGetProperty("lat", out var y) || !a.TryGetProperty("lon", out var x)) continue;
                seen.Add(hex);
                heard[hex] = heard.GetValueOrDefault(hex) + 1;
                if (heard[hex] < 2 || !Fresh("sq" + hex, TimeSpan.FromHours(6))) continue;
                var name = Text(a, "flight").Trim();
                if (name == "") name = Text(a, "r");
                if (name == "") name = hex.ToUpperInvariant();
                var km = Distance(lat, lon, y.GetDouble(), x.GetDouble());
                var type = Text(a, "desc") is { Length: > 0 } d ? d : Text(a, "t");
                var where = $"{Far(km)} {Points[Heading(lat, lon, y.GetDouble(), x.GetDouble())]} of home";
                Raise("plane", $"{name} is signalling {what}", type == "" ? where : type + ", " + where, code is "7500" or "7600" or "7700" ? $"Squawking {code}. Pilots often use these codes as a precaution." : "");
            }
        }
        foreach (var hex in heard.Keys.Where(h => !seen.Contains(h)).ToList()) heard.Remove(hex);
    }

    static async Task Quakes(double[]? home)
    {
        using var doc = JsonDocument.Parse(await Http.GetStringAsync("https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/4.5_hour.geojson"));
        var now = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
        var start = first;
        first = false;
        foreach (var f in doc.RootElement.GetProperty("features").EnumerateArray())
        {
            var p = f.GetProperty("properties");
            var c = f.GetProperty("geometry").GetProperty("coordinates");
            var mag = p.TryGetProperty("mag", out var m) && m.ValueKind == JsonValueKind.Number ? m.GetDouble() : 0;
            var time = p.TryGetProperty("time", out var t) && t.ValueKind == JsonValueKind.Number ? t.GetInt64() : 0;
            if (start && now - time > 10 * 60000) continue;
            double? km = home == null ? null : Distance(home[0], home[1], c[1].GetDouble(), c[0].GetDouble());
            if (!(mag >= watch.Quakes || km <= 500 && mag >= 4.5)) continue;
            if (!Fresh("eq" + Text(f, "id"), TimeSpan.FromDays(2))) continue;
            var minutes = Math.Max(1, (int)((now - time) / 60000));
            Raise("quake", $"Magnitude {mag:0.0} earthquake", Text(p, "place"), (km is { } d ? $"{Far(d)} from home, " : "") + $"{minutes} {(minutes == 1 ? "minute" : "minutes")} ago");
        }
    }

    static async Task Aurora(double lat, double lon)
    {
        using var doc = JsonDocument.Parse(await Http.GetStringAsync("https://services.swpc.noaa.gov/json/ovation_aurora_latest.json"));
        var east = ((int)Math.Round(lon) % 360 + 360) % 360;
        var near = (int)Math.Round(lat);
        var (low, high) = lat >= 0 ? (near, near + 5) : (near - 5, near);
        var best = 0;
        foreach (var c in doc.RootElement.GetProperty("coordinates").EnumerateArray())
        {
            var x = (int)Math.Round(c[0].GetDouble());
            var y = (int)Math.Round(c[1].GetDouble());
            if (Math.Abs(x - east) <= 1 && y >= low && y <= high) best = Math.Max(best, (int)Math.Round(c[2].GetDouble()));
        }
        if (best < 25 || !Fresh("aurora", TimeSpan.FromHours(8))) return;
        Raise("aurora", "Aurora may be visible from home", "", $"NOAA gives about a {best}% chance near you in the next half hour. Look {(lat >= 0 ? "north" : "south")}.");
    }

    static string Far(double km) => watch.Miles ? $"{km / 1.609344:N0} mi" : $"{km:N0} km";

    static string Text(JsonElement e, string name) => e.TryGetProperty(name, out var v) && v.ValueKind == JsonValueKind.String ? v.GetString() ?? "" : "";

    static double Distance(double lat1, double lon1, double lat2, double lon2)
    {
        var r = Math.PI / 180;
        var a = Math.Pow(Math.Sin((lat2 - lat1) * r / 2), 2) + Math.Cos(lat1 * r) * Math.Cos(lat2 * r) * Math.Pow(Math.Sin((lon2 - lon1) * r / 2), 2);
        return 12742 * Math.Asin(Math.Min(1, Math.Sqrt(a)));
    }

    static int Heading(double lat1, double lon1, double lat2, double lon2)
    {
        var r = Math.PI / 180;
        var y = Math.Sin((lon2 - lon1) * r) * Math.Cos(lat2 * r);
        var x = Math.Cos(lat1 * r) * Math.Sin(lat2 * r) - Math.Sin(lat1 * r) * Math.Cos(lat2 * r) * Math.Cos((lon2 - lon1) * r);
        var deg = (Math.Atan2(y, x) / r + 360) % 360;
        return (int)Math.Round(deg / 45) % 8;
    }

    static double SunHeight(double lat, double lon, DateTime utc)
    {
        var r = Math.PI / 180;
        var d = (utc - new DateTime(2000, 1, 1, 12, 0, 0, DateTimeKind.Utc)).TotalDays;
        var g = (357.529 + 0.98560028 * d) * r;
        var l = (280.459 + 0.98564736 * d + 1.915 * Math.Sin(g) + 0.020 * Math.Sin(2 * g)) * r;
        var e = (23.439 - 0.00000036 * d) * r;
        var ra = Math.Atan2(Math.Cos(e) * Math.Sin(l), Math.Cos(l));
        var dec = Math.Asin(Math.Sin(e) * Math.Sin(l));
        var hour = (280.46061837 + 360.98564736629 * d + lon) * r - ra;
        return Math.Asin(Math.Sin(lat * r) * Math.Sin(dec) + Math.Cos(lat * r) * Math.Cos(dec) * Math.Cos(hour)) / r;
    }
}
