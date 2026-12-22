using System.Text.Json;

namespace Wallpaper;

class Config
{
    static readonly JsonSerializerOptions Tidy = new() { WriteIndented = true };

    public List<string> Roots { get; set; } = new();
    public string Current { get; set; } = "";
    public Dictionary<string, string> Screens { get; set; } = new();
    public int Shape { get; set; }
    public bool Muted { get; set; }
    public bool PauseWhenCovered { get; set; } = true;
    public int OnBattery { get; set; }
    public int CycleMinutes { get; set; }
    public string MapStyle { get; set; } = "auto";
    public bool OtherPlayers { get; set; } = true;
    public List<string> SteamFriends { get; set; } = new();
    public bool PersonalUse { get; set; }
    public int PopWhen { get; set; } = 1;
    public int PopCorner { get; set; } = 1;
    public int PopScreen { get; set; }
    public int PopApps { get; set; } = 31;
    public bool QuietFollow { get; set; } = true;
    public bool QuietHours { get; set; }
    public int QuietFrom { get; set; } = 22;
    public int QuietTo { get; set; } = 7;
    public Watch Alerts { get; set; } = new();
    public Dictionary<string, string> PluginsOn { get; set; } = new();
    public bool SafeMode { get; set; }
    public int Crashes { get; set; }

    static string? dir;
    static string Dir => dir ??= Pick();
    static string FilePath => Path.Combine(Dir, "config.json");
    public static string DataDir => Dir;
    public static string Own => Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.UserProfile), "Wallpapers");

    static string Pick()
    {
        var roaming = Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData);
        var now = Path.Combine(roaming, "Greyline");
        var old = Path.Combine(roaming, "Wallpaper");
        if (Directory.Exists(now) || !File.Exists(Path.Combine(old, "config.json"))) return now;
        try
        {
            Directory.Move(old, now);
            return now;
        }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException)
        {
            return old;
        }
    }

    public static Config Load()
    {
        Directory.CreateDirectory(Dir);
        try
        {
            if (File.Exists(FilePath))
            {
                var saved = JsonSerializer.Deserialize<Config>(File.ReadAllText(FilePath)) ?? new Config();
                if (saved.Shape < 1)
                {
                    saved.Roots.RemoveAll(Library.Engine);
                    saved.Shape = 1;
                    saved.Save();
                }
                return saved;
            }
        }
        catch (Exception e)
        {
            Program.Log(e);
            try { File.Copy(FilePath, FilePath + ".bad", true); } catch { }
        }
        var c = Packed();
        Directory.CreateDirectory(Own);
        if (!c.Roots.Contains(Own)) c.Roots.Add(Own);
        c.Roots.RemoveAll(Library.Engine);
        c.Shape = 1;
        return c;
    }

    static Config Packed()
    {
        var file = Path.Combine(Bundle.Dir, "config.json");
        return File.Exists(file) ? JsonSerializer.Deserialize<Config>(File.ReadAllText(file)) ?? new Config() : new Config();
    }

    public void Save()
    {
        try
        {
            File.WriteAllText(FilePath + ".new", JsonSerializer.Serialize(this, Tidy));
            File.Move(FilePath + ".new", FilePath, true);
        }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException)
        {
            Program.Log(e);
        }
    }
}
