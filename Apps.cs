using System.ComponentModel;
using System.Diagnostics;
using Microsoft.Win32;

namespace Wallpaper;

static class Apps
{
    static readonly string Local = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
    static readonly string Roaming = Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData);

    static readonly Dictionary<string, string> Links = new()
    {
        ["readme"] = Updates.Page + "#readme",
        ["plugins"] = Updates.Page + "/blob/main/PLUGINS.md",
        ["spotifydev"] = "https://developer.spotify.com/dashboard",
        ["discordhelp"] = Updates.Page + "#discord",
        ["getdiscord"] = "https://discord.com/download",
        ["vencorddocs"] = "https://docs.vencord.dev/installing/custom-plugins/",
        ["releases"] = Updates.Page + "/releases",
        ["esri"] = "https://www.esri.com/",
        ["clouds"] = "https://clouds.matteason.co.uk/",
        ["gibs"] = "https://www.earthdata.nasa.gov/engage/open-data-services-software/earthdata-developer-portal/gibs-api",
        ["adsblol"] = "https://adsb.lol/",
        ["adsbfi"] = "https://adsb.fi/",
        ["opensky"] = "https://opensky-network.org/",
        ["planespotters"] = "https://www.planespotters.net/",
        ["adsbdb"] = "https://www.adsbdb.com/",
        ["openwaters"] = "https://openwaters.io/",
        ["celestrak"] = "https://celestrak.org/",
        ["satnogs"] = "https://db.satnogs.org/",
        ["eox"] = "https://cloudless.eox.at/",
        ["arcgis"] = "https://location.arcgis.com/sign-up/",
        ["star"] = "https://www.star.nesdis.noaa.gov/GOES/",
        ["jma"] = "https://www.data.jma.go.jp/mscweb/data/himawari/",
        ["eumetsat"] = "https://view.eumetsat.int/",
        ["openmeteo"] = "https://open-meteo.com/",
        ["osm"] = "https://www.openstreetmap.org/copyright",
        ["windy"] = "https://www.windy.com/webcams",
        ["les"] = "https://github.com/william-ricchiuti/Live-Environment-Streams",
    };

    static string? Telegram
    {
        get
        {
            using var key = Registry.ClassesRoot.OpenSubKey(@"tg\shell\open\command");
            var exe = (key?.GetValue("") as string)?.Split('"').ElementAtOrDefault(1) ?? Path.Combine(Roaming, "Telegram Desktop", "Telegram.exe");
            return File.Exists(exe) ? exe : null;
        }
    }

    public static void Open(string name)
    {
        switch (name)
        {
            case "discord":
                var exe = Path.Combine(Local, "Discord", "Discord.exe");
                Run(File.Exists(exe) ? exe : "discord://", "", "Discord", "Discord");
                break;
            case "telegram":
                OpenTelegram("", "");
                break;
            case "steam":
                Run("steam://open/main", "", "steamwebhelper", "Steam");
                break;
            case "spotify":
                Run("spotify:", "", "Spotify");
                break;
            default:
                if (Links.TryGetValue(name, out var url)) Run(url);
                else if (name.StartsWith("windy:") && name.Length < 20 && name[6..].All(char.IsAsciiDigit)) Run("https://www.windy.com/webcams/" + name[6..]);
                break;
        }
    }

    public static void OpenTelegram(string link, string webId)
    {
        if (Telegram is { } exe) Run(exe, link == "" ? "" : $"-- \"{link}\"", "Telegram");
        else Run("https://web.telegram.org/a/" + (webId == "" ? "" : "#" + webId));
    }

    public static void StartSpotify()
    {
        var exe = new[] { Path.Combine(Local, "Microsoft", "WindowsApps", "Spotify.exe"), Path.Combine(Roaming, "Spotify", "Spotify.exe") }.FirstOrDefault(File.Exists);
        if (exe == null) Run("spotify:");
        else Run(exe, "--minimized");
    }

    public static void Folder(string path)
    {
        try
        {
            Process.Start(new ProcessStartInfo("explorer.exe", "\"" + path + "\"") { UseShellExecute = true });
        }
        catch (Win32Exception e)
        {
            Program.Log("Opening folder: " + e.Message);
        }
    }

    public static void Run(string what, string args = "", string process = "", string title = "")
    {
        try
        {
            Process.Start(new ProcessStartInfo(what, args) { UseShellExecute = true });
        }
        catch (Win32Exception e)
        {
            Program.Log($"Opening {what.Split('?')[0]}: {e.Message}");
            return;
        }
        if (process == "") return;
        Task.Run(async () =>
        {
            for (var i = 1; i <= 32; i++)
            {
                await Task.Delay(250);
                if (Native.Focus(process, title, i > 12)) break;
            }
        });
    }
}
