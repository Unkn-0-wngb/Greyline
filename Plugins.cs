using System.Security.Cryptography;
using System.Text.Json;
using System.Text.RegularExpressions;
using Microsoft.Web.WebView2.Core;

namespace Wallpaper;

record Plugin(string Id, string Name, string Version, string Author, string About, string Entry, int Width, int Height, string[] Sites, bool Messages, Dictionary<string, string> Theme, string Hash, string Problem);

static class Plugins
{
    public const string Host = "https://plugins.local/";
    public static string Dir => Path.Combine(Config.DataDir, "plugins");
    static string Running => Path.Combine(Config.DataDir, "running");
    static readonly Regex Id = new("^[a-z0-9][a-z0-9-]{1,39}$");
    static readonly Regex Site = new(@"^https://[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+(:\d{2,5})?$");
    static readonly Regex Token = new("^--(panel|line|lift|lift2|text|soft|lamp|good|bad)$");
    static readonly Regex Colour = new(@"^(#[0-9a-fA-F]{3,8}|rgba?\(\s*\d{1,3}\s*,\s*\d{1,3}\s*,\s*\d{1,3}\s*(,\s*(0|1|0?\.\d+)\s*)?\))$");
    static readonly Regex Page = new(@"^[\w-]+(/[\w-]+)*\.html$");
    static readonly Dictionary<string, string> Types = new()
    {
        [".html"] = "text/html",
        [".js"] = "text/javascript",
        [".css"] = "text/css",
        [".json"] = "application/json",
        [".png"] = "image/png",
        [".jpg"] = "image/jpeg",
        [".jpeg"] = "image/jpeg",
        [".gif"] = "image/gif",
        [".webp"] = "image/webp",
        [".svg"] = "image/svg+xml",
        [".woff2"] = "font/woff2",
    };

    public static List<Plugin> All { get; private set; } = new();
    public static Func<Plugin, bool> Allowed { get; set; } = _ => false;

