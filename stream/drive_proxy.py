#!/usr/bin/env python3
"""LAN reverse proxy: public nginx → Mac:8091 → Sense :81 (/drive, /status, OPTIONS)."""
from __future__ import annotations

import os
import sys
from http.client import HTTPConnection
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlsplit

# Prefer Sense drive server (:82) so MJPEG on :81 cannot stall motor commands.
UPSTREAM = os.environ.get("DRIVE_UPSTREAM", "http://192.168.4.44:82").rstrip("/")
LISTEN_HOST = os.environ.get("DRIVE_PROXY_HOST", "0.0.0.0")
LISTEN_PORT = int(os.environ.get("DRIVE_PROXY_PORT", "8091"))
ALLOWED_PATHS = {"/drive", "/status"}


class Handler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def log_message(self, fmt: str, *args) -> None:
        sys.stderr.write("%s - %s\n" % (self.address_string(), fmt % args))

    def _cors(self) -> None:
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type")
        self.send_header("Access-Control-Max-Age", "86400")

    def do_OPTIONS(self) -> None:  # noqa: N802
        if self.path.split("?", 1)[0] not in ALLOWED_PATHS:
            self.send_error(404)
            return
        self.send_response(204)
        self._cors()
        self.end_headers()

    def do_GET(self) -> None:  # noqa: N802
        self._proxy()

    def do_POST(self) -> None:  # noqa: N802
        self._proxy()

    def _proxy(self) -> None:
        path = self.path.split("?", 1)[0]
        if path not in ALLOWED_PATHS:
            self.send_error(404, "only /drive and /status")
            return

        length = int(self.headers.get("Content-Length", "0") or 0)
        body = self.rfile.read(length) if length > 0 else None

        up = urlsplit(UPSTREAM)
        conn = HTTPConnection(up.hostname, up.port or 80, timeout=5)
        headers = {
            "Host": up.netloc,
            "Connection": "close",
        }
        if "Content-Type" in self.headers:
            headers["Content-Type"] = self.headers["Content-Type"]
        try:
            conn.request(self.command, self.path, body=body, headers=headers)
            resp = conn.getresponse()
            data = resp.read()
        except Exception as exc:  # noqa: BLE001
            self.send_response(502)
            self._cors()
            self.send_header("Content-Type", "application/json")
            self.end_headers()
            self.wfile.write(f'{{"ok":false,"error":"{exc}"}}'.encode())
            return
        finally:
            conn.close()

        self.send_response(resp.status)
        self._cors()
        ct = resp.getheader("Content-Type")
        if ct:
            self.send_header("Content-Type", ct)
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        if self.command != "HEAD":
            self.wfile.write(data)


def main() -> None:
    print(f"drive proxy {LISTEN_HOST}:{LISTEN_PORT} → {UPSTREAM}", flush=True)
    httpd = ThreadingHTTPServer((LISTEN_HOST, LISTEN_PORT), Handler)
    httpd.serve_forever()


if __name__ == "__main__":
    main()
