# Camera relay

A tiny Cloudflare Worker for the US traffic cameras that only play inside the US. It's another way through for people outside the US who'd rather not use the Proton VPN option.

It only passes on GET requests to cotrip.org and trafficwise.org, and only when the address has your key in it, so nobody else can use it as an open proxy. `wrangler.toml` places it in a US data centre so the camera sites see a US address.

1. Install [Wrangler](https://developers.cloudflare.com/workers/wrangler/install-and-update/) and sign in with `npx wrangler login`.
2. In this folder, run `npx wrangler secret put KEY` and type a long random key.
3. Run `npx wrangler deploy`.
4. In Greyline, open Settings > Cameras, press Use a proxy and paste `https://cams-us.<your subdomain>.workers.dev/<your key>`.
