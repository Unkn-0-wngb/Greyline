using System.Net;
using System.Runtime.InteropServices;
using System.Text;

namespace Wallpaper;

static class Native
{
    public delegate bool EnumProc(IntPtr hwnd, IntPtr lParam);

    [DllImport("iphlpapi")]
    public static extern uint GetExtendedTcpTable(IntPtr table, ref int size, bool sorted, int family, int kind, uint reserved);

    [DllImport("kernel32", SetLastError = true)]
    public static extern IntPtr OpenProcess(uint access, bool inherit, int pid);

    [DllImport("kernel32", CharSet = CharSet.Unicode, SetLastError = true)]
    public static extern bool QueryFullProcessImageName(IntPtr process, int flags, StringBuilder name, ref int size);

    [DllImport("kernel32")]
    public static extern bool CloseHandle(IntPtr handle);

    public static int TcpOwner(IPEndPoint from, int to)
    {
        var size = 0;
        GetExtendedTcpTable(IntPtr.Zero, ref size, false, 2, 4, 0);
        var table = Marshal.AllocHGlobal(size + 4096);
        try
        {
            size += 4096;
            if (GetExtendedTcpTable(table, ref size, false, 2, 4, 0) != 0) return 0;
            var count = Marshal.ReadInt32(table);
            var want = BitConverter.ToUInt32(from.Address.GetAddressBytes());
            for (var i = 0; i < count; i++)
            {
                var row = table + 4 + i * 24;
                var port = (ushort)IPAddress.NetworkToHostOrder((short)Marshal.ReadInt32(row + 8));
                var remote = (ushort)IPAddress.NetworkToHostOrder((short)Marshal.ReadInt32(row + 16));
                if (port == from.Port && remote == to && (uint)Marshal.ReadInt32(row + 4) == want) return Marshal.ReadInt32(row + 20);
            }
            return 0;
        }
        finally
        {
            Marshal.FreeHGlobal(table);
        }
    }

    public static string ImageOf(int pid)
    {
        var process = OpenProcess(0x1000, false, pid);
        if (process == IntPtr.Zero) return "";
        try
        {
            var name = new StringBuilder(1024);
            var size = name.Capacity;
            return QueryFullProcessImageName(process, 0, name, ref size) ? name.ToString(0, size) : "";
        }
        finally
        {
            CloseHandle(process);
        }
    }

    [StructLayout(LayoutKind.Sequential)]
    public struct POINT { public int X, Y; }

    [StructLayout(LayoutKind.Sequential)]
    public struct RECT { public int Left, Top, Right, Bottom; }

    [DllImport("user32", CharSet = CharSet.Unicode)]
    public static extern IntPtr FindWindow(string cls, string? title);

    [DllImport("user32", CharSet = CharSet.Unicode)]
    public static extern IntPtr FindWindowEx(IntPtr parent, IntPtr after, string? cls, string? title);

    [DllImport("user32")]
    public static extern IntPtr SendMessageTimeout(IntPtr hwnd, uint msg, UIntPtr wParam, IntPtr lParam, uint flags, uint timeout, out UIntPtr result);

    [DllImport("user32")]
    public static extern bool EnumWindows(EnumProc proc, IntPtr lParam);

    [DllImport("user32")]
    public static extern IntPtr SetParent(IntPtr child, IntPtr parent);

    [DllImport("user32", EntryPoint = "GetWindowLongW")]
    public static extern int GetWindowLong(IntPtr hwnd, int index);

    [DllImport("user32", EntryPoint = "SetWindowLongW")]
    public static extern int SetWindowLong(IntPtr hwnd, int index, int value);

    [DllImport("user32")]
    public static extern bool SetWindowPos(IntPtr hwnd, IntPtr after, int x, int y, int cx, int cy, uint flags);

    [DllImport("user32")]
    public static extern bool ScreenToClient(IntPtr hwnd, ref POINT p);

    [DllImport("user32")]
    public static extern IntPtr GetForegroundWindow();

    [DllImport("user32")]
    public static extern bool GetWindowRect(IntPtr hwnd, out RECT rect);

    [DllImport("user32", CharSet = CharSet.Unicode)]
    public static extern int GetClassName(IntPtr hwnd, StringBuilder name, int max);

    [DllImport("user32")]
    public static extern bool IsWindowVisible(IntPtr hwnd);

    [DllImport("user32")]
    public static extern bool IsWindow(IntPtr hwnd);

    [DllImport("user32")]
    public static extern bool IsIconic(IntPtr hwnd);

    [DllImport("user32", CharSet = CharSet.Unicode)]
    public static extern bool SystemParametersInfo(uint action, uint param, string? value, uint flags);

    [DllImport("user32")]
    public static extern uint GetWindowThreadProcessId(IntPtr hwnd, out uint pid);

    [DllImport("dwmapi")]
    public static extern int DwmGetWindowAttribute(IntPtr hwnd, int attr, out int value, int size);

    [DllImport("dwmapi")]
    public static extern int DwmSetWindowAttribute(IntPtr hwnd, int attr, ref int value, int size);

    public delegate void EventProc(IntPtr hook, uint kind, IntPtr hwnd, int obj, int child, uint thread, uint time);

