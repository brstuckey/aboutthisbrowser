#!/usr/bin/env python3
"""
About This Browser — server-side observer.

A tiny, dependency-free HTTP endpoint (Python standard library only) that
reports everything the *server* can observe about an incoming request:

  * every HTTP request header the server received
  * the visitor's real IP address (honoring CF-Connecting-IP / X-Real-IP /
    X-Forwarded-For)
  * an enrichment block: IP classification + a whois lookup of the
    ISP / organization that holds that IP (cached per IP)
  * transport / connection details
  * server clock and request metadata

It is designed to run on localhost behind a reverse proxy (nginx), which
forwards the original client headers and sets X-Real-IP / X-Forwarded-*.

Listens on 127.0.0.1:8099 (not exposed directly; reached via nginx's
/api/info location).
"""

import ipaddress
import json
import subprocess
import time
from collections import OrderedDict
from datetime import datetime, timezone
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

LISTEN_HOST = "127.0.0.1"
LISTEN_PORT = 8099

# Headers a reverse proxy may add; reported separately for clarity.
# CF-Connecting-IP is set by the Cloudflare edge (and forwarded by
# cloudflared) and carries the real visitor IP when this site is exposed
# through a Cloudflare tunnel.
PROXY_HEADERS = (
    "cf-connecting-ip",
    "x-real-ip",
    "x-forwarded-for",
    "x-forwarded-proto",
    "x-forwarded-host",
    "x-forwarded-port",
    "cf-visitor",
    "cf-ipcountry",
    "cf-ray",
    "via",
)

# --- IP enrichment (whois) -------------------------------------------------
# The server only *observes* the IP; the ISP/organization behind it is
# *derived* by querying the regional internet registry (whois). Cached per IP.
WHOIS_ORG_KEYS = ("orgname", "organization", "organisation", "org-name", "descr")
WHOIS_NET_KEYS = ("netrange", "cidr", "inetnum")
WHOIS_ASN_KEYS = ("originas", "origin", "as number", "asn")
WHOIS_TTL_SECONDS = 3600
WHOIS_TIMEOUT_SECONDS = 8
WHOIS_CACHE_MAX = 512  # bound memory: evict least-recently-used entries
_WHOIS_CACHE = OrderedDict()  # ip -> {"result": dict, "ts": float}


def _whois_cache_put(ip, result, ts):
    _WHOIS_CACHE[ip] = {"result": result, "ts": ts}
    _WHOIS_CACHE.move_to_end(ip)
    while len(_WHOIS_CACHE) > WHOIS_CACHE_MAX:
        _WHOIS_CACHE.popitem(last=False)


def classify_ip(ip):
    try:
        addr = ipaddress.ip_address(ip)
    except ValueError:
        return "invalid"
    if addr.is_loopback:
        return "loopback"
    if addr.is_private:
        return "private (RFC 1918 / ULA)"
    if addr.is_reserved:
        return "reserved"
    return "public"


def whois_enrich(ip):
    now = time.time()
    cached = _WHOIS_CACHE.get(ip)
    if cached and now - cached["ts"] < WHOIS_TTL_SECONDS:
        return cached["result"]

    result = {"ip": ip, "ip_type": classify_ip(ip)}
    if result["ip_type"] == "invalid":
        # Never hand a header-supplied string to the whois binary.
        result["note"] = "not a valid IP address; whois skipped"
        _whois_cache_put(ip, result, now)
        return result
    try:
        proc = subprocess.run(
            ["whois", ip],
            capture_output=True,
            text=True,
            timeout=WHOIS_TIMEOUT_SECONDS,
        )
        output = proc.stdout or ""
        org = network = asn = None
        for line in output.splitlines():
            if ":" not in line:
                continue
            key, _, val = line.partition(":")
            key = key.strip().lower()
            val = val.strip()
            if not val:
                continue
            if org is None and key in WHOIS_ORG_KEYS:
                org = val
            if network is None and key in WHOIS_NET_KEYS:
                network = val
            if asn is None and key in WHOIS_ASN_KEYS:
                asn = val
        result["organization"] = org
        result["network"] = network
        result["asn"] = asn
        result["whois_raw"] = output
        if proc.returncode != 0:
            result["note"] = "whois exit code %d" % proc.returncode
    except FileNotFoundError:
        result["note"] = "whois binary not installed on this server"
    except subprocess.TimeoutExpired:
        result["note"] = "whois timed out after %ds" % WHOIS_TIMEOUT_SECONDS
    except Exception as exc:
        result["note"] = "whois error: %s" % exc

    _whois_cache_put(ip, result, now)
    return result


class InfoHandler(BaseHTTPRequestHandler):
    server_version = "AboutThisBrowser/2.0"
    sys_version = ""

    def _collect(self):
        headers = {k: v for k, v in self.headers.items()}
        lower = {k.lower(): v for k, v in headers.items()}

        direct_ip, direct_port = self.client_address[0], self.client_address[1]

        # Real client IP: prefer the Cloudflare edge header, then explicit
        # proxy headers, else the socket peer.
        real_ip = (
            lower.get("cf-connecting-ip")
            or lower.get("x-real-ip")
            or direct_ip
        )
        xff = lower.get("x-forwarded-for")
        scheme = lower.get("x-forwarded-proto") or "http"

        return {
            "generated_at_utc": datetime.now(timezone.utc).isoformat(),
            "request": {
                "method": self.command,
                "path": self.path,
                "http_version": self.request_version,
                "scheme": scheme,
            },
            "client": {
                "real_ip": real_ip,
                "direct_peer_ip": direct_ip,
                "direct_peer_port": direct_port,
                "x_forwarded_for": xff,
            },
            "headers": headers,
            "proxy_added_headers": {k: lower[k] for k in PROXY_HEADERS if k in lower},
            "enrichment": whois_enrich(real_ip),
            "server": {
                # Deliberately minimal: hostname, platform, and Python
                # version used to be reported here but were removed — the
                # site is public and that is free recon for attackers.
                "software": self.server_version,
            },
        }

    def do_GET(self):
        try:
            body = json.dumps(self._collect(), indent=2).encode("utf-8")
        except Exception as exc:  # never leak a stack trace to the visitor
            body = json.dumps({"error": str(exc)}).encode("utf-8")
        self.send_response(200)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)

    def log_message(self, fmt, *args):
        pass  # keep it quiet


def main():
    with ThreadingHTTPServer((LISTEN_HOST, LISTEN_PORT), InfoHandler) as httpd:
        httpd.serve_forever()


if __name__ == "__main__":
    main()