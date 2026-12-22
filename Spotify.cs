using System.Net;
using System.Net.Http.Headers;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Web;

namespace Wallpaper;

class Spotify
{
    public const int Port = 47322;
    public static readonly string Redirect = $"http://127.0.0.1:{Port}/callback";
    const string Scopes = "user-read-private playlist-read-private playlist-read-collaborative user-library-read user-read-playback-state user-modify-playback-state";
    static readonly HttpClient Http = new() { Timeout = TimeSpan.FromSeconds(15) };
    readonly SemaphoreSlim gate = new(1, 1);
    HttpListener? listener;
    string access = "";
    DateTime expires;
    string user = "";

    public string Name { get; private set; } = "";
    public bool Premium { get; private set; }
    public bool Waiting => listener != null;
    public bool Saved => Vault.Has("spotify");

    public event Action? Changed;
    public event Action<object>? Told;

    static Spotify() => Http.DefaultRequestHeaders.UserAgent.ParseAdd(Updates.Agent);

    static string Base64Url(byte[] data) => Convert.ToBase64String(data).TrimEnd('=').Replace('+', '-').Replace('/', '_');

    public async Task Start()
    {
        if (Saved && await Fresh()) Changed?.Invoke();
    }

    public async Task SignIn()
    {
        var id = Vault.Get("spotifyid");
        if (id == "" || listener != null) return;
        var verifier = Base64Url(RandomNumberGenerator.GetBytes(48));
        var challenge = Base64Url(SHA256.HashData(Encoding.ASCII.GetBytes(verifier)));
        var state = Base64Url(RandomNumberGenerator.GetBytes(18));
        listener = new HttpListener();
        listener.Prefixes.Add($"http://127.0.0.1:{Port}/");
        try
        {
            listener.Start();
        }
        catch (HttpListenerException e)
        {
            Program.Log("Spotify sign-in: " + e.Message);
            listener = null;
            Told?.Invoke(new { kind = "error", text = $"Another program is using port {Port}, so Spotify can't send you back here." });
            return;
        }
        Changed?.Invoke();
        var query = HttpUtility.ParseQueryString("");
        query["response_type"] = "code";
        query["client_id"] = id;
        query["scope"] = Scopes;
        query["redirect_uri"] = Redirect;
        query["code_challenge_method"] = "S256";
        query["code_challenge"] = challenge;
        query["state"] = state;
        Apps.Run("https://accounts.spotify.com/authorize?" + query);
        try
        {
            using var stop = new CancellationTokenSource(TimeSpan.FromMinutes(5));
            while (true)
            {
                var ctx = await listener.GetContextAsync().WaitAsync(stop.Token);
                if (ctx.Request.Url?.AbsolutePath != "/callback")
                {
                    ctx.Response.StatusCode = 404;
                    ctx.Response.Close();
                    continue;
                }
                var back = ctx.Request.QueryString;
                var ok = back["state"] == state && back["code"] is { Length: > 0 } code && await Exchange(id, code, verifier);
                var refused = back["error"] == "access_denied";
                await Page(ctx, ok ? "You're signed in to Spotify" : refused ? "Spotify wasn't connected" : "Spotify sign-in didn't finish",
                    ok ? "You can close this tab and go back to your wallpaper." : refused ? "You chose not to connect, so nothing was saved." : "Check the Client ID and the redirect address in your Spotify app, then try again from Settings > Music.", ok);
                break;
            }
        }
        catch (Exception e) when (e is OperationCanceledException or HttpListenerException or ObjectDisposedException)
        {
        }
        finally
        {
            listener?.Close();
            listener = null;
        }
        Changed?.Invoke();
    }

