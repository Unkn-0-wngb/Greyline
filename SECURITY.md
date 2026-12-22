# Security

Greyline keeps your Discord, Telegram, Steam and Spotify sign-ins on your PC and runs a small local server for the Discord plugin, so security reports are very welcome.

## Reporting a problem

Please don't open a public issue for a security problem. Use GitHub's private reporting instead:

1. Go to the **Security** tab of this repo.
2. Press **Report a vulnerability**.

I'll reply as soon as I can and keep you updated until it's fixed.

## What's in scope

- Greyline itself and the globe in `globe/`
- The GreylineNotify plugin and the setup script in `vencord/`
- The camera relay in `relay/`
- Anything that could leak keys, sign-ins or messages, or let another program or website control Greyline

Problems in Discord, Vencord, Telegram, Steam, Spotify or the map and data services should go to their own projects.

## Supported versions

Only the latest release gets fixes. Greyline updates itself, so that's usually the one you have.

## Antivirus warnings

Releases aren't code signed yet, so SmartScreen and some antivirus programs can be wary of them. Every release is built from this repo by GitHub Actions. If something flags one, compare the zip's SHA-256 with the one on the Releases page, or check it with `gh attestation verify <zip> -R Unkn-0-wngb/Greyline`.
