#!/usr/bin/env bash
# Start go2rtc with ESP MJPEG ingest. Fan-out for Funnel viewers + local Twitch.
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ENV_FILE="${SCRIPT_DIR}/.env"
BIN="${SCRIPT_DIR}/bin/go2rtc"
CFG_RUNTIME="${SCRIPT_DIR}/go2rtc.runtime.yaml"

if [[ ! -x "$BIN" ]]; then
  echo "Missing ${BIN}. Run: ./install-go2rtc.sh" >&2
  exit 1
fi

if [[ ! -f "$ENV_FILE" ]]; then
  echo "Missing ${ENV_FILE}" >&2
  exit 1
fi

# shellcheck disable=SC1090
set -a
source "$ENV_FILE"
set +a

ESP32_STREAM_URL="${ESP32_STREAM_URL:-http://192.168.4.44:81/stream}"
if [[ -z "${LIVE_CAM_TOKEN:-}" ]]; then
  LIVE_CAM_TOKEN="$(python3 -c 'import secrets; print(secrets.token_urlsafe(18))')"
  printf '\nLIVE_CAM_TOKEN=%s\n' "$LIVE_CAM_TOKEN" >> "$ENV_FILE"
  echo "Generated LIVE_CAM_TOKEN and appended to .env"
fi

export ESP32_STREAM_URL LIVE_CAM_TOKEN ENV_FILE CFG_RUNTIME
python3 - <<'PY'
import os
from pathlib import Path

def yq(s: str) -> str:
    return s.replace("\\", "\\\\").replace('"', '\\"')

esp = os.environ["ESP32_STREAM_URL"]
token = os.environ["LIVE_CAM_TOKEN"]
name = f"robot_{token}"
cfg = Path(os.environ["CFG_RUNTIME"])
env_path = Path(os.environ["ENV_FILE"])

cfg.write_text(
    f"""api:
  listen: ":1984"
  origin: "*"

rtsp:
  listen: ":8554"

webrtc:
  listen: ":8555/tcp"

ffmpeg:
  bin: ffmpeg
  h264: "-codec:v libx264 -g:v 30 -keyint_min:v 30 -sc_threshold:v 0 -preset:v ultrafast -tune:v zerolatency -profile:v baseline -bf:v 0 -an"

streams:
  {name}:
    - "{yq(esp)}"
    - "ffmpeg:{name}#video=h264"
"""
)
go_url = f"http://127.0.0.1:1984/api/stream.mjpeg?src={name}"
lines = env_path.read_text().splitlines()
out, seen = [], set()
for line in lines:
    key = line.split("=", 1)[0] if "=" in line else ""
    if key == "GO2RTC_STREAM_URL":
        out.append(f"GO2RTC_STREAM_URL={go_url}")
        seen.add(key)
    elif key == "LIVE_CAM_TOKEN":
        out.append(f"LIVE_CAM_TOKEN={token}")
        seen.add(key)
    else:
        out.append(line)
if "GO2RTC_STREAM_URL" not in seen:
    out.append(f"GO2RTC_STREAM_URL={go_url}")
if "LIVE_CAM_TOKEN" not in seen:
    out.append(f"LIVE_CAM_TOKEN={token}")
env_path.write_text("\n".join(out) + "\n")
print(f"stream={name}")
print(f"Local MJPEG: {go_url}")
print(f"Local RTSP:  rtsp://127.0.0.1:8554/{name}")
PY

cd "$SCRIPT_DIR"
exec "$BIN" -config "$CFG_RUNTIME"
