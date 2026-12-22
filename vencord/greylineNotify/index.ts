import definePlugin, { PluginNative } from "@utils/types";
import { findByPropsLazy } from "@webpack";
import { CallStore, ChannelStore, FluxDispatcher, GuildMemberStore, GuildRoleStore, GuildStore, MediaEngineStore, ReadStateStore, RelationshipStore, RestAPI, SelectedChannelStore, UserGuildSettingsStore, UserStore, VoiceStateStore } from "@webpack/common";

const Native = VencordNative.pluginHelpers.GreylineNotify as PluginNative<typeof import("./native")>;
const { selectVoiceChannel } = findByPropsLazy("selectVoiceChannel", "selectChannel");
const { toggleSelfMute, toggleSelfDeaf } = findByPropsLazy("toggleSelfMute", "toggleSelfDeaf");

function nameOf(user: any, member?: any) {
    return member?.nick ?? user.globalName ?? user.global_name ?? user.username;
}

function avatarOf(user: any, member: any, guildId?: string) {
    if (member?.avatar && guildId) return `https://cdn.discordapp.com/guilds/${guildId}/users/${user.id}/avatars/${member.avatar}.png?size=64`;
    if (user.avatar) return `https://cdn.discordapp.com/avatars/${user.id}/${user.avatar}.png?size=64`;
    return `https://cdn.discordapp.com/embed/avatars/${Number((BigInt(user.id) >> 22n) % 6n)}.png`;
}

function send(payload: object) {
    Native.notify(JSON.stringify(payload));
}

const sent = new Map<string, any>();

function remember(message: any) {
    sent.set(message.id, message);
    if (sent.size > 300) sent.delete(sent.keys().next().value!);
}

function wanted(message: any, channel: any, me: any) {
    if (channel.isDM() || channel.isGroupDM()) return !UserGuildSettingsStore.isChannelMuted(null, channel.id);
    const guildId = channel.guild_id;
    if (UserGuildSettingsStore.allowNoMessages(channel)) return false;
    if ((message.mentions ?? []).some((m: any) => m.id === me.id)) return true;
    if (message.mention_everyone && !UserGuildSettingsStore.isSuppressEveryoneEnabled(guildId)) return true;
    if (!message.mention_roles?.length || UserGuildSettingsStore.isSuppressRolesEnabled(guildId)) return false;
    const roles = GuildMemberStore.getMember(guildId, me.id)?.roles ?? [];
    return message.mention_roles.some((id: string) => roles.includes(id));
}

function text(message: any, guildId?: string) {
    let body: string = message.content ?? "";
    for (const m of message.mentions ?? []) body = body.replace(new RegExp(`<@!?${m.id}>`, "g"), "@" + nameOf(m));
    return body
        .replace(/<@&(\d+)>/g, (all, id) => {
            const role = guildId ? GuildRoleStore.getRole(guildId, id) : null;
            return role ? "@" + role.name : all;
        })
        .replace(/<#(\d+)>/g, (all, id) => {
            const channel = ChannelStore.getChannel(id);
            return channel?.name ? "#" + channel.name : all;
        })
        .trim();
}

function describe(message: any, guildId?: string) {
    const body = text(message, guildId);
    if (body) return /^https:\/\/(\S+\.)?(tenor|giphy)\.com\/\S+$/.test(body) ? "Sent a GIF" : body;

    const forwarded = message.message_snapshots?.[0]?.message;
    if (forwarded) return forwarded.content ? "Forwarded: " + forwarded.content : "Forwarded a message";
    if (message.poll) return "Poll: " + (message.poll.question?.text ?? "");
    if (message.sticker_items?.length) return "Sent a sticker";

    const files: any[] = message.attachments ?? [];
    if (!files.length) return "Sent a message";
    if (message.flags & 8192) return "Sent a voice message";
    const all = (type: string) => files.every(f => f.content_type?.startsWith(type));
    if (all("image/")) return files.length > 1 ? `Sent ${files.length} photos` : "Sent a photo";
    if (all("video/")) return files.length > 1 ? `Sent ${files.length} videos` : "Sent a video";
    return files.length > 1 ? `Sent ${files.length} files` : "Sent a file";
}

type Pic = { media: string; mtype: string; mw: number; mh: number; alt: string; url?: string; };

