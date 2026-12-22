using System.Collections.Concurrent;
using System.IO.Compression;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using TL;
using WTelegram;
using Message = TL.Message;

namespace Wallpaper;

class Telegram
{
    const long Service = 777000;
    static readonly byte[] Salt = Encoding.UTF8.GetBytes("Wallpaper.Telegram");
    static readonly string KeyFile = Path.Combine(Config.DataDir, "telegram.key");
    static readonly string SessionFile = Path.Combine(Config.DataDir, "telegram.session");
    public static readonly string Faces = Path.Combine(Config.DataDir, "faces");
    static readonly string Media = Path.Combine(Faces, "media");

    readonly ConcurrentDictionary<string, DateTime?> mutes = new();
    readonly HashSet<string> seen = new();
    readonly Queue<string> order = new();
    readonly object saving = new();
    Client? client;
    UpdateManager? manager;
    int apiId;
    string apiHash = "";
    long userId;
    int failures;
    bool stopped;
    bool retrying;

    public event Action<string>? Received;
    public event Action? Changed;

    public string? Name => client?.User is { } me ? NameOf(me) : null;
    public bool Saved => File.Exists(KeyFile);

    static Telegram() => Helpers.Log = (_, _) => { };

    public async Task Start()
    {
        if (!Saved || client != null || stopped) return;
        try
        {
            var key = JsonDocument.Parse(Unprotect(File.ReadAllBytes(KeyFile))).RootElement;
            apiId = key.GetProperty("id").GetInt32();
            apiHash = key.GetProperty("hash").GetString() ?? "";
            userId = key.GetProperty("user").GetInt64();
            Create();
            await client!.LoginUserIfNeeded(reloginOnFailedResume: false);
            Connected();
        }
        catch (Exception e) when (!stopped && e is RpcException { Code: 401 } or SignedOut or CryptographicException or KeyNotFoundException)
        {
            Program.Log("Telegram signed out: " + e.Message);
            Forget();
        }
        catch (Exception e)
        {
            Program.Log("Telegram " + e.Message);
            Retry();
        }
    }

    public async Task Refresh()
    {
        if (client?.User == null) return;
        try
        {
            await CatchUp();
        }
        catch (Exception e)
        {
            Program.Log("Telegram catch-up " + e.Message);
        }
    }

    public void Stop()
    {
        stopped = true;
        Drop();
    }

    public void Prepare(int id, string hash)
    {
        Drop();
        File.Delete(SessionFile);
        apiId = id;
        apiHash = hash;
        userId = 0;
        Create();
    }

    public void Cancel()
    {
        if (Saved) return;
        Drop();
        File.Delete(SessionFile);
    }

    public async Task<string?> SignIn(string value)
    {
        if (client == null) throw new InvalidOperationException("Start again from the API ID step");
        var next = await client.Login(value);
        if (next != null) return next;
        userId = client.UserId;
        File.WriteAllBytes(KeyFile, Protect(JsonSerializer.SerializeToUtf8Bytes(new { id = apiId, hash = apiHash, user = userId })));
        Connected();
        return null;
    }

    public async Task SignOut()
    {
        try
        {
            if (client?.User != null) await client.Auth_LogOut();
        }
        catch { }
        Forget();
    }

    void Create()
    {
        var session = File.Exists(SessionFile) ? Unprotect(File.ReadAllBytes(SessionFile)) : null;
        client = new Client(Ask, session, Save);
        client.OnOther += OnOther;
        manager = client.WithUpdateManager(OnUpdate);
    }

    string? Ask(string what) => what switch
    {
        "api_id" => apiId.ToString(),
        "api_hash" => apiHash,
        "user_id" => userId == 0 ? null : userId.ToString(),
        "device_model" => "Greyline",
        "system_version" => "Windows",
        "app_version" => "1.0",
        "phone_number" or "verification_code" or "password" or "first_name" or "last_name" or "email" or "email_verification_code" when Saved => throw new SignedOut(),
        _ => null,
    };

    void Save(byte[] session)
    {
        lock (saving)
        {
            try
            {
                Directory.CreateDirectory(Config.DataDir);
                File.WriteAllBytes(SessionFile + ".new", Protect(session));
                File.Move(SessionFile + ".new", SessionFile, true);
            }
            catch (Exception e)
            {
                Program.Log("Telegram session " + e.Message);
            }
        }
    }

