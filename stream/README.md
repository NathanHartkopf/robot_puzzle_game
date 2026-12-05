# ESP32 → Mac → Twitch relay

Low-latency relay: pull MJPEG from an ESP32-S3 on the LAN, encode H.264 on this Mac, push RTMP to Twitch.

ESP32 firmware is out of scope here — use `start-test-pattern.sh` until the camera URL exists.

## Prerequisites

### 1. FFmpeg + Pillow

```bash
brew install ffmpeg
python3 -m pip install pillow   # only needed for the Central Time test placeholder
```

### 2. Twitch stream key

1. Open [Creator Dashboard](https://dashboard.twitch.tv/) → **Settings** → **Stream**
2. Copy **Primary Stream Key**
3. Enable **Low Latency** (or Ultra-Low Latency if shown)

### 3. Env file

```bash
cd stream
cp .env.example .env
# Edit .env: set TWITCH_STREAM_KEY (and later ESP32_STREAM_URL)
```

Optional: set `TWITCH_INGEST_URL` to a nearby server from [Twitch ingest list](https://stream.twitch.tv/ingests/) instead of the default `rtmp://live.twitch.tv/app`.

## Usage

Validate Twitch without the ESP32 (dark placeholder + live Central Time clock):

```bash
./stream/start-test-pattern.sh
```

When the ESP32 MJPEG endpoint is live (example `http://192.168.4.50:81/stream`):

```bash
# Set ESP32_STREAM_URL in stream/.env, then:
./stream/start-twitch.sh
```

Stop with Ctrl+C. Check your channel on Twitch — it should go live within a few seconds.

## Latency notes

- Encoder uses `ultrafast` + `zerolatency`, a tight bitrate buffer, and a 2s GOP.
- Twitch still adds several seconds of glass-to-glass delay even in Low Latency mode; that floor is on their side.
- Keep the Mac and ESP32 on the same LAN; avoid VPN on the uplink to Twitch when possible.

## ESP32 (Seeed XIAO ESP32S3 Sense)

1. Add `WIFI_SSID` / `WIFI_PASSWORD` / `OTA_PASSWORD` to `stream/.env` (same LAN as this Mac).
2. First-time (or recovery): plug in the Sense over USB and flash.
3. Later updates: Wi‑Fi OTA (no USB).

```bash
./stream/flash-esp32.sh          # USB if Espressif port present, else OTA
./stream/flash-esp32.sh --ota    # ArduinoOTA :3232, falls back to HTTP /ota
./stream/flash-esp32.sh --http-ota
./stream/flash-esp32.sh --usb    # force USB
```

Compiles `stream/esp32_cam/`, uploads, and on USB also writes `ESP32_STREAM_URL`.

**OTA notes:** hostname `robot-sense` (override `OTA_HOSTNAME`), password from `OTA_PASSWORD`. HTTP update is `POST http://<esp-ip>:82/ota` with header `X-OTA-Password` and raw `.bin` body. Keep `/ota` off the public nginx proxy.

4. Push camera → Twitch:

```bash
./stream/start-twitch.sh
```

Camera serves MJPEG at `http://<esp-ip>:81/stream`.

Drive the robot motors via the camera board (UART bridge to ITEAD):

```bash
curl -X POST "http://<esp-ip>:82/drive" -d 'V1 0.3 0.3'
# or JSON:
curl -X POST "http://<esp-ip>:82/drive" -H 'Content-Type: application/json' \
  -d '{"left":0.3,"right":-0.3}'
```

Camera MJPEG stays on `:81`; drive / status / OTA are on `:82`.

## Motor controller (Arduino Pro Micro + 2× DRV8833)

The Sense forwards skid-steer commands over wired UART (`Serial1`) to a Pro Micro that PWM-drives two DRV8833s (four motors). Details and pinout: [`esp32_motor/README.md`](esp32_motor/README.md).

**UART**

| Role | Seeed XIAO Sense | Pro Micro |
|------|------------------|-----------|
| TX → RX | **D9** / GPIO8 | pin **0** (RXI) |
| RX ← TX | D7 / GPIO44 | pin **1** (TX) — leave unwired on 5V Pro Micro |
| GND | GND | GND |

Baud **115200**. Protocol: `V1 <left> <right>\n` with values in `[-1, 1]`. Motor board stops if no command for 200 ms. Tie DRV8833 nSLEEP to VCC.

| Motor | IN1 | IN2 |
|-------|-----|-----|
| FL | 5 | 3 |
| RL | 9 | 6 |
| FR | 4 | 10 |
| RR | 7 | 8 |

(Pro Micro headers: 0–10 / 14–16 / A0–A3 — no 11/12/13.)

Flash the motor board (`/dev/cu.usbmodem*`):

```bash
ESP32_MOTOR_PORT=/dev/cu.usbmodemXXXX ./stream/flash-esp32-motor.sh
```

Then re-flash the camera so `/drive` matches 115200:

```bash
./stream/flash-esp32.sh
```

Bench: USB serial on either board also accepts `V1 <l> <r>` lines.

## Public live cam (unknown player on Vercel)

One ESP pull via **go2rtc**, forked to Twitch and a **Tailscale Funnel** HTTPS MJPEG URL for the web app’s 4th camera.

```bash
# 1) ESP firmware already on the Sense and streaming on LAN
# 2) Fan-out hub
./stream/install-go2rtc.sh   # once
./stream/start-go2rtc.sh     # leave running

# 3) Stop any direct ESP→Twitch ffmpeg, then:
./stream/start-twitch.sh     # now pulls from go2rtc

# 4) Public HTTPS for unknown players
./stream/start-funnel.sh
```

### Stable public URL (Headscale)

This tailnet is **Headscale** (`ts.nathanh.app`) — Tailscale Inc. **Funnel does not apply**. Instead:

- MagicDNS is on: `*.tailnet.nathanh.app` (e.g. `nathansmacmini.tailnet.nathanh.app`)
- Public cam: **`https://robot-cam.nathanh.app`** → nginx on `nathanh.app` → Mac go2rtc (`100.64.0.1:1984`) over Tailscale

`VITE_LIVE_CAM_URL` should be:

`https://robot-cam.nathanh.app/api/stream.mjpeg?src=robot_<LIVE_CAM_TOKEN>`

Set that on Vercel (and in `.env.local`). Stream name includes `LIVE_CAM_TOKEN` so it isn’t guessable.

Leave running on the Mac: `start-go2rtc.sh` and `start-twitch.sh`. The Cloudflare quick tunnel is optional when using `robot-cam.nathanh.app`.

## Pipeline

```
Browser (Vercel) ──HTTPS──► robot-cam.nathanh.app
                              ├─ /api/stream… → Mac go2rtc → Sense /stream
                              └─ /robot/drive  → Mac :8091 proxy → Sense /drive → UART → Pro Micro
```

Public drive URL: `https://robot-cam.nathanh.app/robot/drive`  
Keep running on the Mac: `./stream/start-drive-proxy.sh` (and go2rtc for the cam).
