#!/usr/bin/env bash
# Push stream/pi/ to the robot Pi and restart services (replaces ESP OTA).
#   ./stream/deploy-pi.sh          sync + restart
#   ./stream/deploy-pi.sh --setup  first run: install mediamtx, systemd units, UART config
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ENV_FILE="${SCRIPT_DIR}/.env"
if [[ -f "$ENV_FILE" ]]; then
  # shellcheck disable=SC1090
  set -a; source "$ENV_FILE"; set +a
fi
PI_HOST="${PI_HOST:-robot-pi.local}"
PI_USER="${PI_USER:-robot}"
TARGET="${PI_USER}@${PI_HOST}"
SSH_OPTS=(-o ConnectTimeout=8 -o StrictHostKeyChecking=accept-new)

ssh "${SSH_OPTS[@]}" "$TARGET" "sudo mkdir -p /opt/robot && sudo chown ${PI_USER}: /opt/robot"
rsync -az --delete --exclude mediamtx -e "ssh ${SSH_OPTS[*]}" \
  "${SCRIPT_DIR}/pi/" "${TARGET}:/opt/robot/"

if [[ "${1:-}" == "--setup" ]]; then
  ssh "${SSH_OPTS[@]}" "$TARGET" "bash /opt/robot/setup.sh"
else
  ssh "${SSH_OPTS[@]}" "$TARGET" \
    "sudo install -m 0644 /opt/robot/*.service /etc/systemd/system/ && sudo systemctl daemon-reload && sudo systemctl restart robot-drive mediamtx && systemctl --no-pager --lines=0 status robot-drive mediamtx"
fi
echo "Deployed to ${TARGET}"
