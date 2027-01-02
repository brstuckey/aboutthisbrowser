#!/bin/sh
# About This Browser container entrypoint:
#   1. Generate the realip trust list from $ATB_REALIP_FROM — a
#      space-separated list of networks whose CF-Connecting-IP header
#      nginx should honor (i.e. the network(s) your Cloudflare tunnel
#      connector reaches this container from).
#   2. Start the observer backend on the container loopback.
#   3. Run nginx in the foreground.
set -eu

: "${ATB_REALIP_FROM:=127.0.0.1 172.16.0.0/12}"

{
  for net in $ATB_REALIP_FROM; do
    echo "set_real_ip_from $net;"
  done
  echo "real_ip_header cf-connecting-ip;"
  echo "real_ip_recursive on;"
} > /etc/nginx/conf.d/00-realip.conf

python3 /opt/aboutthisbrowser/info_server.py &

exec nginx -g "daemon off;"