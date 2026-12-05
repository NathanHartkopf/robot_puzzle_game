#!/usr/bin/env bash
# Build + flash Seeed XIAO ESP32S3 Sense MJPEG firmware; capture stream URL.
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
SKETCH_DIR="${SCRIPT_DIR}/esp32_cam"
ENV_FILE="${SCRIPT_DIR}/.env"
PORT="${ESP32_PORT:-/dev/cu.usbmodem21101}"
FQBN="esp32:esp32:XIAO_ESP32S3:PSRAM=opi,PartitionScheme=default_8MB,FlashMode=qio,FlashSize=8M"

if [[ ! -f "$ENV_FILE" ]]; then
  echo "Missing ${ENV_FILE}" >&2
  exit 1
fi

# shellcheck disable=SC1090
set -a
source "$ENV_FILE"
set +a

if [[ -z "${WIFI_SSID:-}" || -z "${WIFI_PASSWORD:-}" ]]; then
  echo "Add WIFI_SSID and WIFI_PASSWORD to stream/.env" >&2
  exit 1
fi

export WIFI_SSID WIFI_PASSWORD SKETCH_DIR
python3 - <<'PY'
import os
from pathlib import Path

def c_escape(s: str) -> str:
    return s.replace("\\", "\\\\").replace('"', '\\"')

path = Path(os.environ["SKETCH_DIR"]) / "wifi_secrets.h"
path.write_text(
    "#pragma once\n\n"
    f'#define WIFI_SSID     "{c_escape(os.environ["WIFI_SSID"])}"\n'
    f'#define WIFI_PASSWORD "{c_escape(os.environ["WIFI_PASSWORD"])}"\n'
)
print(f"Wrote {path}")
PY

if ! command -v arduino-cli >/dev/null; then
  echo "arduino-cli not found. brew install arduino-cli" >&2
  exit 1
fi

if [[ ! -e "$PORT" ]]; then
  echo "Serial port ${PORT} not found. Set ESP32_PORT=..." >&2
  arduino-cli board list || true
  exit 1
fi

echo "Compiling for ${FQBN}…"
arduino-cli compile --fqbn "$FQBN" "$SKETCH_DIR"

echo "Uploading to ${PORT}…"
arduino-cli upload -p "$PORT" --fqbn "$FQBN" "$SKETCH_DIR"

echo "Waiting for WiFi + stream URL on serial…"
export PORT ENV_FILE
python3 - <<'PY'
import re, sys, time, os
from pathlib import Path

try:
    import serial
except ImportError:
    print("Install pyserial to auto-capture IP: python3 -m pip install pyserial", file=sys.stderr)
    sys.exit(0)

port = os.environ["PORT"]
env_path = Path(os.environ["ENV_FILE"])
ser = serial.Serial(port, 115200, timeout=1)
deadline = time.time() + 60
url = None
pat = re.compile(r"Stream URL: (http://[0-9.]+:[0-9]+/stream)")
ip_pat = re.compile(r"WiFi OK\s+IP=([0-9.]+)")
while time.time() < deadline:
    line = ser.readline().decode("utf-8", errors="replace").rstrip()
    if not line:
        continue
    print(line)
    m = pat.search(line)
    if m:
        url = m.group(1)
        break
    m = ip_pat.search(line)
    if m and not url:
        url = f"http://{m.group(1)}:81/stream"
ser.close()
if not url:
    print("Timed out waiting for stream URL", file=sys.stderr)
    sys.exit(1)
print(f"\nDetected {url}")
lines = env_path.read_text().splitlines()
out, found = [], False
for line in lines:
    if line.startswith("ESP32_STREAM_URL="):
        out.append(f"ESP32_STREAM_URL={url}")
        found = True
    else:
        out.append(line)
if not found:
    out.append(f"ESP32_STREAM_URL={url}")
env_path.write_text("\n".join(out) + "\n")
print(f"Updated ESP32_STREAM_URL in {env_path}")
PY

echo "Done. Start Twitch with: ./start-twitch.sh"
