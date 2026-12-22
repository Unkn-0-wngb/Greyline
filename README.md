<p align="center">
  <img src="art/greyline_banner.png" alt="Greyline: a live globe for your Windows desktop">
</p>

<p align="center">
  A live globe for your Windows desktop.<br>
  Named after the grey line, the edge between day and night that sweeps across it as you watch.
</p>
<p align="center">
  <a href="https://github.com/Unkn-0-wngb/Greyline/releases/latest"><img src="https://img.shields.io/github/v/release/Unkn-0-wngb/Greyline?style=flat-square&color=101826&label=release" alt="Latest release"></a>
  <img src="https://img.shields.io/badge/Windows-10%20%7C%2011-101826?style=flat-square&logo=windows" alt="Windows 10 and 11">
  <img src="https://img.shields.io/badge/.NET-10-101826?style=flat-square&logo=dotnet" alt=".NET 10">
  <img src="https://img.shields.io/badge/licence-MIT-ffc46b?style=flat-square" alt="MIT licence">
</p>

<p align="center">
  <img src="art/greyline_globe.jpg" alt="The globe at night over the Atlantic, with the grey line crossing Africa">
</p>

Planes, boats and satellites move in real time, live traffic and city cameras sit where they really are, clouds and city lights follow the actual weather and time of day, and your Discord, Telegram and Steam messages show up on the side.

## Install

