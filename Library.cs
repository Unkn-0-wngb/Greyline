using System.Text.Json;

namespace Wallpaper;

enum Kind { Video, Image, Web }

record Item(string Title, string Path, Kind Kind, string Preview = "");

static class Library
{
    static readonly string[] VideoExt = { ".mp4", ".webm", ".mkv", ".mov", ".m4v" };
    static readonly string[] ImageExt = { ".jpg", ".jpeg", ".png", ".bmp", ".gif", ".webp" };
    static readonly string[] WebExt = { ".html", ".htm" };
    static readonly EnumerationOptions Deep = new() { RecurseSubdirectories = true, IgnoreInaccessible = true };

    public static readonly Item Globe = new("Live globe", Path.Combine(Bundle.Dir, "globe", "index.html"), Kind.Web, Path.Combine(Bundle.Dir, "globe", "preview.jpg"));

    static Kind? KindOf(string path)
    {
        var ext = Path.GetExtension(path).ToLowerInvariant();
        return VideoExt.Contains(ext) ? Kind.Video : ImageExt.Contains(ext) ? Kind.Image : WebExt.Contains(ext) ? Kind.Web : null;
    }

    static Item? FromFile(string path) => KindOf(path) is { } kind ? new Item(Path.GetFileNameWithoutExtension(path), path, kind, kind == Kind.Image ? path : "") : null;

    static Item? FromProject(string path)
    {
        try
        {
            var dir = Path.GetDirectoryName(path)!;
            using var doc = JsonDocument.Parse(File.ReadAllText(path));
            string Text(string name) => doc.RootElement.TryGetProperty(name, out var v) && v.ValueKind == JsonValueKind.String ? v.GetString()! : "";
            Kind? kind = Text("type").ToLowerInvariant() switch { "video" => Kind.Video, "web" => Kind.Web, _ => null };
            var file = Path.Combine(dir, Text("file"));
            if (kind == null || !File.Exists(file)) return null;
            var preview = Path.Combine(dir, Text("preview"));
            return new Item(Text("title") is { Length: > 0 } title ? title : Path.GetFileName(dir), file, kind.Value, File.Exists(preview) ? preview : "");
        }
        catch (Exception e) when (e is JsonException or IOException or UnauthorizedAccessException)
        {
            return null;
        }
    }

    public static bool Engine(string root) => root.Contains(@"\workshop\content\431960", StringComparison.OrdinalIgnoreCase) || root.Contains(@"\wallpaper_engine\projects", StringComparison.OrdinalIgnoreCase);

    public static List<string> EngineRoots()
    {
        if (Games.Root is not { } root) return new();
        return Games.Libraries(root)
            .SelectMany(l => new[] { Path.Combine(l, "workshop", "content", "431960"), Path.Combine(l, "common", "wallpaper_engine", "projects", "myprojects") })
            .Where(Directory.Exists).ToList();
    }

    public static (List<Item> Items, int Scenes) EngineItems(IEnumerable<string> roots)
    {
        var list = new List<Item>();
        var scenes = 0;
        foreach (var root in roots)
        {
            foreach (var dir in Directory.EnumerateDirectories(root))
            {
                var project = Path.Combine(dir, "project.json");
                if (!File.Exists(project)) continue;
                if (FromProject(project) is { } item) list.Add(item);
                else scenes++;
            }
        }
        return (list.OrderBy(i => i.Title, StringComparer.CurrentCultureIgnoreCase).ToList(), scenes);
    }

    public static string Copy(Item item)
    {
        var from = Path.GetDirectoryName(item.Path)!;
        var name = string.Concat(item.Title.Split(Path.GetInvalidFileNameChars())).Trim().TrimEnd('.');
        if (name == "") name = Path.GetFileName(from);
        if (name.Length > 80) name = name[..80].Trim();
        var to = Path.Combine(Config.Own, name);
        for (var n = 2; Directory.Exists(to); n++) to = Path.Combine(Config.Own, $"{name} ({n})");
        foreach (var file in Directory.EnumerateFiles(from, "*", Deep))
        {
            var target = Path.Combine(to, Path.GetRelativePath(from, file));
            Directory.CreateDirectory(Path.GetDirectoryName(target)!);
            File.Copy(file, target);
        }
        return to;
    }

    public static Item? Find(string path) => IsGlobe(path) ? Globe : File.Exists(path) ? FromFile(path) : null;

    static bool IsGlobe(string path)
    {
        if (path.Equals(Globe.Path, StringComparison.OrdinalIgnoreCase)) return true;
        if (!path.EndsWith(@"\globe\index.html", StringComparison.OrdinalIgnoreCase)) return false;
        var dir = Path.GetDirectoryName(path)!;
        return !Directory.Exists(dir) || File.Exists(Path.Combine(dir, "earth.js"));
    }

    public static List<Item> Scan(IEnumerable<string> roots)
    {
        var items = new List<Item?>();
        foreach (var root in roots.Where(Directory.Exists))
        {
            var files = Directory.EnumerateFiles(root, "*", Deep).ToList();
            var projects = files.Where(f => Path.GetFileName(f) == "project.json").ToList();
            var folders = projects.Select(p => Path.GetDirectoryName(p) + "\\").ToList();
            items.AddRange(projects.Select(FromProject));
            items.AddRange(files.Where(f => !folders.Any(f.StartsWith)).Select(FromFile));
        }
        return items.OfType<Item>().OrderBy(i => i.Title, StringComparer.CurrentCultureIgnoreCase).Prepend(Globe).ToList();
    }
}
