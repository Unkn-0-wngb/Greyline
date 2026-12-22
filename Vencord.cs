using System.Diagnostics;
using System.Security.Cryptography;
using System.Text.RegularExpressions;

namespace Wallpaper;

static class Vencord
{
    const string Name = "greylineNotify";
    static string Shipped => Path.Combine(Bundle.Dir, "vencord");
    static (DateTime At, string State, string Source) last;

    public static bool CanSetUp => File.Exists(Path.Combine(Shipped, "setup.ps1")) && File.Exists(Path.Combine(Shipped, Name, "index.ts"));

    public static (string State, string Source) Look()
    {
        if (DateTime.UtcNow - last.At < TimeSpan.FromSeconds(15)) return (last.State, last.Source);
        var found = Find();
        last = (DateTime.UtcNow, found.State, found.Source);
        return found;
    }

    public static void Forget() => last = default;

    static (string State, string Source) Find()
    {
        var local = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
        var installs = new[] { "Discord", "DiscordPTB", "DiscordCanary" }.Select(n => Path.Combine(local, n)).Where(Directory.Exists).ToList();
        if (installs.Count == 0) return ("nodiscord", "");
        foreach (var install in installs)
        {
            var app = Directory.GetDirectories(install, "app-*")
                .OrderByDescending(d => Version.TryParse(Path.GetFileName(d)[4..], out var v) ? v : new Version())
                .FirstOrDefault();
            if (app == null) continue;
            var resources = Path.Combine(app, "resources");
            var loader = Path.Combine(resources, "app.asar");
            if (!File.Exists(Path.Combine(resources, "_app.asar")) || !File.Exists(loader) || new FileInfo(loader).Length > 64_000) continue;
            string text;
            try
            {
                text = File.ReadAllText(loader);
            }
            catch (Exception e) when (e is IOException or UnauthorizedAccessException)
            {
                continue;
            }
            var match = Regex.Match(text, @"require\(""([^""]{3,400}?)[\\/]+dist[\\/]+patcher\.js""\)");
            if (!match.Success) continue;
            var root = Path.GetFullPath(match.Groups[1].Value.Replace(@"\\", @"\"));
            if (!File.Exists(Path.Combine(root, "package.json")) || !Directory.Exists(Path.Combine(root, "src"))) return ("official", "");
            var plugin = Path.Combine(root, "src", "userplugins", Name, "index.ts");
            if (!File.Exists(plugin)) return ("missing", root);
            if (CanSetUp && Hash(plugin) != Hash(Path.Combine(Shipped, Name, "index.ts"))) return ("old", root);
            var built = Path.Combine(root, "dist", "renderer.js");
            return File.Exists(built) && File.GetLastWriteTimeUtc(built) >= File.GetLastWriteTimeUtc(plugin) ? ("ready", root) : ("unbuilt", root);
        }
        return ("novencord", "");
    }

    static string Hash(string file)
    {
        try
        {
            return Convert.ToHexString(SHA256.HashData(File.ReadAllBytes(file)));
        }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException)
        {
            return "";
        }
    }

    public static void Show()
    {
        if (CanSetUp) Apps.Run("explorer.exe", $"\"{Path.Combine(Shipped, Name)}\"");
    }

    public static void SetUp()
    {
        if (!CanSetUp) return;
        var (state, source) = Look();
        var args = $"-NoProfile -ExecutionPolicy Bypass -File \"{Path.Combine(Shipped, "setup.ps1")}\" -Plugin \"{Path.Combine(Shipped, Name)}\"";
        if (state is "missing" or "old" or "unbuilt" or "ready" && source != "") args += $" -Source \"{source}\"";
        try
        {
            Process.Start(new ProcessStartInfo("powershell.exe", args) { UseShellExecute = true });
        }
        catch (System.ComponentModel.Win32Exception e)
        {
            Program.Log("Vencord setup: " + e.Message);
        }
        Forget();
    }
}
