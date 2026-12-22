using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
using System.Drawing.Text;
using System.Runtime.InteropServices;

namespace Wallpaper;

record Pop(string App, string Title, string Sub, string Body, string Face, string Channel, string Mid, string Link);

class Toast : Form
{
    [StructLayout(LayoutKind.Sequential)]
    struct Blend { public byte Op, Flags, Alpha, Format; }

    [StructLayout(LayoutKind.Sequential)]
    struct Spot { public int X, Y; }

    [DllImport("user32")]
    static extern bool UpdateLayeredWindow(IntPtr hwnd, IntPtr dst, ref Spot at, ref Spot size, IntPtr src, ref Spot from, int key, ref Blend blend, int flags);

    [DllImport("user32")]
    static extern IntPtr GetDC(IntPtr hwnd);

    [DllImport("user32")]
    static extern int ReleaseDC(IntPtr hwnd, IntPtr dc);

    [DllImport("gdi32")]
    static extern IntPtr CreateCompatibleDC(IntPtr dc);

    [DllImport("gdi32")]
    static extern bool DeleteDC(IntPtr dc);

    [DllImport("gdi32")]
    static extern IntPtr SelectObject(IntPtr dc, IntPtr thing);

    [DllImport("gdi32")]
    static extern bool DeleteObject(IntPtr thing);

    static readonly Color Panel = Color.FromArgb(247, 9, 13, 20);
    static readonly Color Edge = Color.FromArgb(46, 160, 190, 225);
    static readonly Color Ink = Color.FromArgb(237, 242, 247);
    static readonly Color Soft = Color.FromArgb(169, 184, 202);
    static readonly Dictionary<string, (Color Tint, string Name)> Apps = new()
    {
        ["discord"] = (Color.FromArgb(142, 152, 255), "Discord"),
        ["telegram"] = (Color.FromArgb(69, 182, 245), "Telegram"),
        ["steam"] = (Color.FromArgb(102, 192, 244), "Steam"),
        ["alert"] = (Color.FromArgb(255, 196, 107), "Alert"),
    };

    public readonly Pop Pop;
    public readonly bool Up;
    readonly bool right;
    readonly float scale;
    readonly int shade;
    Bitmap? art;
    IntPtr picture;
    public float Y;
    public float Goal;
    public long Born = Environment.TickCount64;
    public long Leaving;
    public long Held;
    public bool Over;

    public event Action<Pop>? Picked;

    public Toast(Pop pop, Image? face, int corner, float scale)
    {
        Pop = pop;
        Up = corner < 2;
        right = corner % 2 == 1;
        this.scale = scale;
        shade = S(18);
        FormBorderStyle = FormBorderStyle.None;
        ShowInTaskbar = false;
        StartPosition = FormStartPosition.Manual;
        art = Draw(face);
        Size = art.Size;
        MouseEnter += (_, _) => Over = true;
        MouseLeave += (_, _) =>
        {
            Over = false;
            Held = Environment.TickCount64;
        };
        MouseUp += (_, e) =>
        {
            if (e.Button == MouseButtons.Left) Picked?.Invoke(Pop);
            if (Leaving == 0) Leaving = Environment.TickCount64;
        };
    }

    protected override bool ShowWithoutActivation => true;

    protected override CreateParams CreateParams
    {
        get
        {
            var p = base.CreateParams;
            p.ExStyle |= 0x80000 | 0x8 | 0x80 | 0x8000000;
            return p;
        }
    }

    int S(float v) => (int)Math.Round(v * scale);

    public int Tall => art?.Height ?? 0;
    public int Wide => art?.Width ?? 0;
    public int Shade => shade;
    public bool East => right;

    static Font Pick(string[] names, float size, FontStyle style)
    {
        foreach (var name in names)
        {
            using var f = new Font(name, size, style, GraphicsUnit.Pixel);
            if (f.Name == name) return new Font(name, size, style, GraphicsUnit.Pixel);
        }
        return new Font(FontFamily.GenericSansSerif, size, style, GraphicsUnit.Pixel);
    }

