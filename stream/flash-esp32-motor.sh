#!/usr/bin/env bash
# Build + flash Arduino Pro Micro dual-DRV8833 motor firmware.
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
SKETCH_DIR="${SCRIPT_DIR}/esp32_motor"
PORT="${ESP32_MOTOR_PORT:-}"
# Leonardo/Micro 32U4 — works for most Pro Micro clones
FQBN="${ESP32_MOTOR_FQBN:-arduino:avr:micro}"

if ! command -v arduino-cli >/dev/null; then
  echo "arduino-cli not found. brew install arduino-cli" >&2
  exit 1
fi

if ! arduino-cli core list | grep -q '^arduino:avr'; then
  echo "Installing arduino:avr core…"
  arduino-cli core update-index
  arduino-cli core install arduino:avr
fi

if [[ -z "$PORT" ]]; then
  echo "Set ESP32_MOTOR_PORT to the Pro Micro USB device." >&2
  echo "Typical: /dev/cu.usbmodem*" >&2
  arduino-cli board list || true
  exit 1
fi

if [[ ! -e "$PORT" ]]; then
  echo "Serial port ${PORT} not found. Set ESP32_MOTOR_PORT=..." >&2
  arduino-cli board list || true
  exit 1
fi

echo "Compiling for ${FQBN}…"
arduino-cli compile --fqbn "$FQBN" "$SKETCH_DIR"

echo "Uploading to ${PORT}…"
echo "(If it hangs: double-tap Pro Micro reset, then re-run.)"
arduino-cli upload -p "$PORT" --fqbn "$FQBN" "$SKETCH_DIR"

echo "Done. Open serial at 115200 — expect 'waiting for V1 <left> <right>'."
echo "Wire Sense D9 (TX) → Pro Micro pin 0 (RXI). See stream/esp32_motor/README.md."
