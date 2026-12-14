#!/usr/bin/env bash
# Start go2rtc with Pi H.264 RTSP ingest. Fan-out: RTSP for Twitch, MJPEG for web viewers.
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

PI_RTSP_URL="${PI_RTSP_URL:-rtsp://${PI_HOST:-robot-pi.local}:8554/cam}"
if [[ -z "${LIVE_CAM_TOKEN:-}" ]]; then
  LIVE_CAM_TOKEN="$(python3 -c 'import secrets; print(secrets.token_urlsafe(18))')"
  printf '\nLIVE_CAM_TOKEN=%s\n' "$LIVE_CAM_TOKEN" >> "$ENV_FILE"
  echo "Generated LIVE_CAM_TOKEN and appended to .env"
fi

export PI_RTSP_URL LIVE_CAM_TOKEN ENV_FILE CFG_RUNTIME
python3 - <<'PY'
import os
from pathlib import Path

def yq(s: str) -> str:
    return s.replace("\\", "\\\\").replace('"', '\\"')

src = os.environ["PI_RTSP_URL"]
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
  # Default go2rtc mjpeg has no -q:v → tiny/blocky JPEGs at 1080p.
  mjpeg: "-c:v mjpeg -q:v 5 -pix_fmt:v yuvj420p"

streams:
  {name}:
    - "{yq(src)}#backchannel=0"
    # Web MJPEG: prefer low delay over max quality. Twitch still uses native
    # 1080p30 H.264 from the same RTSP source (no re-encode).
    # 540p25 + q:v5 encodes faster on the Mac than 720p15 q:v2 (was ~67ms/frame).
    - "ffmpeg:{name}#video=mjpeg#width=960#height=540#raw=-q:v 5 -r 25"
"""
)
go_url = f"http://127.0.0.1:1984/api/stream.mjpeg?src={name}"
rtsp_url = f"rtsp://127.0.0.1:8554/{name}"
updates = {
    "GO2RTC_STREAM_URL": go_url,
    "GO2RTC_RTSP_URL": rtsp_url,
    "LIVE_CAM_TOKEN": token,
}
out, seen = [], set()
for line in env_path.read_text().splitlines():
    key = line.split("=", 1)[0] if "=" in line else ""
    if key in updates:
        out.append(f"{key}={updates[key]}")
        seen.add(key)
    else:
        out.append(line)
out += [f"{k}={v}" for k, v in updates.items() if k not in seen]
env_path.write_text("\n".join(out) + "\n")
print(f"stream={name}  source={src}")
print(f"Local MJPEG: {go_url}")
print(f"Local RTSP:  {rtsp_url}")
PY

cd "$SCRIPT_DIR"
exec "$BIN" -config "$CFG_RUNTIME"