    static async Task Page(HttpListenerContext ctx, string title, string text, bool ok)
    {
        var html = $"<!doctype html><html lang=\"en\"><meta charset=\"utf-8\"><title>{WebUtility.HtmlEncode(title)}</title><style>body{{margin:0;display:grid;place-items:center;min-height:100vh;background:#090d14;color:#edf2f7;font:15px/1.45 'Segoe UI Variable Text','Segoe UI',sans-serif}}main{{max-width:30rem;padding:2rem}}h1{{margin:0 0 .4rem;font:500 1.6rem Bahnschrift,'Segoe UI',sans-serif}}p{{margin:0;color:#a9b8ca}}i{{display:block;width:2.4rem;height:.3rem;margin-bottom:1.2rem;border-radius:2px;background:{(ok ? "#1ed760" : "#ffc46b")}}}</style><main><i></i><h1>{WebUtility.HtmlEncode(title)}</h1><p>{WebUtility.HtmlEncode(text)}</p></main></html>";
        var bytes = Encoding.UTF8.GetBytes(html);
        ctx.Response.ContentType = "text/html; charset=utf-8";
        ctx.Response.Headers["Cache-Control"] = "no-store";
        ctx.Response.Headers["Referrer-Policy"] = "no-referrer";
        ctx.Response.ContentLength64 = bytes.Length;
        await ctx.Response.OutputStream.WriteAsync(bytes);
        ctx.Response.Close();
    }

    public void SignOut()
    {
        Vault.Set("spotify", "");
        access = "";
        Name = "";
        Premium = false;
        user = "";
        Changed?.Invoke();
    }

    Task<bool> Exchange(string id, string code, string verifier) => Token(new Dictionary<string, string>
    {
        ["grant_type"] = "authorization_code",
        ["code"] = code,
        ["redirect_uri"] = Redirect,
        ["client_id"] = id,
        ["code_verifier"] = verifier,
    });

    async Task<bool> Token(Dictionary<string, string> form)
    {
        try
        {
            using var res = await Http.PostAsync("https://accounts.spotify.com/api/token", new FormUrlEncodedContent(form));
            var text = await res.Content.ReadAsStringAsync();
            if (!res.IsSuccessStatusCode)
            {
                Program.Log("Spotify token refused: " + (int)res.StatusCode);
                if (res.StatusCode == HttpStatusCode.BadRequest && text.Contains("invalid_grant") && form["grant_type"] == "refresh_token") SignOut();
                return false;
            }
            using var doc = JsonDocument.Parse(text);
            var r = doc.RootElement;
            access = r.GetProperty("access_token").GetString() ?? "";
            expires = DateTime.UtcNow.AddSeconds(r.GetProperty("expires_in").GetInt32() - 60);
            if (r.TryGetProperty("refresh_token", out var keep) && keep.GetString() is { Length: > 0 } refresh) Vault.Set("spotify", refresh);
            await Me();
            return access != "";
        }
        catch (Exception e) when (e is HttpRequestException or TaskCanceledException or JsonException or KeyNotFoundException or InvalidOperationException)
        {
            return false;
        }
    }

    async Task<bool> Fresh()
    {
        if (access != "" && DateTime.UtcNow < expires) return true;
        var refresh = Vault.Get("spotify");
        var id = Vault.Get("spotifyid");
        if (refresh == "" || id == "") return false;
        return await Token(new Dictionary<string, string> { ["grant_type"] = "refresh_token", ["refresh_token"] = refresh, ["client_id"] = id });
    }

    async Task<(int Status, JsonElement Body, string Reason)> Call(HttpMethod method, string path, object? body = null)
    {
        if (!await Fresh()) return (401, default, "");
        using var req = new HttpRequestMessage(method, "https://api.spotify.com/v1/" + path);
        req.Headers.Authorization = new AuthenticationHeaderValue("Bearer", access);
        if (body != null) req.Content = new StringContent(JsonSerializer.Serialize(body), Encoding.UTF8, "application/json");
        else if (method == HttpMethod.Put) req.Content = new StringContent("", Encoding.UTF8, "application/json");
        using var res = await Http.SendAsync(req);
        if (res.StatusCode == HttpStatusCode.Unauthorized) access = "";
        var text = await res.Content.ReadAsStringAsync();
        JsonElement json = default;
        var reason = "";
        if (text.Length > 0 && text.TrimStart().StartsWith('{'))
        {
            using var doc = JsonDocument.Parse(text);
            json = doc.RootElement.Clone();
            if (json.TryGetProperty("error", out var err) && err.ValueKind == JsonValueKind.Object && err.TryGetProperty("reason", out var why)) reason = why.GetString() ?? "";
        }
        return ((int)res.StatusCode, json, reason);
    }

