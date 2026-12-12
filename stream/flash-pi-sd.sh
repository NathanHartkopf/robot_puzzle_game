#!/usr/bin/env bash
# Flash Raspberry Pi OS Lite (arm64) to an SD card, preconfigured headless for the robot:
# hostname robot-pi, user robot (SSH key only), Wi-Fi from stream/.env, UART on, BT off.
#
#   ./stream/flash-pi-sd.sh disk11
#
# ERASES the target disk. Refuses anything that is not external + removable + < 128 GB.
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ENV_FILE="${SCRIPT_DIR}/.env"
CACHE_DIR="${SCRIPT_DIR}/.cache"
IMAGE_URL="${PI_IMAGE_URL:-https://downloads.raspberrypi.com/raspios_lite_arm64_latest}"
PI_HOSTNAME="${PI_HOSTNAME:-robot-pi}"
PI_USER="${PI_USER:-robot}"
SSH_PUBKEY_FILE="${SSH_PUBKEY_FILE:-$HOME/.ssh/id_ed25519.pub}"

DISK="${1:-}"
DISK="${DISK#/dev/}"
if [[ ! "$DISK" =~ ^disk[0-9]+$ ]]; then
  echo "Usage: $0 diskN   (see: diskutil list external physical)" >&2
  exit 1
fi

info="$(diskutil info "/dev/${DISK}")"
field() { awk -F: -v k="$1" '$1 ~ k {sub(/^[ \t]+/, "", $2); print $2; exit}' <<<"$info"; }
location="$(field "Device Location")"
removable="$(field "Removable Media")"
bytes="$(field "Disk Size" | sed -E 's/.*\(([0-9]+) Bytes\).*/\1/')"
if [[ "$location" != "External" || "$removable" != "Removable" ]]; then
  echo "Refusing: /dev/${DISK} is not an external removable disk (${location}/${removable})." >&2
  exit 1
fi
if [[ -z "$bytes" || "$bytes" -gt $((128 * 1000 * 1000 * 1000)) || "$bytes" -lt $((4 * 1000 * 1000 * 1000)) ]]; then
  echo "Refusing: /dev/${DISK} size ${bytes:-unknown} bytes is outside 4–128 GB." >&2
  exit 1
fi

[[ -f "$ENV_FILE" ]] || { echo "Missing ${ENV_FILE}" >&2; exit 1; }
# shellcheck disable=SC1090
set -a; source "$ENV_FILE"; set +a
: "${WIFI_SSID:?WIFI_SSID missing in stream/.env}"
: "${WIFI_PASSWORD:?WIFI_PASSWORD missing in stream/.env}"
[[ -f "$SSH_PUBKEY_FILE" ]] || { echo "Missing SSH key ${SSH_PUBKEY_FILE}" >&2; exit 1; }
SSH_PUBKEY="$(cat "$SSH_PUBKEY_FILE")"

# --- Download + verify image ---------------------------------------------------
mkdir -p "$CACHE_DIR"
real_url="$(curl -fsSLI -o /dev/null -w '%{url_effective}' "$IMAGE_URL")"
img_name="$(basename "$real_url")"
img_path="${CACHE_DIR}/${img_name}"
if [[ ! -f "$img_path" ]]; then
  echo "Downloading ${img_name}…"
  curl -fL --progress-bar -o "${img_path}.part" "$real_url"
  mv "${img_path}.part" "$img_path"
fi
expected="$(curl -fsSL "${real_url}.sha256" | awk '{print $1}')"
actual="$(shasum -a 256 "$img_path" | awk '{print $1}')"
if [[ "$expected" != "$actual" ]]; then
  echo "SHA256 mismatch for ${img_name}; deleting cached file." >&2
  rm -f "$img_path"
  exit 1
fi
echo "Image OK: ${img_name}"

