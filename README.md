# Robot Puzzle — live drive

Browser UI: live Sense MJPEG + on-screen / keyboard drive controls. Commands go to the Sense `POST /drive` bridge → UART → Pro Micro → DRV8833s.

## Controls

- **Forward / Backward / Rotate** — on-screen pad or `W` `A` `S` `D` / arrows
- Live camera: `VITE_LIVE_CAM_URL` (e.g. `https://robot-cam.nathanh.app/api/stream.mjpeg?src=…`)
- Motors: `VITE_ROBOT_DRIVE_URL` → **`https://robot-cam.nathanh.app/robot/drive`**

On the Mac, leave running:

```bash
./stream/start-drive-proxy.sh   # nginx → Tailscale Mac:8091 → Sense
./stream/start-go2rtc.sh        # camera fan-out
```

## Develop

```bash
cp .env.example .env.local
# set VITE_LIVE_CAM_URL and VITE_ROBOT_DRIVE_URL
npm install
npm run dev
```

## Build

```bash
npm run build
```
