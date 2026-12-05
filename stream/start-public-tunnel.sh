#!/usr/bin/env bash
# Public HTTPS tunnel to go2rtc for unknown Vercel players.
# Tries Tailscale Funnel first; falls back to Cloudflare quick tunnel
# when MagicDNS/HTTPS is not enabled on the tailnet.
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ENV_FILE="${SCRIPT_DIR}/.env"
TS="${TAILSCALE_BIN:-/Applications/Tailscale.app/Contents/MacOS/Tailscale}"

if [[ ! -f "$ENV_FILE" ]]; then
  echo "Missing ${ENV_FILE}" >&2
  exit 1
fi

# shellcheck disable=SC1090
set -a
source "$ENV_FILE"
set +a

if [[ -z "${LIVE_CAM_TOKEN:-}" ]]; then
  echo "LIVE_CAM_TOKEN missing — start ./start-go2rtc.sh first" >&2
  exit 1
fi

STREAM_NAME="robot_${LIVE_CAM_TOKEN}"
export ENV_FILE STREAM_NAME

write_urls() {
  local base="$1"
  python3 - <<PY
from pathlib import Path
import os
env_path = Path(os.environ["ENV_FILE"])
stream = os.environ["STREAM_NAME"]
base = "${base}".rstrip("/")
live = f"{base}/api/stream.mjpeg?src={stream}"
keys = {
    "LIVE_CAM_FUNNEL_BASE": base,
    "LIVE_CAM_PUBLIC_URL": live,
    "VITE_LIVE_CAM_URL": live,
}
lines = env_path.read_text().splitlines()
out, seen = [], set()
for line in lines:
    key = line.split("=", 1)[0] if "=" in line else ""
    if key in keys:
        out.append(f"{key}={keys[key]}")
        seen.add(key)
    else:
        out.append(line)
for k, v in keys.items():
    if k not in seen:
        out.append(f"{k}={v}")
env_path.write_text("\n".join(out) + "\n")
# Also write repo-root .env.local for Vite
root = env_path.parent.parent / ".env.local"
root.write_text(f"VITE_LIVE_CAM_URL={live}\n")
print(f"Public live cam URL:\n  {live}")
print(f"Wrote {root}")
print("Set the same VITE_LIVE_CAM_URL on Vercel, then redeploy.")
PY
}

try_funnel() {
  if [[ ! -x "$TS" ]] && ! command -v tailscale >/dev/null; then
    return 1
  fi
  [[ -x "$TS" ]] || TS="$(command -v tailscale)"
  echo "Trying Tailscale Funnel…"
  if ! "$TS" funnel --bg http://127.0.0.1:1984 2>/tmp/funnel.err; then
    echo "Funnel unavailable: $(tr '\\n' ' ' </tmp/funnel.err)"
    echo "Enable MagicDNS + HTTPS at https://login.tailscale.com/admin/dns then re-run."
    return 1
  fi
  sleep 2
  local base
  base="$("$TS" funnel status --json 2>/dev/null | python3 -c '
import json,sys
j=json.load(sys.stdin)
found=[]
def walk(o):
  if isinstance(o, dict):
    for k,v in o.items():
      if isinstance(k,str) and k.startswith("https://"): found.append(k)
      walk(v)
  elif isinstance(o, list):
    for v in o: walk(v)
  elif isinstance(o,str) and o.startswith("https://"): found.append(o)
walk(j)
print(found[0].rstrip("/") if found else "")
')" || true
  if [[ -z "$base" ]]; then
    return 1
  fi
  write_urls "$base"
  return 0
}

try_cloudflare_quick() {
  if ! command -v cloudflared >/dev/null; then
    echo "cloudflared not found (brew install cloudflared)" >&2
    return 1
  fi
  echo "Starting Cloudflare quick tunnel → http://127.0.0.1:1984 …"
  echo "(URL appears below; leave this process running)"
  # Parse trycloudflare URL from cloudflared logs
  cloudflared tunnel --url http://127.0.0.1:1984 --no-autoupdate 2>&1 | while IFS= read -r line; do
    echo "$line"
    if [[ "$line" =~ https://[a-zA-Z0-9.-]+\.trycloudflare\.com ]]; then
      url="$(echo "$line" | grep -oE 'https://[a-zA-Z0-9.-]+\.trycloudflare\.com' | head -1)"
      write_urls "$url"
    fi
  done
}

if [[ "${FORCE_CLOUDFLARE:-}" == "1" ]]; then
  try_cloudflare_quick
elif try_funnel; then
  echo "Funnel is running in the background. go2rtc must stay up."
  # Keep script useful as a status check
  "$TS" funnel status || true
else
  try_cloudflare_quick
fi
