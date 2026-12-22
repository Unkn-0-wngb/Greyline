using System.Diagnostics;
using System.Runtime.InteropServices;

namespace Wallpaper;

static class Audio
{
    static readonly object gate = new();
    static List<ISimpleAudioVolume> known = new();
    static string knownFor = "";
    static long looked;

    public static (int Level, bool Muted)? Get(string process)
    {
        try
        {
            if (Find(process).FirstOrDefault() is not { } first) return null;
            first.GetMasterVolume(out var level);
            first.GetMute(out var muted);
            return ((int)Math.Round(level * 100), muted);
        }
        catch (COMException)
        {
            looked = 0;
            return null;
        }
    }

    public static void Set(string process, int level) => Each(process, v =>
    {
        v.SetMasterVolume(Math.Clamp(level, 0, 100) / 100f, Guid.Empty);
        v.SetMute(level == 0, Guid.Empty);
    });

    public static void Mute(string process, bool on) => Each(process, v => v.SetMute(on, Guid.Empty));

    static void Each(string process, Action<ISimpleAudioVolume> change)
    {
        try { Find(process).ForEach(change); } catch (COMException) { looked = 0; }
    }

    static List<ISimpleAudioVolume> Find(string process)
    {
        if (process == "") return new();
        lock (gate)
        {
            if (process == knownFor && Environment.TickCount64 - looked < (known.Count > 0 ? 15000 : 2000)) return known;
            knownFor = process;
            looked = Environment.TickCount64;
            return known = Search(Process.GetProcessesByName(process).Select(p => (uint)p.Id).ToHashSet());
        }
    }

    static List<ISimpleAudioVolume> Search(HashSet<uint> ids)
    {
        var found = new List<(bool Active, ISimpleAudioVolume Volume)>();
        if (ids.Count == 0) return new();
        ((IMMDeviceEnumerator)new MMDeviceEnumerator()).EnumAudioEndpoints(0, 1, out var devices);
        devices.GetCount(out var count);
        for (uint i = 0; i < count; i++)
        {
            devices.Item(i, out var device);
            device.Activate(typeof(IAudioSessionManager2).GUID, 23, IntPtr.Zero, out var manager);
            ((IAudioSessionManager2)manager).GetSessionEnumerator(out var sessions);
            sessions.GetCount(out var all);
            for (var j = 0; j < all; j++)
            {
                sessions.GetSession(j, out var session);
                if (session.GetProcessId(out var pid) < 0 || !ids.Contains(pid)) continue;
                session.GetState(out var state);
                if (state != 2) found.Add((state == 1, (ISimpleAudioVolume)session));
            }
        }
        return found.OrderByDescending(f => f.Active).Select(f => f.Volume).ToList();
    }

    [ComImport, Guid("BCDE0395-E52F-467C-8E3D-C4579291692E")]
    class MMDeviceEnumerator { }

    [ComImport, Guid("A95664D2-9614-4F35-A746-DE8DB63617E6"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IMMDeviceEnumerator
    {
        void EnumAudioEndpoints(int flow, int states, out IMMDeviceCollection devices);
    }

    [ComImport, Guid("0BD7A1BE-7A1A-44DB-8397-CC5392387B5E"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IMMDeviceCollection
    {
        void GetCount(out uint count);
        void Item(uint index, out IMMDevice device);
    }

    [ComImport, Guid("D666063F-1587-4E43-81F1-B948E807363F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IMMDevice
    {
        void Activate([MarshalAs(UnmanagedType.LPStruct)] Guid id, int context, IntPtr options, [MarshalAs(UnmanagedType.IUnknown)] out object result);
    }

    [ComImport, Guid("77AA99A0-1BD6-484F-8BC7-2C654C9A9B6F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IAudioSessionManager2
    {
        void GetAudioSessionControl(IntPtr group, int flags, out IntPtr control);
        void GetSimpleAudioVolume(IntPtr group, int flags, out IntPtr volume);
        void GetSessionEnumerator(out IAudioSessionEnumerator sessions);
    }

    [ComImport, Guid("E2F5BB11-0570-40CA-ACDD-3AA01277DEE8"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IAudioSessionEnumerator
    {
        void GetCount(out int count);
        void GetSession(int index, out IAudioSessionControl2 session);
    }

    [ComImport, Guid("BFB7FF88-7239-4FC9-8FA2-07C950BE9C6D"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IAudioSessionControl2
    {
        void GetState(out int state);
        void GetDisplayName(out IntPtr name);
        void SetDisplayName(IntPtr name, IntPtr context);
        void GetIconPath(out IntPtr path);
        void SetIconPath(IntPtr path, IntPtr context);
        void GetGroupingParam(out Guid group);
        void SetGroupingParam(IntPtr group, IntPtr context);
        void RegisterAudioSessionNotification(IntPtr events);
        void UnregisterAudioSessionNotification(IntPtr events);
        void GetSessionIdentifier(out IntPtr id);
        void GetSessionInstanceIdentifier(out IntPtr id);
        [PreserveSig] int GetProcessId(out uint pid);
    }

    [ComImport, Guid("87CE5498-68D6-44E5-9215-6DA47EF883D8"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface ISimpleAudioVolume
    {
        void SetMasterVolume(float level, [MarshalAs(UnmanagedType.LPStruct)] Guid context);
        void GetMasterVolume(out float level);
        void SetMute([MarshalAs(UnmanagedType.Bool)] bool mute, [MarshalAs(UnmanagedType.LPStruct)] Guid context);
        void GetMute([MarshalAs(UnmanagedType.Bool)] out bool mute);
    }
}
