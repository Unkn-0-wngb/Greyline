using System.ComponentModel;
using System.Diagnostics;
using System.Net;
using System.Net.Sockets;
using System.Text.RegularExpressions;

namespace Wallpaper;

static class Tunnel
{
    public const string Page = "https://account.protonvpn.com/downloads#wireguard-configuration";
    public static readonly string Downloads = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.UserProfile), "Downloads");
    static readonly string[] Places = { Downloads, Environment.GetFolderPath(Environment.SpecialFolder.MyDocuments), Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory) };
    const string KeyName = "WALLPAPER_TUNNEL_KEY";
    static readonly string Tool = Path.Combine(AppContext.BaseDirectory, "wireproxy.exe");
    static readonly string Setup = Path.Combine(Config.DataDir, "tunnel.conf");
    static readonly TimeSpan Quiet = TimeSpan.FromMinutes(3);
    static readonly SemaphoreSlim Gate = new(1);
    static readonly System.Threading.Timer Idle = new(async _ =>
    {
        await Gate.WaitAsync();
        Stop();
        Gate.Release();
    });

    static string rules = "";
    static string key = "";
    static int port;
    static Process? running;

    public static bool Available => File.Exists(Tool);

    class Route : IWebProxy
    {
        public ICredentials? Credentials { get; set; }
        public Uri GetProxy(Uri destination) => new($"socks5://127.0.0.1:{port}");
        public bool IsBypassed(Uri host) => false;
    }

    class Dialer : DelegatingHandler
    {
        protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancel)
        {
            if (!await Up()) throw new HttpRequestException("The tunnel did not start");
            return await base.SendAsync(request, cancel);
        }
    }

    public static HttpMessageHandler Through(SocketsHttpHandler handler)
    {
        handler.Proxy = new Route();
        return new Dialer { InnerHandler = handler };
    }

    public static string Downloaded(DateTime since)
    {
        try
        {
            return Places.Where(Directory.Exists)
                .SelectMany(p => new DirectoryInfo(p).EnumerateFiles("*.conf"))
                .Where(f => f.LastWriteTimeUtc > since && f.Length < 20000)
                .OrderByDescending(f => f.LastWriteTimeUtc)
                .Select(f => File.ReadAllText(f.FullName))
                .FirstOrDefault(t => t.Contains("[Interface]")) ?? "";
        }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException)
        {
            return "";
        }
    }

    static Match KeyLine(string text) => Regex.Match(text, @"^[ \t]*PrivateKey[ \t]*=[ \t]*(\S+)", RegexOptions.Multiline | RegexOptions.IgnoreCase);

    public static string Fault(string text)
    {
        if (!text.Contains("[Interface]", StringComparison.OrdinalIgnoreCase) || !text.Contains("[Peer]", StringComparison.OrdinalIgnoreCase)) return "alien";
        if (!Convert.TryFromBase64String(KeyLine(text).Groups[1].Value, new byte[32], out var size) || size != 32) return "blank";
        var server = Regex.Match(text, @"^#[ \t]*([A-Z]{2}(?:-[A-Z]+)*)#\d", RegexOptions.Multiline);
        return server.Success && !server.Groups[1].Value.Split('-').Contains("US") ? "abroad" : "";
    }

    public static bool Use(string text)
    {
        if (!Available || Fault(text) != "") return false;
        Stop();
        var line = KeyLine(text);
        key = line.Groups[1].Value;
        rules = text.Replace(line.Value, "PrivateKey = $" + KeyName);
        return true;
    }

    static async Task<bool> Up()
    {
        await Gate.WaitAsync();
        try
        {
            Idle.Change(Quiet, Timeout.InfiniteTimeSpan);
            if (running is { HasExited: false }) return true;
            port = FreePort();
            File.WriteAllText(Setup, $"{rules}\n\n[Socks5]\nBindAddress = 127.0.0.1:{port}\n\n[Resolve]\nResolveStrategy = ipv4\n");
            var start = new ProcessStartInfo(Tool) { CreateNoWindow = true, UseShellExecute = false };
            start.ArgumentList.Add("-s");
            start.ArgumentList.Add("-c");
            start.ArgumentList.Add(Setup);
            start.Environment[KeyName] = key;
            running = Process.Start(start);
            for (var i = 0; i < 50 && running is { HasExited: false }; i++)
            {
                if (await Answers()) return true;
                await Task.Delay(100);
            }
            return false;
        }
        catch (Exception e) when (e is Win32Exception or IOException or UnauthorizedAccessException)
        {
            Program.Log(e);
            return false;
        }
        finally
        {
            Gate.Release();
        }
    }

    static async Task<bool> Answers()
    {
        using var c = new TcpClient();
        try
        {
            await c.ConnectAsync(IPAddress.Loopback, port);
            return true;
        }
        catch (SocketException)
        {
            return false;
        }
    }

    static int FreePort()
    {
        var l = new TcpListener(IPAddress.Loopback, 0);
        l.Start();
        var found = ((IPEndPoint)l.LocalEndpoint).Port;
        l.Stop();
        return found;
    }

    public static void Stop()
    {
        running = null;
        foreach (var p in Process.GetProcessesByName("wireproxy"))
        {
            try { if (string.Equals(p.MainModule?.FileName, Tool, StringComparison.OrdinalIgnoreCase)) p.Kill(); }
            catch (Exception e) when (e is Win32Exception or InvalidOperationException) { }
        }
    }
}
