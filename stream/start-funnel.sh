#!/usr/bin/env bash
# Public HTTPS for unknown Vercel players.
#
# Preferred (Headscale): stable reverse proxy on nathanh.app (migration → Enigmachina VPC) —
#   https://robot-cam.nathanh.app  →  Mac go2rtc (100.64.0.1:1984)
#   planned: https://cam.enigmachina.app (infra/)
# This script only refreshes local/Vercel env to that URL.
#
# Tailscale Funnel is NOT available on Headscale control servers.
# Optional fallback: FORCE_CLOUDFLARE=1 for a trycloudflare.com quick tunnel.
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ENV_FILE="${SCRIPT_DIR}/.env"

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
STABLE_BASE="${LIVE_CAM_STABLE_BASE:-https://robot-cam.nathanh.app}"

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
root = env_path.parent.parent / ".env.local"
root.write_text(f"VITE_LIVE_CAM_URL={live}\n")
print(f"Public live cam URL:\n  {live}")
print(f"Wrote {root}")
PY
}

export ENV_FILE STREAM_NAME

if [[ "${FORCE_CLOUDFLARE:-}" == "1" ]]; then
  exec "${SCRIPT_DIR}/start-public-tunnel.sh"
fi

echo "Using Headscale public proxy: ${STABLE_BASE}"
if ! curl -sS -m 5 -o /dev/null -w "" "${STABLE_BASE}/api/streams"; then
  echo "WARNING: ${STABLE_BASE} not reachable — is go2rtc running on the Mac?" >&2
fi
write_urls "$STABLE_BASE"
echo "Done. Redeploy Vercel if VITE_LIVE_CAM_URL changed."
