#!/usr/bin/env python3
"""Pi drive server: POST /drive → V1 line on /dev/serial0 → Pro Micro (2× DRV8833).

Same HTTP API the XIAO Sense exposed on :82:
  POST /drive   body "V1 <l> <r>" or {"left":..,"right":..}
  GET  /status  JSON status
"""
from __future__ import annotations

import json
import os
import re
import signal
import socket
import sys
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

import serial

PORT = int(os.environ.get("DRIVE_PORT", "82"))
UART = os.environ.get("MOTOR_UART", "/dev/serial0")
BAUD = int(os.environ.get("MOTOR_BAUD", "115200"))
V1_RE = re.compile(r"^\s*V1\s+(-?[\d.]+)\s+(-?[\d.]+)")

uart = serial.Serial(UART, BAUD, timeout=0, write_timeout=0.05)
lock = threading.Lock()
state = {"left": 0.0, "right": 0.0, "ok": False, "at": 0.0}


def clamp(v: float) -> float:
    return max(-1.0, min(1.0, v))


def send_drive(left: float, right: float) -> None:
    left, right = clamp(left), clamp(right)
    with lock:
        uart.write(f"V1 {left:.3f} {right:.3f}\n".encode())
        state.update(left=left, right=right, ok=True, at=time.monotonic())


def parse_body(body: str) -> tuple[float, float] | None:
    m = V1_RE.match(body)
    if m:
        return float(m.group(1)), float(m.group(2))
    try:
        data = json.loads(body)
        return float(data["left"]), float(data["right"])
    except (ValueError, KeyError, TypeError):
        return None


def local_ip() -> str:
    try:
        with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as s:
            s.connect(("10.255.255.255", 1))
            return s.getsockname()[0]
    except OSError:
        return ""


class Handler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def log_message(self, fmt: str, *args) -> None:
        pass

    def _json(self, status: int, payload: dict) -> None:
        data = json.dumps(payload).encode()
        self.send_response(status)
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def do_OPTIONS(self) -> None:  # noqa: N802
        self.send_response(204)
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type")
        self.send_header("Content-Length", "0")
        self.end_headers()

    def do_GET(self) -> None:  # noqa: N802
        if self.path.split("?", 1)[0] != "/status":
            self._json(404, {"ok": False, "error": "not found"})
            return
        age = int((time.monotonic() - state["at"]) * 1000) if state["ok"] else 0
        self._json(200, {
            "ip": local_ip(),
            "host": socket.gethostname(),
            "stream": "rtsp://:8554/cam",
            "motor_uart": UART,
            "drive": {"ok": state["ok"], "left": state["left"],
                      "right": state["right"], "age_ms": age},
        })

    def do_POST(self) -> None:  # noqa: N802
        if self.path.split("?", 1)[0] != "/drive":
            self._json(404, {"ok": False, "error": "not found"})
            return
        length = int(self.headers.get("Content-Length", "0") or 0)
        if length <= 0 or length > 256:
            self._json(400, {"ok": False, "error": "bad body"})
            return
        parsed = parse_body(self.rfile.read(length).decode(errors="replace"))
        if parsed is None:
            self._json(400, {"ok": False, "error": "expected V1 <l> <r> or JSON"})
            return
        send_drive(*parsed)
        self._json(200, {"ok": True, "left": state["left"], "right": state["right"]})


def main() -> None:
    httpd = ThreadingHTTPServer(("0.0.0.0", PORT), Handler)
    httpd.daemon_threads = True

    def stop(*_args) -> None:
        send_drive(0.0, 0.0)
        threading.Thread(target=httpd.shutdown, daemon=True).start()

    signal.signal(signal.SIGTERM, stop)
    signal.signal(signal.SIGINT, stop)
    print(f"drive :{PORT} → {UART} @ {BAUD}", flush=True)
    send_drive(0.0, 0.0)
    httpd.serve_forever()
    uart.close()
    sys.exit(0)


if __name__ == "__main__":
    main()