function sized(url: string, w: number, h: number) {
    const k = Math.min(1, 480 / Math.max(w, h));
    const u = new URL(url);
    u.searchParams.set("width", String(Math.round(w * k)));
    u.searchParams.set("height", String(Math.round(h * k)));
    return u;
}

function picture(message: any): Pic | null {
    const sticker = message.sticker_items?.[0];
    if (sticker) {
        if (sticker.format_type === 3) return null;
        return { media: `https://media.discordapp.net/stickers/${sticker.id}.${sticker.format_type === 4 ? "gif" : "png"}?size=160`, mtype: "sticker", mw: 160, mh: 160, alt: "Sent a sticker" };
    }
    if (message.content?.includes("||")) return null;
    for (const f of message.attachments ?? []) {
        const type: string = f.content_type ?? "";
        if (!f.proxy_url || !f.width || !f.height || f.flags & 8 || f.filename?.startsWith("SPOILER_")) continue;
        if (type === "image/gif") return f.size < 8e6 ? { media: f.proxy_url, mtype: "gif", mw: f.width, mh: f.height, alt: "Sent a GIF" } : null;
        if (type.startsWith("image/")) return { media: sized(f.proxy_url, f.width, f.height).href, mtype: "photo", mw: f.width, mh: f.height, alt: "Sent a photo" };
        if (type.startsWith("video/")) {
            const u = sized(f.proxy_url, f.width, f.height);
            u.searchParams.set("format", "jpeg");
            return { media: u.href, mtype: "video", mw: f.width, mh: f.height, alt: "Sent a video" };
        }
    }
    for (const e of message.embeds ?? []) {
        if (e.type === "gifv" && e.video?.proxy_url) return { media: e.video.proxy_url, mtype: "gif", mw: e.video.width, mh: e.video.height, alt: "Sent a GIF", url: e.url };
        if (e.type === "image" && e.thumbnail?.proxy_url) return { media: e.thumbnail.proxy_url, mtype: "photo", mw: e.thumbnail.width, mh: e.thumbnail.height, alt: "Sent a photo", url: e.url };
    }
    return null;
}

function line(message: any, guildId?: string) {
    const pic = picture(message);
    if (!pic) return { body: describe(message, guildId) };
    let body = text(message, guildId);
    if (pic.url) body = body.replace(pic.url, "").trim();
    return { body, alt: pic.alt, media: pic.media, mtype: pic.mtype, mw: pic.mw, mh: pic.mh };
}

function handle(message: any, synced = false) {
    const me = UserStore.getCurrentUser();
    if (!me || !message.author || message.author.id === me.id) return;
    if (message.type !== 0 && message.type !== 19) return;
    if (RelationshipStore.isBlocked(message.author.id)) return;

    const channel = ChannelStore.getChannel(message.channel_id);
    if (!channel || !wanted(message, channel, me)) return;
    if (!synced && document.hasFocus() && SelectedChannelStore.getChannelId() === message.channel_id) return;

    const direct = channel.isDM() || channel.isGroupDM();
    let sub = "Direct message";
    if (channel.isGroupDM()) sub = channel.name || "Group chat";
    else if (!direct) sub = `#${channel.name} - ${GuildStore.getGuild(channel.guild_id)?.name ?? "server"}`;

    const where = direct ? "@me" : channel.guild_id;
    remember(message);
    send({
        channel: message.channel_id,
        mid: message.id,
        at: Date.parse(message.timestamp) || Date.now(),
        dm: direct,
        bot: !!message.author.bot,
        title: nameOf(message.author, message.member),
        sub,
        ...line(message, channel.guild_id),
        link: `discord://-/channels/${where}/${message.channel_id}/${message.id}`,
        avatar: avatarOf(message.author, message.member, direct ? undefined : channel.guild_id),
    });
}

const ringing = new Map<string, { title: string; sub: string; link: string; avatar?: string; }>();
const handled = new Set<string>();

