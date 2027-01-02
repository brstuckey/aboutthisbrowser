# About This Browser

A small, dependency-free web app that detects and displays information
about the visitor's **browser, device, and environment** — client-side —
plus a tiny server-side observer that reports everything the *server* can
see about the request (headers, real client IP, whois enrichment of that
IP).

![About This Browser — the site rendered as Windows 95 application windows on a teal desktop](aboutthisbrowser.jpeg)

## What it shows

- **Browser** — name & version (via Client Hints when available, User-Agent otherwise), plus the rendering engine
- **Device & OS** — operating system, platform, mobile flag, CPU cores, device memory, touch points
- **Display** — screen resolution, viewport, pixel ratio, color depth, orientation
- **Locale & network** — language(s), time zone, UTC offset, online/offline
- **Storage & privacy** — cookies, `localStorage`, `sessionStorage` availability
- **User-Agent** — the raw UA string with a one-click copy button
- **Server-side view** (`/api/info`) — request headers, real client IP
  (honors `CF-Connecting-IP` / `X-Real-IP` / `X-Forwarded-For`), IP
  classification and whois lookup of the visitor's ISP/organization,
  and transport details. Server identity details (hostname, platform,
  Python version) are deliberately *not* reported — the site is public
  and they would be free recon.

Client-side values are read from browser APIs locally. The server-side
view is fetched from this site's own backend (`/api/info`); nothing is
sent to any third party.

## Files

| File          | Purpose                     |
| ------------- | --------------------------- |
| `index.html`  | Page structure              |
| `style.css`   | Styling (Windows 95 theme)  |
| `app.js`     | Detection logic (vanilla JS)|
| `server/info_server.py` | Server-side observer endpoint (stdlib only, listens on 127.0.0.1:8099) |
| `server/aboutthisbrowser-info.service` | systemd unit for the observer |
| `deploy.sh`   | Idempotent nginx + backend + firewall deployment |
| `Dockerfile`  | Container image (nginx + backend in one) |
| `docker-compose.yml` | One-command container deployment |
| `docker/`     | Container nginx config, headers snippet, entrypoint |
| `Deploying About This Browser.md` | Full deployment guide |
| `LICENSE`     | GNU GPL v3 license          |

## Run locally

Any static file server works for the frontend (the server-side panel
will report a fetch error without the backend):

```sh
python3 -m http.server 8080
```

Then open <http://localhost:8080>.

## Deploy

**Docker (recommended):**

```sh
docker compose up -d --build
```

Then open <http://localhost:8080>. Full instructions — including bare
metal via `deploy.sh` and Cloudflare tunnel setups — in
[Deploying About This Browser](<Deploying%20About%20This%20Browser.md>).

`deploy.sh` (run as root on the target host) installs nginx, the static
files, and the observer backend + systemd unit, writes a hardened vhost
(real-IP handling for the Cloudflare tunnel, security headers, rate
limiting on `/api/info`), and restricts SSH/HTTP to the site LAN with
ufw. Staged files are read from a staging directory (default
`/home/stuckey/aboutthisbrowser-staging`, override with `ATB_STAGING`);
the LAN allowed through the firewall is set with `ATB_LAN` (default
`10.1.0.0/16`).

The site is exposed to the internet through a **Cloudflare tunnel**: a
cloudflared connector on a sibling host forwards to this host's nginx
(`:80`), and Cloudflare's edge terminates TLS at
<https://browser.entropybox.io>. nginx trusts the edge's
`CF-Connecting-IP` header so visitors are attributed their real IP
instead of the tunnel host's.

Note: high-entropy Client Hints (`getHighEntropyValues`) require a
secure context, so they only populate when the site is reached over
HTTPS (i.e. through the tunnel), not over plain-HTTP LAN access.

## License

This project is free software: you can redistribute it and/or modify it
under the terms of the GNU General Public License as published by the
Free Software Foundation, either version 3 of the License, or (at your
option) any later version. See the [LICENSE](LICENSE) file for details.