    static byte[] Protect(byte[] data) => ProtectedData.Protect(data, Salt, DataProtectionScope.CurrentUser);

    static byte[] Unprotect(byte[] data) => ProtectedData.Unprotect(data, Salt, DataProtectionScope.CurrentUser);

    void Drop()
    {
        manager = null;
        client?.Dispose();
        client = null;
    }

    void Forget()
    {
        Drop();
        File.Delete(KeyFile);
        File.Delete(SessionFile);
        try { Directory.Delete(Faces, true); } catch { }
        mutes.Clear();
        Post(new { t = "notify", kind = "drop", app = "telegram" });
        Changed?.Invoke();
    }

    async void Retry()
    {
        if (retrying || stopped) return;
        retrying = true;
        Drop();
        await Task.Delay(TimeSpan.FromSeconds(Math.Min(300, 5 << Math.Min(failures++, 6))));
        retrying = false;
        await Start();
    }

    Task OnOther(IObject what)
    {
        if (what is ReactorError) Retry();
        return Task.CompletedTask;
    }

    void Connected()
    {
        failures = 0;
        Changed?.Invoke();
        _ = Refresh();
        try
        {
            foreach (var face in new DirectoryInfo(Faces).EnumerateFiles("*", SearchOption.AllDirectories))
                if (face.LastWriteTimeUtc < DateTime.UtcNow.AddDays(face.DirectoryName == Media ? -3 : -30)) face.Delete();
        }
        catch { }
    }

    async Task CatchUp()
    {
        if (client == null || manager == null) return;
        var dialogs = await client.Messages_GetDialogs(limit: 100);
        dialogs.CollectUsersChats(manager.Users, manager.Chats);
        var unread = new List<(Dialog Dialog, User User)>();
        foreach (var d in dialogs.Dialogs.OfType<Dialog>())
        {
            if (d.unread_count == 0 || dialogs.UserOrChat(d.peer) is not User u || u.id == Service || u.id == userId) continue;
            if (!await Muted(d.peer, u, d.notify_settings)) unread.Add((d, u));
        }
        Post(new { t = "notify", kind = "unread", app = "telegram", ids = unread.Select(x => Key(x.Dialog.peer)) });
        foreach (var (d, u) in unread.Take(8))
        {
            var history = await client.Messages_GetHistory(u.ToInputPeer(), limit: 3);
            foreach (var m in history.Messages.OfType<Message>().Reverse())
                if (m.id > d.read_inbox_max_id && m.date > DateTime.UtcNow.AddDays(-7)) await Show(m, history.UserOrChat);
        }
    }

    async Task OnUpdate(Update update)
    {
        if (manager is not { } known) return;
        try
        {
            switch (update)
            {
                case UpdateNewMessage { message: Message m } when DateTime.UtcNow - m.date < TimeSpan.FromMinutes(10):
                    await Show(m, known.UserOrChat);
                    break;
                case UpdateNewMessage { message: MessageService { action: MessageActionPhoneCall { reason: PhoneCallDiscardReasonMissed } call } s } when !s.flags.HasFlag(MessageService.Flags.out_):
                    await Show(known.UserOrChat, s.Peer, s.From, s.id, s.date, call.flags.HasFlag(MessageActionPhoneCall.Flags.video) ? "Missed video call" : "Missed call", true);
                    break;
                case UpdateEditMessage { message: Message m } when Seen(Key(m.Peer), m.id):
                    var pic = await Picture(m);
                    Post(new { t = "notify", kind = "edit", app = "telegram", channel = Key(m.Peer), mid = m.id.ToString(), body = NoteServer.Cut(pic == null ? Body(m) : Caption(m), 1000), alt = pic == null ? "" : Describe(m.media), media = pic?.Url, mtype = pic?.Type, mw = pic?.W, mh = pic?.H });
                    break;
                case UpdateDeleteChannelMessages d:
                    foreach (var id in d.messages) Deleted(Key(new PeerChannel { channel_id = d.channel_id }), id);
                    break;
                case UpdateDeleteMessages d:
                    foreach (var id in d.messages)
                        if (Owner(id) is { } key) Deleted(key, id);
                    break;
                case UpdateReadHistoryInbox r:
                    Post(new { t = "notify", kind = "clear", app = "telegram", channel = Key(r.peer), mid = r.max_id.ToString() });
                    break;
                case UpdateReadChannelInbox r:
                    Post(new { t = "notify", kind = "clear", app = "telegram", channel = Key(new PeerChannel { channel_id = r.channel_id }), mid = r.max_id.ToString() });
                    break;
                case UpdateNotifySettings:
                    mutes.Clear();
                    break;
            }
        }
        catch (Exception e)
        {
            Program.Log("Telegram update " + e.Message);
        }
    }

