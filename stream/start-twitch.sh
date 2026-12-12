#!/usr/bin/env bash
# Relay the Pi's hardware H.264 (via go2rtc RTSP) to Twitch RTMP without re-encoding.
# Auto-restarts on ingest drops (Twitch has been EOF'ing the FLV every few minutes).
# Default source is go2rtc (single Pi pull for Twitch + web).
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ENV_FILE="${SCRIPT_DIR}/.env"

if [[ ! -f "$ENV_FILE" ]]; then
  echo "Missing ${ENV_FILE}" >&2
  echo "Copy .env.example to .env and set TWITCH_STREAM_KEY." >&2
  exit 1
fi

# shellcheck disable=SC1090
set -a
source "$ENV_FILE"
set +a

if [[ -z "${TWITCH_STREAM_KEY:-}" || "$TWITCH_STREAM_KEY" == "your_stream_key_here" ]]; then
  echo "Set TWITCH_STREAM_KEY in stream/.env" >&2
  exit 1
fi

# go2rtc fan-out keeps one Pi RTSP client. TWITCH_DIRECT_PI=1 only if go2rtc is off.
if [[ "${TWITCH_DIRECT_PI:-0}" == "1" ]]; then
  SOURCE_URL="${PI_RTSP_URL:-rtsp://${PI_HOST:-robot-pi.local}:8554/cam}"
else
  SOURCE_URL="${GO2RTC_RTSP_URL:-}"
fi
if [[ -z "${SOURCE_URL}" ]]; then
  echo "Set GO2RTC_RTSP_URL (run ./start-go2rtc.sh once) or TWITCH_DIRECT_PI=1." >&2
  exit 1
fi

TWITCH_INGEST_URL="${TWITCH_INGEST_URL:-rtmp://live.twitch.tv/app}"
RTMP_URL="${TWITCH_INGEST_URL%/}/${TWITCH_STREAM_KEY}"

if ! command -v ffmpeg >/dev/null 2>&1; then
  echo "ffmpeg not found. Install with: brew install ffmpeg" >&2
  exit 1
fi

STOP=0
trap 'STOP=1' INT TERM

echo "Streaming ${SOURCE_URL} → Twitch (H.264 copy from Pi)…"
echo "Tip: Creator Dashboard → Settings → Stream → Latency = Low latency"
echo "Auto-restart on ingest drop. Ctrl+C to stop."

while [[ "$STOP" -eq 0 ]]; do
  # -nostats: Cursor kills jobs when stderr progress exceeds 1MB.
  set +e
  ffmpeg -hide_banner -loglevel error -nostats \
    -fflags +genpts+nobuffer -flags low_delay \
    -rtsp_transport tcp \
    -i "${SOURCE_URL}" \
    -f lavfi -i "anullsrc=channel_layout=stereo:sample_rate=44100" \
    -map 0:v:0 -map 1:a:0 \
    -c:v copy \
    -c:a aac -b:a 96k -ar 44100 -ac 2 \
    -flush_packets 1 \
    -flvflags no_duration_filesize \
    -f flv "${RTMP_URL}"
  rc=$?
  set -e
  if [[ "$STOP" -ne 0 ]]; then
    exit "$rc"
  fi
  echo "Twitch ffmpeg exited (rc=${rc}) at $(date '+%H:%M:%S') — restarting in 3s…" >&2
  sleep 3
done
