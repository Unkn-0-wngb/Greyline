using System.Net;
using System.Text;
using System.Text.Json;

namespace Wallpaper;

class NoteServer
{
    const string Cdn = "https://cdn.discordapp.com/";
    const int Faces = 30;
    static readonly string[] Kinds = { "call", "callend", "missed", "clear", "voice", "voiceend", "edit", "drop", "unread", "sent", "failed" };
    static readonly string[] Types = { "photo", "gif", "sticker", "video", "round" };
    static readonly object gate = new();
    static readonly Queue<(string Json, long At)> early = new();
    static TaskCompletionSource<string>? waiter;
    static long seen = -100000;
    HttpListener? listener;

    public static bool Linked => Environment.TickCount64 - Interlocked.Read(ref seen) < 40000;

    public event Action<string>? Received;

    public static void Push(string action, string id, string mid = "", string text = "")
    {
        var json = JsonSerializer.Serialize(new { action, id, mid, text });
        lock (gate)
        {
            if (waiter == null) early.Enqueue((json, Environment.TickCount64));
            else waiter.SetResult(json);
            waiter = null;
        }
    }

    static async Task<string?> Next()
    {
        var mine = new TaskCompletionSource<string>(TaskCreationOptions.RunContinuationsAsynchronously);
        lock (gate)
        {
            while (early.TryDequeue(out var a))
                if (Environment.TickCount64 - a.At < 10000) return a.Json;
            waiter = mine;
        }
        await Task.WhenAny(mine.Task, Task.Delay(25000));
        lock (gate)
        {
            if (waiter == mine) waiter = null;
            return mine.Task.IsCompleted ? mine.Task.Result : null;
        }
    }

    public void Start()
    {
        try
        {
            listener = new HttpListener();
            listener.Prefixes.Add("http://127.0.0.1:47321/");
            listener.Start();
            Task.Run(Loop);
        }
        catch (HttpListenerException e)
        {
            Program.Log(e);
            listener = null;
        }
    }

    public void Stop()
    {
        try { listener?.Close(); } catch { }
        listener = null;
    }

    async Task Loop()
    {
        while (listener is { IsListening: true } open)
        {
            HttpListenerContext ctx;
            try { ctx = await open.GetContextAsync(); }
            catch { return; }
            _ = Task.Run(() => Handle(ctx));
        }
    }

    async Task Handle(HttpListenerContext ctx)
    {
        var req = ctx.Request;
        try
        {
            if (req.Headers["Origin"] != null || req.Headers["Sec-Fetch-Site"] != null || !FromDiscord(req.RemoteEndPoint)) ctx.Response.StatusCode = 403;
            else if (req.HttpMethod == "POST" && req.Url?.AbsolutePath == "/notify")
            {
                Interlocked.Exchange(ref seen, Environment.TickCount64);
                using var reader = new StreamReader(req.InputStream, Encoding.UTF8);
                using var doc = JsonDocument.Parse(await reader.ReadToEndAsync());
                Received?.Invoke(Note(doc.RootElement));
                ctx.Response.StatusCode = 204;
            }
            else if (req.HttpMethod == "GET" && req.Url?.AbsolutePath == "/actions")
            {
                Interlocked.Exchange(ref seen, Environment.TickCount64);
                if (await Next() is { } action)
                {
                    ctx.Response.ContentType = "application/json";
                    await ctx.Response.OutputStream.WriteAsync(Encoding.UTF8.GetBytes(action));
                }
                else ctx.Response.StatusCode = 204;
            }
            else ctx.Response.StatusCode = 404;
        }
        catch
        {
            try { ctx.Response.StatusCode = 400; } catch { }
        }
        try { ctx.Response.Close(); } catch { }
    }

