#!/usr/bin/env bash
# Lowest-latency local preview of the robot cam on this Mac.
# Default: RTSP/UDP into ffplay with buffering disabled (~200–400 ms typical).
#   ./stream/view-cam.sh
#   ./stream/view-cam.sh webrtc   # open mediamtx WebRTC page (often ~100–300 ms)
set -euo pipefail

PI_HOST="${PI_HOST:-robot-pi.local}"
MODE="${1:-ffplay}"

case "$MODE" in
  webrtc|web)
    open "http://${PI_HOST}:8889/cam"
    echo "Opened WebRTC preview → http://${PI_HOST}:8889/cam"
    ;;
  *)
    echo "ffplay RTSP/UDP low-latency from rtsp://${PI_HOST}:8554/cam (Ctrl+C to stop)"
    exec ffplay -hide_banner -loglevel warning \
      -fflags nobuffer+discardcorrupt \
      -flags low_delay \
      -framedrop \
      -probesize 32 \
      -analyzeduration 0 \
      -sync ext \
      -vf "setpts=0" \
      -rtsp_transport udp \
      -i "rtsp://${PI_HOST}:8554/cam"
    ;;
esac
