#!/usr/bin/env python3
"""Pi drive server: POST /drive → V1/V2 line on /dev/serial0 → Pro Micro (2× DRV8833).

HTTP API on :82:
  POST /drive   body "V1 <l> <r>" | "V2 <fwd> <strafe> <yaw> [speed]"
                or JSON {left,right} | {fwd,strafe,yaw,speed?}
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
V2_RE = re.compile(
    r"^\s*V2\s+(-?[\d.]+)\s+(-?[\d.]+)\s+(-?[\d.]+)(?:\s+(-?[\d.]+))?"
)

uart = serial.Serial(UART, BAUD, timeout=0, write_timeout=0.05)
lock = threading.Lock()
state = {
    "fwd": 0.0,
    "strafe": 0.0,
    "yaw": 0.0,
    "speed": 1.0,
    "left": 0.0,
    "right": 0.0,
    "ok": False,
    "at": 0.0,
}


def clamp(v: float, lo: float = -1.0, hi: float = 1.0) -> float:
    return max(lo, min(hi, v))


def send_line(line: str) -> None:
    with lock:
        uart.write(f"{line}\n".encode())
        state["ok"] = True
        state["at"] = time.monotonic()


def send_v1(left: float, right: float) -> None:
    left, right = clamp(left), clamp(right)
    send_line(f"V1 {left:.3f} {right:.3f}")
    state.update(
        left=left,
        right=right,
        fwd=(left + right) * 0.5,
        strafe=0.0,
        yaw=(right - left) * 0.5,
    )


def send_v2(
    fwd: float, strafe: float, yaw: float, speed: float | None = None
) -> None:
    fwd, strafe, yaw = clamp(fwd), clamp(strafe), clamp(yaw)
    if speed is None:
        speed = state["speed"]
    speed = clamp(speed, 0.0, 1.25)
    send_line(f"V2 {fwd:.3f} {strafe:.3f} {yaw:.3f} {speed:.3f}")
    state.update(
        fwd=fwd,
        strafe=strafe,
        yaw=yaw,
        speed=speed,
        left=fwd - yaw,
        right=fwd + yaw,
    )


def parse_body(body: str) -> tuple[str, tuple] | None:
    m2 = V2_RE.match(body)
    if m2:
        speed = float(m2.group(4)) if m2.group(4) is not None else None
        return "v2", (
            float(m2.group(1)),
            float(m2.group(2)),
            float(m2.group(3)),
            speed,
        )
    m1 = V1_RE.match(body)
    if m1:
        return "v1", (float(m1.group(1)), float(m1.group(2)))
    try:
        data = json.loads(body)
        if "fwd" in data or "strafe" in data or "yaw" in data or "speed" in data:
            speed = data.get("speed")
            return "v2", (
                float(data.get("fwd", 0)),
                float(data.get("strafe", 0)),
                float(data.get("yaw", 0)),
                float(speed) if speed is not None else None,
            )
        return "v1", (float(data["left"]), float(data["right"]))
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
            "drive": {
                "ok": state["ok"],
                "fwd": state["fwd"],
                "strafe": state["strafe"],
                "yaw": state["yaw"],
                "speed": state["speed"],
                "left": state["left"],
                "right": state["right"],
                "age_ms": age,
            },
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
            self._json(
                400,
                {"ok": False, "error": "expected V1/V2 or JSON"},
            )
            return
        kind, vals = parsed
        if kind == "v2":
            send_v2(*vals)
        else:
            send_v1(*vals)
        self._json(200, {
            "ok": True,
            "fwd": state["fwd"],
            "strafe": state["strafe"],
            "yaw": state["yaw"],
            "speed": state["speed"],
            "left": state["left"],
            "right": state["right"],
        })


def main() -> None:
    httpd = ThreadingHTTPServer(("0.0.0.0", PORT), Handler)
    httpd.daemon_threads = True

    def stop(*_args) -> None:
        send_v2(0.0, 0.0, 0.0)
        threading.Thread(target=httpd.shutdown, daemon=True).start()

    signal.signal(signal.SIGTERM, stop)
    signal.signal(signal.SIGINT, stop)
    print(f"drive :{PORT} → {UART} @ {BAUD}", flush=True)
    send_v2(0.0, 0.0, 0.0)
    httpd.serve_forever()
    uart.close()
    sys.exit(0)


if __name__ == "__main__":
    main()
