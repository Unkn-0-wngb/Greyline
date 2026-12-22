using System.Net;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;
using SteamKit2;
using SteamKit2.Authentication;
using SteamKit2.Internal;

namespace Wallpaper;

class Pal
{
    public string Name = "";
    public string Avatar = "";
    public string State = "offline";
    public EPersonaState Status;
    public bool Known;
    public string Game = "";
    public uint App;
    public long Since;
    public bool Phone;
}

class Steam
{
    const uint LoginId = 0x57414C4C;
    static readonly byte[] Salt = Encoding.UTF8.GetBytes("Wallpaper.Steam");
    static readonly string KeyFile = Path.Combine(Config.DataDir, "steam.key");
    static readonly HttpClient Http = Create();
    static readonly EResult[] Refused = { EResult.InvalidPassword, EResult.AccessDenied, EResult.Expired, EResult.Revoked, EResult.InvalidSignature, EResult.AccountLogonDenied, EResult.AccountDisabled, EResult.AccountNotFound };

    readonly SteamClient client = new();
    readonly CallbackManager manager;
    readonly SteamUser user;
    readonly SteamFriends friends;
    readonly FriendMessages chats;
    readonly Dictionary<ulong, Pal> live = new();
    readonly Dictionary<ulong, Pal> outside = new();
    readonly HashSet<ulong> mates = new();
    readonly Dictionary<string, long> noticed = new();
    readonly object gate = new();
    readonly System.Threading.Timer later;
    readonly System.Threading.Timer poll;
    HashSet<ulong> chosen = new();
    TaskCompletionSource? linked;
    string account = "";
    string token = "";
    string guard = "";
    int failures;
    bool stopped;
    bool online;
    long onlineAt;
    bool retrying;
    DateTime asked;

    public event Action<string>? Received;
    public event Action? Changed;

    public string? Name { get; private set; }
    public SteamID? Me { get; private set; }
    public bool Saved => File.Exists(KeyFile);

    public Steam()
    {
        manager = new CallbackManager(client);
        user = client.GetHandler<SteamUser>()!;
        friends = client.GetHandler<SteamFriends>()!;
        var unified = client.GetHandler<SteamUnifiedMessages>()!;
        chats = unified.CreateService<FriendMessages>();
        unified.CreateService<FriendMessagesClient>();
        later = new(_ => Changed?.Invoke());
        poll = new(_ => _ = Look());

        manager.Subscribe<SteamClient.ConnectedCallback>(_ => OnConnected());
        manager.Subscribe<SteamClient.DisconnectedCallback>(_ => OnDisconnected());
        manager.Subscribe<SteamUser.LoggedOnCallback>(OnLoggedOn);
        manager.Subscribe<SteamUser.LoggedOffCallback>(e => Lost(e.Result));
        manager.Subscribe<SteamUser.AccountInfoCallback>(e =>
        {
            Name = e.PersonaName;
            Soon();
        });
        manager.Subscribe<SteamFriends.FriendsListCallback>(OnFriends);
        manager.Subscribe<SteamFriends.PersonaStateCallback>(OnPersona);
        manager.SubscribeServiceNotification<FriendMessagesClient, CFriendMessages_IncomingMessage_Notification>(e => OnMessage(e.Body));
        manager.SubscribeServiceNotification<FriendMessagesClient, CFriendMessages_AckMessage_Notification>(e => OnRead(e.Body));

        new Thread(() =>
        {
            while (!stopped)
            {
                try { manager.RunWaitCallbacks(TimeSpan.FromSeconds(1)); }
                catch (Exception e) { Program.Log("Steam " + e.Message); }
            }
        }) { IsBackground = true, Name = "Steam" }.Start();
    }

    static HttpClient Create()
    {
        var c = new HttpClient { Timeout = TimeSpan.FromSeconds(20) };
        c.DefaultRequestHeaders.UserAgent.ParseAdd(Updates.Agent);
        return c;
    }

    public void Start()
    {
        poll.Change(TimeSpan.FromSeconds(5), TimeSpan.FromMinutes(2));
        if (!Saved || stopped) return;
        try
        {
            using var key = JsonDocument.Parse(Unprotect(File.ReadAllBytes(KeyFile)));
            account = key.RootElement.GetProperty("account").GetString() ?? "";
            token = key.RootElement.GetProperty("token").GetString() ?? "";
            guard = key.RootElement.TryGetProperty("guard", out var g) ? g.GetString() ?? "" : "";
        }
        catch (Exception e) when (e is CryptographicException or JsonException or KeyNotFoundException or IOException)
        {
            Program.Log("Steam key " + e.Message);
            Forget();
            return;
        }
        Connect();
    }

