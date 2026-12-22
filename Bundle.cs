using System.IO.Compression;
using System.Reflection;

namespace Wallpaper;

static class Bundle
{
    static string? dir;

    public static string Dir => dir ??= Resolve();

    static string Resolve()
    {
        var asm = Assembly.GetExecutingAssembly();
        using var stream = asm.GetManifestResourceStream("globe.zip");
        if (stream == null) return AppContext.BaseDirectory;
        var stamp = File.GetLastWriteTimeUtc(Environment.ProcessPath!).Ticks.ToString("x") + "-" + stream.Length;
        var target = Path.Combine(Config.DataDir, "app", stamp);
        if (!File.Exists(Path.Combine(target, "globe", "index.html")))
        {
            if (Directory.Exists(target)) Directory.Delete(target, true);
            Directory.CreateDirectory(target);
            new ZipArchive(stream).ExtractToDirectory(target, true);
            var parent = Path.Combine(Config.DataDir, "app");
            foreach (var old in Directory.GetDirectories(parent))
            {
                if (old != target) { try { Directory.Delete(old, true); } catch { } }
            }
        }
        return target;
    }
}