    Task Show(Message m, Func<Peer, IPeerInfo?> find) => m.flags.HasFlag(Message.Flags.out_) ? Task.CompletedTask : Show(find, m.Peer, m.From, m.id, m.date, Body(m), m.flags.HasFlag(Message.Flags.mentioned), m);

    async Task Show(Func<Peer, IPeerInfo?> find, Peer peer, Peer? from, int id, DateTime date, string body, bool mentioned, Message? m = null)
    {
        var chat = find(peer);
        var sender = from == null ? chat : find(from);
        if (chat == null || chat is Channel { IsGroup: false }) return;
        if (sender is User { id: Service }) return;
        if (!mentioned && await Muted(peer, chat)) return;
        var key = Key(peer);
        Remember(key, id);
        var pic = m == null ? null : await Picture(m);
        Post(new
        {
            t = "notify",
            app = "telegram",
            at = new DateTimeOffset(DateTime.SpecifyKind(date, DateTimeKind.Utc)).ToUnixTimeMilliseconds(),
            kind = "",
            channel = key,
            mid = id.ToString(),
            dm = chat is User,
            bot = chat is User { IsBot: true } || sender is User { IsBot: true },
            title = NoteServer.Cut(sender == null ? "Someone" : NameOf(sender), 80),
            sub = chat is User ? "Direct message" : NoteServer.Cut(NameOf(chat), 120),
            body = NoteServer.Cut(pic == null ? body : Caption(m!), 1000),
            alt = pic == null ? "" : Describe(m!.media),
            media = pic?.Url,
            mtype = pic?.Type,
            mw = pic?.W,
            mh = pic?.H,
            avatar = sender == null ? "" : await Face(sender),
        });
    }

    async Task<Pic?> Picture(Message m)
    {
        var job = Fetch(m);
        return await Task.WhenAny(job, Task.Delay(6000)) == job ? job.Result : null;
    }

    async Task<Pic?> Fetch(Message m)
    {
        if (client is not { } c) return null;
        try
        {
            switch (m.media)
            {
                case MessageMediaPhoto { photo: Photo p } x when !x.flags.HasFlag(MessageMediaPhoto.Flags.spoiler) && x.ttl_seconds == 0:
                    var sizes = p.sizes.Where(s => s is PhotoSize or PhotoSizeProgressive).OrderBy(s => Math.Max(s.Width, s.Height)).ToList();
                    var size = sizes.FirstOrDefault(s => Math.Max(s.Width, s.Height) >= 480) ?? sizes.LastOrDefault();
                    if (size == null) return null;
                    return await Save($"p{p.id}-{size.Type}.jpg", "photo", size.Width, size.Height, s => c.DownloadFileAsync(p, s, size));
                case MessageMediaDocument { document: Document d } x when !x.flags.HasFlag(MessageMediaDocument.Flags.spoiler) && x.ttl_seconds == 0:
                    var video = d.attributes.OfType<DocumentAttributeVideo>().FirstOrDefault();
                    var image = d.attributes.OfType<DocumentAttributeImageSize>().FirstOrDefault();
                    var thumb = d.thumbs?.Where(t => t is PhotoSize or PhotoSizeProgressive).MaxBy(t => t.Width * t.Height);
                    var (w, h) = video != null ? (video.w, video.h) : image != null ? (image.w, image.h) : (thumb?.Width ?? 0, thumb?.Height ?? 0);
                    if (d.attributes.Any(a => a is DocumentAttributeSticker))
                    {
                        if (d.mime_type is "image/webp" or "video/webm" && d.size < 1_000_000)
                            return await Save($"d{d.id}.{d.mime_type[6..]}", "sticker", w, h, s => c.DownloadFileAsync(d, s));
                        if (d.mime_type == "application/x-tgsticker" && d.size < 1_000_000)
                            return await Save($"d{d.id}.json", "sticker", w, h, async s =>
                            {
                                using var packed = new MemoryStream();
                                await c.DownloadFileAsync(d, packed);
                                packed.Position = 0;
                                using var json = new GZipStream(packed, CompressionMode.Decompress);
                                await json.CopyToAsync(s);
                            });
                        return thumb == null ? null : await Save($"t{d.id}.webp", "sticker", w, h, s => c.DownloadFileAsync(d, s, thumb));
                    }
                    if (d.attributes.Any(a => a is DocumentAttributeAnimated))
                    {
                        if (d.mime_type == "video/mp4" && d.size < 3_000_000)
                            return await Save($"d{d.id}.mp4", "gif", w, h, s => c.DownloadFileAsync(d, s));
                        return thumb == null ? null : await Save($"t{d.id}.jpg", "gif", w, h, s => c.DownloadFileAsync(d, s, thumb));
                    }
                    if (thumb == null) return null;
                    if (video != null)
                        return await Save($"t{d.id}.jpg", video.flags.HasFlag(DocumentAttributeVideo.Flags.round_message) ? "round" : "video", w, h, s => c.DownloadFileAsync(d, s, thumb));
                    if (d.mime_type?.StartsWith("image/") == true)
                        return await Save($"t{d.id}.jpg", "photo", w, h, s => c.DownloadFileAsync(d, s, thumb));
                    break;
            }
        }
        catch (Exception e)
        {
            Program.Log("Telegram media " + e.Message);
        }
        return null;
    }

