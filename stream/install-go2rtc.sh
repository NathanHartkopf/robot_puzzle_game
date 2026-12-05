#!/usr/bin/env bash
set -euo pipefail
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
BIN_DIR="${SCRIPT_DIR}/bin"
mkdir -p "$BIN_DIR"
ARCH="$(uname -m)"
case "$ARCH" in
  arm64|aarch64) ASSET="go2rtc_darwin_arm64" ;;
  x86_64) ASSET="go2rtc_darwin_amd64" ;;
  *) echo "Unsupported arch: $ARCH" >&2; exit 1 ;;
esac
VER="${GO2RTC_VERSION:-v1.10.0}"
TMP="$(mktemp -d)"
curl -sL "https://github.com/AlexxIT/go2rtc/releases/download/${VER}/${ASSET}.tar.gz" -o "$TMP/go2rtc.tgz"
tar -xzf "$TMP/go2rtc.tgz" -C "$TMP"
cp -f "$TMP/$ASSET" "$BIN_DIR/go2rtc"
chmod +x "$BIN_DIR/go2rtc"
rm -rf "$TMP"
"$BIN_DIR/go2rtc" -version
echo "Installed $BIN_DIR/go2rtc"