    public void Stop()
    {
        stopped = true;
        poll.Dispose();
        later.Dispose();
        try { client.Disconnect(); } catch { }
    }

    public void Watch(IEnumerable<string> ids)
    {
        lock (gate) chosen = ids.Select(i => ulong.TryParse(i, out var n) ? n : 0).Where(n => n != 0).ToHashSet();
        Ask();
        _ = Look();
    }

    void Ask()
    {
        List<SteamID> ids;
        lock (gate) ids = chosen.Select(i => new SteamID(i)).ToList();
        if (online && ids.Count > 0) friends.RequestFriendInfo(ids, EClientPersonaStateFlag.PlayerName | EClientPersonaStateFlag.Presence | EClientPersonaStateFlag.LastSeen | EClientPersonaStateFlag.GameExtraInfo);
    }

    void Connect()
    {
        if (stopped || client.IsConnected) return;
        linked ??= new(TaskCreationOptions.RunContinuationsAsynchronously);
        client.Connect();
    }

    async Task Linked()
    {
        if (client.IsConnected && linked == null) return;
        Connect();
        var wait = linked!.Task;
        if (await Task.WhenAny(wait, Task.Delay(20000)) != wait) throw new TimeoutException();
    }

    void OnConnected()
    {
        linked?.TrySetResult();
        linked = null;
        if (token == "") return;
        user.LogOn(new SteamUser.LogOnDetails
        {
            Username = account,
            AccessToken = token,
            ShouldRememberPassword = true,
            LoginID = LoginId,
            MachineName = "Greyline",
            ChatMode = SteamUser.ChatMode.NewSteamChat,
            ClientOSType = EOSType.Win11,
        });
    }

    void OnDisconnected()
    {
        var was = online;
        online = false;
        Name = null;
        if (was) Soon();
        if (linked != null && token == "") return;
        Retry();
    }

    async void Retry()
    {
        if (retrying || stopped || token == "") return;
        retrying = true;
        await Task.Delay(TimeSpan.FromSeconds(Math.Min(300, 5 << Math.Min(failures++, 6))));
        retrying = false;
        if (!client.IsConnected) Connect();
        else if (!online) OnConnected();
    }

    void Lost(EResult result)
    {
        online = false;
        Name = null;
        if (Refused.Contains(result))
        {
            Program.Log("Steam signed out: " + result);
            Forget();
        }
        else Soon();
        try { client.Disconnect(); } catch { }
    }

    async void OnLoggedOn(SteamUser.LoggedOnCallback e)
    {
        if (e.Result != EResult.OK)
        {
            Program.Log("Steam log on " + e.Result);
            Lost(e.Result);
            return;
        }
        failures = 0;
        online = true;
        onlineAt = Environment.TickCount64;
        Me = e.ClientSteamID;
        friends.SetPersonaState(EPersonaState.Invisible);
        Ask();
        Soon();
        await CatchUp();
        try
        {
            var renewed = await client.Authentication.GenerateAccessTokenForAppAsync(Me!, token, true);
            if (!string.IsNullOrEmpty(renewed.RefreshToken) && renewed.RefreshToken != token)
            {
                token = renewed.RefreshToken;
                Keep();
            }
        }
        catch (Exception x) when (x is AuthenticationException or TaskCanceledException or AsyncJobFailedException) { }
    }

    void OnFriends(SteamFriends.FriendsListCallback e)
    {
        lock (gate)
        {
            if (!e.Incremental) mates.Clear();
            foreach (var f in e.FriendList)
            {
                if (!f.SteamID.IsIndividualAccount) continue;
                if (f.Relationship == EFriendRelationship.Friend) mates.Add(f.SteamID);
                else mates.Remove(f.SteamID);
            }
        }
        Soon();
    }

