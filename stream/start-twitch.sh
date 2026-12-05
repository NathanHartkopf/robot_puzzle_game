#!/usr/bin/env bash
# Pull ESP32 MJPEG over HTTP and push H.264/RTMP to Twitch (low-latency).
# Default source is go2rtc (single ESP pull for Twitch + web). Twitch's own
# Low latency mode is what cuts ~15–20s CDN delay down to a few seconds.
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
FPS="${STREAM_FPS:-15}"
VBITRATE="${STREAM_VBITRATE:-2000k}"
# Half-second VBV; smaller = less encoder delay (Twitch still adds CDN/player buffer).
BUFSIZE="${STREAM_BUFSIZE:-1000k}"

if ! command -v ffmpeg >/dev/null 2>&1; then
  echo "ffmpeg not found. Install with: brew install ffmpeg" >&2
  exit 1
fi

GOP=$FPS   # 1s keyframes — required-friendly for Twitch low-latency mode

echo "Streaming ${SOURCE_URL} → Twitch (CFR ${FPS} fps, ${VBITRATE}, GOP ${GOP})…"
echo "Tip: Creator Dashboard → Settings → Stream → Latency = Low latency"
echo "Ctrl+C to stop."

# -nostats keeps Cursor from killing the job when stderr progress exceeds 1MB.
exec ffmpeg -hide_banner -loglevel error -nostats \
  -fflags +genpts+discardcorrupt+nobuffer \
  -flags low_delay \
  -avioflags direct \
  -probesize 32 \
  -analyzeduration 0 \
  -use_wallclock_as_timestamps 1 \
  -f mjpeg -framerate "${FPS}" \
  -i "${SOURCE_URL}" \
  -f lavfi -i "anullsrc=channel_layout=stereo:sample_rate=44100" \
  -filter:v "fps=${FPS},format=yuv420p" \
  -c:v libx264 -preset ultrafast -tune zerolatency \
  -profile:v baseline -level 3.1 \
  -x264-params "nal-hrd=cbr:force-cfr=1:sliced-threads=1:sync-lookahead=0:rc-lookahead=0:bframes=0" \
  -g "${GOP}" -keyint_min "${GOP}" -sc_threshold 0 \
  -b:v "${VBITRATE}" -maxrate "${VBITRATE}" -bufsize "${BUFSIZE}" \
  -fps_mode cfr \
  -c:a aac -b:a 96k -ar 44100 -ac 2 \
  -af "aresample=async=1:first_pts=0" \
  -shortest \
  -flush_packets 1 \
  -muxdelay 0 -muxpreload 0 \
  -flvflags no_duration_filesize \
  -f flv "${RTMP_URL}"
