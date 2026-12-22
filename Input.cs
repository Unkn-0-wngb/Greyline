using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Text;

namespace Wallpaper;

class Input
{
    readonly Control ui;
    readonly Native.HookProc mouseProc;
    readonly Native.HookProc keyProc;
    readonly HashSet<uint> taken = new();
    Control? pump;
    IntPtr mouseHook;
    IntPtr keyHook;
    bool mouseOn;
    bool keysOn;
    long at;
    long sent;
    int queued;

    public event Action<Point>? Moved;
    public event Action<Point>? Pressed;
    public event Action<Point, int>? Scrolled;
    public event Action? Released;
    public event Action<string>? Typed;
    public event Action? Pasted;

    public Input(Control ui)
    {
        this.ui = ui;
        mouseProc = OnMouse;
        keyProc = OnKey;
        using var started = new ManualResetEventSlim();
        var thread = new Thread(() =>
        {
            pump = new Control();
            _ = pump.Handle;
            started.Set();
            Application.Run();
        }) { IsBackground = true, Priority = ThreadPriority.AboveNormal };
        thread.SetApartmentState(ApartmentState.STA);
        thread.Start();
        started.Wait();
    }

    public void Listen(bool mouse, bool keys)
    {
        if (mouse == mouseOn && keys == keysOn) return;
        mouseOn = mouse;
        keysOn = keys;
        pump!.BeginInvoke(() =>
        {
            Set(ref mouseHook, 14, mouseProc, mouse);
            Set(ref keyHook, 13, keyProc, keys);
            if (!keys) taken.Clear();
        });
    }

    static void Set(ref IntPtr hook, int id, Native.HookProc proc, bool on)
    {
        if (on == (hook != IntPtr.Zero)) return;
        if (on)
        {
            hook = Native.SetWindowsHookEx(id, proc, Native.GetModuleHandle(null), 0);
            return;
        }
        Native.UnhookWindowsHookEx(hook);
        hook = IntPtr.Zero;
    }

    void Tell(Action action)
    {
        try { ui.BeginInvoke(action); } catch (InvalidOperationException) { }
    }

    IntPtr OnMouse(int code, IntPtr wParam, IntPtr lParam)
    {
        if (code >= 0)
        {
            var info = Marshal.PtrToStructure<Native.MSLLHOOK>(lParam);
            var p = new Point(info.pt.X, info.pt.Y);
            switch ((int)wParam)
            {
                case 0x200:
                    Interlocked.Exchange(ref at, ((long)p.X << 32) | (uint)p.Y);
                    if (Stopwatch.GetElapsedTime(sent).TotalMilliseconds < 4 || Interlocked.Exchange(ref queued, 1) == 1) break;
                    sent = Stopwatch.GetTimestamp();
                    Tell(Move);
                    break;
                case 0x201:
                    Tell(() => Pressed?.Invoke(p));
                    break;
                case 0x202:
                    Tell(() =>
                    {
                        Move();
                        Released?.Invoke();
                    });
                    break;
                case 0x20A:
                    var turn = (short)(info.mouseData >> 16);
                    Tell(() => Scrolled?.Invoke(p, turn));
                    break;
            }
        }
        return Native.CallNextHookEx(IntPtr.Zero, code, wParam, lParam);
    }

    void Move()
    {
        Interlocked.Exchange(ref queued, 0);
        var p = Interlocked.Read(ref at);
        Moved?.Invoke(new Point((int)(p >> 32), (int)p));
    }

    IntPtr OnKey(int code, IntPtr wParam, IntPtr lParam)
    {
        if (code >= 0 && Take(Marshal.PtrToStructure<Native.KBHOOK>(lParam), (int)wParam is 0x100 or 0x104)) return 1;
        return Native.CallNextHookEx(IntPtr.Zero, code, wParam, lParam);
    }

    static bool Held(int key) => (Native.GetAsyncKeyState(key) & 0x8000) != 0;

    bool Take(Native.KBHOOK k, bool down)
    {
        if (!down) return taken.Remove(k.vk);
        if (k.vk is 0x10 or 0x11 or 0x12 or 0x14 or 0x2C or 0x5B or 0x5C or 0x90 or 0x91 or (>= 0xA0 and <= 0xB7)) return false;
        var alt = Held(0x12) || Held(0x5B) || Held(0x5C);
        if (alt) return false;
        if (Held(0x11))
        {
            if (k.vk != 0x56) return false;
            Tell(() => Pasted?.Invoke());
        }
        else
        {
            var key = k.vk switch
            {
                0x1B => "Escape",
                0x0D => "Enter",
                0x08 => "Backspace",
                0x26 => "ArrowUp",
                0x28 or 0x09 => "ArrowDown",
                _ => Letter(k),
            };
            if (key != "") Tell(() => Typed?.Invoke(key));
        }
        taken.Add(k.vk);
        return true;
    }

    static string Letter(Native.KBHOOK k)
    {
        var state = new byte[256];
        if (Held(0x10)) state[0x10] = 0x80;
        if (Control.IsKeyLocked(Keys.CapsLock)) state[0x14] = 1;
        var text = new StringBuilder(8);
        var layout = Native.GetKeyboardLayout(Native.GetWindowThreadProcessId(Native.GetForegroundWindow(), out _));
        return Native.ToUnicodeEx(k.vk, k.scan, state, text, 8, 4, layout) == 1 && !char.IsControl(text[0]) ? text.ToString() : "";
    }
}