    static async Task<Pic> Save(string name, string type, int w, int h, Func<Stream, Task> download)
    {
        var path = Path.Combine(Media, name);
        if (!File.Exists(path))
        {
            Directory.CreateDirectory(Media);
            var part = $"{path}.{Random.Shared.Next()}.part";
            try
            {
                await using (var file = File.Create(part)) await download(file);
                File.Move(part, path, true);
            }
            finally
            {
                File.Delete(part);
            }
        }
        return new Pic("https://faces.local/media/" + name, type, w, h);
    }

    void Deleted(string key, int id)
    {
        lock (seen)
            if (!seen.Remove(key + ":" + id)) return;
        Post(new { t = "notify", kind = "drop", app = "telegram", channel = key, mid = id.ToString() });
    }

    void Remember(string key, int id)
    {
        lock (seen)
        {
            if (!seen.Add(key + ":" + id)) return;
            order.Enqueue(key + ":" + id);
            while (order.Count > 400) seen.Remove(order.Dequeue());
        }
    }

    bool Seen(string key, int id)
    {
        lock (seen) return seen.Contains(key + ":" + id);
    }

    string? Owner(int id)
    {
        lock (seen)
        {
            var hit = seen.FirstOrDefault(k => k.EndsWith(":" + id) && !k.StartsWith("tg:c"));
            return hit?[..hit.LastIndexOf(':')];
        }
    }

    async Task<bool> Muted(Peer peer, IPeerInfo chat, PeerNotifySettings? known = null)
    {
        var own = await Until(Key(peer), async () => known ?? await client!.Account_GetNotifySettings(new InputNotifyPeer { peer = chat.ToInputPeer() }));
        var until = own ?? await Until(chat is User ? "users" : "chats", () => client!.Account_GetNotifySettings(chat is User ? new InputNotifyUsers() : new InputNotifyChats()));
        return until > DateTime.UtcNow;
    }

    async Task<DateTime?> Until(string key, Func<Task<PeerNotifySettings>> fetch)
    {
        if (mutes.TryGetValue(key, out var until)) return until;
        var settings = await fetch();
        until = settings.flags.HasFlag(PeerNotifySettings.Flags.has_mute_until) ? settings.mute_until : null;
        mutes[key] = until;
        return until;
    }

    async Task<string> Face(IPeerInfo peer)
    {
        var photo = peer switch { User u => u.photo?.photo_id, ChatBase c => c.Photo?.photo_id, _ => null };
        if (photo is not long id || client == null) return "";
        var name = $"{peer.ID}-{id}.jpg";
        var path = Path.Combine(Faces, name);
        try
        {
            if (!File.Exists(path))
            {
                using var data = new MemoryStream();
                if (await client.DownloadProfilePhotoAsync(peer, data) == 0) return "";
                Directory.CreateDirectory(Faces);
                await File.WriteAllBytesAsync(path, data.ToArray());
            }
            return "https://faces.local/" + name;
        }
        catch
        {
            return "";
        }
    }