    async Task Me()
    {
        if (access == "") return;
        using var req = new HttpRequestMessage(HttpMethod.Get, "https://api.spotify.com/v1/me");
        req.Headers.Authorization = new AuthenticationHeaderValue("Bearer", access);
        using var res = await Http.SendAsync(req);
        if (!res.IsSuccessStatusCode) return;
        using var doc = JsonDocument.Parse(await res.Content.ReadAsStringAsync());
        var me = doc.RootElement;
        user = Text(me, "id");
        Name = Text(me, "display_name") is { Length: > 0 } n ? n : user;
        Premium = Text(me, "product") is "" or "premium";
    }

    static string Text(JsonElement e, string name) => e.ValueKind == JsonValueKind.Object && e.TryGetProperty(name, out var v) && v.ValueKind == JsonValueKind.String ? v.GetString() ?? "" : "";

    static string Picture(JsonElement e)
    {
        if (e.ValueKind != JsonValueKind.Object || !e.TryGetProperty("images", out var images) || images.ValueKind != JsonValueKind.Array) return "";
        var all = images.EnumerateArray().Where(i => i.ValueKind == JsonValueKind.Object).ToList();
        var pick = all.Where(i => i.TryGetProperty("width", out var w) && w.ValueKind == JsonValueKind.Number && w.GetInt32() >= 60).OrderBy(i => i.GetProperty("width").GetInt32()).FirstOrDefault();
        var url = Text(pick.ValueKind == JsonValueKind.Object ? pick : all.LastOrDefault(), "url");
        return Uri.TryCreate(url, UriKind.Absolute, out var u) && u.Scheme == "https" && (u.Host.EndsWith(".scdn.co") || u.Host.EndsWith(".spotifycdn.com")) ? url : "";
    }

    static int Count(JsonElement list)
    {
        foreach (var name in new[] { "tracks", "items" })
            if (list.TryGetProperty(name, out var t) && t.ValueKind == JsonValueKind.Object && t.TryGetProperty("total", out var n) && n.TryGetInt32(out var total)) return total;
        return -1;
    }

    public async Task Do(string what, string text)
    {
        if (!await gate.WaitAsync(0)) return;
        try
        {
            if (what == "search") await Search(text);
            else if (what == "lists") await Lists();
            else if (what == "play") await Play(text);
        }
        catch (Exception e) when (e is HttpRequestException or TaskCanceledException or JsonException or InvalidOperationException or KeyNotFoundException)
        {
            Told?.Invoke(new { kind = "error", text = "Spotify didn't answer. Try again in a moment." });
        }
        finally
        {
            gate.Release();
        }
    }

    async Task Search(string q)
    {
        q = q.Trim();
        if (q.Length is 0 or > 100) return;
        var (status, body, _) = await Call(HttpMethod.Get, "search?type=track,playlist&limit=8&q=" + Uri.EscapeDataString(q));
        if (status != 200)
        {
            Told?.Invoke(new { kind = "error", q, text = status == 429 ? "Spotify asked to slow down. Try again in a minute." : "Spotify search didn't work just now." });
            return;
        }
        var tracks = new List<object>();
        if (body.TryGetProperty("tracks", out var t) && t.TryGetProperty("items", out var ti))
            foreach (var x in ti.EnumerateArray().Where(x => x.ValueKind == JsonValueKind.Object))
                tracks.Add(new { uri = Text(x, "uri"), name = Text(x, "name"), by = x.TryGetProperty("artists", out var a) ? string.Join(", ", a.EnumerateArray().Select(y => Text(y, "name")).Take(3)) : "", image = x.TryGetProperty("album", out var al) ? Picture(al) : "" });
        var lists = new List<object>();
        if (body.TryGetProperty("playlists", out var p) && p.TryGetProperty("items", out var pi))
            foreach (var x in pi.EnumerateArray().Where(x => x.ValueKind == JsonValueKind.Object).Take(5))
                lists.Add(new { uri = Text(x, "uri"), name = Text(x, "name"), by = x.TryGetProperty("owner", out var o) ? Text(o, "display_name") : "", image = Picture(x), count = Count(x) });
        Told?.Invoke(new { kind = "found", q, tracks, lists });
    }