    static readonly string[] Clients = { "discord.exe", "discordptb.exe", "discordcanary.exe", "discorddevelopment.exe", "vesktop.exe" };
    static readonly string[] Homes =
    {
        Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
        Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles),
    };
    static readonly HashSet<string> turned = new();

    static bool FromDiscord(IPEndPoint? from)
    {
        if (from == null || !IPAddress.IsLoopback(from.Address)) return false;
        var pid = Native.TcpOwner(from, 47321);
        var path = pid == 0 ? "" : Native.ImageOf(pid);
        if (path != "" && Clients.Contains(Path.GetFileName(path).ToLowerInvariant()) && Homes.Any(h => path.StartsWith(h + Path.DirectorySeparatorChar, StringComparison.OrdinalIgnoreCase))) return true;
        lock (turned)
            if (turned.Add(path)) Program.Log("Turned away a program that is not Discord: " + (path == "" ? "unknown" : Path.GetFileName(path)));
        return false;
    }

    static string Note(JsonElement m)
    {
        var kind = Text(m, "kind", 10);
        var users = m.TryGetProperty("users", out var list) && list.ValueKind == JsonValueKind.Array ? list.EnumerateArray().ToList() : new();
        var ids = m.TryGetProperty("ids", out var all) && all.ValueKind == JsonValueKind.Array ? all.EnumerateArray().Where(i => i.ValueKind == JsonValueKind.String).Select(i => i.GetString()!).Where(i => i.Length <= 40).Take(100).ToList() : new();
        var now = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
        var at = m.TryGetProperty("at", out var sent) && sent.ValueKind == JsonValueKind.Number && sent.TryGetInt64(out var t) && t > now - 30 * 86400000L ? Math.Min(t, now) : now;
        return JsonSerializer.Serialize(new
        {
            t = "notify",
            app = "discord",
            at,
            kind = Kinds.Contains(kind) ? kind : "",
            id = Text(m, "id", 40),
            channel = Text(m, "channel", 40),
            mid = Text(m, "mid", 40),
            title = Text(m, "title", 80),
            sub = Text(m, "sub", 120),
            body = Text(m, "body", 1000),
            alt = Text(m, "alt", 80),
            media = Media(m),
            mtype = Types.Contains(Text(m, "mtype", 10)) ? Text(m, "mtype", 10) : "",
            mw = Size(m, "mw"),
            mh = Size(m, "mh"),
            link = Text(m, "link", 200, "discord://"),
            avatar = Text(m, "avatar", 200, Cdn),
            dm = Flag(m, "dm"),
            bot = Flag(m, "bot"),
            ids,
            mm = Flag(m, "mm"),
            md = Flag(m, "md"),
            users = users.Take(Faces).Select(u => new { n = Text(u, "n", 40), a = Text(u, "a", 200, Cdn), s = Flag(u, "s"), m = Flag(u, "m"), d = Flag(u, "d"), v = Flag(u, "v") }),
            more = Math.Max(0, users.Count - Faces),
        });
    }

    static string Media(JsonElement m)
    {
        var url = Text(m, "media", 1000);
        return Uri.TryCreate(url, UriKind.Absolute, out var u) && u.Scheme == "https" && (u.Host == "cdn.discordapp.com" || u.Host.EndsWith(".discordapp.net")) ? url : "";
    }

    static int Size(JsonElement m, string name) => m.TryGetProperty(name, out var v) && v.ValueKind == JsonValueKind.Number && v.TryGetInt32(out var n) ? Math.Clamp(n, 0, 10000) : 0;

    static bool Flag(JsonElement m, string name) => m.TryGetProperty(name, out var v) && v.ValueKind == JsonValueKind.True;

    static string Text(JsonElement m, string name, int max, string start = "")
    {
        if (!m.TryGetProperty(name, out var v) || v.ValueKind != JsonValueKind.String) return "";
        var s = v.GetString()!;
        return s.StartsWith(start) ? Cut(s, max) : "";
    }

    public static string Cut(string s, int max) => s.Length <= max ? s : s[..(char.IsHighSurrogate(s[max - 1]) ? max - 1 : max)];
}
