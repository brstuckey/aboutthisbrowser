# About This Browser

A small, dependency-free static web app that detects and displays information
about the visitor's **browser, device, and environment** — entirely
client-side. No backend, no build step, no network calls, no dependencies.

## What it shows

- **Browser** — name & version (via Client Hints when available, User-Agent otherwise), plus the rendering engine
- **Device & OS** — operating system, platform, mobile flag, CPU cores, device memory, touch points
- **Display** — screen resolution, viewport, pixel ratio, color depth, orientation
- **Locale & network** — language(s), time zone, UTC offset, online/offline
- **Storage & privacy** — cookies, `localStorage`, `sessionStorage` availability
- **User-Agent** — the raw UA string with a one-click copy button

Everything is read from browser APIs on the client. Nothing is sent to a server.

## Run locally

Any static file server works:

```sh
python3 -m http.server 8080
```

Then open <http://localhost:8080>.

## Deploy

Static files only. Copy `index.html`, `style.css`, and `app.js` to any web
server (nginx, Caddy, GitHub Pages, an object store, …). No build required.

## Files

| File          | Purpose                     |
| ------------- | --------------------------- |
| `index.html`  | Page structure              |
| `style.css`   | Styling (dark theme)        |
| `app.js`     | Detection logic (vanilla JS)|