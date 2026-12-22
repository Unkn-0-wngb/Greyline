using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Text;

namespace Wallpaper;

static class Monitors
{
    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
    struct DisplayDevice
    {
        public int Size;
        [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 32)] public string Name;
        [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 128)] public string Text;
        public int Flags;
        [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 128)] public string Path;
        [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 128)] public string Key;
    }

    [DllImport("user32", CharSet = CharSet.Unicode, EntryPoint = "EnumDisplayDevicesW")]
    static extern bool EnumDisplayDevices(string? device, int index, ref DisplayDevice info, int flags);

    public static string Id(Screen screen)
    {
        var d = new DisplayDevice { Size = Marshal.SizeOf<DisplayDevice>() };
        if (EnumDisplayDevices(screen.DeviceName, 0, ref d, 1) && !string.IsNullOrEmpty(d.Path))
        {
            var model = d.Path.Split('#').ElementAtOrDefault(1) ?? "screen";
            var hash = Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(d.Path.ToLowerInvariant())))[..8].ToLowerInvariant();
            return $"{model}-{hash}";
        }
        return screen.DeviceName.TrimStart('\\', '.');
    }

    public static string Label(Screen screen, int number) => $"Screen {number}, {screen.Bounds.Width} × {screen.Bounds.Height}{(screen.Primary ? ", main" : "")}";
}