function handleCall(d: any) {
    const me = UserStore.getCurrentUser();
    const cid = d.channelId ?? d.channel_id ?? d.call?.channel_id;
    if (!me || !cid) return;
    const rings: string[] = d.ringing ?? d.call?.ringing ?? CallStore.getCall(cid)?.ringing ?? [];
    if (!rings.includes(me.id)) {
        if (ringing.has(cid)) endCall(cid);
        return;
    }
    if (ringing.has(cid)) return;
    const channel = ChannelStore.getChannel(cid);
    if (!channel) return;
    const link = `discord://-/channels/@me/${cid}`;
    const user = channel.isGroupDM() ? null : UserStore.getUser(channel.recipients?.[0]);
    const info = channel.isGroupDM()
        ? { title: channel.name || "Group call", sub: "Incoming group call", link }
        : { title: user ? nameOf(user) : "Unknown", sub: "Incoming call", link, avatar: user ? avatarOf(user, null) : "" };
    handled.delete(cid);
    ringing.set(cid, info);
    send({ kind: "call", id: cid, ...info });
}

function endCall(cid: string) {
    const info = ringing.get(cid);
    if (!info) return;
    ringing.delete(cid);
    send({ kind: "callend", id: cid });
    setTimeout(() => {
        if (handled.delete(cid) || SelectedChannelStore.getVoiceChannelId() === cid) return;
        const time = new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
        send({ kind: "missed", id: cid, ...info, sub: `Missed call - ${time}` });
    }, 1500);
}

const speaking = new Set<string>();
let lastVoice = "";
let voiceTimer: any = null;
let voiceRefresh: any = null;

function voiceTitle(channel: any) {
    if (channel.isDM()) {
        const user = UserStore.getUser(channel.recipients?.[0]);
        return user ? nameOf(user) : "Call";
    }
    return channel.name || "Voice";
}

function refreshVoice() {
    const vc = SelectedChannelStore.getVoiceChannelId();
    let payload: any = { kind: "voiceend", id: "voice" };
    const channel = vc ? ChannelStore.getChannel(vc) : null;
    if (vc && channel) {
        const states = VoiceStateStore.getVoiceStatesForChannel(vc) ?? {};
        const users = Object.keys(states).map(id => {
            const user = UserStore.getUser(id);
            const st = (states as any)[id] ?? {};
            return user ? { n: nameOf(user), a: avatarOf(user, null), s: speaking.has(id), m: !!(st.mute || st.selfMute), d: !!(st.deaf || st.selfDeaf), v: !!st.selfStream } : null;
        }).filter(Boolean);
        const guild = channel.guild_id ? GuildStore.getGuild(channel.guild_id)?.name : null;
        const sub = channel.isDM() ? "In call" : channel.isGroupDM() ? "In group call" : guild ? `In voice - ${guild}` : "In voice";
        const link = `discord://-/channels/${channel.guild_id ?? "@me"}/${vc}`;
        payload = { kind: "voice", id: "voice", title: voiceTitle(channel), sub, link, users, mm: !!MediaEngineStore.isSelfMute(), md: !!MediaEngineStore.isSelfDeaf() };
    }
    const json = JSON.stringify(payload);
    if (json === lastVoice) return;
    lastVoice = json;
    Native.notify(json);
}

function scheduleVoice() {
    if (voiceTimer) return;
    voiceTimer = setTimeout(() => {
        voiceTimer = null;
        refreshVoice();
    }, 120);
}

let syncing = false;
let again = false;

async function sync() {
    if (syncing) {
        again = true;
        return;
    }
    syncing = true;
    try {
        lastVoice = "";
        refreshVoice();
        for (const [id, info] of ringing) send({ kind: "call", id, ...info });

        const unread = ChannelStore.getSortedPrivateChannels()
            .slice(0, 50)
            .filter(c => ReadStateStore.hasUnread(c.id) && !UserGuildSettingsStore.isChannelMuted(null, c.id));
        send({ kind: "unread", ids: unread.map(c => c.id) });

        for (const c of unread.slice(0, 8)) {
            try {
                const read = BigInt(ReadStateStore.ackMessageId(c.id) ?? 0);
                const { body } = await RestAPI.get({ url: `/channels/${c.id}/messages`, query: { limit: 3 } });
                for (const m of [...body].reverse()) {
                    if (BigInt(m.id) > read && Date.parse(m.timestamp) > Date.now() - 7 * 86400000) handle(m, true);
                }
            } catch { }
        }
    } catch { }
    syncing = false;
    if (again) {
        again = false;
        sync();
    }
}