    Bitmap Draw(Image? face)
    {
        var (tint, name) = Apps.TryGetValue(Pop.App, out var a) ? a : Apps["alert"];
        using var head = Pick(new[] { "Bahnschrift SemiBold", "Bahnschrift", "Segoe UI Semibold" }, S(15.5f), FontStyle.Regular);
        using var small = Pick(new[] { "Segoe UI Variable Text", "Segoe UI" }, S(12), FontStyle.Regular);
        using var text = Pick(new[] { "Segoe UI Variable Text", "Segoe UI" }, S(13.5f), FontStyle.Regular);
        var wide = S(372);
        var pad = S(15);
        var dot = S(40);
        var left = pad + dot + S(12);
        var room = wide - left - pad;
        using var measure = Graphics.FromHwnd(IntPtr.Zero);
        var flags = new StringFormat(StringFormatFlags.LineLimit) { Trimming = StringTrimming.EllipsisWord };
        var line = small.GetHeight(measure);
        var body = Pop.Body == "" ? 0 : Math.Min(measure.MeasureString(Pop.Body, text, room, flags).Height, text.GetHeight(measure) * 2 + 1);
        var tall = (int)Math.Ceiling(Math.Max(dot, head.GetHeight(measure) + (Pop.Sub == "" ? 0 : line + S(1)) + (body > 0 ? body + S(3) : 0))) + pad * 2;
        var map = new Bitmap(wide + shade * 2, tall + shade * 2, PixelFormat.Format32bppArgb);
        using var g = Graphics.FromImage(map);
        g.SmoothingMode = SmoothingMode.AntiAlias;
        g.TextRenderingHint = TextRenderingHint.AntiAliasGridFit;
        g.InterpolationMode = InterpolationMode.HighQualityBicubic;
        var box = new RectangleF(shade, shade, wide, tall);
        for (var i = 0; i < 9; i++)
        {
            using var glow = Round(RectangleF.Inflate(new RectangleF(box.X, box.Y + S(5), box.Width, box.Height), i * scale * 1.6f, i * scale * 1.6f), S(12) + i * scale);
            using var fill = new SolidBrush(Color.FromArgb(13 - i, 0, 0, 0));
            g.FillPath(fill, glow);
        }
        using (var shape = Round(box, S(12)))
        {
            using var fill = new SolidBrush(Panel);
            g.FillPath(fill, shape);
            using var pen = new Pen(Edge, Math.Max(1, scale));
            g.DrawPath(pen, shape);
        }
        var spot = new RectangleF(box.X + pad, box.Y + pad, dot, dot);
        if (Pop.App == "alert")
        {
            using var fill = new SolidBrush(Color.FromArgb(44, tint));
            g.FillEllipse(fill, spot);
            Glyph(g, Pop.Face, spot, tint);
        }
        else if (face != null)
        {
            using var ring = new GraphicsPath();
            ring.AddEllipse(spot);
            g.SetClip(ring);
            g.DrawImage(face, spot);
            g.ResetClip();
        }
        else
        {
            using var fill = new SolidBrush(Color.FromArgb(52, tint));
            g.FillEllipse(fill, spot);
            using var mark = Pick(new[] { "Bahnschrift SemiBold", "Segoe UI Semibold" }, S(18), FontStyle.Regular);
            using var ink = new SolidBrush(tint);
            var letter = (Pop.Title.Trim().FirstOrDefault(char.IsLetterOrDigit) is var c and not '\0' ? c : '•').ToString().ToUpperInvariant();
            g.DrawString(letter, mark, ink, spot, new StringFormat { Alignment = StringAlignment.Center, LineAlignment = StringAlignment.Center });
        }
        if (Pop.App != "alert")
        {
            var badge = new RectangleF(spot.Right - S(13), spot.Bottom - S(13), S(16), S(16));
            using var rim = new SolidBrush(Color.FromArgb(255, 9, 13, 20));
            g.FillEllipse(rim, RectangleF.Inflate(badge, S(2), S(2)));
            using var fill = new SolidBrush(tint);
            g.FillEllipse(fill, badge);
        }
        var x = box.X + left;
        var y = box.Y + pad - S(2);
        using (var soft = new SolidBrush(Soft))
        {
            var label = Pop.App == "alert" ? "" : name;
            var labelWidth = label == "" ? 0 : g.MeasureString(label, small).Width;
            using var ink = new SolidBrush(Ink);
            g.DrawString(Pop.Title, head, ink, new RectangleF(x, y, room - labelWidth - S(8), head.GetHeight(g) + 2), new StringFormat(StringFormatFlags.NoWrap) { Trimming = StringTrimming.EllipsisCharacter });
            if (label != "") g.DrawString(label, small, soft, box.Right - pad - labelWidth + S(3), y + S(3));
            y += head.GetHeight(g) + S(1);
            if (Pop.Sub != "")
            {
                g.DrawString(Pop.Sub, small, soft, new RectangleF(x, y, room, line + 2), new StringFormat(StringFormatFlags.NoWrap) { Trimming = StringTrimming.EllipsisCharacter });
                y += line + S(1);
            }
        }
        if (body > 0)
        {
            using var ink = new SolidBrush(Color.FromArgb(225, Ink));
            g.DrawString(Pop.Body, text, ink, new RectangleF(x, y + S(2), room, body + 1), flags);
        }
        return map;
    }