1. Download `Greyline-<version>-win-x64.zip` from [Releases](https://github.com/Unkn-0-wngb/Greyline/releases/latest).
2. Extract the whole zip into a folder.
3. Open `Greyline.exe` and press Install.

Releases aren't code signed yet, so Windows might say it doesn't recognise the app. Press More info, then Run anyway. Every release is built from this repo by GitHub Actions, and the source code it was built from is attached to it as `Greyline-<version>-source.zip`.

It installs for your Windows account only, so it doesn't need admin. Everything goes in `%LOCALAPPDATA%\Programs\Greyline` and it adds itself to the Start menu.

You need 64-bit Windows 10 or 11 and the Microsoft Edge WebView2 Runtime. Windows 11 already has it. If the globe stays black on Windows 10, get the runtime from [Microsoft](https://developer.microsoft.com/microsoft-edge/webview2/).

The first time it starts, a short setup walks you through the look, what shows on the map, your home, your apps and pop-ups. You can skip it and come back to it with Settings > About > Run setup.

### Updates

It checks this page for a new release twice a day. When there is one it downloads it in the background and installs it the next time it starts. You can also press Restart to update in Settings, under About.

### Uninstall

Go to Settings > Apps > Installed apps, find Greyline and press Uninstall. You get your normal desktop background back. Tick the box if you want your settings and sign-ins deleted too.

## Using it

- Drag to spin the globe and scroll to zoom.
- Click a plane, boat, satellite or camera to see what it is. Pin it to keep it in the corner.
- Search at the top left finds places, flights, boats and satellites by name.
- The gear button opens Settings, where you can change everything.
- Settings > Layout > Move things lets you drag every panel wherever you want, and the switches above it hide what you don't need. Each screen keeps its own layout.
- Right-click the tray icon to pick a wallpaper for each screen or turn on Start with Windows.

![Flights coming into Europe at dawn](art/greyline_flights.jpg)

### Wallpapers

The globe is one wallpaper of many. Put videos, pictures or web pages in your `Wallpapers` folder and pick them from the tray icon, for all screens or one screen each. If you use Wallpaper Engine, the chooser can show its video and web wallpapers too, but it only copies the ones you pick. It never takes them over on its own.

### Pop-ups

When the wallpaper is covered by a window, new messages and alerts can pop up in the corner of your choice for about three seconds. Settings > Pop-ups picks when they show, which corner and which apps, and can keep them quiet during set hours or while Windows' do not disturb is on. Alerts cover aurora chances where you live, the space station passing over, big earthquakes and planes squawking an emergency.

### Performance

Settings > Wallpaper > Performance has three levels. Light uses smaller map pictures, draws fewer planes and caps the frame rate at about 30 frames a second. On a laptop you can also make it go light or pause when you unplug.

### Backups

Settings > Wallpaper > Backup saves your settings, places, pins and layouts to a file you can load on another PC. Keys and sign-ins never go in it.

## Discord

Discord doesn't let other apps read your messages, so this needs [Vencord](https://vencord.dev) and a small plugin called GreylineNotify.

The easy way is Settings > Messages > Vencord plugin > Set up for me. A window opens that installs what's missing (it asks first), downloads Vencord, adds the plugin, builds it and adds Vencord to Discord. Then quit Discord fully and open it again.

To do it by hand:

1. Install Node.js 22 or newer and Git, then run `npm install -g pnpm`.
2. Run `git clone https://github.com/Vendicated/Vencord`.
3. Copy the `vencord/greylineNotify` folder from this repo into Vencord's `src/userplugins` folder.
4. In the Vencord folder run `pnpm install`, `pnpm build` and `pnpm inject`, then restart Discord.

GreylineNotify turns itself on. DMs, mentions and calls then show up on the globe, and replies you type there get sent from Discord. The plugin only talks to Greyline on your own PC (`127.0.0.1`), and Greyline only accepts it from Discord itself. The plain Vencord installer can't load extra plugins, which is why it has to be built from source.

## Telegram

1. Sign in at [my.telegram.org](https://my.telegram.org) and open API development tools.
2. Make an app. The name and short name can be anything, for example Greyline.
3. In Greyline, open Settings > Messages > Telegram account > Connect.
4. Paste the App api_id and App api_hash, then sign in with your phone number and the code Telegram sends you.

Telegram asks every app for its own api_id, which is why you make one yourself. Messages from bots are hidden unless you turn them on.

## Steam

Open Settings > Messages > Steam account > Connect and either scan the QR code with the Steam app on your phone or sign in with your name and password. The Steam panel then shows the games you play most, what you played last, any downloads, and the friends you pick in Settings > Messages, with a quick way to message them. Friend activity and game invites show up in the feed, and invites get a Join button.

## Spotify

The player under your messages works with Spotify and most other music apps without any setup. To search Spotify and play your playlists from it, you need Spotify Premium and a free app of your own:

1. Open the [Spotify developer dashboard](https://developer.spotify.com/dashboard) and make an app. Tick Web API.
2. Add `http://127.0.0.1:47322/callback` as a redirect URI.
3. Copy its Client ID into Settings > Music, then press Sign in.

Spotify only lets an app it hasn't reviewed have five users, which is why everyone uses their own.

## Other extras

- **Windy webcams**: thousands more cameras around the world. Get a free key at [api.windy.com/keys](https://api.windy.com/keys) and add it in Settings > Cameras.
- **Sharper close-ups**: add an ArcGIS key in Settings > Map to switch the satellite map to Esri World Imagery.
- **Cameras behind a border**: a few camera feeds only play in their own country, like some US state traffic cameras. Settings > Cameras only offers a way through (a free Proton VPN WireGuard file or your own proxy) when you're outside that country, and only those feeds use it.
- **Plugins**: add widgets and colour themes of your own. See [PLUGINS.md](PLUGINS.md).

## Privacy

There's no account, no tracking and no server of mine in the middle. Greyline talks straight to the services listed below. Your keys and sign-ins are encrypted with your Windows account and stay in `%APPDATA%\Greyline`. Requests carry the user agent `Greyline/<version>` with a link back here, so the services can see where they come from.

## Where the data comes from

All of it comes from free public services, so please be kind to them. Some only allow personal, non-commercial use, which is how this app uses them.

| What | From |
| --- | --- |
| Satellite imagery | [EOxCloudless](https://cloudless.eox.at) by EOX IT Services GmbH (contains modified Copernicus Sentinel data 2024), or Esri World Imagery with your own ArcGIS key |
| Clouds | [Matt Eason](https://clouds.matteason.co.uk), contains modified EUMETSAT data |
| City lights and satellite views | NASA GIBS and Worldview |
| Aircraft | [adsb.lol](https://adsb.lol), [adsb.fi](https://adsb.fi), [OpenSky Network](https://opensky-network.org), photos from [Planespotters.net](https://www.planespotters.net), routes from [adsbdb](https://www.adsbdb.com) |
| Boats | [Open Waters AIS](https://openwaters.io) |
| Orbits | [CelesTrak](https://celestrak.org), [SatNOGS](https://db.satnogs.org) (CC BY-SA 4.0), TLE API by Ivan Stanojević |
| Cameras in space | NASA and Sen on YouTube, NASA/SDO, NOAA, EUMETSAT, JMA and KMA by way of [CIRA RAMMB SLIDER](https://rammb-slider.cira.colostate.edu) |
| Weather and search | [Open-Meteo](https://open-meteo.com), [Nominatim](https://nominatim.org) with data © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright) |
| Space weather and earthquakes | [NOAA SWPC](https://www.swpc.noaa.gov), [USGS](https://earthquake.usgs.gov) |
| Cameras on the ground | Transport for London, LTA Singapore, Fintraffic, DriveBC, Caltrans, WSDOT, City of Calgary, Transport for NSW, state road agencies in the US, [Windy.com](https://www.windy.com/webcams) and [Live Environment Streams](https://github.com/william-ricchiuti/Live-Environment-Streams) |

Each camera names where it comes from on its card.

## Building it yourself

You need the .NET 10 SDK on Windows.

```powershell
dotnet build -c Release
```

To use the Proton VPN option, put [wireproxy](https://github.com/windtf/wireproxy/releases) `wireproxy.exe` next to `Wallpaper.csproj`. Builds you make yourself don't install or update themselves.

Releases come from [release.yml](.github/workflows/release.yml). Pushing a tag like `v1.2.0` makes GitHub Actions build it on Windows with `release.ps1`, zip up the source, and publish both zips with that version's notes from [CHANGELOG.md](CHANGELOG.md). `release.ps1 -Version 1.2.0` does the same build on your own PC, along with `THIRD-PARTY-NOTICES.txt`.

SteamKit2 is LGPL 2.1, so it ships as its own `SteamKit2.dll` next to `Greyline.exe` rather than inside it. Every other library and its licence is listed in `THIRD-PARTY-NOTICES.txt` in the release.

## Code signing policy

Releases aren't signed yet. How they will be, and who can sign them, is in [CODE_SIGNING.md](CODE_SIGNING.md).

## Licence

Greyline is under the [MIT licence](LICENSE). The libraries it uses keep their own licences, listed in `THIRD-PARTY-NOTICES.txt` in every release.
