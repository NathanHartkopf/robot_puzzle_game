#!/usr/bin/env bash
# Pull ESP32 MJPEG over HTTP and push H.264/RTMP to Twitch (low-latency).
# Auto-restarts on ingest drops (Twitch has been EOF'ing the FLV every few minutes).
# Default source is go2rtc (single ESP pull for Twitch + web).
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ENV_FILE="${SCRIPT_DIR}/.env"

if [[ ! -f "$ENV_FILE" ]]; then
  echo "Missing ${ENV_FILE}" >&2
  echo "Copy .env.example to .env and set TWITCH_STREAM_KEY and ESP32_STREAM_URL." >&2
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

# go2rtc fan-out keeps one ESP MJPEG client. TWITCH_DIRECT_ESP=1 only if go2rtc is off.
if [[ "${TWITCH_DIRECT_ESP:-0}" == "1" ]]; then
  SOURCE_URL="${ESP32_STREAM_URL:-${GO2RTC_STREAM_URL:-}}"
else
  SOURCE_URL="${GO2RTC_STREAM_URL:-${ESP32_STREAM_URL:-}}"
fi
if [[ -z "${SOURCE_URL}" || "$SOURCE_URL" == "http://192.168.x.x:81/stream" ]]; then
  echo "Set GO2RTC_STREAM_URL or ESP32_STREAM_URL in stream/.env." >&2
  exit 1
fi

TWITCH_INGEST_URL="${TWITCH_INGEST_URL:-rtmp://live.twitch.tv/app}"
RTMP_URL="${TWITCH_INGEST_URL%/}/${TWITCH_STREAM_KEY}"
# ESP/go2rtc is delivering ~9–12 fps at SVGA; match that instead of inventing 15fps dups.
FPS="${STREAM_FPS:-10}"
VBITRATE="${STREAM_VBITRATE:-1800k}"
# Twitch-friendly ~2s VBV
BUFSIZE="${STREAM_BUFSIZE:-3600k}"
GOP=$((FPS * 2)) # 2s keyframes

if ! command -v ffmpeg >/dev/null 2>&1; then
  echo "ffmpeg not found. Install with: brew install ffmpeg" >&2
  exit 1
fi

STOP=0
trap 'STOP=1' INT TERM

echo "Streaming ${SOURCE_URL} → Twitch (CFR ${FPS} fps, ${VBITRATE}, GOP ${GOP})…"
echo "Tip: Creator Dashboard → Settings → Stream → Latency = Low latency"
echo "Auto-restart on ingest drop. Ctrl+C to stop."

while [[ "$STOP" -eq 0 ]]; do
  # -nostats: Cursor kills jobs when stderr progress exceeds 1MB.
  set +e
  ffmpeg -hide_banner -loglevel error -nostats \
    -fflags +genpts+discardcorrupt+nobuffer \
    -flags low_delay \
    -use_wallclock_as_timestamps 1 \
    -f mjpeg -framerate "${FPS}" \
    -i "${SOURCE_URL}" \
    -f lavfi -i "anullsrc=channel_layout=stereo:sample_rate=44100" \
    -filter:v "fps=${FPS},format=yuv420p" \
    -map 0:v:0 -map 1:a:0 \
    -c:v libx264 -preset ultrafast -tune zerolatency \
    -profile:v baseline -level 3.1 \
    -x264-params "bframes=0:rc-lookahead=0:sync-lookahead=0" \
    -g "${GOP}" -keyint_min "${GOP}" -sc_threshold 0 \
    -b:v "${VBITRATE}" -maxrate "${VBITRATE}" -minrate "${VBITRATE}" -bufsize "${BUFSIZE}" \
    -fps_mode cfr \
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