    void Glyph(Graphics g, string kind, RectangleF spot, Color tint)
    {
        var state = g.Save();
        g.TranslateTransform(spot.X + spot.Width / 2, spot.Y + spot.Height / 2);
        g.ScaleTransform(scale, scale);
        using var pen = new Pen(tint, 1.8f) { StartCap = LineCap.Round, EndCap = LineCap.Round, LineJoin = LineJoin.Round };
        using var ink = new SolidBrush(tint);
        switch (kind)
        {
            case "quake":
                g.DrawLines(pen, new PointF[] { new(-11, 0), new(-6, 0), new(-3.5f, -8), new(0.5f, 8), new(3.5f, -4), new(5.5f, 0), new(11, 0) });
                break;
            case "iss":
                g.FillRectangle(ink, -2.5f, -3, 5, 6);
                g.DrawLine(pen, -5, 0, 5, 0);
                g.DrawRectangle(pen, -12, -5.5f, 6, 11);
                g.DrawRectangle(pen, 6, -5.5f, 6, 11);
                break;
            case "aurora":
                for (var i = -1; i <= 1; i++)
                    g.DrawBezier(pen, i * 6.5f, -9, i * 6.5f + 4, -4, i * 6.5f - 4, 3, i * 6.5f + 1, 9);
                break;
            case "plane":
                g.DrawPolygon(pen, new PointF[] { new(0, -10), new(10, 8), new(-10, 8) });
                g.DrawLine(pen, 0, -3, 0, 2.5f);
                g.FillEllipse(ink, -1.3f, 4.2f, 2.6f, 2.6f);
                break;
            default:
                using (var bell = new GraphicsPath())
                {
                    bell.AddArc(-6.5f, -9, 13, 13, 180, 180);
                    bell.AddLine(6.5f, -2.5f, 8, 5);
                    bell.AddLine(8, 5, -8, 5);
                    bell.CloseFigure();
                    g.DrawPath(pen, bell);
                }
                g.DrawArc(pen, -2.5f, 5.5f, 5, 4, 0, 180);
                break;
        }
        g.Restore(state);
    }

    static GraphicsPath Round(RectangleF r, float radius)
    {
        var d = radius * 2;
        var p = new GraphicsPath();
        p.AddArc(r.X, r.Y, d, d, 180, 90);
        p.AddArc(r.Right - d, r.Y, d, d, 270, 90);
        p.AddArc(r.Right - d, r.Bottom - d, d, d, 0, 90);
        p.AddArc(r.X, r.Bottom - d, d, d, 90, 90);
        p.CloseFigure();
        return p;
    }

    public void Put(int x, int y, float alpha)
    {
        if (art == null || !IsHandleCreated) return;
        var screen = GetDC(IntPtr.Zero);
        var dc = CreateCompatibleDC(screen);
        if (picture == IntPtr.Zero) picture = art.GetHbitmap(Color.FromArgb(0));
        var old = SelectObject(dc, picture);
        var at = new Spot { X = x, Y = y };
        var size = new Spot { X = art.Width, Y = art.Height };
        var from = new Spot();
        var blend = new Blend { Op = 0, Flags = 0, Alpha = (byte)Math.Clamp(alpha * 255, 0, 255), Format = 1 };
        UpdateLayeredWindow(Handle, screen, ref at, ref size, dc, ref from, 0, ref blend, 2);
        SelectObject(dc, old);
        DeleteDC(dc);
        ReleaseDC(IntPtr.Zero, screen);
    }

    protected override void Dispose(bool disposing)
    {
        if (picture != IntPtr.Zero) DeleteObject(picture);
        picture = IntPtr.Zero;
        art?.Dispose();
        art = null;
        base.Dispose(disposing);
    }
}

static class Toaster
{
    const int Stay = 3000;
    const int In = 460;
    const int Out = 280;
    static readonly List<Toast> live = new();
    static readonly System.Windows.Forms.Timer clock = new() { Interval = 15 };
    static readonly HttpClient Http = new() { Timeout = TimeSpan.FromSeconds(3) };
    static Rectangle area;
    static float scale = 1;

    [System.Runtime.InteropServices.DllImport("shcore")]
    static extern int GetDpiForMonitor(IntPtr monitor, int type, out uint x, out uint y);

    [System.Runtime.InteropServices.DllImport("user32")]
    static extern IntPtr MonitorFromPoint(Point p, int flags);

    public static event Action<Pop>? Picked;

    static Toaster()
    {
        clock.Tick += (_, _) => Step();
        Http.DefaultRequestHeaders.UserAgent.ParseAdd(Updates.Agent);
    }

