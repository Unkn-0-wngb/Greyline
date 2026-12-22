# Changelog

## 1.0.2

- Boats that stop reporting no longer sail inland. Greyline used to carry a boat along its last course for up to 40 minutes after its last report, so one heading for the shore could end up on land. Now it stops after 10 minutes, or before it would reach the coast.
- The dashed line ahead of a selected boat ends at the coast too.
- Greyline now runs on .NET 10, since .NET 8 is out of support.
- Release builds made with `release.ps1` on your own PC no longer pack some of the map's detail layers into the exe.
- The boat count says "1 boat" instead of "1 boats".

## 1.0.1

- Updated WebView2 to 1.0.4402.50 and WTelegramClient to 4.4.14.
- Left WebView2's WPF library out of the build, since Greyline never used it.
- The globe and its windows no longer ask for a favicon that isn't there.

## 1.0.0

The first public release.

- A live globe for your desktop with real satellite imagery, today's clouds, city lights at night and the grey line moving across it.
- Planes, boats and satellites in real time, with trails, routes and photos. Click one to see what it is, or pin it.
- Traffic, city and space cameras where they really are, pointing the way they look.
- Discord (through Vencord), Telegram and Steam messages on the side, and you can reply from there.
- A music player that works with Spotify and most other music apps, plus Spotify search and playlists with your own Spotify app.
- Pop-ups in the corner of your choice when the wallpaper is covered, and alerts for auroras, the space station passing over, big earthquakes and planes squawking an emergency.
- A different wallpaper on each screen, including your own videos, pictures and web pages.
- Every panel can be moved or hidden, and each screen keeps its own layout.
- Plugins for your own widgets and colour themes.
- A first-run setup, backups, and updates that install themselves.
