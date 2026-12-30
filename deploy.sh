#!/usr/bin/env bash
# Deploy the "About This Browser" app (static frontend + server-side
# observer backend) with nginx. Intended to run as root (via sudo) on the
# target host. Idempotent.
#
# Topology this config assumes:
#   * nginx serves the static site on :80 and proxies /api/info to the
#     localhost-only Python backend (127.0.0.1:8099).
#   * A cloudflared connector (on this or a sibling host) forwards to this
#     nginx, and Cloudflare's edge terminates TLS in front of it.
#   * SSH (:22) and HTTP (:80) are restricted to the site LAN via ufw; the
#     open internet never talks to this host directly.
set -u

# ---- configuration --------------------------------------------------------
# Override with environment variables (ATB_STAGING, ATB_LAN) or edit the
# defaults below to match your network and layout.
STAGING="${ATB_STAGING:-/home/stuckey/aboutthisbrowser-staging}"
APP_DIR="/var/www/aboutthisbrowser"
OPT_DIR="/opt/aboutthisbrowser"
VHOST_AVAIL="/etc/nginx/sites-available/aboutthisbrowser"
VHOST_ENABLED="/etc/nginx/sites-enabled/aboutthisbrowser"
UNIT_SRC="$STAGING/aboutthisbrowser-info.service"
UNIT_DST="/etc/systemd/system/aboutthisbrowser-info.service"
# Networks allowed to reach SSH/HTTP: your site LAN, including whichever
# host runs the cloudflared connector.
LAN_NET="${ATB_LAN:-10.1.0.0/16}"

log() { echo "[deploy] $*"; }

# 1. Install nginx if missing
if ! command -v nginx >/dev/null 2>&1; then
  log "nginx not found; installing..."
  export DEBIAN_FRONTEND=noninteractive
  apt-get update -qq || { log "ERROR: apt-get update failed"; exit 1; }
  apt-get install -y -qq nginx || { log "ERROR: nginx install failed"; exit 1; }
else
  log "nginx already installed: $(nginx -v 2>&1)"
fi

# 2. Static files
log "preparing $APP_DIR"
mkdir -p "$APP_DIR"
for f in index.html style.css app.js; do
  if [ ! -f "$STAGING/$f" ]; then
    log "ERROR: missing staged file $STAGING/$f (did the file copy run?)"
    exit 1
  fi
  cp -f "$STAGING/$f" "$APP_DIR/$f"
done
chown -R www-data:www-data "$APP_DIR"
chmod -R a+rX "$APP_DIR"

# 3. Backend (observer endpoint) + systemd unit
if [ ! -f "$STAGING/info_server.py" ]; then
  log "ERROR: missing staged file $STAGING/info_server.py"
  exit 1
fi
mkdir -p "$OPT_DIR"
cp -f "$STAGING/info_server.py" "$OPT_DIR/info_server.py"
chown www-data:www-data "$OPT_DIR/info_server.py"
chmod a+r "$OPT_DIR/info_server.py"

if [ -f "$UNIT_SRC" ]; then
  cp -f "$UNIT_SRC" "$UNIT_DST"
  systemctl daemon-reload
  log "systemd unit installed"
fi
if systemctl is-active --quiet aboutthisbrowser-info; then
  systemctl restart aboutthisbrowser-info
  log "restarted aboutthisbrowser-info"
else
  systemctl enable --now aboutthisbrowser-info >/dev/null 2>&1 \
    || { log "ERROR: could not enable/start aboutthisbrowser-info"; exit 1; }
  log "started aboutthisbrowser-info"
fi

