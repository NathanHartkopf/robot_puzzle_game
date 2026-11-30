# Robot Puzzle Game

A small Three.js driving demo with on-screen controls.

Textures / HDRI: [Poly Haven](https://polyhaven.com) (CC0) — `laminate_floor`, `painted_plaster_wall`, `art_studio` (2K HDR), `wool_boucle` (rug pile detail).

Rendering uses a half-float HDR path: RGBE environment → PMREM IBL, HDR render target, subtle bloom, ACES tone map in post.

## Controls

- **Forward / Backward** — drive the car
- **Rotate Left / Right** — turn in place
- Keyboard: `W` `A` `S` `D` or arrow keys

## Develop

```bash
npm install
npm run dev
```

## Build

```bash
npm run build
```
