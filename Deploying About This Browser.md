# Deploying About This Browser

This guide covers the supported ways to run the app:

1. **[Docker](#1-docker-recommended)** — one container, one command (recommended)
2. **[Bare metal (Ubuntu/Debian)](#2-bare-metal-ubuntudebian)** — the production shape, via `deploy.sh`
3. **[Local development](#3-local-development)** — no container needed for frontend work

The app is two pieces: a dependency-free static frontend, and a
Python-standard-library-only observer backend that nginx exposes at
`/api/info`. Both deployment shapes run the same files from this repo.

---

## 1. Docker (recommended)

### Quick start

```sh
docker compose up -d --build
```

Then open <http://localhost:8080>.

That single container runs nginx (static site + reverse proxy) and the
Python backend (bound to the container's loopback, never exposed
directly). A health check watches the site every 30 s.

### Building without compose

```sh
docker build -t aboutthisbrowser .
docker run -d --name aboutthisbrowser \
  -p 8080:80 \
  --restart unless-stopped \
  aboutthisbrowser
```

### Configuration

| Variable | Default | Meaning |
| --- | --- | --- |
| `ATB_PORT` | `8080` | Host port published for the site (compose only) |
| `ATB_REALIP_FROM` | `127.0.0.1 172.16.0.0/12` | Space-separated list of networks whose `CF-Connecting-IP` header nginx should honor |

`ATB_REALIP_FROM` matters only when a Cloudflare tunnel (or other
proxy) sits in front of the container: nginx then trusts the edge's
`CF-Connecting-IP` header from those networks so visitors are
attributed their real IP instead of the proxy's. The default covers
loopback plus Docker's private bridge ranges, which handles the common
setups below.

### Behind a Cloudflare tunnel

- **cloudflared on the same host** (quick tunnel or named tunnel):
  point it at the published port, e.g.
  `cloudflared tunnel --url http://127.0.0.1:8080`. Connections arrive
  from Docker's gateway, which the default `ATB_REALIP_FROM` already
  trusts — nothing to configure.
- **cloudflared in its own container**: put it on a network shared with
  this app and set `ATB_REALIP_FROM` to that network's subnet (e.g.
  `172.20.0.0/16`), or run the connector with `network_mode: host`
  (then the default works).

With **direct exposure** (no tunnel), the real client IP arrives as the
socket peer anyway, so visitor attribution works without any
configuration.

### Verify the container

```sh
curl -s -o /dev/null -w "%{http_code}\n" http://localhost:8080/
# -> 200

curl -s http://localhost:8080/api/info
# -> JSON; client.real_ip should be your client IP, server block should
#    contain only {"software": "AboutThisBrowser/2.0"}

# Simulate a tunneled visitor (expect real_ip: 1.1.1.1, scheme: https):
curl -s -H "CF-Connecting-Ip: 1.1.1.1" http://localhost:8080/api/info

docker inspect --format '{{.State.Health.Status}}' aboutthisbrowser
# -> healthy (after ~30 s)
```

### Update

```sh
git pull
docker compose up -d --build
```

If you changed `app.js` or `style.css` and something sits in front of
the container that caches (e.g. the Cloudflare edge), bump the `?v=`
versions in `index.html` so clients fetch fresh bytes.

---

## 2. Bare metal (Ubuntu/Debian)

The production shape: nginx on the host, the backend as a systemd unit
on `127.0.0.1:8099`, and a firewall restricting SSH/HTTP to your LAN.
`deploy.sh` does all of it and is idempotent — safe to re-run.

### Steps

1. Install `whois` if it is not present (`deploy.sh` does **not**
   install it): `sudo apt install whois`
2. Clone this repo and copy the five deployment files to a staging
   directory on the target host:

   ```sh
   scp index.html style.css app.js \
       server/info_server.py server/aboutthisbrowser-info.service \
       deploy.sh \
       user@target:/home/user/aboutthisbrowser-staging/
   ```

3. Run it:

   ```sh
   sudo bash /home/user/aboutthisbrowser-staging/deploy.sh
   ```

   Expect `DEPLOY_DONE` at the end. It exits non-zero with an
   `ERROR:` line if anything is missing.

### What deploy.sh configures

- nginx serving `/var/www/aboutthisbrowser` on `:80`, proxying
  `/api/info` to the backend
- the `aboutthisbrowser-info` systemd unit (runs as `www-data`,
  `NoNewPrivileges`, `PrivateTmp`)
- a hardened vhost: real-IP handling for the Cloudflare tunnel
  (`CF-Connecting-IP` trusted from loopback + your LAN only), security
  headers, `Cache-Control: no-store`, rate limiting on `/api/info`
  (6 req/min/IP), `server_tokens off`
- ufw rules allowing `22/tcp` and `80/tcp` from your LAN only

### Configuration

| Variable | Default | Meaning |
| --- | --- | --- |
| `ATB_STAGING` | `/home/stuckey/aboutthisbrowser-staging` | Where the staged files are read from |
| `ATB_LAN` | `10.1.0.0/16` | Network allowed through the firewall (and trusted for `CF-Connecting-IP`) — set this to your LAN, including whichever host runs the cloudflared connector |

Example:

```sh
sudo ATB_LAN=192.168.1.0/24 bash deploy.sh
```

### Behind a Cloudflare tunnel

Run a cloudflared connector on any host that can reach the server's
`:80` (same LAN is fine), pointing it at `http://<server>:80`. The
vhost trusts the edge's `CF-Connecting-IP` header from `ATB_LAN`, so
visitors are attributed their real IP instead of the connector's.

---

## 3. Local development

The frontend needs no build step:

```sh
python3 -m http.server 8080
```

Open <http://localhost:8080>. The server-side panel will report a fetch
error without the backend; to see it working, run the Docker shape
above. The backend alone can be run with
`python3 server/info_server.py` (listens on `127.0.0.1:8099`), but it
expects a proxy in front for correct visitor attribution.

---

## Security notes (both shapes)

- The backend listens on **loopback only** — never publish `8099`.
- `/api/info` is rate-limited, refuses to run `whois` on non-IP header
  values, and keeps a bounded (LRU, 512 entries) whois cache.
- The API's `server` block deliberately reports only the app's own
  name — hostname, platform, and Python version are **not** exposed.
  Keep it that way; the site is meant to be public.
- The CSP allows `script-src 'self' 'unsafe-inline'` because
  Cloudflare injects its challenge-platform script into HTML responses;
  removing `'unsafe-inline'` can break challenged visitors.
- On bare metal, keep the firewall LAN-only so the open internet
  reaches the app only through your tunnel.