    void OnPersona(SteamFriends.PersonaStateCallback e)
    {
        ulong id = e.FriendID;
        if (Me != null && id == Me.ConvertToUInt64())
        {
            if (!string.IsNullOrEmpty(e.Name)) Name = e.Name;
            return;
        }
        if (!e.FriendID.IsIndividualAccount) return;
        object? news = null;
        lock (gate)
        {
            var p = live.TryGetValue(id, out var had) ? had : live[id] = new Pal();
            var was = (p.Known, p.State, p.App, p.Game);
            var flags = e.StatusFlags;
            if (flags.HasFlag(EClientPersonaStateFlag.PlayerName) && !string.IsNullOrEmpty(e.Name)) p.Name = e.Name;
            if (flags.HasFlag(EClientPersonaStateFlag.Presence) || flags.HasFlag(EClientPersonaStateFlag.Status))
            {
                if (e.AvatarHash is { Length: > 0 } hash) p.Avatar = Face(Convert.ToHexString(hash).ToLowerInvariant());
                p.Status = e.State;
                p.Phone = e.StateFlags.HasFlag(SteamKit2.EPersonaStateFlag.ClientTypeMobile);
                p.Known = true;
            }
            if (flags.HasFlag(EClientPersonaStateFlag.GameExtraInfo))
            {
                p.App = e.GameAppID;
                p.Game = e.GameName ?? "";
            }
            if (flags.HasFlag(EClientPersonaStateFlag.LastSeen) && e.LastLogOff > DateTime.UnixEpoch) p.Since = new DateTimeOffset(e.LastLogOff).ToUnixTimeMilliseconds();
            p.State = p.Status switch
            {
                EPersonaState.Offline or EPersonaState.Invisible => "offline",
                _ when p.App != 0 || p.Game != "" => "game",
                EPersonaState.Busy => "busy",
                EPersonaState.Away or EPersonaState.Snooze => "away",
                _ => "online",
            };
            if (p.Game == "" && p.App != 0) p.Game = Games.Name(p.App) ?? "";
            if (!chosen.Contains(id)) return;
            if (was.Known && online && Environment.TickCount64 - onlineAt > 60000) news = Notice(id, p, was.State, was.App, was.Game);
        }
        if (news != null) Post(news);
        Soon();
    }

    object? Notice(ulong id, Pal p, string state, uint app, string game)
    {
        var playing = p.State == "game" && (p.App != 0 ? p.App != app : p.Game != "" && p.Game != game);
        var what = playing ? (p.Game != "" ? "Started playing " + p.Game : "Started a game") : state == "offline" && p.State != "offline" ? "Came online" : null;
        if (what == null) return null;
        var key = id + (playing ? ":" + p.App + p.Game : ":on");
        var now = Environment.TickCount64;
        if (noticed.TryGetValue(key, out var at) && now - at < 15 * 60000) return null;
        noticed[key] = now;
        return new { t = "notify", kind = "activity", app = "steam", id = id.ToString(), title = p.Name, sub = what, state = playing ? "game" : "online", avatar = p.Avatar, at = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds(), link = "steam://friends/message/" + id };
    }

    static string Face(string hash) => $"https://avatars.akamai.steamstatic.com/{(hash.Trim('0') == "" ? "fef49e7fa7e1997310d705b2a6158ff8dc1cdfeb" : hash)}_full.jpg";

    void Soon() => later.Change(400, Timeout.Infinite);

    public object Panel(IEnumerable<string> ids)
    {
        lock (gate)
        {
            var list = new List<object>();
            foreach (var text in ids)
            {
                if (!ulong.TryParse(text, out var id)) continue;
                var p = online && live.TryGetValue(id, out var l) && l.Known && l.Name != "" ? l : outside.TryGetValue(id, out var o) ? o : null;
                if (p != null && p.Game == "" && p.App != 0) p.Game = Games.Name(p.App) ?? "";
                list.Add(new { id = text, name = p?.Name ?? "", avatar = p?.Avatar ?? "", state = p?.State ?? "", game = p?.Game ?? "", since = p?.Since ?? 0, phone = p?.Phone ?? false });
            }
            return new { me = Name ?? "", saved = Saved, live = online, friends = list };
        }
    }

    public object Everyone()
    {
        lock (gate)
        {
            return mates.Select(id => (id, p: live.GetValueOrDefault(id)))
                .Where(x => x.p is { Name.Length: > 0 })
                .OrderBy(x => x.p!.Name, StringComparer.CurrentCultureIgnoreCase)
                .Select(x => new { id = x.id.ToString(), name = x.p!.Name, avatar = x.p.Avatar, state = x.p.State, game = x.p.Game })
                .ToList();
        }
    }

    public async Task Look()
    {
        if (online || stopped) return;
        List<ulong> todo;
        lock (gate)
        {
            if (DateTime.UtcNow - asked < TimeSpan.FromSeconds(50)) return;
            asked = DateTime.UtcNow;
            todo = chosen.ToList();
        }
        var changed = false;
        foreach (var id in todo)
        {
            try
            {
                var xml = await Http.GetStringAsync($"https://steamcommunity.com/profiles/{id}/?xml=1");
                var p = Profile(xml);
                if (p == null) continue;
                lock (gate) outside[id] = p;
                changed = true;
            }
            catch (Exception e) when (e is HttpRequestException or TaskCanceledException) { }
            await Task.Delay(700);
        }
        if (changed) Soon();
    }

