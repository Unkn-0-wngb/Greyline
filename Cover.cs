namespace Wallpaper;

class Cover
{
    static readonly string[] Shell =
    {
        "Progman", "WorkerW", "SHELLDLL_DefView", "Shell_TrayWnd", "Shell_SecondaryTrayWnd", "#32768", "NotifyIconOverflowWindow",
        "XamlExplorerHostIslandWindow", "TopLevelWindowForOverflowXamlIsland", "Windows.UI.Core.CoreWindow", "MultitaskingViewFrame",
    };
    static readonly uint Own = (uint)Environment.ProcessId;
    static readonly (uint, uint)[] Watched = { (0x3, 0x3), (0xB, 0xB), (0x16, 0x17), (0x8002, 0x8003), (0x8017, 0x8018) };

    readonly System.Windows.Forms.Timer soon = new() { Interval = 50 };
    readonly Native.EventProc proc;
    readonly List<IntPtr> hooks = new();

    public event Action? Changed;
    public event Action<IntPtr>? Fronted;

    public Cover()
    {
        proc = OnEvent;
        soon.Tick += (_, _) =>
        {
            soon.Stop();
            Changed?.Invoke();
        };
        foreach (var (first, last) in Watched) hooks.Add(Native.SetWinEventHook(first, last, IntPtr.Zero, proc, 0, 0, 2));
    }

    void OnEvent(IntPtr hook, uint kind, IntPtr hwnd, int obj, int child, uint thread, uint time)
    {
        if (obj != 0 || child != 0 || Native.GetAncestor(hwnd, 2) != hwnd) return;
        if (kind == 3) Fronted?.Invoke(hwnd);
        soon.Start();
    }

    public void Stop()
    {
        foreach (var h in hooks) Native.UnhookWinEvent(h);
        hooks.Clear();
        soon.Stop();
    }

    public static HashSet<string> Screens()
    {
        var rects = new List<Rectangle>();
        Native.EnumWindows((h, _) =>
        {
            if (!Solid(h)) return true;
            Native.GetWindowRect(h, out var r);
            rects.Add(Rectangle.FromLTRB(r.Left, r.Top, r.Right, r.Bottom));
            return true;
        }, IntPtr.Zero);
        return Screen.AllScreens.Where(s => Hidden(s.WorkingArea, rects)).Select(s => s.DeviceName).ToHashSet();
    }

    static bool Solid(IntPtr h)
    {
        if (!Native.IsWindowVisible(h) || Native.IsIconic(h)) return false;
        Native.GetWindowThreadProcessId(h, out var pid);
        if (pid == Own || Shell.Contains(Native.ClassOf(h))) return false;
        var ex = (uint)Native.GetWindowLong(h, -20);
        if ((ex & 0x80020) == 0x80020 || (ex & 0x08000080) != 0) return false;
        return Native.DwmGetWindowAttribute(h, 14, out var cloaked, 4) != 0 || cloaked == 0;
    }

    static bool Hidden(Rectangle area, List<Rectangle> rects)
    {
        var open = 0;
        for (var i = 0; i < 24 * 14; i++)
        {
            var p = new Point(area.Left + (int)((i % 24 + 0.5) * area.Width / 24), area.Top + (int)((i / 24 + 0.5) * area.Height / 14));
            if (!rects.Any(r => r.Contains(p)) && ++open > 10) return false;
        }
        return true;
    }
}
