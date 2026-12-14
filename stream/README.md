# Enigmachina — Pi → Mac → Twitch / web relay

Raspberry Pi Zero 2 W + Arducam IMX290 (CSI ribbon) on the robot:

- **Camera:** mediamtx `rpiCamera` → hardware H.264 → `rtsp://robot-pi.local:8554/cam`
- **Drive:** `robot_drive.py` on `:82` → `/dev/serial0` (GPIO14) → Pro Micro → 2× DRV8833

The Mac runs go2rtc (one Pi pull, fan-out to Twitch + public MJPEG) and the public drive proxy.

## Pipeline

```
Browser (Vercel) ──HTTPS──► robot-cam.nathanh.app   # planned: cam.enigmachina.app (infra/)
                              ├─ /api/stream… → Mac go2rtc (H.264 → MJPEG) → Pi RTSP :8554/cam
                              └─ /robot/drive  → Mac :8091 proxy → Pi :82 /drive → UART → Pro Micro
Mac go2rtc RTSP ──► start-twitch.sh (H.264 copy, no re-encode) ──► Twitch RTMP
```

Public edge today shares **nathanh.app**. Cutover target is a dedicated DigitalOcean micro VPC — see [`../infra/README.md`](../infra/README.md).

## Prerequisites (Mac)

```bash
brew install ffmpeg xz
cd stream && cp .env.example .env
# Set TWITCH_STREAM_KEY, WIFI_SSID, WIFI_PASSWORD
```

Optional: set `TWITCH_INGEST_URL` to a nearby server from the [Twitch ingest list](https://stream.twitch.tv/ingests/).

## Hardware

- **Ribbon:** the Zero 2 W has the narrow 22-pin CSI connector, so use a 22→15 pin cable to the Arducam.
- **Power:** 5 V ≥ 2 A to the Pi, separate from (or well decoupled from) the motor supply.
- **UART to Pro Micro:**

| Role | Pi Zero 2 W | Pro Micro |
|------|-------------|-----------|
| TX → RX | **GPIO14 / TXD (pin 8)** | pin **0** (RXI) |
| RX ← TX | GPIO15 (pin 10) | pin 1 (TXO) — **leave unwired** (5 V) |
| GND | GND (pin 6) | GND |

## 1. Flash the SD card

```bash
diskutil list external physical      # find the card, e.g. disk11
./stream/flash-pi-sd.sh disk11       # ERASES it
```

Downloads Raspberry Pi OS Lite arm64 (cached in `stream/.cache/`, SHA256-checked), writes it, and pre-seeds cloud-init:
hostname `robot-pi`, user `robot` (key-only SSH from `~/.ssh/id_ed25519.pub`), Wi-Fi from `.env`, UART on, Bluetooth off, no serial console.

Boot the Pi; after ~3 min `ssh robot@robot-pi.local` should work.

## 2. Install services on the Pi

```bash
./stream/deploy-pi.sh --setup   # first time: mediamtx, systemd units, UART config
./stream/deploy-pi.sh           # later: sync stream/pi/ + restart
```

Check:

```bash
ssh robot@robot-pi.local rpicam-hello --list-cameras   # expect imx290
curl http://robot-pi.local:82/status
curl -X POST http://robot-pi.local:82/drive -d 'V1 0.3 0.3'
./stream/view-cam.sh            # low-latency ffplay (UDP, no buffer)
./stream/view-cam.sh webrtc     # often lower still — browser WebRTC
```

Camera settings (resolution, fps, bitrate, flip, IDR) live in [`pi/mediamtx.yml`](pi/mediamtx.yml). Keyframes are 0.5 s for low decoder lag (Twitch still accepts this).

## 3. Run the Mac relay

```bash
./stream/install-go2rtc.sh      # once
./stream/start-go2rtc.sh        # leave running; writes GO2RTC_STREAM_URL / GO2RTC_RTSP_URL
./stream/start-twitch.sh        # leave running
./stream/start-drive-proxy.sh   # leave running
```

`start-test-pattern.sh` still validates Twitch without the robot.

### Public URLs (Headscale)

This tailnet is **Headscale** (`ts.nathanh.app`), so Tailscale Funnel does not apply:

- Cam: `https://robot-cam.nathanh.app/api/stream.mjpeg?src=robot_<LIVE_CAM_TOKEN>` → nginx → Mac go2rtc (`100.64.0.1:1984`)
- Drive: `https://robot-cam.nathanh.app/robot/drive` → nginx → Mac `:8091`

Set `NEXT_PUBLIC_LIVE_CAM_URL` / `NEXT_PUBLIC_ROBOT_DRIVE_URL` to those on Vercel (and in `.env.local`). The stream name includes `LIVE_CAM_TOKEN` so it isn't guessable.

## Drive API (Pi :82)

```bash
curl -X POST "http://robot-pi.local:82/drive" -d 'V1 0.3 0.3'
curl -X POST "http://robot-pi.local:82/drive" -H 'Content-Type: application/json' \
  -d '{"left":0.3,"right":-0.3}'
curl "http://robot-pi.local:82/status"
```

## Motor controller (Arduino Pro Micro + 2× DRV8833)

Unchanged. Baud **115200**, protocol `V1 <left> <right>\n` with values in `[-1, 1]`; motors stop if no command for 200 ms. Tie DRV8833 nSLEEP to VCC. Details and pinout: [`esp32_motor/README.md`](esp32_motor/README.md).

```bash
ESP32_MOTOR_PORT=/dev/cu.usbmodemXXXX ./stream/flash-esp32-motor.sh
```

## Latency notes

- The Pi encodes H.264 in hardware; Twitch gets a straight copy (2 s keyframes from `rpiCameraIDRPeriod`).
- Web viewers get MJPEG transcoded by go2rtc's ffmpeg on the Mac.
- Twitch still adds several seconds of glass-to-glass delay even in Low Latency mode.

## Legacy: Seeed XIAO ESP32S3 Sense

The previous camera/drive board firmware is still in [`esp32_cam/`](esp32_cam/) (MJPEG `:81/stream`, drive/OTA `:82`, UART D9 → Pro Micro RXI). Flash with `./stream/flash-esp32.sh` (needs `OTA_PASSWORD` / `ESP32_STREAM_URL` in `.env`). To go back, point `PI_RTSP_URL` at the Sense MJPEG URL and `DRIVE_UPSTREAM` at `http://<sense-ip>:82`.