    async Task Lists()
    {
        var (status, body, _) = await Call(HttpMethod.Get, "me/playlists?limit=50");
        if (status != 200)
        {
            Told?.Invoke(new { kind = "error", text = "Your playlists didn't load." });
            return;
        }
        var (likedStatus, liked, _) = await Call(HttpMethod.Get, "me/tracks?limit=1");
        var lists = new List<object>();
        if (likedStatus == 200 && user != "") lists.Add(new { uri = $"spotify:user:{user}:collection", name = "Liked Songs", by = "", image = "", count = liked.TryGetProperty("total", out var n) ? n.GetInt32() : -1, liked = true });
        if (body.TryGetProperty("items", out var items))
            foreach (var x in items.EnumerateArray().Where(x => x.ValueKind == JsonValueKind.Object))
                lists.Add(new { uri = Text(x, "uri"), name = Text(x, "name"), by = x.TryGetProperty("owner", out var o) ? Text(o, "display_name") : "", image = Picture(x), count = Count(x), liked = false });
        Told?.Invoke(new { kind = "lists", lists });
    }

    async Task Play(string uri)
    {
        if (!System.Text.RegularExpressions.Regex.IsMatch(uri, @"^spotify:(track|playlist|album|artist):[A-Za-z0-9]{10,40}$|^spotify:user:[^:\s]{1,64}:collection$")) return;
        var single = uri.StartsWith("spotify:track:");
        object body = single ? new { uris = new[] { uri } } : new { context_uri = uri };
        if (!Premium)
        {
            Apps.Run(uri.EndsWith(":collection") ? "spotify:collection:tracks" : uri);
            Told?.Invoke(new { kind = "opened", text = "Opened in Spotify. Playing straight from here needs Premium." });
            return;
        }
        var (status, _, reason) = await Call(HttpMethod.Put, "me/player/play", body);
        if (status is 404 || reason == "NO_ACTIVE_DEVICE")
        {
            var device = await Device();
            if (device == "")
            {
                Apps.Run("spotify:");
                for (var i = 0; i < 8 && device == ""; i++)
                {
                    await Task.Delay(1500);
                    device = await Device();
                }
            }
            if (device == "")
            {
                Told?.Invoke(new { kind = "error", text = "Spotify isn't open on any device yet. Open it, then try again." });
                return;
            }
            (status, _, reason) = await Call(HttpMethod.Put, "me/player/play?device_id=" + Uri.EscapeDataString(device), body);
        }
        if (status is 200 or 202 or 204)
        {
            Told?.Invoke(new { kind = "played", uri });
            return;
        }
        if (status == 403 || reason == "PREMIUM_REQUIRED")
        {
            Premium = false;
            Apps.Run(uri.EndsWith(":collection") ? "spotify:collection:tracks" : uri);
            Told?.Invoke(new { kind = "opened", text = "Opened in Spotify. Playing straight from here needs Premium." });
            return;
        }
        Told?.Invoke(new { kind = "error", text = "Spotify didn't start that. Try again in a moment." });
    }

    async Task<string> Device()
    {
        var (status, body, _) = await Call(HttpMethod.Get, "me/player/devices");
        if (status != 200 || !body.TryGetProperty("devices", out var list)) return "";
        var all = list.EnumerateArray().Where(d => d.ValueKind == JsonValueKind.Object && !(d.TryGetProperty("is_restricted", out var r) && r.ValueKind == JsonValueKind.True)).ToList();
        var pick = all.FirstOrDefault(d => d.TryGetProperty("is_active", out var a) && a.ValueKind == JsonValueKind.True);
        if (pick.ValueKind != JsonValueKind.Object) pick = all.FirstOrDefault(d => Text(d, "type") == "Computer" && Text(d, "name").Equals(Environment.MachineName, StringComparison.OrdinalIgnoreCase));
        if (pick.ValueKind != JsonValueKind.Object) pick = all.FirstOrDefault(d => Text(d, "type") == "Computer");
        if (pick.ValueKind != JsonValueKind.Object) pick = all.FirstOrDefault();
        return pick.ValueKind == JsonValueKind.Object ? Text(pick, "id") : "";
    }
}
