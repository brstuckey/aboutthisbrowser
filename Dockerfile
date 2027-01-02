# About This Browser — the static frontend and the stdlib-only observer
# backend in a single image: nginx serves the site and proxies /api/info
# to the Python endpoint on the container loopback.
FROM nginx:alpine

# python3 runs the backend; whois enriches visitor IPs (registry lookups).
RUN apk add --no-cache python3 whois

# Backend (observer endpoint; listens on 127.0.0.1:8099)
COPY server/info_server.py /opt/aboutthisbrowser/info_server.py

# Static frontend. chmod because COPY preserves source-file modes, and
# the nginx worker runs as the unprivileged "nginx" user.
COPY index.html style.css app.js /var/www/aboutthisbrowser/
RUN chmod -R a+rX /var/www/aboutthisbrowser /opt/aboutthisbrowser

# nginx site + security headers
COPY docker/aboutthisbrowser.conf /etc/nginx/conf.d/default.conf
COPY docker/headers.conf /etc/nginx/snippets/aboutthisbrowser-headers.conf

# Generates the realip trust list from $ATB_REALIP_FROM, starts the
# backend, and runs nginx in the foreground.
COPY docker/entrypoint.sh /entrypoint.sh
RUN chmod +x /entrypoint.sh

EXPOSE 80

HEALTHCHECK --interval=30s --timeout=3s --start-period=5s --retries=3 \
  CMD wget -q -O /dev/null http://127.0.0.1/ || exit 1

ENTRYPOINT ["/entrypoint.sh"]