    public static void Scan()
    {
        var list = new List<Plugin>();
        try
        {
            Directory.CreateDirectory(Dir);
            foreach (var dir in Directory.GetDirectories(Dir).OrderBy(d => d).Take(40))
            {
                var id = Path.GetFileName(dir);
                if (!Id.IsMatch(id) || !File.Exists(Path.Combine(dir, "plugin.json"))) continue;
                list.Add(Read(id, Path.Combine(dir, "plugin.json")));
            }
        }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException)
        {
            Program.Log(e);
        }
        All = list;
    }

    static Plugin Broken(string id, string problem) => new(id, id, "", "", "", "", 0, 0, Array.Empty<string>(), false, new(), "", problem);

    static Plugin Read(string id, string file)
    {
        try
        {
            var bytes = File.ReadAllBytes(file);
            if (bytes.Length > 32768) return Broken(id, "Its plugin.json is too big.");
            using var doc = JsonDocument.Parse(bytes);
            var m = doc.RootElement;
            string Text(string name, int most)
            {
                var s = m.TryGetProperty(name, out var v) && v.ValueKind == JsonValueKind.String ? (v.GetString() ?? "").Trim() : "";
                return s.Length > most ? s[..most] : s;
            }
            int Number(string name, int low, int high, int fallback) => m.TryGetProperty(name, out var v) && v.TryGetInt32(out var n) ? Math.Clamp(n, low, high) : fallback;
            var entry = Text("entry", 120);
            if (entry != "" && !Page.IsMatch(entry)) return Broken(id, "Its entry must be an .html file inside the plugin folder.");
            if (entry != "" && !File.Exists(Path.Combine(Path.GetDirectoryName(file)!, entry))) return Broken(id, $"It points to {entry}, which is missing.");
            var sites = new List<string>();
            if (m.TryGetProperty("sites", out var list) && list.ValueKind == JsonValueKind.Array)
            {
                foreach (var s in list.EnumerateArray())
                {
                    var site = (s.GetString() ?? "").Trim().TrimEnd('/').ToLowerInvariant();
                    if (!Site.IsMatch(site)) return Broken(id, $"\"{Cut(site)}\" is not a site it can ask for. Sites look like https://api.example.com.");
                    if (!sites.Contains(site)) sites.Add(site);
                }
            }
            if (sites.Count > 8) return Broken(id, "It asks for more than eight sites.");
            var theme = new Dictionary<string, string>();
            if (m.TryGetProperty("theme", out var colours) && colours.ValueKind == JsonValueKind.Object)
            {
                foreach (var c in colours.EnumerateObject())
                {
                    var value = c.Value.ValueKind == JsonValueKind.String ? (c.Value.GetString() ?? "").Trim() : "";
                    if (!Token.IsMatch(c.Name) || !Colour.IsMatch(value)) return Broken(id, $"Its theme sets {Cut(c.Name)}, which is not a colour it can change.");
                    theme[c.Name] = value;
                }
            }
            if (entry == "" && theme.Count == 0) return Broken(id, "It has no entry page and no theme, so it does nothing.");
            var name = Text("name", 40);
            var hash = Convert.ToHexString(SHA256.HashData(bytes))[..16];
            return new Plugin(id, name == "" ? id : name, Text("version", 20), Text("author", 40), Text("description", 200), entry,
                Number("width", 160, 640, 300), Number("height", 60, 640, 160), sites.ToArray(),
                m.TryGetProperty("messages", out var reads) && reads.ValueKind == JsonValueKind.True, theme, hash, "");
        }
        catch (JsonException)
        {
            return Broken(id, "Its plugin.json is not valid JSON.");
        }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException)
        {
            return Broken(id, "Its plugin.json could not be read.");
        }
    }

    static string Cut(string s) => s.Length > 40 ? s[..40] : s;

    public static void Answer(CoreWebView2Environment env, CoreWebView2WebResourceRequestedEventArgs e)
    {
        var path = new Uri(e.Request.Uri).AbsolutePath.TrimStart('/');
        var parts = Uri.UnescapeDataString(path).Split('/', 2);
        var sdk = Path.Combine(Path.GetDirectoryName(Library.Globe.Path)!, "plugin.js");
        if (path == "sdk.js" && File.Exists(sdk))
        {
            e.Response = env.CreateWebResourceResponse(new MemoryStream(File.ReadAllBytes(sdk)), 200, "OK", "Content-Type: text/javascript\r\nCache-Control: no-store");
            return;
        }
        var p = All.Find(x => x.Id == parts[0]);
        if (p == null || p.Problem != "" || parts.Length < 2 || !Allowed(p))
        {
            e.Response = env.CreateWebResourceResponse(null, 404, "Not found", "");
            return;
        }
        var root = Path.GetFullPath(Path.Combine(Dir, p.Id)) + Path.DirectorySeparatorChar;
        var file = Path.GetFullPath(Path.Combine(root, parts[1]));
        if (!file.StartsWith(root, StringComparison.OrdinalIgnoreCase) || !File.Exists(file) || !Types.TryGetValue(Path.GetExtension(file).ToLowerInvariant(), out var type))
        {
            e.Response = env.CreateWebResourceResponse(null, 404, "Not found", "");
            return;
        }
        var own = Host + p.Id + "/";
        var sites = p.Sites.Length == 0 ? "'none'" : string.Join(' ', p.Sites);
        var outside = p.Sites.Length == 0 ? "" : " " + string.Join(' ', p.Sites);
        var rules = $"default-src 'none'; script-src {own} {Host}sdk.js 'unsafe-inline'; style-src {own} 'unsafe-inline'; img-src {own} data: blob:{outside}; media-src {own}{outside}; font-src {own}; connect-src {sites}; base-uri 'none'; form-action 'none'; frame-src 'none'";
        e.Response = env.CreateWebResourceResponse(new MemoryStream(File.ReadAllBytes(file)), 200, "OK", $"Content-Type: {type}\r\nContent-Security-Policy: {rules}\r\nX-Content-Type-Options: nosniff\r\nCache-Control: no-store");
    }

    public static string AddSample()
    {
        var from = Path.Combine(Path.GetDirectoryName(Library.Globe.Path)!, "samples", "moon");
        var to = Path.Combine(Dir, "moon");
        if (!Directory.Exists(from)) return "";
        Directory.CreateDirectory(to);
        foreach (var file in Directory.GetFiles(from)) File.Copy(file, Path.Combine(to, Path.GetFileName(file)), true);
        return "moon";
    }

    public static int Started()
    {
        try
        {
            var unclean = File.Exists(Running);
            File.WriteAllText(Running, Environment.ProcessId.ToString());
            return unclean ? 1 : 0;
        }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException)
        {
            return 0;
        }
    }

    public static void Stopped()
    {
        try { File.Delete(Running); } catch (Exception e) when (e is IOException or UnauthorizedAccessException) { }
    }
}
