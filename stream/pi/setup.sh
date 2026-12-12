#!/usr/bin/env bash
# One-time (idempotent) Pi setup. Run on the Pi from /opt/robot via deploy-pi.sh --setup.
set -euo pipefail

ROBOT_DIR=/opt/robot
CONFIG=/boot/firmware/config.txt
CMDLINE=/boot/firmware/cmdline.txt
REBOOT=0

sudo apt-get update -qq
sudo apt-get install -y -qq python3-serial curl rpicam-apps-lite >/dev/null

# UART for the Pro Micro: PL011 on GPIO14/15, no serial console.
if ! grep -q '^enable_uart=1' "$CONFIG"; then
  printf '\n[all]\nenable_uart=1\n' | sudo tee -a "$CONFIG" >/dev/null
  REBOOT=1
fi
if ! grep -q '^dtoverlay=disable-bt' "$CONFIG"; then
  printf 'dtoverlay=disable-bt\n' | sudo tee -a "$CONFIG" >/dev/null
  REBOOT=1
fi
# Arducam IMX290 (Amazon listing): not auto-detected — force overlay + clock.
if grep -q '^camera_auto_detect=1' "$CONFIG"; then
  sudo sed -i 's/^camera_auto_detect=1/camera_auto_detect=0/' "$CONFIG"
  REBOOT=1
fi
if ! grep -q 'dtoverlay=imx290' "$CONFIG"; then
  printf '\n# Arducam IMX290\n[all]\ndtoverlay=imx290,clock-frequency=37125000\n' | sudo tee -a "$CONFIG" >/dev/null
  REBOOT=1
fi
if grep -q 'console=serial0' "$CMDLINE"; then
  sudo sed -i -E 's/console=serial0,[0-9]+ ?//' "$CMDLINE"
  REBOOT=1
fi
sudo systemctl disable --now hciuart.service serial-getty@ttyAMA0.service 2>/dev/null || true

if [[ ! -x "${ROBOT_DIR}/mediamtx" ]]; then
  tag="$(curl -fsSL https://api.github.com/repos/bluenviron/mediamtx/releases/latest |
    python3 -c 'import json,sys; print(json.load(sys.stdin)["tag_name"])')"
  echo "Installing mediamtx ${tag}"
  tmp="$(mktemp -d)"
  curl -fsSL -o "${tmp}/mtx.tar.gz" \
    "https://github.com/bluenviron/mediamtx/releases/download/${tag}/mediamtx_${tag}_linux_arm64.tar.gz"
  tar -xzf "${tmp}/mtx.tar.gz" -C "$tmp" mediamtx
  sudo install -m 0755 "${tmp}/mediamtx" "${ROBOT_DIR}/mediamtx"
  rm -rf "$tmp"
fi

sudo install -m 0644 "${ROBOT_DIR}/robot-drive.service" /etc/systemd/system/robot-drive.service
sudo install -m 0644 "${ROBOT_DIR}/mediamtx.service" /etc/systemd/system/mediamtx.service
sudo systemctl daemon-reload
sudo systemctl enable robot-drive.service mediamtx.service

rpicam-hello --list-cameras || true

if [[ "$REBOOT" -eq 1 ]]; then
  echo "Boot config changed — rebooting."
  sudo reboot
else
  sudo systemctl restart robot-drive.service mediamtx.service
fi
