using System.Net;
using System.Net.Http.Headers;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using Microsoft.Web.WebView2.Core;

namespace Wallpaper;

static class Proxy
{
    public const string Address = "https://adsbproxy.local/";
    const string Cors = "Access-Control-Allow-Origin: https://wp.local\r\nAccess-Control-Expose-Headers: Retry-After\r\nVary: Origin";
    const string Imagery = "https://ibasemaps-api.arcgis.com/arcgis/rest/services/World_Imagery/MapServer/tile/";

    static readonly Dictionary<string, string> Routes = new()
    {
        ["lol"] = "https://api.adsb.lol/",
        ["fi"] = "https://opendata.adsb.fi/api/",
        ["os"] = "https://opensky-network.org/api/",
        ["ps"] = "https://api.planespotters.net/pub/",
        ["sn"] = "https://db.satnogs.org/",
        ["wy"] = "https://api.windy.com/webcams/api/v3/",
        ["bc"] = "https://www.drivebc.ca/",
        ["nz"] = "https://trafficnz.info/",
        ["ow"] = "https://ais.openwaters.io/v1/",
        ["nm"] = "https://nominatim.openstreetmap.org/",
        ["nsw"] = "https://data.livetraffic.com/",
        ["nyc"] = "https://webcams.nyctmc.org/",
        ["la"] = "https://511la.org/",
        ["nv"] = "https://www.nvroads.com/",
        ["ga"] = "https://511ga.org/",
        ["mo"] = "https://traveler.modot.org/",
        ["ts"] = "https://trafficscotland.org/",
    };

    record Fence(string Id, string[] Hosts, string Probe, bool Personal = false);

    static readonly Fence[] Fences =
    {
        new("us", new[] { "cotrip.org", "trafficwise.org" }, "https://publicstreamer1.cotrip.org/"),
        new("nyc", new[] { "nyctmc.org" }, "https://webcams.nyctmc.org/api/cameras"),
        new("ts", new[] { "trafficscotland.org" }, "https://trafficscotland.org/tsis/cameras", true),
    };

    static readonly string[] Personal = { "ts", "nz" };
    static readonly byte[] Salt = Encoding.UTF8.GetBytes("Wallpaper.Proxy");
    static readonly string KeyFile = Path.Combine(Config.DataDir, "proxy.key");

    record Exit(HttpClient Client, string Start, bool Tunnel = false);

    static readonly HttpClient Http = Create(null);
    static Exit? us = Load();
    static bool failing;
    static long doubted = -60000;
    static readonly Dictionary<string, (long Until, int Strikes)> held = new();
    static readonly Dictionary<string, int> Gaps = new() { ["fi"] = 1100 };
    static readonly Dictionary<string, long> slots = new();
    static Task<string[]>? looking;
    static string[] blocked = Array.Empty<string>();

    public static event Action<string>? Changed;
    public static bool Tunnelled => us is { Tunnel: true };
    public static bool PersonalUse { get; set; }

    static HttpClient Create(IWebProxy? via, bool tunnel = false)
    {
        var handler = new SocketsHttpHandler
        {
            AutomaticDecompression = DecompressionMethods.All,
            PooledConnectionLifetime = TimeSpan.FromMinutes(5),
            EnableMultipleHttp2Connections = true,
        };
        if (via != null) handler.Proxy = via;
        var c = new HttpClient(tunnel ? Tunnel.Through(handler) : handler) { Timeout = TimeSpan.FromSeconds(25), DefaultRequestVersion = HttpVersion.Version20, DefaultVersionPolicy = HttpVersionPolicy.RequestVersionOrLower };
        c.DefaultRequestHeaders.UserAgent.ParseAdd(Updates.Agent);
        return c;
    }

    static WebProxy? Parse(string text)
    {
        var t = text.Trim();
        if (!t.Contains("://")) t = "http://" + t;
        if (!Uri.TryCreate(t, UriKind.Absolute, out var u) || u.Host == "" || u.Scheme is not ("http" or "https" or "socks4" or "socks4a" or "socks5")) return null;
        var p = new WebProxy(new UriBuilder(u.Scheme, u.Host, u.Port < 0 ? 1080 : u.Port).Uri);
        if (u.UserInfo != "")
        {
            var at = u.UserInfo.IndexOf(':');
            p.Credentials = new NetworkCredential(Uri.UnescapeDataString(at < 0 ? u.UserInfo : u.UserInfo[..at]), at < 0 ? "" : Uri.UnescapeDataString(u.UserInfo[(at + 1)..]));
        }
        return p;
    }

    static Exit? Open(string text)
    {
        if (text.Contains("[Interface]", StringComparison.OrdinalIgnoreCase)) return Tunnel.Use(text) ? new(Create(null, true), "https://", true) : null;
        var t = text.Trim().TrimEnd('/');
        if (Uri.TryCreate(t, UriKind.Absolute, out var u) && u.Scheme is "http" or "https" && u.AbsolutePath.Length > 1) return new(Http, t + "/");
        var via = Parse(t);
        return via == null ? null : new(Create(via), "https://");
    }

