# Robot Puzzle — live drive

Browser UI: live Sense MJPEG + on-screen / keyboard drive controls. Commands go to the Sense `POST /drive` bridge → UART → Pro Micro → DRV8833s.

## Controls

- **Forward / Backward / Rotate** — on-screen pad or `W` `A` `S` `D` / arrows
- Live camera: `VITE_LIVE_CAM_URL`
- Motors: `VITE_ROBOT_DRIVE_URL` (e.g. `http://192.168.4.44:81/drive`)

The page must be able to reach the Sense on the LAN (or a tunnel). CORS is open on the Sense firmware.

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
