# Making a plugin

A plugin is a folder with a `plugin.json` file in it. It can add a widget to the wallpaper, change the colours, or both.

Plugins live in `%APPDATA%\Greyline\plugins`. Open **Settings > Plugins > Open plugins folder** to get there, drop your folder in, then press **Check again**. Turning a plugin on shows exactly what it is allowed to do before it runs.

The quickest way to start is **Add a sample**, which copies a small working moon phase plugin into the folder for you to read and change.

## The folder

```
plugins/
  moon/
    plugin.json
    widget.html
```

The folder name is the plugin's id. Use lowercase letters, numbers and dashes, 2 to 40 characters long.

## plugin.json

```json
{
  "name": "Moon phase",
  "version": "1.0.0",
  "author": "Your name",
  "description": "One line about what it does.",
  "entry": "widget.html",
  "width": 280,
  "height": 104,
  "sites": ["https://api.example.com"],
  "messages": false,
  "theme": { "--lamp": "#7fd1ff" }
}
```

| Field | What it does |
| --- | --- |
| `name` | Shown in settings and on the widget while you move things. Up to 40 characters. |
| `version`, `author`, `description` | Shown in settings. |
| `entry` | The page for the widget, inside the plugin folder. Leave it out for a colour theme only. |
| `width`, `height` | Starting size of the widget in pixels. Width 160 to 640, height 60 to 640. |
| `sites` | Up to eight `https://` sites the widget may fetch from or load pictures from. Anything else is blocked. |
| `messages` | `true` if the widget wants to hear about new messages. The person is asked first. |
| `theme` | Colours to change across the whole wallpaper. See below. |

If `sites` or `messages` change in a new version, the plugin turns off until the person allows it again.

## What a widget can and can't do

The widget page runs in a sealed frame:

- It can't see or change the rest of the wallpaper, its settings, keys or messages.
- It can only fetch from the sites listed in `plugin.json`. Scripts, styles, fonts and pictures load from its own folder.
- It has no cookies or local storage. Use `plugin.save` instead.
- It can't open new windows, show pop-ups or run anything on the PC.

## The plugin script

Add this to your page, before your own script:

```html
<script src="https://plugins.local/sdk.js"></script>
```

It gives you a `plugin` object:

```js
plugin.on('hello', data => {
  // Runs once the wallpaper is ready. data is whatever you saved last time, or null.
});

plugin.on('theme', () => {
  // The colours changed. The CSS variables below are already updated.
});

plugin.on('message', m => {
  // Only if "messages": true and the person allowed it.
  // m.app is "discord", "telegram" or "steam". Also m.from, m.where, m.text and m.at.
  // m.text is empty if the person hides message text.
});

plugin.save({ count: 3 });   // Keep up to 64 KB of JSON between restarts.
plugin.size(180);            // Ask for a new height, 40 to 640 pixels.
```

## Clicks and scrolling

The wallpaper sits behind your desktop icons, so it never gets real mouse events. The plugin script passes them on for you: `pointerdown`, `pointerup`, `click`, `mousemove` and `wheel` all fire as normal, and the nearest scrollable box scrolls on the wheel.

Hover styles with `:hover` won't work. The element under the pointer gets a `hot` class instead, for links, buttons, form fields and anything with a `data-hot` attribute.

There is no keyboard input in widgets.

## Colours

Widget pages get these CSS variables, matched to the wallpaper:

| Variable | Use |
| --- | --- |
| `--text` | Main text |
| `--soft` | Quieter text |
| `--lamp` | Accent |
| `--good`, `--bad` | Good and bad news |
| `--line` | Borders |
| `--panel`, `--lift`, `--lift2` | Backgrounds |
| `--head`, `--body` | Heading and body fonts |

Leave the page background transparent so the panel shows through, and don't set `color-scheme`.

A theme in `plugin.json` can change `--panel`, `--line`, `--lift`, `--lift2`, `--text`, `--soft`, `--lamp`, `--good` and `--bad`. Values must be colours written as `#rgb`, `#rrggbb`, `#rrggbbaa`, `rgb()` or `rgba()`.

## Moving and hiding

Every widget can be moved and hidden like the built-in ones. Use **Settings > Layout > Move things**, and the switches under Layout. Each screen keeps its own layout.

## Safe mode

If the wallpaper closes unexpectedly twice in a row, or its page fails twice within ten minutes, all plugins are paused. Settings shows a button to turn them back on once the broken plugin is fixed or removed.