# --- Write ---------------------------------------------------------------------
echo "About to ERASE /dev/${DISK} ($(field "Device / Media Name"), ${bytes} bytes)."
if [[ -t 0 && "${FORCE:-0}" != "1" ]]; then
  read -r -p "Type ${DISK} to continue: " confirm
  [[ "$confirm" == "$DISK" ]] || { echo "Aborted."; exit 1; }
fi

diskutil unmountDisk "/dev/${DISK}"
write_cmd="xz -dc '${img_path}' | dd of=/dev/r${DISK} bs=4m && sync"
echo "Writing image (a few minutes)…"
if sudo -n true 2>/dev/null || [[ -t 0 ]]; then
  sudo sh -c "PATH=/opt/homebrew/bin:/usr/local/bin:\$PATH; ${write_cmd}"
else
  osascript -e "do shell script \"PATH=/opt/homebrew/bin:/usr/local/bin:\$PATH; ${write_cmd//\"/\\\"}\" with administrator privileges"
fi

# --- Headless config on bootfs ------------------------------------------------
diskutil mountDisk "/dev/${DISK}" >/dev/null || true
BOOT=""
for _ in $(seq 1 20); do
  BOOT="$(diskutil info "/dev/${DISK}s1" | awk -F: '/Mount Point/ {sub(/^[ \t]+/, "", $2); print $2}')"
  [[ -n "$BOOT" && -d "$BOOT" ]] && break
  sleep 1
done
[[ -n "$BOOT" && -f "${BOOT}/config.txt" ]] || { echo "bootfs did not mount" >&2; exit 1; }
echo "bootfs at ${BOOT}"

yaml_str() { python3 -c 'import json,sys; print(json.dumps(sys.argv[1]))' "$1"; }

cat >"${BOOT}/meta-data" <<EOF
instance-id: robot-pi-$(date +%s)
EOF

cat >"${BOOT}/user-data" <<EOF
#cloud-config
hostname: ${PI_HOSTNAME}
manage_etc_hosts: true
timezone: America/Chicago
packages:
- avahi-daemon
- python3-serial
- rsync
apt:
  preserve_sources_list: true
  conf: |
    Acquire {
      Check-Date "false";
    };
user:
  name: ${PI_USER}
  shell: /bin/bash
  groups: [dialout, video, gpio, sudo]
  sudo: ALL=(ALL) NOPASSWD:ALL
  lock_passwd: true
  ssh_authorized_keys:
  - $(yaml_str "$SSH_PUBKEY")
ssh_pwauth: false
runcmd:
  - [ systemctl, enable, --now, ssh ]
EOF

cat >"${BOOT}/network-config" <<EOF
network:
  version: 2
  wifis:
    wlan0:
      dhcp4: true
      regulatory-domain: "US"
      access-points:
        $(yaml_str "$WIFI_SSID"):
          password: $(yaml_str "$WIFI_PASSWORD")
      optional: true
EOF

# UART on GPIO14/15 for the Pro Micro; PL011 instead of mini-UART (BT off).
# Arducam IMX290 needs an explicit overlay (not camera_auto_detect).
if grep -q '^camera_auto_detect=1' "${BOOT}/config.txt"; then
  sed -i '' 's/^camera_auto_detect=1/camera_auto_detect=0/' "${BOOT}/config.txt"
fi
if ! grep -q '^# robot-pi' "${BOOT}/config.txt"; then
  cat >>"${BOOT}/config.txt" <<'EOF'

# robot-pi
[all]
enable_uart=1
dtoverlay=disable-bt
dtoverlay=imx290,clock-frequency=37125000
EOF
fi
# Kernel console on serial0 would spray boot text at the motor board.
sed -i '' -E 's/console=serial0,[0-9]+ ?//' "${BOOT}/cmdline.txt"

sync
diskutil eject "/dev/${DISK}"
echo
echo "Done. Put the card in the Pi Zero 2 W and power it."
echo "In ~3 min: ssh ${PI_USER}@${PI_HOSTNAME}.local   then ./stream/deploy-pi.sh --setup"
