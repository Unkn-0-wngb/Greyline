using System.Security.Cryptography;
using System.Text.Json;

namespace Wallpaper;

static class Vault
{
    public static readonly string[] Allowed = { "windy", "arcgis", "spotifyid" };
    static readonly string Store = Path.Combine(Config.DataDir, "keys.dat");
    static readonly byte[] Salt = "Wallpaper.Vault"u8.ToArray();
    static readonly object Gate = new();
    static Dictionary<string, string>? keys;

    static Dictionary<string, string> Keys
    {
        get
        {
            if (keys != null) return keys;
            try
            {
                if (File.Exists(Store)) keys = JsonSerializer.Deserialize<Dictionary<string, string>>(ProtectedData.Unprotect(File.ReadAllBytes(Store), Salt, DataProtectionScope.CurrentUser));
            }
            catch (Exception e) when (e is IOException or UnauthorizedAccessException or CryptographicException or JsonException)
            {
                Program.Log("Vault " + e.GetType().Name);
            }
            return keys ??= new();
        }
    }

    public static string Get(string name)
    {
        lock (Gate) return Keys.TryGetValue(name, out var v) ? v : "";
    }

    public static bool Has(string name) => Get(name) != "";

    public static string[] Names()
    {
        lock (Gate) return Keys.Keys.Where(k => Allowed.Contains(k)).ToArray();
    }

    public static void Set(string name, string value)
    {
        value = value.Trim();
        lock (Gate)
        {
            if (value == "") Keys.Remove(name);
            else Keys[name] = value;
            try
            {
                Directory.CreateDirectory(Config.DataDir);
                File.WriteAllBytes(Store + ".new", ProtectedData.Protect(JsonSerializer.SerializeToUtf8Bytes(Keys), Salt, DataProtectionScope.CurrentUser));
                File.Move(Store + ".new", Store, true);
            }
            catch (Exception e) when (e is IOException or UnauthorizedAccessException or CryptographicException)
            {
                Program.Log("Vault " + e.GetType().Name);
            }
        }
    }
}
