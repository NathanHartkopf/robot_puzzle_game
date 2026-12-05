#!/usr/bin/env bash
# Push a Central Time clock placeholder to Twitch (same low-latency encoder as start-twitch.sh).
# Frames are rendered in Python (Pillow) so stock Homebrew ffmpeg (no drawtext) works.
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

TWITCH_INGEST_URL="${TWITCH_INGEST_URL:-rtmp://live.twitch.tv/app}"
RTMP_URL="${TWITCH_INGEST_URL%/}/${TWITCH_STREAM_KEY}"

if ! command -v ffmpeg >/dev/null 2>&1; then
  echo "ffmpeg not found. Install with: brew install ffmpeg" >&2
  exit 1
fi

if ! python3 -c 'from PIL import Image, ImageDraw, ImageFont' 2>/dev/null; then
  echo "Pillow required for the clock placeholder. Install with: python3 -m pip install pillow" >&2
  exit 1
fi

echo "Streaming Central Time clock placeholder → Twitch (low-latency)…"
echo "Ctrl+C to stop."

python3 "${SCRIPT_DIR}/render_clock_frames.py" | ffmpeg -hide_banner -loglevel info \
  -fflags nobuffer -flags low_delay \
  -f image2pipe -framerate 30 -i - \
  -f lavfi -i anullsrc=channel_layout=stereo:sample_rate=44100 \
  -c:v libx264 -preset ultrafast -tune zerolatency \
  -pix_fmt yuv420p \
  -g 60 -keyint_min 60 -sc_threshold 0 \
  -b:v 2500k -maxrate 2500k -bufsize 2500k \
  -c:a aac -b:a 128k -ar 44100 -ac 2 \
  -shortest \
  -f flv "${RTMP_URL}"