    static Exit? Load()
    {
        try
        {
            if (!File.Exists(KeyFile)) return null;
            return Open(Encoding.UTF8.GetString(ProtectedData.Unprotect(File.ReadAllBytes(KeyFile), Salt, DataProtectionScope.CurrentUser)));
        }
        catch (Exception e) when (e is CryptographicException or IOException or UnauthorizedAccessException)
        {
            return null;
        }
    }

    public static async Task<string> SetUs(string text)
    {
        if (text.Trim() == "")
        {
            us = null;
            Tunnel.Stop();
            try { File.Delete(KeyFile); } catch (IOException) { }
            return "off";
        }
        var exit = Open(text);
        if (exit == null) return "bad";
        try
        {
            File.WriteAllBytes(KeyFile, ProtectedData.Protect(Encoding.UTF8.GetBytes(text.Trim()), Salt, DataProtectionScope.CurrentUser));
        }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException)
        {
            Program.Log(e);
        }
        us = exit;
        return await Check();
    }

    public static async Task<string> Check()
    {
        if (us is not { } exit) return "off";
        var works = await Reaches(exit);
        failing = !works;
        return works ? "on" : "down";
    }

    static async Task<bool> Reaches(Exit exit) => !await Shut(exit.Client, exit.Start + "publicstreamer1.cotrip.org/", 15);

    static async Task<bool> Shut(HttpClient client, string url, int seconds)
    {
        try
        {
            using var wait = new CancellationTokenSource(TimeSpan.FromSeconds(seconds));
            using var r = await client.GetAsync(url, HttpCompletionOption.ResponseHeadersRead, wait.Token);
            return r.StatusCode is HttpStatusCode.Forbidden or HttpStatusCode.ServiceUnavailable or HttpStatusCode.UnavailableForLegalReasons;
        }
        catch (Exception e) when (e is HttpRequestException or TaskCanceledException or IOException)
        {
            return true;
        }
    }

    static Task<string[]> Blocked() => looking ??= Look();

    static async Task<string[]> Look()
    {
        var found = await Task.WhenAll(Fences.Where(f => !f.Personal || PersonalUse).Select(async f => await Shut(Http, f.Probe, 10) && await Shut(Http, f.Probe, 10) ? f.Id : ""));
        return blocked = found.Where(id => id != "").ToArray();
    }

    static Fence? FenceOf(string host) => Fences.FirstOrDefault(f => f.Hosts.Any(h => host == h || host.EndsWith("." + h)));

    static Exit? Through(string host) => us != null && FenceOf(host) is { } f && blocked.Contains(f.Id) ? us : null;

    static async void Heard(bool answered)
    {
        if (answered != failing) return;
        if (!answered)
        {
            if (Environment.TickCount64 - doubted < 60000) return;
            doubted = Environment.TickCount64;
        }
        var state = answered ? "on" : await Check();
        failing = state == "down";
        Changed?.Invoke(state);
    }

    static int Waiting(string route)
    {
        lock (held) return held.TryGetValue(route, out var h) && h.Until > Environment.TickCount64 ? (int)Math.Ceiling((h.Until - Environment.TickCount64) / 1000.0) : 0;
    }

    static int Hold(string route, HttpResponseMessage resp)
    {
        var asked = resp.Headers.RetryAfter is { } r ? r.Delta ?? r.Date - DateTimeOffset.UtcNow : null;
        if (asked == null && Header(resp, "x-ratelimit-remaining") == "0" && int.TryParse(Header(resp, "x-ratelimit-reset"), out var reset)) asked = TimeSpan.FromSeconds(reset);
        lock (held)
        {
            var strikes = held.TryGetValue(route, out var h) ? h.Strikes + 1 : 1;
            var secs = (int)Math.Clamp(Math.Max(asked?.TotalSeconds ?? 0, Math.Min(30 * Math.Pow(2, strikes - 1), 900)), 30, 86400);
            held[route] = (Environment.TickCount64 + secs * 1000L, strikes);
            return secs;
        }
    }

    static string? Header(HttpResponseMessage resp, string name) => resp.Headers.TryGetValues(name, out var v) ? v.FirstOrDefault()?.Trim() : null;

    static Task Turn(string route)
    {
        if (!Gaps.TryGetValue(route, out var gap)) return Task.CompletedTask;
        long wait;
        lock (slots)
        {
            var now = Environment.TickCount64;
            var at = Math.Max(now, slots.GetValueOrDefault(route));
            slots[route] = at + gap;
            wait = at - now;
        }
        return wait > 0 ? Task.Delay((int)wait) : Task.CompletedTask;
    }

    public static async Task<string?> Fetch(string route, string path)
    {
        if (!Routes.TryGetValue(route, out var target) || Waiting(route) > 0) return null;
        await Turn(route);
        using var resp = await Http.GetAsync(target + path);
        if (resp.StatusCode == HttpStatusCode.TooManyRequests)
        {
            Hold(route, resp);
            return null;
        }
        if (!resp.IsSuccessStatusCode) return null;
        lock (held) held.Remove(route);
        return await resp.Content.ReadAsStringAsync();
    }

    static (HttpRequestMessage?, Exit?, string) Build(CoreWebView2WebResourceRequest request)
    {
        var uri = new Uri(request.Uri);
        var at = uri.AbsolutePath.IndexOf('/', 1);
        if (at < 0) return (null, null, "");
        var route = uri.AbsolutePath[1..at];
        var rest = uri.AbsolutePath[(at + 1)..];
        if (route == "us")
        {
            var host = rest.Split('/')[0].Split(':')[0].ToLowerInvariant();
            if (request.Method != "GET" || FenceOf(host) == null) return (null, null, route);
            var exit = Through(host);
            return (new HttpRequestMessage(HttpMethod.Get, (exit?.Start ?? "https://") + rest + uri.Query), exit, route);
        }
        if (route == "esri")
        {
            var token = Vault.Get("arcgis");
            if (token == "" || request.Method != "GET" || !System.Text.RegularExpressions.Regex.IsMatch(rest, @"^\d{1,2}/\d{1,7}/\d{1,7}$")) return (null, null, route);
            return (new HttpRequestMessage(HttpMethod.Get, Imagery + rest + "?token=" + Uri.EscapeDataString(token)), null, route);
        }
        if (!Routes.TryGetValue(route, out var target) || Personal.Contains(route) && !PersonalUse) return (null, null, route);
        var query = uri.Query.TrimStart('?').Split('&', StringSplitOptions.RemoveEmptyEntries).Where(q => !q.StartsWith("k=")).ToList();
        var through = Through(new Uri(target).Host);
        var address = target + rest + (query.Count > 0 ? "?" + string.Join("&", query) : "");
        var req = new HttpRequestMessage(new HttpMethod(request.Method), through == null ? address : through.Start + address["https://".Length..]);
        if (route == "wy") req.Headers.TryAddWithoutValidation("x-windy-api-key", Vault.Get("windy"));
        return (req, through, route);
    }

    public static async void Answer(CoreWebView2Environment env, CoreWebView2WebResourceRequestedEventArgs e)
    {
        var deferral = e.GetDeferral();
        var abroad = false;
        try
        {
            if (new Uri(e.Request.Uri).AbsolutePath.TrimEnd('/') == "/fences")
            {
                var shut = await Blocked();
                var state = JsonSerializer.SerializeToUtf8Bytes(new { on = us != null, blocked = shut });
                e.Response = env.CreateWebResourceResponse(new MemoryStream(state), 200, "OK", "Content-Type: application/json\r\n" + Cors);
                return;
            }
            var (req, exit, route) = Build(e.Request);
            using var _ = req;
            abroad = exit != null;
            var client = exit?.Client ?? Http;
            if (req == null)
            {
                e.Response = env.CreateWebResourceResponse(null, 404, "Not Found", Cors);
                return;
            }
            var left = Waiting(route);
            if (left == 0)
            {
                await Turn(route);
                left = Waiting(route);
            }
            if (left > 0)
            {
                e.Response = env.CreateWebResourceResponse(null, 429, "Too Many Requests", $"Retry-After: {left}\r\n{Cors}");
                return;
            }
            if (e.Request.Method == "POST" && e.Request.Content != null)
            {
                var body = new MemoryStream();
                await e.Request.Content.CopyToAsync(body);
                req.Content = new ByteArrayContent(body.ToArray());
                req.Content.Headers.ContentType = new MediaTypeHeaderValue("application/json");
            }
            using var resp = await client.SendAsync(req);
            if (abroad) Heard(true);
            var later = "";
            if (resp.StatusCode == HttpStatusCode.TooManyRequests || resp.StatusCode == HttpStatusCode.ServiceUnavailable && resp.Headers.RetryAfter != null) later = $"Retry-After: {Hold(route, resp)}\r\n";
            else if (resp.IsSuccessStatusCode) lock (held) held.Remove(route);
            var bytes = await resp.Content.ReadAsByteArrayAsync();
            var type = resp.Content.Headers.ContentType?.ToString() ?? "application/json";
            e.Response = env.CreateWebResourceResponse(new MemoryStream(bytes), (int)resp.StatusCode, resp.StatusCode.ToString(), $"Content-Type: {type}\r\n{later}{Cors}");
        }
        catch
        {
            if (abroad) Heard(false);
            try { e.Response = env.CreateWebResourceResponse(null, 502, "Bad Gateway", Cors); } catch { }
        }
        finally
        {
            deferral.Complete();
        }
    }
}
