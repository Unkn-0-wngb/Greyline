# Contributing

Thanks for taking a look. Bug reports, ideas and pull requests are all welcome.

## Before you start

- Search the existing issues and discussions in case it's already been covered.
- For anything big, open an issue or discussion first so we don't both build the same thing.
- Widgets and colour themes don't have to go in the app itself. [PLUGINS.md](PLUGINS.md) shows how to make your own.

## Reporting a bug

Use the bug report form. The most useful things to include are:

- Your Greyline version (Settings > About)
- Your Windows version and screens
- The last few lines of `%APPDATA%\Greyline\error.log`

## Running it from source

You need Windows 10 or 11 and the .NET 10 SDK.

1. Clone the repo.
2. Run `dotnet build -c Release`.
3. Open `bin\Release\net10.0-windows10.0.19041.0\Greyline.exe`.

The globe is plain JavaScript in `globe/` with no build step of its own, and the build copies it next to the exe. The Discord plugin in `vencord/` gets built by Vencord, not by this project.

## Pull requests

- Keep each pull request to one change.
- Match the style of the code around it.
- Don't commit builds, `wireproxy.exe`, keys or anything else in `.gitignore`.
- Describe what you changed and how you tested it.

By contributing you agree your work is released under the MIT licence.