    static Pal? Profile(string xml)
    {
        string Tag(string name, string text) => WebUtility.HtmlDecode(Regex.Match(text, $@"<{name}>\s*(?:<!\[CDATA\[)?(.*?)(?:\]\]>)?\s*</{name}>", RegexOptions.Singleline).Groups[1].Value.Trim());
        var name = Tag("steamID", xml);
        if (name == "") return null;
        var state = Tag("onlineState", xml);
        var message = Regex.Replace(Tag("stateMessage", xml), "<[^>]+>", " ");
        var playing = Regex.Match(xml, @"<inGameInfo>(.*?)</inGameInfo>", RegexOptions.Singleline);
        return new Pal
        {
            Name = name,
            Avatar = Tag("avatarFull", xml),
            Game = playing.Success ? Tag("gameName", playing.Groups[1].Value) : "",
            State = state == "in-game" || playing.Success ? "game" : state != "online" ? "offline" : message.StartsWith("Away") || message.StartsWith("Snooze") ? "away" : message.StartsWith("Busy") ? "busy" : "online",
        };
    }

    public async Task<CredentialsAuthSession> Begin(string name, string password, IAuthenticator guardian)
    {
        await Linked();
        return await client.Authentication.BeginAuthSessionViaCredentialsAsync(new AuthSessionDetails
        {
            Username = name,
            Password = password,
            IsPersistentSession = true,
            DeviceFriendlyName = "Greyline",
            PlatformType = EAuthTokenPlatformType.k_EAuthTokenPlatformType_SteamClient,
            ClientOSType = EOSType.Win11,
            GuardData = name.Equals(account, StringComparison.OrdinalIgnoreCase) && guard != "" ? guard : null,
            Authenticator = guardian,
        });
    }

    public async Task<QrAuthSession> BeginQr()
    {
        await Linked();
        return await client.Authentication.BeginAuthSessionViaQRAsync(new AuthSessionDetails
        {
            IsPersistentSession = true,
            DeviceFriendlyName = "Greyline",
            PlatformType = EAuthTokenPlatformType.k_EAuthTokenPlatformType_SteamClient,
            ClientOSType = EOSType.Win11,
        });
    }

    public void Finish(AuthPollResult result)
    {
        account = result.AccountName;
        token = result.RefreshToken;
        if (!string.IsNullOrEmpty(result.NewGuardData)) guard = result.NewGuardData;
        failures = 0;
        Keep();
        if (client.IsConnected) OnConnected();
        else Connect();
    }

    public void SignOut()
    {
        Forget();
        try { client.Disconnect(); } catch { }
    }

