using System.Text.RegularExpressions;

namespace Wallpaper;

record Said(string Body, string Alt, string Media, string Type, int W, int H, uint App, ulong Lobby);

static class SteamText
{
    const string Cdn = "https://community.akamai.steamstatic.com/economy/";
    static readonly Regex Tag = new(@"(?<!\\)\[(/?)(\w+)((?:=| )[^\]]*)?\]", RegexOptions.Compiled);
    static readonly Regex Pair = new(@"(\w+)=(?:""([^""]*)""|(\S+))", RegexOptions.Compiled);
    static readonly Dictionary<string, string> Notes = new()
    {
        ["gift"] = "Sent you a gift",
        ["tradeoffer"] = "Sent you a trade offer",
        ["roomeffect"] = "Sent a room effect",
        ["invite"] = "Sent an invite",
        ["broadcastviewrequest"] = "Asked to watch your broadcast",
        ["broadcastinvite"] = "Invited you to watch a broadcast",
    };

    public static Said Read(string text, Func<uint, string?>? game = null)
    {
        var media = "";
        var type = "";
        var alt = "";
        int w = 0, h = 0;
        uint app = 0;
        ulong lobby = 0;
        var parts = new List<string>();
        var skip = 0;
        var pos = 0;
        string? link = null;
        foreach (Match m in Tag.Matches(text))
        {
            if (m.Index < pos) continue;
            if (skip == 0) parts.Add(text[pos..m.Index]);
            pos = m.Index + m.Length;
            var closing = m.Groups[1].Value == "/";
            var name = m.Groups[2].Value.ToLowerInvariant();
            var args = Args(m.Groups[3].Value);
            if (name is "quote" or "spoiler")
            {
                if (!closing && skip++ == 0 && name == "spoiler") parts.Add("(spoiler)");
                if (closing && skip > 0) skip--;
                continue;
            }
            if (skip > 0 || closing)
            {
                if (closing && name == "url" && link != null) parts.Add(link);
                if (closing && name == "url") link = null;
                continue;
            }
            switch (name)
            {
                case "img" when media == "":
                    media = Safe(args.GetValueOrDefault("src"));
                    type = media == "" ? "" : "photo";
                    alt = "Photo";
                    int.TryParse(args.GetValueOrDefault("width"), out w);
                    int.TryParse(args.GetValueOrDefault("height"), out h);
                    break;
                case "sticker" when media == "":
                    var sticker = args.GetValueOrDefault("type") ?? "";
                    if (Regex.IsMatch(sticker, @"^\w+$"))
                    {
                        media = Cdn + "sticker/" + sticker;
                        type = "sticker";
                    }
                    alt = "Sent a sticker";
                    break;
                case "emoticon":
                    var end = text.IndexOf("[/emoticon]", pos, StringComparison.OrdinalIgnoreCase);
                    if (end < 0) break;
                    var emoticon = text[pos..end];
                    if (Regex.IsMatch(emoticon, @"^\w+$")) parts.Add($":{emoticon}:");
                    pos = end + "[/emoticon]".Length;
                    break;
                case "url":
                    var target = args.GetValueOrDefault("") ?? "";
                    link = target.StartsWith("http") ? target : null;
                    var close = text.IndexOf("[/url]", pos, StringComparison.OrdinalIgnoreCase);
                    if (close >= 0 && link != null && text[pos..close].Trim() != "") link = null;
                    break;
                case "random":
                    parts.Add($"Rolled {args.GetValueOrDefault("result")} (from {args.GetValueOrDefault("min")} to {args.GetValueOrDefault("max")})");
                    break;
                case "flip":
                    parts.Add("Flipped a coin: " + (args.GetValueOrDefault("result") == "heads" ? "heads" : "tails"));
                    break;
                case "lobbyinvite" or "gameinvite":
                    uint.TryParse(args.GetValueOrDefault("appid"), out app);
                    ulong.TryParse(args.GetValueOrDefault("lobbyid"), out lobby);
                    parts.Add(app != 0 && game?.Invoke(app) is { Length: > 0 } title ? "Invited you to play " + title : "Invited you to play");
                    break;
                default:
                    if (Notes.TryGetValue(name, out var note)) parts.Add(note);
                    break;
            }
        }
        if (skip == 0) parts.Add(text[pos..]);
        var body = Regex.Replace(string.Concat(parts).Replace("\\[", "[").Replace("\\]", "]"), @"[ \t]+\n", "\n").Trim();
        if (media == "" && type == "" && body == "" && alt != "") body = alt;
        if (media == "" && body == "" && text.Trim() != "") body = "Sent something you can see in Steam";
        return new Said(body, media == "" ? "" : alt, media, type, Math.Clamp(w, 0, 10000), Math.Clamp(h, 0, 10000), app, lobby);
    }

    static Dictionary<string, string> Args(string text)
    {
        var all = new Dictionary<string, string>();
        if (text.StartsWith('='))
        {
            all[""] = text[1..].Trim('"');
            return all;
        }
        foreach (Match m in Pair.Matches(text)) all[m.Groups[1].Value.ToLowerInvariant()] = m.Groups[2].Success ? m.Groups[2].Value : m.Groups[3].Value;
        return all;
    }

    static string Safe(string? url) => Uri.TryCreate(url, UriKind.Absolute, out var u) && u.Scheme == "https" ? u.AbsoluteUri : "";
}
