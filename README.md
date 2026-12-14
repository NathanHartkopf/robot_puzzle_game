# Enigmachina — live drive

Next.js browser UI: live robot cam (Pi Zero 2 W + Arducam IMX290) + on-screen / keyboard drive controls. Commands go to the Pi `POST /drive` server → UART → Pro Micro → DRV8833s.

## Controls

- **Forward / Backward / Rotate** — on-screen pad or `W` `A` `S` `D` / arrows
- Live camera: `NEXT_PUBLIC_LIVE_CAM_URL` (e.g. `https://robot-cam.nathanh.app/api/stream.mjpeg?src=…` until VPC cutover)
- Motors: `NEXT_PUBLIC_ROBOT_DRIVE_URL` → **`https://robot-cam.nathanh.app/robot/drive`** (planned: `https://cam.enigmachina.app/robot/drive`)

On the Mac, leave running:

```bash
./stream/start-drive-proxy.sh   # nginx → Tailscale Mac:8091 → Pi :82
./stream/start-go2rtc.sh        # camera fan-out
```

## Infra (planned)

Edge assets today live under **nathanh.app** (`robot-cam`, Headscale `ts`). Terraform under [`infra/`](infra/) provisions a dedicated DigitalOcean **micro-tier VPC** for Enigmachina so those services can cut over cleanly. See [`infra/README.md`](infra/README.md).

## Develop

```bash
cp .env.example .env.local
# set NEXT_PUBLIC_LIVE_CAM_URL and NEXT_PUBLIC_ROBOT_DRIVE_URL
npm install
npm run dev
```

## Build

```bash
npm run build
```

Deployed on **Vercel** (App Router). Set the same `NEXT_PUBLIC_*` vars in the Vercel project.