    [DllImport("user32")]
    public static extern IntPtr SetWinEventHook(uint first, uint last, IntPtr module, EventProc proc, uint pid, uint thread, uint flags);

    [DllImport("user32")]
    public static extern bool UnhookWinEvent(IntPtr hook);

    [DllImport("user32", CharSet = CharSet.Unicode)]
    public static extern int RegisterWindowMessage(string name);

    [DllImport("user32")]
    public static extern IntPtr GetAncestor(IntPtr hwnd, uint which);

    [DllImport("user32")]
    public static extern bool PostMessage(IntPtr hwnd, int msg, IntPtr wParam, IntPtr lParam);

    public delegate IntPtr HookProc(int code, IntPtr wParam, IntPtr lParam);

    [StructLayout(LayoutKind.Sequential)]
    public struct MSLLHOOK { public POINT pt; public uint mouseData; public uint flags; public uint time; public IntPtr extra; }

    [StructLayout(LayoutKind.Sequential)]
    public struct KBHOOK { public uint vk; public uint scan; public uint flags; public uint time; public IntPtr extra; }

    [DllImport("user32")]
    public static extern short GetAsyncKeyState(int vk);

    [DllImport("user32")]
    public static extern IntPtr GetKeyboardLayout(uint thread);

    [DllImport("user32", CharSet = CharSet.Unicode)]
    public static extern int ToUnicodeEx(uint vk, uint scan, byte[] state, StringBuilder text, int size, uint flags, IntPtr layout);

    [DllImport("user32", SetLastError = true)]
    public static extern IntPtr SetWindowsHookEx(int id, HookProc proc, IntPtr module, uint thread);

    [DllImport("user32")]
    public static extern IntPtr CallNextHookEx(IntPtr hook, int code, IntPtr wParam, IntPtr lParam);

    [DllImport("user32")]
    public static extern bool UnhookWindowsHookEx(IntPtr hook);

    [DllImport("kernel32", CharSet = CharSet.Unicode)]
    public static extern IntPtr GetModuleHandle(string? name);

    [DllImport("user32")]
    public static extern IntPtr WindowFromPoint(Point p);

    [DllImport("user32")]
    public static extern bool ShowWindow(IntPtr hwnd, int cmd);

    [DllImport("user32")]
    public static extern bool SetForegroundWindow(IntPtr hwnd);

    [DllImport("user32")]
    public static extern void keybd_event(byte vk, byte scan, uint flags, UIntPtr extra);

    [DllImport("user32", CharSet = CharSet.Unicode)]
    public static extern int GetWindowText(IntPtr hwnd, StringBuilder text, int max);

    public static IntPtr WindowOf(string process, string title, bool hidden)
    {
        var ids = System.Diagnostics.Process.GetProcessesByName(process).Select(p => (uint)p.Id).ToHashSet();
        var found = IntPtr.Zero;
        EnumWindows((h, _) =>
        {
            GetWindowThreadProcessId(h, out var pid);
            if (!ids.Contains(pid) || !hidden && !IsWindowVisible(h)) return true;
            var t = new StringBuilder(256);
            GetWindowText(h, t, t.Capacity);
            if (t.Length == 0 || !t.ToString().Contains(title)) return true;
            GetWindowRect(h, out var r);
            if (r.Right - r.Left < 300 && !IsIconic(h)) return true;
            found = h;
            return false;
        }, IntPtr.Zero);
        return found;
    }

    public static bool Focus(string process, string title, bool hidden)
    {
        var found = WindowOf(process, title, hidden);
        if (found == IntPtr.Zero) return false;
        if (IsIconic(found)) ShowWindow(found, 9);
        else if (!IsWindowVisible(found)) ShowWindow(found, 5);
        keybd_event(0x12, 0, 0, UIntPtr.Zero);
        keybd_event(0x12, 0, 2, UIntPtr.Zero);
        SetForegroundWindow(found);
        return true;
    }

    public const int GWL_STYLE = -16;
    public const uint SWP_NOACTIVATE = 0x10;
    public const uint SWP_SHOWWINDOW = 0x40;
    public static readonly IntPtr HWND_BOTTOM = 1;

    public static string ClassOf(IntPtr hwnd)
    {
        var sb = new StringBuilder(256);
        GetClassName(hwnd, sb, sb.Capacity);
        return sb.ToString();
    }

    public static bool IsDesktop(IntPtr hwnd) => ClassOf(GetAncestor(hwnd, 2)) is "Progman" or "WorkerW";

    public static IntPtr FindDesktopParent(out IntPtr icons)
    {
        var progman = FindWindow("Progman", null);
        SendMessageTimeout(progman, 0x052C, new UIntPtr(0xD), new IntPtr(1), 0, 1000, out _);
        IntPtr workerw = IntPtr.Zero;
        EnumWindows((h, _) =>
        {
            if (FindWindowEx(h, IntPtr.Zero, "SHELLDLL_DefView", null) != IntPtr.Zero)
                workerw = FindWindowEx(IntPtr.Zero, h, "WorkerW", null);
            return true;
        }, IntPtr.Zero);
        icons = workerw == IntPtr.Zero ? FindWindowEx(progman, IntPtr.Zero, "SHELLDLL_DefView", null) : IntPtr.Zero;
        return workerw == IntPtr.Zero ? progman : workerw;
    }
}
