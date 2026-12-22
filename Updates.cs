using System.Diagnostics;
using System.IO.Compression;
using System.Reflection;
using System.Security.Cryptography;
using System.Text.Json;
using Microsoft.Win32;

namespace Wallpaper;

static class Updates
{
    public const string Repo = "Unkn-0-wngb/Greyline";
    public const string Page = "https://github.com/" + Repo;
    const string UninstallKey = @"Software\Microsoft\Windows\CurrentVersion\Uninstall\Greyline";
    const string RunKey = @"Software\Microsoft\Windows\CurrentVersion\Run";

    public static readonly Version Current = Short(typeof(Updates).Assembly.GetName().Version ?? new Version(1, 0, 0));
    public static readonly string Agent = $"Greyline/{Current} (+{Page})";
    public static readonly bool Released = typeof(Updates).Assembly.GetCustomAttributes<AssemblyMetadataAttribute>().Any(a => a.Key == "Channel" && a.Value == "release");
    public static readonly string Home = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Programs", "Greyline");
    static readonly string Folder = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Greyline", "update");
    static readonly string Here = AppContext.BaseDirectory.TrimEnd('\\');
    static readonly string Shortcut = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.Programs), "Greyline.lnk");
    static readonly HttpClient Http = Client();

    public static Version? Ready { get; private set; }
    public static event Action? Changed;

    public static bool Installed => string.Equals(Here, Home, StringComparison.OrdinalIgnoreCase);
    static string Exe => Path.Combine(Home, "Greyline.exe");

    static Version Short(Version v) => new(v.Major, v.Minor, Math.Max(0, v.Build));

    static HttpClient Client()
    {
        var c = new HttpClient { Timeout = TimeSpan.FromMinutes(10) };
        c.DefaultRequestHeaders.UserAgent.ParseAdd(Agent);
        c.DefaultRequestHeaders.Accept.ParseAdd("application/vnd.github+json");
        return c;
    }

    public static void Install()
    {
        if (!File.Exists(Path.Combine(Here, "globe", "index.html")) || !File.Exists(Path.Combine(Here, "SteamKit2.dll")))
        {
            MessageBox.Show("Extract the whole zip into a folder first, then open Greyline.exe from there.", "Greyline", MessageBoxButtons.OK, MessageBoxIcon.Information);
            return;
        }
        var startup = new TaskDialogVerificationCheckBox("Start with Windows", true);
        var install = new TaskDialogButton("Install");
        var page = new TaskDialogPage
        {
            Caption = "Greyline",
            Heading = $"Install Greyline {Current}",
            Text = "A live globe for your desktop. It installs for your Windows account only, adds itself to the Start menu and keeps itself up to date from GitHub.",
            Icon = new TaskDialogIcon(Program.Icon(32)),
            Verification = startup,
            Buttons = { install, TaskDialogButton.Cancel },
            DefaultButton = install,
        };
        if (TaskDialog.ShowDialog(page) != install) return;
        Stop();
        try
        {
            Copy(Here, Home);
        }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException)
        {
            MessageBox.Show("Couldn't copy Greyline into " + Home + "\n\n" + e.Message, "Greyline", MessageBoxButtons.OK, MessageBoxIcon.Error);
            return;
        }
        Register();
        MakeShortcut();
        using (var run = Registry.CurrentUser.CreateSubKey(RunKey))
        {
            if (startup.Checked) run.SetValue("Greyline", $"\"{Exe}\"");
            else run.DeleteValue("Greyline", false);
        }
        Process.Start(new ProcessStartInfo(Exe) { UseShellExecute = false, WorkingDirectory = Home });
    }

    public static void Uninstall()
    {
        var wipe = new TaskDialogVerificationCheckBox("Also delete my settings and sign-ins", false);
        var remove = new TaskDialogButton("Uninstall");
        var page = new TaskDialogPage
        {
            Caption = "Greyline",
            Heading = "Uninstall Greyline?",
            Text = "Your normal desktop background comes back once it's gone.",
            Icon = new TaskDialogIcon(Program.Icon(32)),
            Verification = wipe,
            Buttons = { remove, TaskDialogButton.Cancel },
            DefaultButton = TaskDialogButton.Cancel,
        };
        if (TaskDialog.ShowDialog(page) != remove) return;
        Stop();
        using (var run = Registry.CurrentUser.OpenSubKey(RunKey, true))
        {
            if (run?.GetValue("Greyline") is string at && at.Contains(Home, StringComparison.OrdinalIgnoreCase)) run.DeleteValue("Greyline", false);
        }
        Registry.CurrentUser.DeleteSubKeyTree(UninstallKey, false);
        File.Delete(Shortcut);
        Clear(Path.GetDirectoryName(Folder)!);
        if (wipe.Checked) Clear(Config.DataDir);
        if (Installed)
        {
            Process.Start(new ProcessStartInfo("cmd.exe", $"/c ping 127.0.0.1 -n 3 > nul & rmdir /s /q \"{Home}\"") { CreateNoWindow = true, UseShellExecute = false, WorkingDirectory = Path.GetTempPath() });
        }
        else Clear(Home);
    }

    public static void Apply(string target)
    {
        if (!string.Equals(target.TrimEnd('\\'), Home, StringComparison.OrdinalIgnoreCase)) return;
        for (var i = 0; i < 80 && Running(); i++) Thread.Sleep(250);
        try
        {
            Copy(Here, Home);
            Register();
        }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException)
        {
            Program.Log("Update failed: " + e.Message);
            File.WriteAllText(Path.Combine(Here, "failed"), e.Message);
        }
        Process.Start(new ProcessStartInfo("cmd.exe", $"/c ping 127.0.0.1 -n 2 > nul & rmdir /s /q \"{Here}\"") { CreateNoWindow = true, UseShellExecute = false, WorkingDirectory = Path.GetTempPath() });
        Process.Start(new ProcessStartInfo(Exe) { UseShellExecute = false, WorkingDirectory = Home });
    }

    public static bool Waiting()
    {
        if (!Directory.Exists(Folder)) return false;
        foreach (var dir in Directory.GetDirectories(Folder))
        {
            if (Version.TryParse(Path.GetFileName(dir), out var v) && Short(v) > Current && File.Exists(Path.Combine(dir, "Greyline.exe")) && !File.Exists(Path.Combine(dir, "failed")))
            {
                Start(dir);
                return true;
            }
            Clear(dir);
        }
        return false;
    }

    public static void Restart()
    {
        if (Ready != null) Start(Path.Combine(Folder, Ready.ToString()));
    }

    static void Start(string dir) => Process.Start(new ProcessStartInfo(Path.Combine(dir, "Greyline.exe"), $"--apply \"{Home}\"") { UseShellExecute = false, WorkingDirectory = dir });

    public static async Task Check()
    {
        if (!Released || !Installed || Ready != null) return;
        try
        {
            using var doc = JsonDocument.Parse(await Http.GetStringAsync($"https://api.github.com/repos/{Repo}/releases/latest"));
            var release = doc.RootElement;
            if (!Version.TryParse(release.GetProperty("tag_name").GetString()?.TrimStart('v', 'V'), out var latest) || Short(latest) <= Current) return;
            foreach (var asset in release.GetProperty("assets").EnumerateArray())
            {
                if (asset.GetProperty("name").GetString()?.EndsWith("-win-x64.zip", StringComparison.OrdinalIgnoreCase) != true) continue;
                var digest = asset.TryGetProperty("digest", out var d) ? d.GetString() ?? "" : "";
                await Fetch(asset.GetProperty("browser_download_url").GetString() ?? "", digest, Short(latest));
                return;
            }
        }
        catch (Exception e) when (e is HttpRequestException or TaskCanceledException or JsonException or KeyNotFoundException or InvalidOperationException or IOException or InvalidDataException or UnauthorizedAccessException)
        {
            Program.Log("Update check: " + e.Message);
        }
    }

    static async Task Fetch(string url, string digest, Version version)
    {
        if (!url.StartsWith("https://github.com/" + Repo + "/releases/download/", StringComparison.OrdinalIgnoreCase)) return;
        var dir = Path.Combine(Folder, version.ToString());
        var zip = dir + ".zip";
        Directory.CreateDirectory(Folder);
        using (var r = await Http.GetAsync(url, HttpCompletionOption.ResponseHeadersRead))
        {
            r.EnsureSuccessStatusCode();
            await using var file = File.Create(zip);
            await r.Content.CopyToAsync(file);
        }
        if (digest.StartsWith("sha256:"))
        {
            byte[] hash;
            await using (var file = File.OpenRead(zip)) hash = await SHA256.HashDataAsync(file);
            if (!Convert.ToHexString(hash).Equals(digest[7..], StringComparison.OrdinalIgnoreCase))
            {
                File.Delete(zip);
                Program.Log($"Update {version} didn't match its checksum");
                return;
            }
        }
        Clear(dir);
        ZipFile.ExtractToDirectory(zip, dir);
        File.Delete(zip);
        if (!File.Exists(Path.Combine(dir, "Greyline.exe")))
        {
            Clear(dir);
            return;
        }
        Ready = version;
        Changed?.Invoke();
    }

    static bool Running()
    {
        if (!Mutex.TryOpenExisting("Greyline.Single.Instance", out var m)) return false;
        m.Dispose();
        return true;
    }

    static void Stop()
    {
        if (!Running()) return;
        Native.PostMessage(0xFFFF, Program.QuitMessage, 0, 0);
        for (var i = 0; i < 40 && Running(); i++) Thread.Sleep(250);
        foreach (var p in Process.GetProcessesByName("Greyline"))
        {
            try
            {
                if (p.Id != Environment.ProcessId && string.Equals(Path.GetDirectoryName(p.MainModule?.FileName), Home, StringComparison.OrdinalIgnoreCase))
                {
                    p.Kill();
                    p.WaitForExit(5000);
                }
            }
            catch (Exception e) when (e is InvalidOperationException or System.ComponentModel.Win32Exception) { }
            finally { p.Dispose(); }
        }
    }

    static void Copy(string from, string to)
    {
        Directory.CreateDirectory(to);
        foreach (var dir in Directory.EnumerateDirectories(from, "*", SearchOption.AllDirectories))
            Directory.CreateDirectory(Path.Combine(to, Path.GetRelativePath(from, dir)));
        foreach (var file in Directory.EnumerateFiles(from, "*", SearchOption.AllDirectories))
        {
            var target = Path.Combine(to, Path.GetRelativePath(from, file));
            for (var tries = 0; ; tries++)
            {
                try
                {
                    File.Copy(file, target, true);
                    break;
                }
                catch (IOException) when (tries < 40)
                {
                    Thread.Sleep(250);
                }
            }
        }
    }

    static void Clear(string dir)
    {
        try
        {
            if (Directory.Exists(dir)) Directory.Delete(dir, true);
        }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException)
        {
            Program.Log($"Couldn't remove {dir}: {e.Message}");
        }
    }

    static void Register()
    {
        using var k = Registry.CurrentUser.CreateSubKey(UninstallKey);
        k.SetValue("DisplayName", "Greyline");
        k.SetValue("DisplayVersion", Current.ToString());
        k.SetValue("DisplayIcon", Exe);
        k.SetValue("Publisher", "Unkn-0-wngb");
        k.SetValue("URLInfoAbout", Page);
        k.SetValue("InstallLocation", Home);
        k.SetValue("UninstallString", $"\"{Exe}\" --uninstall");
        k.SetValue("NoModify", 1, RegistryValueKind.DWord);
        k.SetValue("NoRepair", 1, RegistryValueKind.DWord);
        var size = new DirectoryInfo(Home).EnumerateFiles("*", SearchOption.AllDirectories).Sum(f => f.Length) / 1024;
        k.SetValue("EstimatedSize", (int)Math.Min(size, int.MaxValue), RegistryValueKind.DWord);
    }

    static void MakeShortcut()
    {
        var type = Type.GetTypeFromProgID("WScript.Shell");
        if (type == null) return;
        dynamic shell = Activator.CreateInstance(type)!;
        try
        {
            var link = shell.CreateShortcut(Shortcut);
            link.TargetPath = Exe;
            link.WorkingDirectory = Home;
            link.IconLocation = Exe + ",0";
            link.Description = "Live globe wallpaper";
            link.Save();
        }
        finally
        {
            System.Runtime.InteropServices.Marshal.FinalReleaseComObject(shell);
        }
    }
}