    static async Task<Image?> Face(string url)
    {
        try
        {
            if (url.StartsWith("https://faces.local/"))
            {
                var file = Path.GetFullPath(Path.Combine(Telegram.Faces, url["https://faces.local/".Length..].Split('?')[0]));
                return file.StartsWith(Path.GetFullPath(Telegram.Faces)) && File.Exists(file) ? Image.FromStream(new MemoryStream(await File.ReadAllBytesAsync(file))) : null;
            }
            if (!Uri.TryCreate(url, UriKind.Absolute, out var u) || u.Scheme != "https") return null;
            if (!(u.Host == "cdn.discordapp.com" || u.Host.EndsWith(".steamstatic.com") || u.Host.EndsWith(".akamaihd.net"))) return null;
            return Image.FromStream(new MemoryStream(await Http.GetByteArrayAsync(u)));
        }
        catch
        {
            return null;
        }
    }

    public static async void Show(Pop pop, Screen screen, int corner)
    {
        using var face = pop.Face == "" || pop.App == "alert" ? null : await Face(pop.Face);
        area = screen.WorkingArea;
        scale = GetDpiForMonitor(MonitorFromPoint(new Point(area.Left + area.Width / 2, area.Top + area.Height / 2), 2), 0, out var dpi, out _) == 0 ? dpi / 96f : 1;
        if (live.Count > 0 && (live[0].East != (corner % 2 == 1) || live[0].Up != (corner < 2))) foreach (var old in live) old.Leaving = Environment.TickCount64;
        var t = new Toast(pop, face, corner, scale);
        t.Picked += p => Picked?.Invoke(p);
        foreach (var old in live.Where(o => o.Leaving == 0).Skip(2)) old.Leaving = Environment.TickCount64;
        live.Insert(0, t);
        Arrange();
        t.Y = t.Goal + (t.Up ? -1 : 1) * 34 * scale;
        t.Show();
        Place(t, 0);
        clock.Start();
    }

    static void Arrange()
    {
        var gap = 10 * scale;
        var offset = 0f;
        foreach (var t in live)
        {
            t.Goal = t.Up ? area.Top + 14 * scale - t.Shade + offset : area.Bottom - 14 * scale + t.Shade - t.Tall - offset;
            if (t.Leaving == 0) offset += t.Tall - t.Shade * 2 + gap;
        }
    }

    static float Back(float t)
    {
        const float c = 1.9f;
        t -= 1;
        return 1 + (c + 1) * t * t * t + c * t * t;
    }

    static void Place(Toast t, float alpha)
    {
        var x = t.East ? area.Right - 14 * scale + t.Shade - t.Wide : area.Left + 14 * scale - t.Shade;
        t.Put((int)x, (int)Math.Round(t.Y), alpha);
    }

    static void Step()
    {
        var now = Environment.TickCount64;
        foreach (var t in live.ToList())
        {
            var age = now - t.Born;
            if (t.Over) t.Held = now;
            if (t.Leaving == 0 && !t.Over && age > In + Stay && now - t.Held > 1500) t.Leaving = now;
            float alpha;
            if (t.Leaving > 0)
            {
                var k = Math.Clamp((now - t.Leaving) / (float)Out, 0, 1);
                alpha = 1 - k * k;
                t.Y += (t.Up ? -1 : 1) * 1.2f * scale * k;
                if (k >= 1)
                {
                    live.Remove(t);
                    t.Close();
                    t.Dispose();
                    Arrange();
                    continue;
                }
            }
            else
            {
                var k = Math.Clamp(age / (float)In, 0, 1);
                alpha = Math.Min(1, age / 200f);
                var from = t.Goal + (t.Up ? -1 : 1) * 34 * scale;
                t.Y = k < 1 ? from + (t.Goal - from) * Back(k) : t.Y + (t.Goal - t.Y) * 0.25f;
            }
            Place(t, alpha);
        }
        if (live.Count == 0) clock.Stop();
    }
}

static class Quiet
{
    [DllImport("shell32")]
    static extern int SHQueryUserNotificationState(out int state);

    [DllImport("ntdll")]
    static extern int NtQueryWnfStateData(ref ulong name, IntPtr type, IntPtr scope, out uint stamp, out uint data, ref uint size);

    public static bool Busy() => SHQueryUserNotificationState(out var state) == 0 && state is 1 or 2 or 3 or 4;

    public static bool Focus()
    {
        try
        {
            var name = 0x0D83063EA3BF1C75UL;
            var size = 4u;
            return NtQueryWnfStateData(ref name, IntPtr.Zero, IntPtr.Zero, out _, out var data, ref size) == 0 && size >= 4 && data != 0;
        }
        catch
        {
            return false;
        }
    }

    public static bool Hours(int from, int to)
    {
        var h = DateTime.Now.Hour;
        return from == to || (from < to ? h >= from && h < to : h >= from || h < to);
    }
}