# 4. nginx virtual host + security-header snippet
#
# CF-Connecting-IP (set by the Cloudflare edge, forwarded by cloudflared)
# carries the real visitor IP. Trust it only from loopback and the site
# LAN; the realip module then rewrites $remote_addr to the visitor IP.
# Without this, every tunneled visitor would appear as the tunnel host.
log "writing security-header snippet"
cat > /etc/nginx/snippets/aboutthisbrowser-headers.conf <<'HDRS'
add_header X-Content-Type-Options "nosniff" always;
add_header X-Frame-Options "DENY" always;
add_header Referrer-Policy "no-referrer" always;
add_header Permissions-Policy "camera=(), microphone=(), geolocation=()" always;
# 'unsafe-inline' for scripts is required because Cloudflare injects
# its challenge-platform script into HTML responses. The app itself
# uses no inline scripts and renders all data via textContent.
add_header Content-Security-Policy "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self'; img-src 'self' data:; connect-src 'self'; object-src 'none'; frame-ancestors 'none'; base-uri 'self'; form-action 'none'" always;
HDRS

log "writing vhost config -> $VHOST_AVAIL"
cat > "$VHOST_AVAIL" <<'NGINX'
set_real_ip_from 127.0.0.1;
set_real_ip_from ::1;
set_real_ip_from __LAN_NET__;
real_ip_header cf-connecting-ip;
real_ip_recursive on;

# Visitors reach us over HTTPS via the Cloudflare edge; report that
# scheme. Direct LAN requests carry no CF-Connecting-IP and keep $scheme.
map $http_cf_connecting_ip $visitor_scheme {
    default https;
    ""      $scheme;
}

# /api/info runs a whois lookup per unique visitor IP (cached in the
# backend). Rate-limit it so a flood cannot spawn unbounded work.
limit_req_zone $binary_remote_addr zone=apiinfo:10m rate=6r/m;

server {
    listen 80 default_server;
    listen [::]:80 default_server;
    server_name _;

    server_tokens off;

    root /var/www/aboutthisbrowser;
    index index.html;

    location /api/info {
        include snippets/aboutthisbrowser-headers.conf;

        limit_req zone=apiinfo burst=5 nodelay;
        limit_req_status 429;

        proxy_pass http://127.0.0.1:8099;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        # $remote_addr is already the real visitor IP (realip module).
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $visitor_scheme;
    }

    location / {
        include snippets/aboutthisbrowser-headers.conf;
        # The site is tiny and freshness matters more than caching: keep
        # the Cloudflare edge (and browsers) from holding stale copies.
        add_header Cache-Control "no-store" always;
        try_files $uri $uri/ =404;
    }
}
NGINX
sed -i "s|__LAN_NET__|$LAN_NET|" "$VHOST_AVAIL"

# Replace the stock default site with ours (avoids default_server conflict)
rm -f /etc/nginx/sites-enabled/default
ln -sf "$VHOST_AVAIL" "$VHOST_ENABLED"

# 5. Firewall: expose SSH and HTTP to the site LAN only. The cloudflared
# connector reaches :80 from within the LAN, so the tunnel keeps working;
# the open internet never talks to this host directly.
if command -v ufw >/dev/null 2>&1; then
  log "ensuring ufw rules for $LAN_NET"
  ufw allow from "$LAN_NET" to any port 22 proto tcp >/dev/null
  ufw allow from "$LAN_NET" to any port 80 proto tcp >/dev/null
  if ufw status 2>/dev/null | grep -q "Status: active"; then
    log "ufw already active"
  else
    log "enabling ufw"
    ufw --force enable || { log "ERROR: ufw enable failed"; exit 1; }
  fi
else
  log "ufw not installed; skipping firewall (consider: apt install ufw)"
fi

# 6. Test + (re)load nginx
log "testing nginx config"
nginx -t || { log "ERROR: nginx config test failed"; exit 1; }
systemctl enable nginx >/dev/null 2>&1 || true
if systemctl is-active --quiet nginx; then
  systemctl reload nginx
  log "reloaded nginx"
else
  systemctl restart nginx
  log "started nginx"
fi

# 7. Status
log "nginx active: $(systemctl is-active nginx)"
log "info backend active: $(systemctl is-active aboutthisbrowser-info)"
if command -v ufw >/dev/null 2>&1; then
  log "ufw: $(ufw status 2>/dev/null | head -1)"
fi
if ss -tln | grep -qE '0\.0\.0\.0:80|\[::\]:80'; then
  log "listening on :80"
else
  log "WARNING: not listening on :80"
fi
log "DEPLOY_DONE"