    void Post(object note) => Received?.Invoke(JsonSerializer.Serialize(note));

    static string Key(Peer peer) => peer switch
    {
        PeerUser u => "tg:u" + u.user_id,
        PeerChat c => "tg:g" + c.chat_id,
        PeerChannel c => "tg:c" + c.channel_id,
        _ => "tg:" + peer.ID,
    };

    static string NameOf(IPeerInfo peer) => peer switch
    {
        User u when u.flags.HasFlag(User.Flags.deleted) => "Deleted account",
        User u => $"{u.first_name} {u.last_name}".Trim(),
        ChatBase c => c.Title,
        _ => "Someone",
    };

    IPeerInfo? Find(string key)
    {
        if (key.Length < 5 || !long.TryParse(key[4..], out var id)) return null;
        Peer peer = key[3] switch
        {
            'u' => new PeerUser { user_id = id },
            'g' => new PeerChat { chat_id = id },
            _ => new PeerChannel { channel_id = id },
        };
        return manager?.UserOrChat(peer);
    }

    public void Open(string key, int mid)
    {
        var link = Find(key) switch
        {
            { MainUsername: { } name } => "tg://resolve?domain=" + name,
            User { phone.Length: > 0 } u => "tg://resolve?phone=" + u.phone,
            Channel c => $"tg://privatepost?channel={c.id}&post={mid}",
            _ => "",
        };
        Apps.OpenTelegram(link, (key[3] switch { 'g' => "-", 'c' => "-100", _ => "" }) + key[4..]);
    }

    public async void Read(string key, int mid)
    {
        try
        {
            if (client is { } c && Find(key) is { } chat) await c.ReadHistory(chat.ToInputPeer(), mid);
        }
        catch (Exception e)
        {
            Program.Log("Telegram read " + e.Message);
        }
    }

    public async void Reply(string key, int mid, string text)
    {
        var sent = false;
        try
        {
            if (client is { } c && Find(key) is { } chat)
            {
                await c.SendMessageAsync(chat.ToInputPeer(), text, reply_to_msg_id: chat is User ? 0 : mid);
                sent = true;
            }
        }
        catch (Exception e)
        {
            Program.Log("Telegram reply " + e.Message);
        }
        Post(new { t = "notify", kind = sent ? "sent" : "failed", app = "telegram", id = key });
        if (sent) Read(key, mid);
    }

    public static string Body(Message m) => Caption(m) is { Length: > 0 } text ? text : Describe(m.media);

    static string Caption(Message m)
    {
        var text = m.message ?? "";
        foreach (var e in (m.entities ?? []).OfType<MessageEntitySpoiler>().OrderByDescending(e => e.offset))
            if (e.offset >= 0 && e.offset + e.length <= text.Length) text = text[..e.offset] + "(spoiler)" + text[(e.offset + e.length)..];
        return text.Trim();
    }

    static string Describe(MessageMedia? media)
    {
        return media switch
        {
            MessageMediaPhoto => "Sent a photo",
            MessageMediaDocument d when d.flags.HasFlag(MessageMediaDocument.Flags.voice) => "Sent a voice message",
            MessageMediaDocument d when d.flags.HasFlag(MessageMediaDocument.Flags.round) => "Sent a video message",
            MessageMediaDocument { document: Document d } when d.attributes.OfType<DocumentAttributeSticker>().FirstOrDefault() is { } s => ("Sent a sticker " + s.alt).Trim(),
            MessageMediaDocument { document: Document d } when d.attributes.Any(a => a is DocumentAttributeAnimated) => "Sent a GIF",
            MessageMediaDocument d when d.flags.HasFlag(MessageMediaDocument.Flags.video) => "Sent a video",
            MessageMediaDocument { document: Document d } when d.mime_type?.StartsWith("audio/") == true => "Sent audio",
            MessageMediaDocument => "Sent a file",
            MessageMediaPoll p => "Poll: " + p.poll.question?.text,
            MessageMediaGeo or MessageMediaVenue => "Sent a location",
            MessageMediaContact => "Shared a contact",
            MessageMediaStory => "Shared a story",
            MessageMediaDice d => "Sent " + d.emoticon,
            _ => "Sent a message",
        };
    }
}

record Pic(string Url, string Type, int W, int H);

class SignedOut() : Exception("Telegram wants signing in again");
