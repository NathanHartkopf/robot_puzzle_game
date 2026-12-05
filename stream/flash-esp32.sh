#!/usr/bin/env bash
# Build + flash Seeed XIAO ESP32S3 Sense MJPEG firmware.
# Prefers USB when ESP32_PORT exists; otherwise OTA over Wi‑Fi (ArduinoOTA or HTTP /ota).
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
SKETCH_DIR="${SCRIPT_DIR}/esp32_cam"
ENV_FILE="${SCRIPT_DIR}/.env"
BUILD_DIR="${SCRIPT_DIR}/.build/esp32_cam"
PORT="${ESP32_PORT:-}"
FQBN="esp32:esp32:XIAO_ESP32S3:PSRAM=opi,PartitionScheme=default_8MB,FlashMode=qio,FlashSize=8M"
ESPOTA="${HOME}/Library/Arduino15/packages/esp32/hardware/esp32/2.0.17/tools/espota.py"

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

if [[ -z "${OTA_PASSWORD:-}" ]]; then
  OTA_PASSWORD="$(openssl rand -hex 12)"
  echo "OTA_PASSWORD=${OTA_PASSWORD}" >>"$ENV_FILE"
  echo "Generated OTA_PASSWORD and appended to ${ENV_FILE}"
fi

OTA_HOSTNAME="${OTA_HOSTNAME:-robot-sense}"

shopt -s nullglob

# Resolve default USB port if unset — prefer Espressif (0x303A)
if [[ -z "$PORT" ]]; then
  ESP_PORT="$(python3 - <<'PY'
import serial.tools.list_ports
for p in serial.tools.list_ports.comports():
    if p.vid == 0x303A:
        print(p.device)
        break
PY
)"
  if [[ -n "${ESP_PORT}" ]]; then
    PORT="$ESP_PORT"
  fi
fi

# OTA host from env or ESP32_STREAM_URL
OTA_HOST="${ESP32_OTA_HOST:-}"
if [[ -z "$OTA_HOST" && -n "${ESP32_STREAM_URL:-}" ]]; then
  OTA_HOST="$(python3 - <<'PY'
import os, re
u = os.environ.get("ESP32_STREAM_URL", "")
m = re.match(r"https?://([^:/]+)", u)
print(m.group(1) if m else "")
PY
)"
fi
OTA_HOST="${OTA_HOST:-192.168.4.44}"

export WIFI_SSID WIFI_PASSWORD OTA_PASSWORD OTA_HOSTNAME SKETCH_DIR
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
    f'#define OTA_HOSTNAME  "{c_escape(os.environ["OTA_HOSTNAME"])}"\n'
    f'#define OTA_PASSWORD  "{c_escape(os.environ["OTA_PASSWORD"])}"\n'
)
print(f"Wrote {path}")
PY

if ! command -v arduino-cli >/dev/null; then
  echo "arduino-cli not found. brew install arduino-cli" >&2
  exit 1
fi

mkdir -p "$BUILD_DIR"
echo "Compiling for ${FQBN}…"
arduino-cli compile --fqbn "$FQBN" --output-dir "$BUILD_DIR" "$SKETCH_DIR"

BIN="${BUILD_DIR}/esp32_cam.ino.bin"
if [[ ! -f "$BIN" ]]; then
  echo "Missing firmware bin at ${BIN}" >&2
  exit 1
fi

upload_usb() {
  local port="$1"
  echo "Uploading via USB ${port}…"
  arduino-cli upload -p "$port" --fqbn "$FQBN" --input-dir "$BUILD_DIR"
}

upload_arduino_ota() {
  local host="$1"
  if [[ ! -f "$ESPOTA" ]]; then
    ESPOTA="$(find "${HOME}/Library/Arduino15/packages/esp32" -name espota.py 2>/dev/null | head -1 || true)"
  fi
  if [[ -z "$ESPOTA" || ! -f "$ESPOTA" ]]; then
    echo "espota.py not found" >&2
    return 1
  fi
  echo "Uploading via ArduinoOTA ${host}:3232…"
  python3 "$ESPOTA" -i "$host" -p 3232 -a "$OTA_PASSWORD" -f "$BIN" -r
}

upload_http_ota() {
  local host="$1"
  echo "Uploading via HTTP OTA http://${host}:82/ota …"
  # Pause go2rtc pull so Sense has bandwidth/RAM (best-effort)
  curl -sS -m 2 -X POST "http://127.0.0.1:1984/api/streams?src=robot_${LIVE_CAM_TOKEN:-}" -d '' >/dev/null 2>&1 || true
  curl -sS -m 180 -X POST \
    -H "X-OTA-Password: ${OTA_PASSWORD}" \
    -H "Content-Type: application/octet-stream" \
    --data-binary @"${BIN}" \
    "http://${host}:82/ota"
  echo
}

MODE="auto"
if [[ "${1:-}" == "--usb" ]]; then MODE="usb"; shift || true; fi
if [[ "${1:-}" == "--ota" ]]; then MODE="ota"; shift || true; fi
if [[ "${1:-}" == "--http-ota" ]]; then MODE="http-ota"; shift || true; fi

case "$MODE" in
  usb)
    if [[ -z "$PORT" || ! -e "$PORT" ]]; then
      echo "USB port not found. Set ESP32_PORT=..." >&2
      arduino-cli board list || true
      exit 1
    fi
    upload_usb "$PORT"
    ;;
  ota)
    upload_arduino_ota "$OTA_HOST" || upload_http_ota "$OTA_HOST"
    ;;
  http-ota)
    upload_http_ota "$OTA_HOST"
    ;;
  auto)
    if [[ -n "$PORT" && -e "$PORT" ]]; then
      upload_usb "$PORT"
    else
      echo "No USB Espressif port — trying OTA to ${OTA_HOST}"
      if ! upload_arduino_ota "$OTA_HOST"; then
        echo "ArduinoOTA failed — trying HTTP /ota"
        upload_http_ota "$OTA_HOST"
      fi
    fi
    ;;
esac

# Optional: capture stream URL over USB serial after USB flash
if [[ -n "${PORT:-}" && -e "${PORT:-}" ]]; then
  echo "Waiting for WiFi + stream URL on serial…"
  export PORT ENV_FILE
  python3 - <<'PY' || true
import re, sys, time, os
from pathlib import Path

try:
    import serial
except ImportError:
    print("Install pyserial to auto-capture IP: python3 -m pip install pyserial", file=sys.stderr)
    sys.exit(0)

port = os.environ["PORT"]
env_path = Path(os.environ["ENV_FILE"])
try:
    ser = serial.Serial(port, 115200, timeout=1)
except Exception as e:
    print(f"Serial open failed (ok after OTA): {e}")
    sys.exit(0)
deadline = time.time() + 45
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
    print("Timed out waiting for stream URL (device may still be fine)", file=sys.stderr)
    sys.exit(0)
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
else
  echo "Waiting for OTA reboot + :82/status…"
  for _ in $(seq 1 30); do
    if curl -sS -m 2 "http://${OTA_HOST}:82/status" | grep -q ota; then
      curl -sS -m 2 "http://${OTA_HOST}:82/status"; echo
      break
    fi
    sleep 2
  done
fi

echo "Done. Next flashes: ./stream/flash-esp32.sh --ota   # or --http-ota"
echo "USB fallback:        ./stream/flash-esp32.sh --usb"