    void Keep()
    {
        try
        {
            Directory.CreateDirectory(Config.DataDir);
            File.WriteAllBytes(KeyFile + ".new", Protect(JsonSerializer.SerializeToUtf8Bytes(new { account, token, guard })));
            File.Move(KeyFile + ".new", KeyFile, true);
        }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException or CryptographicException)
        {
            Program.Log("Steam key " + e.Message);
        }
    }

    void Forget()
    {
        token = "";
        online = false;
        Name = null;
        try { File.Delete(KeyFile); } catch (IOException) { }
        lock (gate)
        {
            live.Clear();
            mates.Clear();
            asked = default;
        }
        Post(new { t = "notify", kind = "drop", app = "steam" });
        Soon();
        _ = Look();
    }

    static byte[] Protect(byte[] data) => ProtectedData.Protect(data, Salt, DataProtectionScope.CurrentUser);

    static byte[] Unprotect(byte[] data) => ProtectedData.Unprotect(data, Salt, DataProtectionScope.CurrentUser);

    void Post(object note) => Received?.Invoke(JsonSerializer.Serialize(note));

    static string Key(ulong id) => "st:" + id;

    static string Mid(uint time, uint ordinal) => ((ulong)time * 1000 + Math.Min(ordinal, 999u)).ToString();

    static ulong Who(uint account) => new SteamID(account, EUniverse.Public, EAccountType.Individual).ConvertToUInt64();

    public async Task CatchUp()
    {
        if (!online || Me == null) return;
        try
        {
            var sessions = await chats.GetActiveMessageSessions(new CFriendsMessages_GetActiveMessageSessions_Request { only_sessions_with_messages = true });
            if (sessions.Result != EResult.OK) return;
            var unread = sessions.Body.message_sessions.Where(s => s.unread_message_count > 0 && s.last_message > s.last_view && s.last_message > DateTimeOffset.UtcNow.AddDays(-7).ToUnixTimeSeconds()).ToList();
            Post(new { t = "notify", kind = "unread", app = "steam", ids = unread.Select(s => Key(Who(s.accountid_friend))) });
            foreach (var s in unread.OrderByDescending(s => s.last_message).Take(8))
            {
                var friend = Who(s.accountid_friend);
                var recent = await chats.GetRecentMessages(new CFriendMessages_GetRecentMessages_Request
                {
                    steamid1 = Me.ConvertToUInt64(),
                    steamid2 = friend,
                    count = Math.Min(s.unread_message_count, 5),
                    bbcode_format = true,
                });
                if (recent.Result != EResult.OK) continue;
                foreach (var m in recent.Body.messages.Where(m => m.accountid == s.accountid_friend && m.timestamp > s.last_view).OrderBy(m => m.timestamp).ThenBy(m => m.ordinal))
                    Show(friend, m.message, m.timestamp, m.ordinal);
            }
        }
        catch (Exception e) when (e is TaskCanceledException or AsyncJobFailedException)
        {
            Program.Log("Steam catch-up " + e.Message);
        }
    }

    void OnMessage(CFriendMessages_IncomingMessage_Notification m)
    {
        if (m.chat_entry_type != (int)EChatEntryType.ChatMsg && m.chat_entry_type != (int)EChatEntryType.InviteGame) return;
        if (m.local_echo) Post(new { t = "notify", kind = "clear", app = "steam", channel = Key(m.steamid_friend), mid = Mid(m.rtime32_server_timestamp, 999) });
        else Show(m.steamid_friend, m.chat_entry_type == (int)EChatEntryType.InviteGame && string.IsNullOrWhiteSpace(m.message) ? "Invited you to play" : m.message, m.rtime32_server_timestamp, m.ordinal);
    }

    void OnRead(CFriendMessages_AckMessage_Notification m) => Post(new { t = "notify", kind = "clear", app = "steam", channel = Key(m.steamid_partner), mid = Mid(m.timestamp, 999) });

    void Show(ulong friend, string text, uint time, uint ordinal)
    {
        Pal? p;
        lock (gate) p = live.GetValueOrDefault(friend) ?? outside.GetValueOrDefault(friend);
        var said = SteamText.Read(text, Games.Name);
        Post(new
        {
            t = "notify",
            app = "steam",
            at = time * 1000L,
            kind = "",
            channel = Key(friend),
            mid = Mid(time, ordinal),
            dm = true,
            title = NoteServer.Cut(p?.Name is { Length: > 0 } n ? n : "Steam friend", 80),
            sub = "Direct message",
            body = NoteServer.Cut(said.Body, 1000),
            alt = said.Alt,
            media = said.Media,
            mtype = said.Type,
            mw = said.W,
            mh = said.H,
            avatar = p?.Avatar ?? "",
            link = "steam://friends/message/" + friend,
            join = said.Lobby != 0 && said.App != 0 ? $"steam://joinlobby/{said.App}/{said.Lobby}/{friend}" : "",
        });
    }

    public void Read(string channel, string mid)
    {
        if (!online || !ulong.TryParse(channel[3..], out var friend) || !ulong.TryParse(mid, out var at)) return;
        chats.AckMessage(new CFriendMessages_AckMessage_Notification { steamid_partner = friend, timestamp = (uint)(at / 1000) });
    }

    public async Task Send(string channel, string text)
    {
        var done = false;
        try
        {
            if (online && ulong.TryParse(channel[3..], out var friend))
            {
                var sent = await chats.SendMessage(new CFriendMessages_SendMessage_Request
                {
                    steamid = friend,
                    chat_entry_type = (int)EChatEntryType.ChatMsg,
                    message = text.Replace("[", "\\["),
                    contains_bbcode = true,
                    echo_to_sender = true,
                });
                done = sent.Result == EResult.OK;
                if (done) chats.AckMessage(new CFriendMessages_AckMessage_Notification { steamid_partner = friend, timestamp = sent.Body.server_timestamp });
                else Program.Log("Steam send " + sent.Result);
            }
        }
        catch (Exception e) when (e is TaskCanceledException or AsyncJobFailedException)
        {
            Program.Log("Steam send " + e.Message);
        }
        Post(new { t = "notify", kind = done ? "sent" : "failed", app = "steam", id = channel });
    }
}