function markRead(id: string) {
    FluxDispatcher.dispatch({
        type: "BULK_ACK",
        context: "APP",
        channels: [{ channelId: id, messageId: ReadStateStore.lastMessageId(id), readStateType: 0 }],
    });
}

async function reply({ id, mid, text: content }: any) {
    const body: any = { content, tts: false };
    if (mid && ChannelStore.getChannel(id)?.guild_id) body.message_reference = { channel_id: id, message_id: mid };
    try {
        await RestAPI.post({ url: `/channels/${id}/messages`, body });
    } catch {
        send({ kind: "failed", id });
        return;
    }
    send({ kind: "sent", id });
    markRead(id);
}

let running = false;

function perform(action: any) {
    const me = UserStore.getCurrentUser();
    if (action.action === "answer" || action.action === "callback") {
        handled.add(action.id);
        selectVoiceChannel(action.id);
    } else if (action.action === "mute") {
        toggleSelfMute();
    } else if (action.action === "deafen") {
        toggleSelfDeaf();
    } else if (action.action === "leave") {
        selectVoiceChannel(null);
    } else if (action.action === "decline" && me) {
        handled.add(action.id);
        RestAPI.post({ url: `/channels/${action.id}/call/stop-ringing`, body: { recipients: [me.id] } });
    } else if (action.action === "read") {
        markRead(action.id);
    } else if (action.action === "reply") {
        reply(action);
    } else if (action.action === "sync") {
        sync();
    }
}

async function pollActions() {
    while (running) {
        const raw = await Native.poll();
        if (raw === null) {
            await new Promise(r => setTimeout(r, 3000));
            continue;
        }
        if (raw) {
            try { perform(JSON.parse(raw)); } catch { }
        }
    }
}

export default definePlugin({
    name: "GreylineNotify",
    description: "Shows your DMs, mentions and calls on the Greyline wallpaper, and lets you reply and join calls from it",
    enabledByDefault: true,
    authors: [{ name: "Joshua", id: 421459338004135937n }],
    start() {
        running = true;
        pollActions();
        scheduleVoice();
        voiceRefresh = setInterval(() => {
            lastVoice = "";
            scheduleVoice();
        }, 15000);
    },
    stop() {
        running = false;
        clearInterval(voiceRefresh);
    },
    flux: {
        CONNECTION_OPEN() {
            sync();
        },
        SPEAKING({ userId, speakingFlags }: any) {
            if (speakingFlags) speaking.add(userId);
            else speaking.delete(userId);
            scheduleVoice();
        },
        VOICE_STATE_UPDATES: scheduleVoice,
        AUDIO_TOGGLE_SELF_MUTE: scheduleVoice,
        AUDIO_TOGGLE_SELF_DEAF: scheduleVoice,
        VOICE_CHANNEL_SELECT() {
            speaking.clear();
            scheduleVoice();
        },
        CALL_CREATE: handleCall,
        CALL_UPDATE: handleCall,
        CALL_DELETE(d: any) {
            endCall(d.channelId ?? d.channel_id);
        },
        MESSAGE_CREATE({ message, optimistic }: any) {
            if (optimistic) return;
            if (message.author?.id === UserStore.getCurrentUser()?.id) {
                send({ kind: "clear", channel: message.channel_id, mid: message.id });
                return;
            }
            handle(message);
        },
        MESSAGE_UPDATE({ message }: any) {
            const old = sent.get(message.id);
            if (!old) return;
            const full = { ...old, ...message };
            sent.set(message.id, full);
            send({ kind: "edit", channel: message.channel_id, mid: message.id, ...line(full, full.guild_id) });
        },
        MESSAGE_DELETE({ id, channelId }: any) {
            if (sent.delete(id)) send({ kind: "drop", channel: channelId, mid: id });
        },
        MESSAGE_DELETE_BULK({ ids, channelId }: any) {
            for (const id of ids ?? []) {
                if (sent.delete(id)) send({ kind: "drop", channel: channelId, mid: id });
            }
        },
        MESSAGE_ACK({ channelId, messageId }: any) {
            if (channelId && messageId) send({ kind: "clear", channel: channelId, mid: messageId });
        },
    },
});
