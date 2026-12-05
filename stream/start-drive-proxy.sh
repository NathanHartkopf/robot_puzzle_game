#!/usr/bin/env bash
# Proxy Sense /drive+/status on Mac:8091 for nginx (robot-cam.nathanh.app/robot/).
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ENV_FILE="${SCRIPT_DIR}/.env"
ROOT_ENV="${SCRIPT_DIR}/../.env.local"
PORT="${DRIVE_PROXY_PORT:-8091}"

if [[ -f "$ENV_FILE" ]]; then
  # shellcheck disable=SC1090
  set -a
  source "$ENV_FILE"
  set +a
fi

if [[ -z "${DRIVE_UPSTREAM:-}" && -n "${ESP32_STREAM_URL:-}" ]]; then
  DRIVE_UPSTREAM="$(python3 - <<'PY'
import os
from urllib.parse import urlsplit
u = urlsplit(os.environ["ESP32_STREAM_URL"])
# Dedicated drive HTTP port (see esp32_cam.ino DRIVE_HTTP_PORT)
print(f"{u.scheme}://{u.hostname}:82")
PY
)"
fi

export DRIVE_UPSTREAM="${DRIVE_UPSTREAM:-http://192.168.4.44:82}"
export DRIVE_PROXY_HOST="${DRIVE_PROXY_HOST:-0.0.0.0}"
export DRIVE_PROXY_PORT="$PORT"

PUBLIC_DRIVE_URL="${PUBLIC_DRIVE_URL:-https://robot-cam.nathanh.app/robot/drive}"

python3 - <<PY
from pathlib import Path
import os
public = os.environ["PUBLIC_DRIVE_URL"]
# stream/.env
env_path = Path(os.environ.get("ENV_FILE", "${ENV_FILE}"))
if env_path.exists():
    lines = env_path.read_text().splitlines()
    out, found = [], False
    for line in lines:
        if line.startswith("VITE_ROBOT_DRIVE_URL=") or line.startswith("PUBLIC_DRIVE_URL="):
            continue
        out.append(line)
    out.append(f"PUBLIC_DRIVE_URL={public}")
    out.append(f"VITE_ROBOT_DRIVE_URL={public}")
    env_path.write_text("\\n".join(out) + "\\n")
# repo .env.local
root = Path("${ROOT_ENV}")
keys = {}
if root.exists():
    for line in root.read_text().splitlines():
        if "=" in line and not line.strip().startswith("#"):
            k, v = line.split("=", 1)
            keys[k] = v
keys["VITE_ROBOT_DRIVE_URL"] = public
if "VITE_LIVE_CAM_URL" not in keys:
    keys["VITE_LIVE_CAM_URL"] = ""
root.write_text("\\n".join(f"{k}={v}" for k, v in keys.items()) + "\\n")
print(f"Public drive URL: {public}")
print(f"Upstream: {os.environ.get('DRIVE_UPSTREAM')}")
PY

echo "Listening on ${DRIVE_PROXY_HOST}:${PORT} (Ctrl+C to stop)"
exec python3 "${SCRIPT_DIR}/drive_proxy.py"
