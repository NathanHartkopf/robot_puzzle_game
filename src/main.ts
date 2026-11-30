import "./style.css";
import * as THREE from "three";
import { RGBELoader } from "three/examples/jsm/loaders/RGBELoader.js";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { FilmPass } from "three/examples/jsm/postprocessing/FilmPass.js";
import { OutputPass } from "three/examples/jsm/postprocessing/OutputPass.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import {
  createBlackMatteMaterial,
  createPaintedWallMaterial,
  createWarmLvpFloorMaterial,
} from "./materials";

const FT = 0.3048;
const IN = FT / 12;
const ROOM_WIDTH = 12 * FT;
/** Original lighted bay length; opposite short wall pushed out by 7'. */
const ROOM_LENGTH_MAIN = 24 * FT;
const ROOM_EXTENSION = 7 * FT;
const ROOM_LENGTH = ROOM_LENGTH_MAIN + ROOM_EXTENSION;
const ROOM_HEIGHT = 7 * FT;
const WALL_THICKNESS = 0.15;
const HALF_W = ROOM_WIDTH / 2;
/** Door-end stays fixed; +Z short wall moves out by ROOM_EXTENSION. */
const Z_MIN = -ROOM_LENGTH_MAIN / 2;
const Z_MAX = ROOM_LENGTH_MAIN / 2 + ROOM_EXTENSION;
const ROOM_CENTER_Z = (Z_MIN + Z_MAX) / 2;

const ROBOT_LENGTH = 4 * IN;
const ROBOT_WIDTH = 3 * IN;
const ROBOT_HEIGHT = 2 * IN;

const RAFTER_WIDTH = 2 * IN;
const RAFTER_SPACING = 12 * IN;
const RAFTER_DEPTH = 8 * IN;
const CEILING_TOP = ROOM_HEIGHT + RAFTER_DEPTH;

/** Corner door on the -X long wall at the -Z end */
const DOOR_HEIGHT = 6 * FT + 9 * IN;
const DOOR_DEPTH = 4 * FT;
const DOOR_WIDTH = 8 * FT;
const DOOR_Z0 = Z_MIN;
const DOOR_Z1 = Z_MIN + DOOR_WIDTH;
const DOOR_X0 = -HALF_W - DOOR_DEPTH;

/** 45° stair outside along the long wall, starting 32" from the short wall */
const STAIR_OFFSET = 32 * IN;
const STAIR_START_Z = Z_MIN + STAIR_OFFSET;
const STAIR_END_Z = DOOR_Z1;
const STAIR_RUN = STAIR_END_Z - STAIR_START_Z;
const STAIR_RISE = STAIR_RUN; // 45°
const STAIR_WIDTH = 36 * IN;

/** Second opening on the same long wall: 8'6" past the doorway, 7' wide, 6'5" deep */
const OPEN2_GAP = 8 * FT + 6 * IN;
const OPEN2_WIDTH = 7 * FT;
const OPEN2_DEPTH = 6 * FT + 5 * IN;
const OPEN2_HEIGHT = DOOR_HEIGHT;
const OPEN2_Z0 = DOOR_Z1 + OPEN2_GAP;
const OPEN2_Z1 = OPEN2_Z0 + OPEN2_WIDTH;
const OPEN2_X0 = -HALF_W - OPEN2_DEPTH;

const BASEBOARD_HEIGHT = 5.25 * IN;
const BASEBOARD_DEPTH = 0.75 * IN;

/** Battery swap dock against the TV / projector (acoustic) wall — pad matches car footprint */
const BATTERY_STATION_WIDTH = ROBOT_WIDTH;
const BATTERY_STATION_DEPTH = ROBOT_LENGTH;
const BATTERY_STATION_HEIGHT = 7 * IN;
const BATTERY_STATION_Z = DOOR_Z1 + OPEN2_GAP / 2;
/** How close the car center must be to the dock center (inches → meters via IN) */
const BATTERY_STATION_ALIGN_TOL = 0.2 * IN;
const BATTERY_CHANGE_DURATION_SEC = 30;
const BATTERY_CHANGE_THRESHOLD = 0.9;

/** Projector wall acoustic paneling (wall between the two openings) */
const SLAT_WIDTH = 0.5 * IN;
const SLAT_THICKNESS = 0.25 * IN;
const SLAT_GAP = 0.5 * IN;
const SLAT_PITCH = SLAT_WIDTH + SLAT_GAP;

const app = document.querySelector<HTMLDivElement>("#app")!;

const stage = document.createElement("div");
stage.className = "stage";
app.appendChild(stage);

const camBar = document.createElement("div");
camBar.className = "cam-bar";
camBar.innerHTML = `
  <button type="button" class="cam-btn is-active" data-cam="driver" aria-label="Driver camera" title="Driver">
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path fill="currentColor" d="M5 11 6.5 7.2A2 2 0 0 1 8.4 6h7.2a2 2 0 0 1 1.9 1.2L19 11h1a1 1 0 0 1 1 1v3a1 1 0 0 1-1 1h-1.1a2.5 2.5 0 0 1-4.8 0H9.9a2.5 2.5 0 0 1-4.8 0H4a1 1 0 0 1-1-1v-3a1 1 0 0 1 1-1zm2.6-3.5L6.7 11h10.6l-1.9-3.5zM7.5 16a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3m9 0a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3"/>
    </svg>
  </button>
  <button type="button" class="cam-btn" data-cam="ptz0" aria-label="Ceiling camera 1" title="PTZ A">
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path fill="currentColor" d="M12 5c4.4 0 8.2 2.7 9.8 6.7a1 1 0 0 1 0 .6C20.2 16.3 16.4 19 12 19s-8.2-2.7-9.8-6.7a1 1 0 0 1 0-.6C3.8 7.7 7.6 5 12 5m0 2a7.8 7.8 0 0 0-7.1 4.5A7.8 7.8 0 0 0 12 17a7.8 7.8 0 0 0 7.1-4.5A7.8 7.8 0 0 0 12 7m0 2.5a3 3 0 1 1 0 6 3 3 0 0 1 0-6"/>
    </svg>
    <span class="cam-idx">1</span>
  </button>
  <button type="button" class="cam-btn" data-cam="ptz1" aria-label="Ceiling camera 2" title="PTZ B">
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path fill="currentColor" d="M12 5c4.4 0 8.2 2.7 9.8 6.7a1 1 0 0 1 0 .6C20.2 16.3 16.4 19 12 19s-8.2-2.7-9.8-6.7a1 1 0 0 1 0-.6C3.8 7.7 7.6 5 12 5m0 2a7.8 7.8 0 0 0-7.1 4.5A7.8 7.8 0 0 0 12 17a7.8 7.8 0 0 0 7.1-4.5A7.8 7.8 0 0 0 12 7m0 2.5a3 3 0 1 1 0 6 3 3 0 0 1 0-6"/>
    </svg>
    <span class="cam-idx">2</span>
  </button>
`;
stage.appendChild(camBar);

const videoShell = document.createElement("div");
videoShell.className = "video-shell";
stage.appendChild(videoShell);

const BATTERY_DURATION_SEC = 5 * 60;
const BATTERY_WARN_SEC = 60;

const batteryHud = document.createElement("div");
batteryHud.className = "battery-hud";
batteryHud.hidden = false; // driver cam is the default view
batteryHud.innerHTML = `
  <div class="battery-meter" aria-label="Battery">
    <div class="battery-shell">
      <div class="battery-fill"></div>
    </div>
    <div class="battery-nub"></div>
  </div>
  <div class="battery-warn" hidden>
    <p class="battery-warn-title">Get to Battery Station!</p>
    <p class="battery-warn-time"><span class="battery-warn-secs">60</span> seconds of battery remaining</p>
  </div>
  <div class="battery-dead-msg" hidden>
    <p class="battery-dead-title">Battery Change in Progress</p>
    <p class="battery-dead-sub">Resetting</p>
  </div>
  <button type="button" class="battery-change-btn" hidden>Change battery</button>
  <div class="battery-changing-msg" hidden>
    <p class="battery-changing-title">Changing Battery…</p>
  </div>
`;
videoShell.appendChild(batteryHud);
const batteryMeter = batteryHud.querySelector<HTMLDivElement>(".battery-meter")!;
const batteryFill = batteryHud.querySelector<HTMLDivElement>(".battery-fill")!;
const batteryWarn = batteryHud.querySelector<HTMLDivElement>(".battery-warn")!;
const batteryWarnSecs = batteryHud.querySelector<HTMLSpanElement>(".battery-warn-secs")!;
const batteryDeadMsg = batteryHud.querySelector<HTMLDivElement>(".battery-dead-msg")!;
const batteryChangeBtn = batteryHud.querySelector<HTMLButtonElement>(".battery-change-btn")!;
const batteryChangingMsg = batteryHud.querySelector<HTMLDivElement>(".battery-changing-msg")!;
/** Wall-clock start of battery drain (clock.elapsedTime); set on first animate tick */
let batteryStartElapsed: number | null = null;
let batteryDead = false;
let batteryChanging = false;
let batteryChangeEndsAt = 0;

const ptzPad = document.createElement("div");
ptzPad.className = "ptz-screen";
ptzPad.hidden = true;
ptzPad.innerHTML = `
  <button type="button" class="ptz-edge ptz-up" data-ptz="up" aria-label="Pan up">▲</button>
  <button type="button" class="ptz-edge ptz-left" data-ptz="left" aria-label="Pan left">◀</button>
  <button type="button" class="ptz-edge ptz-right" data-ptz="right" aria-label="Pan right">▶</button>
  <button type="button" class="ptz-edge ptz-down" data-ptz="down" aria-label="Pan down">▼</button>
  <div class="ptz-zoom">
    <button type="button" data-ptz="zoomin" aria-label="Zoom in">＋</button>
    <button type="button" data-ptz="zoomout" aria-label="Zoom out">－</button>
  </div>
`;
app.appendChild(ptzPad);

const hud = document.createElement("div");
hud.className = "hud";
hud.textContent = "12×31′ room · 7′ + 8″ rafters";
app.appendChild(hud);

const topActions = document.createElement("div");
topActions.className = "top-actions";
app.appendChild(topActions);

const freeCamToggle = document.createElement("button");
freeCamToggle.type = "button";
freeCamToggle.className = "free-cam-toggle";
freeCamToggle.textContent = "Free Cam";
freeCamToggle.hidden = true;
topActions.appendChild(freeCamToggle);

const controls = document.createElement("div");
controls.className = "controls";
controls.innerHTML = `
  <button type="button" class="laser-toggle ctrl-corner" data-ctrl="laser" aria-label="Laser">
    <span class="label-full">Laser On</span>
    <span class="label-short" aria-hidden="true">Laser</span>
  </button>
  <button type="button" class="ctrl-drive ctrl-up" data-action="forward" aria-label="Forward">
    <span class="label-full">Forward</span>
    <span class="label-arrow" aria-hidden="true">▲</span>
  </button>
  <button type="button" class="activate-toggle ctrl-corner" data-ctrl="activate" aria-label="Activate" hidden disabled>
    <span class="label-full">Activate</span>
    <span class="label-short" aria-hidden="true">Go</span>
  </button>
  <button type="button" class="ctrl-zoom ctrl-zoomin" data-ptz="zoomin" aria-label="Zoom in" hidden>
    <span class="label-full">Zoom In</span>
    <span class="label-short" aria-hidden="true">＋</span>
  </button>
  <button type="button" class="ctrl-drive ctrl-left" data-action="left" aria-label="Rotate left">
    <span class="label-full">Rotate Left</span>
    <span class="label-arrow" aria-hidden="true">◀</span>
  </button>
  <div class="ctrl-pad" aria-hidden="true"></div>
  <button type="button" class="ctrl-drive ctrl-right" data-action="right" aria-label="Rotate right">
    <span class="label-full">Rotate Right</span>
    <span class="label-arrow" aria-hidden="true">▶</span>
  </button>
  <button type="button" class="ctrl-drive ctrl-down" data-action="backward" aria-label="Backward">
    <span class="label-full">Backward</span>
    <span class="label-arrow" aria-hidden="true">▼</span>
  </button>
  <button type="button" class="ctrl-zoom ctrl-zoomout" data-ptz="zoomout" aria-label="Zoom out" hidden>
    <span class="label-full">Zoom Out</span>
    <span class="label-short" aria-hidden="true">－</span>
  </button>
`;
app.appendChild(controls);

const zoomInBtn = controls.querySelector<HTMLButtonElement>(".ctrl-zoomin")!;
const zoomOutBtn = controls.querySelector<HTMLButtonElement>(".ctrl-zoomout")!;

const laserToggle = controls.querySelector<HTMLButtonElement>(".laser-toggle")!;
const activateBtn = controls.querySelector<HTMLButtonElement>(".activate-toggle")!;
const laserLabelFull = laserToggle.querySelector<HTMLSpanElement>(".label-full")!;

const scene = new THREE.Scene();
scene.background = new THREE.Color(0xc9d4e3);

/** Fixed camera POV: half of 2048×1536 */
const VIEW_WIDTH = 1024;
const VIEW_HEIGHT = 768;
const VIEW_ASPECT = VIEW_WIDTH / VIEW_HEIGHT;

// Tiny near plane — robot is only inches across
const driverCamera = new THREE.PerspectiveCamera(69, VIEW_ASPECT, 0.001, 50);
driverCamera.layers.enable(0);
driverCamera.layers.disable(1); // hide roof laser hardware in FPV

/**
 * Ceiling PTZ auto-zoom: keep the robot a constant on-screen size.
 * FOV is derived from distance so the robot's characteristic length
 * subtends CEILING_CAM_SCREEN_FRAC of the vertical view.
 */
const CEILING_CAM_SCREEN_FRAC = 0.14;
/** Wide / 1× optical FOV for the PTZ lenses */
const CEILING_CAM_FOV_WIDE = 90;
/** Maximum optical zoom factor */
const CEILING_CAM_ZOOM_MAX = 35;
/** Narrow FOV at full zoom: 90° / 35× */
const CEILING_CAM_FOV_MIN = CEILING_CAM_FOV_WIDE / CEILING_CAM_ZOOM_MAX;
const CEILING_CAM_FOV_MAX = CEILING_CAM_FOV_WIDE;
const ceilingCamera = new THREE.PerspectiveCamera(
  CEILING_CAM_FOV_WIDE,
  VIEW_ASPECT,
  0.15,
  60,
);
ceilingCamera.layers.enable(0);
ceilingCamera.layers.enable(1); // show roof laser from ceiling cam

type CameraMode = "driver" | "ceiling";
let cameraMode: CameraMode = "driver";
let activePtzIndex = 0;
let ceilingFollow = true;

/** PTZ A: far corner opposite the stair entrance (+X / +Z) */
const CEILING_CAM_A = new THREE.Vector3(HALF_W - 0.28, ROOM_HEIGHT - 0.1, Z_MAX - 0.28);
/** PTZ B: opposite corner across from the stairs (+X / stair-end) */
const CEILING_CAM_B = new THREE.Vector3(HALF_W - 0.28, ROOM_HEIGHT - 0.1, Z_MIN + 0.28);

const renderer = new THREE.WebGLRenderer({
  antialias: true,
  powerPreference: "high-performance",
});
renderer.setPixelRatio(1);
renderer.setSize(VIEW_WIDTH, VIEW_HEIGHT, false);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.BasicShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 0.2925;
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.domElement.classList.add("viewport");
videoShell.appendChild(renderer.domElement);

/** FPV-only film grain (ceiling cam stays clean) */
const fpvComposer = new EffectComposer(renderer);
fpvComposer.setPixelRatio(1);
fpvComposer.setSize(VIEW_WIDTH, VIEW_HEIGHT);
fpvComposer.addPass(new RenderPass(scene, driverCamera));
const GRAIN_BASE = 1.26;
/** Soft ceiling for stutter spikes (was up to ~2.8× base) */
const GRAIN_STUTTER_MAX = GRAIN_BASE * 1.12;
const filmPass = new FilmPass(GRAIN_BASE, false);
fpvComposer.addPass(filmPass);
fpvComposer.addPass(new OutputPass());

let grainStutterHold = 0;
let grainStutterValue = GRAIN_BASE;

function updateFilmGrainStutter(delta: number) {
  grainStutterHold -= delta;
  if (grainStutterHold <= 0) {
    // Brief holds: usually near base, occasional dips / mild spikes
    const roll = Math.random();
    if (roll < 0.08) {
      grainStutterValue = GRAIN_BASE * (0.15 + Math.random() * 0.35); // drop-out
      grainStutterHold = 0.03 + Math.random() * 0.07;
    } else if (roll < 0.16) {
      grainStutterValue =
        GRAIN_BASE * (1.02 + Math.random() * 0.1); // mild spike
      grainStutterHold = 0.02 + Math.random() * 0.05;
    } else {
      grainStutterValue = GRAIN_BASE * (0.85 + Math.random() * 0.27);
      grainStutterHold = 0.04 + Math.random() * 0.12;
    }
    grainStutterValue = Math.min(grainStutterValue, GRAIN_STUTTER_MAX);
  }
  (filmPass.uniforms as { intensity: { value: number } }).intensity.value =
    grainStutterValue;
}

const CAM_BAR_H = 48;
const STAGE_PAD = 12;

function layoutViewport() {
  const shellBorder = 2;
  const portrait = window.matchMedia("(orientation: portrait)").matches;
  document.body.classList.toggle("is-portrait", portrait);
  document.body.classList.toggle("is-ptz", cameraMode === "ceiling");

  // Use #app box (already inset by safe-area padding)
  const appW = app.clientWidth;
  const appH = app.clientHeight;

  let cssW: number;
  let cssH: number;

  if (portrait) {
    // Full width in portrait — height follows the fixed 4:3 feed aspect
    cssW = Math.max(160, appW);
    cssH = cssW / VIEW_ASPECT;
  } else {
    const availW = Math.max(160, appW - STAGE_PAD * 2 - shellBorder);
    const availH = Math.max(
      120,
      appH - STAGE_PAD * 2 - CAM_BAR_H - shellBorder,
    );
    const availAspect = availW / availH;
    if (availAspect > VIEW_ASPECT) {
      cssH = availH;
      cssW = availH * VIEW_ASPECT;
    } else {
      cssW = availW;
      cssH = availW / VIEW_ASPECT;
    }
  }

  const canvas = renderer.domElement;
  canvas.style.width = `${cssW}px`;
  canvas.style.height = `${cssH}px`;
  stage.style.width = portrait ? "100%" : `${cssW}px`;
}

layoutViewport();

const hemi = new THREE.HemisphereLight(0xfff0dd, 0x6a5644, 0.04875);
scene.add(hemi);

const DISC_DIAMETER = 2 * IN;
const DISC_RADIUS = DISC_DIAMETER / 2;
const LIGHT_COLS = 3;
const LIGHT_ROWS = 6;

async function loadEnvironment() {
  const loader = new RGBELoader();
  const envTex = await loader.loadAsync("/hdri/art_studio_2k.hdr");
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envMap = pmrem.fromEquirectangular(envTex).texture;
  scene.environment = envMap;
  scene.environmentIntensity = 0.0675;
  envTex.dispose();
  pmrem.dispose();
}

function createCeilingDiscLights(parent: THREE.Group) {
  // Visual fixtures only — actual lighting comes from a few Point/Spot lights below
  const lensMat = new THREE.MeshStandardMaterial({
    color: 0xfff8ee,
    emissive: new THREE.Color(0xffe2b0),
    emissiveIntensity: 0.675,
    roughness: 0.35,
    metalness: 0.0,
  });
  const bezelMat = new THREE.MeshStandardMaterial({
    color: 0xb9b0a3,
    roughness: 0.42,
    metalness: 0.85,
    envMapIntensity: 0.7,
  });

  const lensGeo = new THREE.CylinderGeometry(DISC_RADIUS * 0.92, DISC_RADIUS * 0.92, 0.006, 16);
  const bezelGeo = new THREE.CylinderGeometry(DISC_RADIUS, DISC_RADIUS, 0.004, 16);

  for (let row = 0; row < LIGHT_ROWS; row++) {
    for (let col = 0; col < LIGHT_COLS; col++) {
      const x = -HALF_W + ((col + 0.5) / LIGHT_COLS) * ROOM_WIDTH;
      // Keep original 3×6 layout over the 24' bay — no extra lights in the extension
      const z = Z_MIN + ((row + 0.5) / LIGHT_ROWS) * ROOM_LENGTH_MAIN;
      const y = ROOM_HEIGHT - 0.008;

      const fixture = new THREE.Group();
      fixture.position.set(x, y, z);

      const bezel = new THREE.Mesh(bezelGeo, bezelMat);
      bezel.position.y = 0.001;
      bezel.castShadow = false;
      bezel.receiveShadow = false;
      fixture.add(bezel);

      const lens = new THREE.Mesh(lensGeo, lensMat);
      lens.position.y = -0.002;
      lens.castShadow = false;
      lens.receiveShadow = false;
      fixture.add(lens);

      parent.add(fixture);
    }
  }

  // 3 point lights cover the 24' bay (replaces 18 RectAreaLights)
  for (let i = 0; i < 3; i++) {
    const z = Z_MIN + ((i + 0.5) / 3) * ROOM_LENGTH_MAIN;
    const point = new THREE.PointLight(0xfff0d8, 6, 13, 1.2);
    point.position.set(0, ROOM_HEIGHT - 0.04, z);
    point.castShadow = false;
    parent.add(point);
  }

  // Single soft key for robot contact shadow on the floor
  const key = new THREE.SpotLight(0xfff1df, 2.0625, 11, Math.PI / 2.5, 0.7, 1.2);
  key.position.set(0, ROOM_HEIGHT - 0.05, ROOM_CENTER_Z - ROOM_EXTENSION / 2);
  key.target.position.set(0, 0, ROOM_CENTER_Z - ROOM_EXTENSION / 2);
  key.castShadow = true;
  key.shadow.mapSize.set(512, 512);
  key.shadow.bias = -0.0002;
  key.shadow.normalBias = 0.02;
  key.shadow.camera.near = 0.1;
  key.shadow.camera.far = ROOM_HEIGHT + 1.5;
  parent.add(key.target);
  parent.add(key);

  // Gentle fill for the unlit 7' extension bay
  const extensionFill = new THREE.SpotLight(0xffe8c8, 1.05, 12, Math.PI / 2.4, 0.8, 1.4);
  extensionFill.position.set(0, ROOM_HEIGHT - 0.05, Z_MAX - 1.5);
  extensionFill.target.position.set(0, 0, Z_MAX - 2.5);
  extensionFill.castShadow = false;
  parent.add(extensionFill.target);
  parent.add(extensionFill);
}

function createRafterCeiling(parent: THREE.Group) {
  const rafterMat = createBlackMatteMaterial();

  // Closed black deck at the top of the 8" rafter cavity
  const deck = new THREE.Mesh(
    new THREE.PlaneGeometry(ROOM_WIDTH + WALL_THICKNESS, ROOM_LENGTH + WALL_THICKNESS),
    rafterMat,
  );
  deck.rotation.x = Math.PI / 2;
  deck.position.set(0, CEILING_TOP, ROOM_CENTER_Z);
  parent.add(deck);

  // Beams span the short axis (12') and repeat along the long axis at 12" OC
  const rafterCount = Math.round(ROOM_LENGTH / RAFTER_SPACING) + 1;
  const rafterGeo = new THREE.BoxGeometry(ROOM_WIDTH, RAFTER_DEPTH, RAFTER_WIDTH);

  for (let i = 0; i < rafterCount; i++) {
    const z = Z_MIN + i * RAFTER_SPACING;
    if (z > Z_MAX + 0.01) break;
    const rafter = new THREE.Mesh(rafterGeo, rafterMat);
    rafter.position.set(0, ROOM_HEIGHT + RAFTER_DEPTH / 2, z);
    rafter.castShadow = false;
    rafter.receiveShadow = false;
    parent.add(rafter);
  }
}

function addWall(
  parent: THREE.Group,
  mat: THREE.Material,
  w: number,
  h: number,
  d: number,
  x: number,
  y: number,
  z: number,
) {
  if (w <= 0.001 || h <= 0.001 || d <= 0.001) return;
  const geo = new THREE.BoxGeometry(w, h, d);
  geo.setAttribute(
    "uv2",
    new THREE.BufferAttribute(
      (geo.attributes.uv as THREE.BufferAttribute).array,
      2,
    ),
  );
  const wall = new THREE.Mesh(geo, mat);
  wall.position.set(x, y, z);
  wall.receiveShadow = false;
  wall.castShadow = false;
  parent.add(wall);
}

/** Wall from y=0 to CEILING_TOP: cream below light plane, black above. */
function addRoomWall(
  parent: THREE.Group,
  lowerMat: THREE.Material,
  upperMat: THREE.Material,
  w: number,
  d: number,
  x: number,
  z: number,
  top = CEILING_TOP,
  bottom = 0,
) {
  const split = THREE.MathUtils.clamp(ROOM_HEIGHT, bottom, top);
  const lowerH = split - bottom;
  const upperH = top - split;
  if (lowerH > 0.001) {
    addWall(parent, lowerMat, w, lowerH, d, x, bottom + lowerH / 2, z);
  }
  if (upperH > 0.001) {
    addWall(parent, upperMat, w, upperH, d, x, split + upperH / 2, z);
  }
}

function createWhiteTrimMaterial(): THREE.MeshPhysicalMaterial {
  return new THREE.MeshPhysicalMaterial({
    color: 0xffffff,
    roughness: 0.42,
    metalness: 0.0,
    clearcoat: 0.35,
    clearcoatRoughness: 0.25,
    envMapIntensity: 0.55,
  });
}

function createWallOpening(options: {
  parent: THREE.Group;
  wallMat: THREE.Material;
  blackMat: THREE.Material;
  trimMat: THREE.Material;
  exteriorMat: THREE.Material;
  z0: number;
  z1: number;
  depth: number;
  height: number;
  cornerSide?: boolean;
  withStairs?: boolean;
}) {
  const {
    parent,
    wallMat,
    blackMat,
    trimMat,
    exteriorMat,
    z0,
    z1,
    depth,
    height,
    cornerSide = false,
    withStairs = false,
  } = options;
  const width = z1 - z0;
  const xCenter = -HALF_W - depth / 2;
  const zCenter = z0 + width / 2;
  const xEnd = -HALF_W - depth;

  const openingFloor = new THREE.Mesh(
    new THREE.PlaneGeometry(depth, width),
    createWarmLvpFloorMaterial(depth, width),
  );
  openingFloor.rotation.x = -Math.PI / 2;
  openingFloor.position.set(xCenter, 0.001, zCenter);
  openingFloor.receiveShadow = false;
  parent.add(openingFloor);

  // +Z jamb wall (above stair landing when stairs are present)
  if (withStairs) {
    const above = height - STAIR_RISE;
    if (above > 0.01) {
      addWall(
        parent,
        wallMat,
        depth,
        above,
        WALL_THICKNESS,
        xCenter,
        STAIR_RISE + above / 2,
        z1,
      );
    }
  } else {
    addWall(parent, wallMat, depth, height, WALL_THICKNESS, xCenter, height / 2, z1);
  }

  // -Z jamb / corner wall
  if (cornerSide) {
    addRoomWall(parent, wallMat, blackMat, depth, WALL_THICKNESS, xCenter, z0);
  } else {
    addWall(parent, wallMat, depth, height, WALL_THICKNESS, xCenter, height / 2, z0);
  }

  // Soffit
  addWall(
    parent,
    wallMat,
    depth,
    WALL_THICKNESS,
    width,
    xCenter,
    height + WALL_THICKNESS / 2,
    zCenter,
  );

  // Dark end wall
  addWall(parent, exteriorMat, WALL_THICKNESS, height, width, xEnd, height / 2, zCenter);

  // Room-side casing
  const trimDepth = 0.03;
  const trimThick = 0.04;
  addWall(parent, trimMat, trimDepth, height, trimThick, -HALF_W + trimDepth / 2, height / 2, z1);
  addWall(parent, trimMat, trimDepth, height, trimThick, -HALF_W + trimDepth / 2, height / 2, z0);
  addWall(
    parent,
    trimMat,
    trimDepth,
    trimThick,
    width + trimThick * 2,
    -HALF_W + trimDepth / 2,
    height,
    zCenter,
  );

  if (withStairs) {
    createExteriorStair(parent, wallMat, trimMat);
  } else {
    // Baseboard along vestibule side walls
    addWall(
      parent,
      trimMat,
      depth,
      BASEBOARD_HEIGHT,
      BASEBOARD_DEPTH,
      xCenter,
      BASEBOARD_HEIGHT / 2,
      z1 - WALL_THICKNESS / 2 - BASEBOARD_DEPTH / 2,
    );
    if (!cornerSide) {
      addWall(
        parent,
        trimMat,
        depth,
        BASEBOARD_HEIGHT,
        BASEBOARD_DEPTH,
        xCenter,
        BASEBOARD_HEIGHT / 2,
        z0 + WALL_THICKNESS / 2 + BASEBOARD_DEPTH / 2,
      );
    }
  }
}

function createExteriorStair(
  parent: THREE.Group,
  wallMat: THREE.Material,
  trimMat: THREE.Material,
) {
  const stairMat = new THREE.MeshPhysicalMaterial({
    color: 0xe8e4dc,
    roughness: 0.55,
    metalness: 0.05,
    clearcoat: 0.2,
    clearcoatRoughness: 0.4,
    envMapIntensity: 0.5,
  });

  // Against the long wall outside the room (inside the vestibule)
  const xRoom = -HALF_W - 0.02;
  const xOuter = xRoom - STAIR_WIDTH;
  const xCenter = (xRoom + xOuter) / 2;

  // Under-stair bulkhead triangle in YZ, extruded across stair width in X
  // Vertices under the 45° soffit: (z0,0), (z1,0), (z1,rise)
  const x0 = xOuter;
  const x1 = xRoom;
  const z0 = STAIR_START_Z;
  const z1 = STAIR_END_Z;
  const y0 = 0;
  const y1 = STAIR_RISE;
  const positions = new Float32Array([
    // front face (toward vestibule / -X outer)
    x0, y0, z0,  x0, y0, z1,  x0, y1, z1,
    // back face (toward room wall)
    x1, y0, z0,  x1, y1, z1,  x1, y0, z1,
    // floor
    x0, y0, z0,  x1, y0, z0,  x1, y0, z1,
    x0, y0, z0,  x1, y0, z1,  x0, y0, z1,
    // vertical end at stair top
    x0, y0, z1,  x1, y0, z1,  x1, y1, z1,
    x0, y0, z1,  x1, y1, z1,  x0, y1, z1,
    // angled soffit face
    x0, y0, z0,  x0, y1, z1,  x1, y1, z1,
    x0, y0, z0,  x1, y1, z1,  x1, y0, z0,
  ]);
  const underGeo = new THREE.BufferGeometry();
  underGeo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  underGeo.computeVertexNormals();
  const underMesh = new THREE.Mesh(underGeo, wallMat);
  underMesh.castShadow = false;
  underMesh.receiveShadow = false;
  parent.add(underMesh);

  // Visible angled wall panel on the vestibule face (follows the staircase)
  const hypo = STAIR_RISE * Math.SQRT2;
  const angledWall = new THREE.Mesh(
    new THREE.BoxGeometry(WALL_THICKNESS, 0.05, hypo),
    wallMat,
  );
  angledWall.rotation.x = -Math.PI / 4;
  angledWall.position.set(xOuter - WALL_THICKNESS / 2, STAIR_RISE / 2, z0 + STAIR_RUN / 2);
  angledWall.castShadow = false;
  angledWall.receiveShadow = false;
  parent.add(angledWall);

  // Steps: equal riser/tread for true 45°
  const stepCount = Math.max(8, Math.round(STAIR_RISE / (8 * IN)));
  const riser = STAIR_RISE / stepCount;
  const tread = STAIR_RUN / stepCount;
  for (let i = 0; i < stepCount; i++) {
    const stepZ0 = z0 + i * tread;
    const stepY = (i + 1) * riser;
    const treadMesh = new THREE.Mesh(
      new THREE.BoxGeometry(STAIR_WIDTH, 0.045, tread * 0.96),
      stairMat,
    );
    treadMesh.position.set(xCenter, stepY - 0.022, stepZ0 + tread / 2);
    treadMesh.castShadow = false;
    treadMesh.receiveShadow = false;
    parent.add(treadMesh);

    const riserMesh = new THREE.Mesh(
      new THREE.BoxGeometry(STAIR_WIDTH, riser, 0.04),
      stairMat,
    );
    riserMesh.position.set(xCenter, stepY - riser / 2, stepZ0 + 0.02);
    riserMesh.castShadow = false;
    riserMesh.receiveShadow = false;
    parent.add(riserMesh);
  }

  // Top landing at the far end of the 8' opening
  const landing = new THREE.Mesh(
    new THREE.BoxGeometry(STAIR_WIDTH, 0.05, 0.35),
    stairMat,
  );
  landing.position.set(xCenter, STAIR_RISE + 0.025, z1 - 0.15);
  landing.castShadow = false;
  landing.receiveShadow = false;
  parent.add(landing);

  // Baseboard only on the flat 32" approach near the short wall
  addWall(
    parent,
    trimMat,
    DOOR_DEPTH,
    BASEBOARD_HEIGHT,
    BASEBOARD_DEPTH,
    -HALF_W - DOOR_DEPTH / 2,
    BASEBOARD_HEIGHT / 2,
    Z_MIN + WALL_THICKNESS / 2 + BASEBOARD_DEPTH / 2,
  );
}

function createBatteryStation(parent: THREE.Group) {
  const group = new THREE.Group();
  group.name = "batteryStation";

  const faceX = -HALF_W + WALL_THICKNESS / 2;
  const padX = faceX + BATTERY_STATION_DEPTH / 2;
  const z = BATTERY_STATION_Z;
  const railW = 0.12 * IN;

  const padMat = new THREE.MeshStandardMaterial({
    color: 0x1a222c,
    roughness: 0.7,
    metalness: 0.15,
    emissive: new THREE.Color(0x0a3d2a),
    emissiveIntensity: 0.35,
  });
  const frameMat = new THREE.MeshStandardMaterial({
    color: 0x2c333c,
    roughness: 0.45,
    metalness: 0.55,
  });
  const accentMat = new THREE.MeshStandardMaterial({
    color: 0x2ecc71,
    roughness: 0.4,
    metalness: 0.2,
    emissive: new THREE.Color(0x1aaa55),
    emissiveIntensity: 0.55,
  });

  // Floor docking pad — exact car footprint (length × width)
  const pad = new THREE.Mesh(
    new THREE.BoxGeometry(BATTERY_STATION_DEPTH, 0.012, BATTERY_STATION_WIDTH),
    padMat,
  );
  pad.position.set(padX, 0.007, z);
  pad.receiveShadow = true;
  pad.castShadow = false;
  group.add(pad);

  // Guide rails hug the car width so docking is precise
  const railGeo = new THREE.BoxGeometry(
    BATTERY_STATION_DEPTH * 0.95,
    0.02,
    railW,
  );
  for (const side of [-1, 1]) {
    const rail = new THREE.Mesh(railGeo, accentMat);
    rail.position.set(
      padX,
      0.018,
      z + side * (BATTERY_STATION_WIDTH / 2 + railW / 2),
    );
    group.add(rail);
  }

  // Compact wall bay / swap cabinet (width ≈ car)
  const bayDepth = 1.2 * IN;
  const bay = new THREE.Mesh(
    new THREE.BoxGeometry(bayDepth, BATTERY_STATION_HEIGHT, BATTERY_STATION_WIDTH),
    frameMat,
  );
  bay.position.set(faceX + bayDepth / 2, BATTERY_STATION_HEIGHT / 2, z);
  group.add(bay);

  const slot = new THREE.Mesh(
    new THREE.BoxGeometry(0.4 * IN, 1.6 * IN, BATTERY_STATION_WIDTH * 0.55),
    new THREE.MeshStandardMaterial({
      color: 0x0b0e12,
      roughness: 0.85,
      metalness: 0.1,
    }),
  );
  slot.position.set(faceX + bayDepth + 0.05 * IN, 2.2 * IN, z);
  group.add(slot);

  const pack = new THREE.Mesh(
    new THREE.BoxGeometry(0.3 * IN, 1.2 * IN, BATTERY_STATION_WIDTH * 0.4),
    accentMat,
  );
  pack.position.set(faceX + bayDepth + 0.12 * IN, 2.2 * IN, z);
  group.add(pack);

  // Status light strip
  const strip = new THREE.Mesh(
    new THREE.BoxGeometry(0.15 * IN, 0.2 * IN, BATTERY_STATION_WIDTH * 0.75),
    accentMat,
  );
  strip.position.set(
    faceX + bayDepth + 0.05 * IN,
    BATTERY_STATION_HEIGHT - 0.5 * IN,
    z,
  );
  group.add(strip);

  parent.add(group);
}

function carInBatteryStation(): boolean {
  // Dock center: car pointed at the wall, sitting fully on the pad
  const faceX = -HALF_W + WALL_THICKNESS / 2;
  const targetX = faceX + ROBOT_LENGTH / 2;
  const targetZ = BATTERY_STATION_Z;
  return (
    Math.abs(car.position.x - targetX) <= BATTERY_STATION_ALIGN_TOL &&
    Math.abs(car.position.z - targetZ) <= BATTERY_STATION_ALIGN_TOL
  );
}

function createProjectorWallPaneling(parent: THREE.Group) {
  const wallLength = OPEN2_GAP;
  const panelBottom = BASEBOARD_HEIGHT;
  const panelTop = ROOM_HEIGHT;
  const panelHeight = panelTop - panelBottom;
  const zCenter = DOOR_Z1 + wallLength / 2;
  // Interior face of the -X wall (facing into the room)
  const faceX = -HALF_W + WALL_THICKNESS / 2;

  // Cheap materials — no clearcoat/sheen; panel does not cast shadows
  const feltMat = new THREE.MeshStandardMaterial({
    color: 0x0a0a0a,
    roughness: 0.95,
    metalness: 0.0,
    envMapIntensity: 0.12,
  });

  const woodMat = new THREE.MeshStandardMaterial({
    color: 0xb08448,
    roughness: 0.52,
    metalness: 0.0,
    envMapIntensity: 0.55,
  });

  // Black acoustic felt backing (single slab)
  const backing = new THREE.Mesh(
    new THREE.BoxGeometry(0.02, panelHeight, wallLength - 0.02),
    feltMat,
  );
  backing.position.set(faceX + 0.01, panelBottom + panelHeight / 2, zCenter);
  backing.castShadow = false;
  backing.receiveShadow = false;
  parent.add(backing);

  // Fit as many 1/2" slats with 1/2" gaps as will fit, centered on the wall.
  // Merge into one BufferGeometry so we pay one draw call and no per-slat shadow cost.
  const maxStrips = Math.floor((wallLength + SLAT_GAP) / SLAT_PITCH);
  const usedSpan = maxStrips * SLAT_WIDTH + (maxStrips - 1) * SLAT_GAP;
  const zStart = zCenter - usedSpan / 2;
  const slatX = faceX + 0.02 + SLAT_THICKNESS / 2;
  const slatY = panelBottom + panelHeight / 2;

  const parts: THREE.BufferGeometry[] = [];
  for (let i = 0; i < maxStrips; i++) {
    const z = zStart + SLAT_WIDTH / 2 + i * SLAT_PITCH;
    const part = new THREE.BoxGeometry(SLAT_THICKNESS, panelHeight, SLAT_WIDTH);
    part.translate(slatX, slatY, z);
    parts.push(part);
  }

  const merged = mergeGeometries(parts, false);
  for (const part of parts) part.dispose();
  if (!merged) return;

  const slats = new THREE.Mesh(merged, woodMat);
  slats.castShadow = false;
  slats.receiveShadow = false;
  slats.frustumCulled = true;
  parent.add(slats);
}

function createBaseboards(parent: THREE.Group, trimMat: THREE.Material) {
  const h = BASEBOARD_HEIGHT;
  const d = BASEBOARD_DEPTH;
  const y = h / 2;

  // Short walls
  addWall(parent, trimMat, ROOM_WIDTH, h, d, 0, y, Z_MAX - WALL_THICKNESS / 2 - d / 2);
  addWall(parent, trimMat, ROOM_WIDTH, h, d, 0, y, Z_MIN + WALL_THICKNESS / 2 + d / 2);

  // +X long wall (full)
  addWall(
    parent,
    trimMat,
    d,
    h,
    ROOM_LENGTH,
    HALF_W - WALL_THICKNESS / 2 - d / 2,
    y,
    ROOM_CENTER_Z,
  );

  // -X long wall segments between openings
  const segments: Array<[number, number]> = [
    [DOOR_Z1, OPEN2_Z0],
    [OPEN2_Z1, Z_MAX],
  ];
  for (const [z0, z1] of segments) {
    const len = z1 - z0;
    if (len <= 0.01) continue;
    addWall(
      parent,
      trimMat,
      d,
      h,
      len,
      -HALF_W + WALL_THICKNESS / 2 + d / 2,
      y,
      z0 + len / 2,
    );
  }
}

type KeypadButton = {
  mesh: THREE.Mesh;
  mat: THREE.MeshStandardMaterial;
  digit: number;
};

type KeypadState = {
  buttons: KeypadButton[];
  lcdTexture: THREE.CanvasTexture;
  lcdCtx: CanvasRenderingContext2D;
  code: string;
  armedDigit: number | null;
  lastTypedDigit: number | null;
  lastTypedAt: number;
  flashUntil: number;
  flashMessage: string | null;
};

let keypad: KeypadState;

let keypadTime = 0;

function drawLcd() {
  const { lcdCtx, lcdTexture, code, flashMessage, flashUntil } = keypad;
  const w = lcdCtx.canvas.width;
  const h = lcdCtx.canvas.height;
  lcdCtx.fillStyle = "#0a1a12";
  lcdCtx.fillRect(0, 0, w, h);
  lcdCtx.strokeStyle = "#1c3d2a";
  lcdCtx.lineWidth = 4;
  lcdCtx.strokeRect(2, 2, w - 4, h - 4);

  const showingFlash = !!(flashMessage && keypadTime < flashUntil);
  const text = showingFlash ? flashMessage! : code.length > 0 ? code : "----";
  lcdCtx.fillStyle = showingFlash ? "#7dffb0" : "#5cff9a";
  lcdCtx.font = "bold 52px monospace";
  lcdCtx.textAlign = "center";
  lcdCtx.textBaseline = "middle";
  lcdCtx.fillText(text.slice(-8), w / 2, h / 2 + 2);
  lcdTexture.needsUpdate = true;
}

/** Laser keypad on the far short-wall baseboard (+Z), facing into the room. */
function createLaserKeypad(parent: THREE.Group) {
  const group = new THREE.Group();
  group.name = "laserKeypad";

  const faceZ = Z_MAX - WALL_THICKNESS / 2 - BASEBOARD_DEPTH - 0.008;
  const btnW = 2.2 * IN;
  const btnH = 2.8 * IN;
  const btnD = 0.35 * IN;
  const gap = 1.1 * IN;
  const rowWidth = 4 * btnW + 3 * gap;
  const y = BASEBOARD_HEIGHT * 0.52;

  const buttons: KeypadButton[] = [];
  for (let i = 0; i < 4; i++) {
    const digit = i + 1;
    const mat = new THREE.MeshStandardMaterial({
      color: 0x2a3038,
      roughness: 0.55,
      metalness: 0.25,
      emissive: new THREE.Color(0x1480ff),
      emissiveIntensity: 0,
    });
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(btnW, btnH, btnD), mat);
    const x = -rowWidth / 2 + btnW / 2 + i * (btnW + gap);
    mesh.position.set(x, y, faceZ);
    mesh.castShadow = false;
    mesh.receiveShadow = false;
    mesh.userData.keypadDigit = digit;
    mesh.name = `keypadBtn${digit}`;
    group.add(mesh);

    // Number label on the room-facing face (child of button so laser hits resolve to the digit)
    const labelCanvas = document.createElement("canvas");
    labelCanvas.width = 64;
    labelCanvas.height = 64;
    const lctx = labelCanvas.getContext("2d")!;
    lctx.fillStyle = "#11151a";
    lctx.fillRect(0, 0, 64, 64);
    lctx.fillStyle = "#dce3ec";
    lctx.font = "bold 42px sans-serif";
    lctx.textAlign = "center";
    lctx.textBaseline = "middle";
    lctx.fillText(String(digit), 32, 34);
    const labelTex = new THREE.CanvasTexture(labelCanvas);
    labelTex.colorSpace = THREE.SRGBColorSpace;
    const label = new THREE.Mesh(
      new THREE.PlaneGeometry(btnW * 0.7, btnH * 0.7),
      new THREE.MeshBasicMaterial({ map: labelTex, transparent: true }),
    );
    // Box local -Z faces into the room; sit just in front of that face
    label.position.set(0, 0, -btnD / 2 - 0.001);
    label.rotation.y = Math.PI; // plane default +Z → aim into the room
    label.userData.keypadDigit = digit;
    label.name = `keypadLabel${digit}`;
    mesh.add(label);

    buttons.push({ mesh, mat, digit });
  }

  // LCD above the button row
  const lcdW = rowWidth + 1.5 * IN;
  const lcdH = 2.4 * IN;
  const lcdCanvas = document.createElement("canvas");
  lcdCanvas.width = 256;
  lcdCanvas.height = 96;
  const lcdCtx = lcdCanvas.getContext("2d")!;
  const lcdTexture = new THREE.CanvasTexture(lcdCanvas);
  lcdTexture.colorSpace = THREE.SRGBColorSpace;
  const lcdMat = new THREE.MeshBasicMaterial({ map: lcdTexture });
  const lcd = new THREE.Mesh(new THREE.PlaneGeometry(lcdW, lcdH), lcdMat);
  const lcdY = BASEBOARD_HEIGHT + lcdH / 2 + 0.4 * IN;
  lcd.position.set(0, lcdY, faceZ - 0.012);
  lcd.lookAt(0, lcdY, faceZ - 1);
  lcd.name = "keypadLcd";
  group.add(lcd);

  // Bezel around LCD
  const bezel = new THREE.Mesh(
    new THREE.BoxGeometry(lcdW + 0.4 * IN, lcdH + 0.4 * IN, 0.2 * IN),
    new THREE.MeshStandardMaterial({
      color: 0x1a1e24,
      roughness: 0.6,
      metalness: 0.4,
    }),
  );
  bezel.position.set(0, lcdY, faceZ + 0.01);
  group.add(bezel);

  parent.add(group);

  keypad = {
    buttons,
    lcdTexture,
    lcdCtx,
    code: "",
    armedDigit: null,
    lastTypedDigit: null,
    lastTypedAt: -10,
    flashUntil: 0,
    flashMessage: null,
  };
  drawLcd();
}

function createRoom(): THREE.Group {
  const room = new THREE.Group();

  const floorMat = createWarmLvpFloorMaterial(ROOM_WIDTH, ROOM_LENGTH);
  const wallMat = createPaintedWallMaterial(0xf5e6c8);
  const blackWallMat = createBlackMatteMaterial();
  blackWallMat.side = THREE.DoubleSide;
  const trimMat = createWhiteTrimMaterial();
  const exteriorMat = new THREE.MeshStandardMaterial({
    color: 0x1a1a1a,
    roughness: 0.95,
    metalness: 0.0,
  });

  const floorGeo = new THREE.PlaneGeometry(ROOM_WIDTH, ROOM_LENGTH, 1, 1);
  floorGeo.setAttribute(
    "uv2",
    new THREE.BufferAttribute(
      (floorGeo.attributes.uv as THREE.BufferAttribute).array,
      2,
    ),
  );

  const floor = new THREE.Mesh(floorGeo, floorMat);
  floor.rotation.x = -Math.PI / 2;
  floor.position.z = ROOM_CENTER_Z;
  floor.receiveShadow = true;
  room.add(floor);

  // Short walls — door-end fixed; opposite wall pushed out 7'
  addRoomWall(room, wallMat, blackWallMat, ROOM_WIDTH, WALL_THICKNESS, 0, Z_MAX);
  addRoomWall(room, wallMat, blackWallMat, ROOM_WIDTH, WALL_THICKNESS, 0, Z_MIN);

  // +X long wall
  addRoomWall(
    room,
    wallMat,
    blackWallMat,
    WALL_THICKNESS,
    ROOM_LENGTH,
    HALF_W,
    ROOM_CENTER_Z,
  );

  // Projector wall (between openings) + acoustic slat paneling
  addRoomWall(
    room,
    wallMat,
    blackWallMat,
    WALL_THICKNESS,
    OPEN2_GAP,
    -HALF_W,
    DOOR_Z1 + OPEN2_GAP / 2,
  );
  createBatteryStation(room);
  createProjectorWallPaneling(room);
  const longRemain = Z_MAX - OPEN2_Z1;
  if (longRemain > 0.01) {
    addRoomWall(
      room,
      wallMat,
      blackWallMat,
      WALL_THICKNESS,
      longRemain,
      -HALF_W,
      OPEN2_Z1 + longRemain / 2,
    );
  }

  // Headers above both openings
  addRoomWall(
    room,
    wallMat,
    blackWallMat,
    WALL_THICKNESS,
    DOOR_WIDTH,
    -HALF_W,
    DOOR_Z0 + DOOR_WIDTH / 2,
    CEILING_TOP,
    DOOR_HEIGHT,
  );
  addRoomWall(
    room,
    wallMat,
    blackWallMat,
    WALL_THICKNESS,
    OPEN2_WIDTH,
    -HALF_W,
    OPEN2_Z0 + OPEN2_WIDTH / 2,
    CEILING_TOP,
    OPEN2_HEIGHT,
  );

  createWallOpening({
    parent: room,
    wallMat,
    blackMat: blackWallMat,
    trimMat,
    exteriorMat,
    z0: DOOR_Z0,
    z1: DOOR_Z1,
    depth: DOOR_DEPTH,
    height: DOOR_HEIGHT,
    cornerSide: true,
    withStairs: true,
  });

  createWallOpening({
    parent: room,
    wallMat,
    blackMat: blackWallMat,
    trimMat,
    exteriorMat,
    z0: OPEN2_Z0,
    z1: OPEN2_Z1,
    depth: OPEN2_DEPTH,
    height: OPEN2_HEIGHT,
  });

  createBaseboards(room, trimMat);
  createLaserKeypad(room);
  createRafterCeiling(room);
  createCeilingDiscLights(room);

  return room;
}

scene.add(createRoom());

function createCar(): THREE.Group {
  const car = new THREE.Group();

  const bodyMat = new THREE.MeshPhysicalMaterial({
    color: 0x2f6fed,
    roughness: 0.32,
    metalness: 0.35,
    clearcoat: 0.65,
    clearcoatRoughness: 0.2,
    envMapIntensity: 1.1,
  });
  const trimMat = new THREE.MeshPhysicalMaterial({
    color: 0xf2f5fa,
    roughness: 0.4,
    metalness: 0.25,
    clearcoat: 0.35,
    clearcoatRoughness: 0.3,
    envMapIntensity: 0.9,
  });
  const wheelMat = new THREE.MeshPhysicalMaterial({
    color: 0x1a1e26,
    roughness: 0.85,
    metalness: 0.15,
    envMapIntensity: 0.4,
  });

  const wheelRadius = ROBOT_HEIGHT * 0.28;
  const wheelThickness = ROBOT_WIDTH * 0.12;
  const bodyHeight = ROBOT_HEIGHT - wheelRadius;
  const bodyLength = ROBOT_LENGTH * 0.92;
  const bodyWidth = ROBOT_WIDTH * 0.78;

  const body = new THREE.Mesh(
    new THREE.BoxGeometry(bodyWidth, bodyHeight, bodyLength),
    bodyMat,
  );
  body.position.y = wheelRadius + bodyHeight / 2;
  body.castShadow = true;
  body.receiveShadow = true;
  car.add(body);

  const deck = new THREE.Mesh(
    new THREE.BoxGeometry(bodyWidth * 0.92, ROBOT_HEIGHT * 0.08, bodyLength * 0.55),
    trimMat,
  );
  deck.position.set(0, ROBOT_HEIGHT - ROBOT_HEIGHT * 0.04, -ROBOT_LENGTH * 0.05);
  deck.castShadow = true;
  car.add(deck);

  const bumper = new THREE.Mesh(
    new THREE.BoxGeometry(bodyWidth * 1.02, bodyHeight * 0.35, ROBOT_LENGTH * 0.08),
    trimMat,
  );
  bumper.position.set(0, wheelRadius + bodyHeight * 0.35, ROBOT_LENGTH * 0.46);
  bumper.castShadow = true;
  car.add(bumper);

  const rearBumper = bumper.clone();
  rearBumper.position.z = -ROBOT_LENGTH * 0.46;
  car.add(rearBumper);

  const wheelGeo = new THREE.CylinderGeometry(
    wheelRadius,
    wheelRadius,
    wheelThickness,
    16,
  );
  const axleX = ROBOT_WIDTH / 2 - wheelThickness / 2;
  const axleZ = ROBOT_LENGTH * 0.28;
  const wheelOffsets: Array<[number, number, number]> = [
    [-axleX, wheelRadius, axleZ],
    [axleX, wheelRadius, axleZ],
    [-axleX, wheelRadius, -axleZ],
    [axleX, wheelRadius, -axleZ],
  ];

  for (const [x, y, z] of wheelOffsets) {
    const wheel = new THREE.Mesh(wheelGeo, wheelMat);
    wheel.rotation.z = Math.PI / 2;
    wheel.position.set(x, y, z);
    wheel.castShadow = true;
    car.add(wheel);
  }

  // Roof-mounted laser pointer (hardware on layer 1 — hidden from FPV)
  const barrelMat = new THREE.MeshStandardMaterial({
    color: 0x1a1c20,
    roughness: 0.4,
    metalness: 0.7,
    envMapIntensity: 0.55,
  });
  const diodeMat = new THREE.MeshStandardMaterial({
    color: 0xff2a3a,
    roughness: 0.35,
    metalness: 0.2,
    emissive: new THREE.Color(0xff1020),
    emissiveIntensity: 0,
  });
  const beamMat = new THREE.MeshBasicMaterial({
    color: 0xff3348,
    transparent: true,
    opacity: 0.78,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const spotMat = new THREE.MeshBasicMaterial({
    color: 0xff6677,
    transparent: true,
    opacity: 0.95,
    depthWrite: false,
    depthTest: true,
    blending: THREE.AdditiveBlending,
  });

  const LASER_PAST_FRONT = 1 * IN;
  const laserY = ROBOT_HEIGHT + 0.018;
  const laserTipZ = ROBOT_LENGTH / 2 + LASER_PAST_FRONT;
  const barrelLength = ROBOT_LENGTH * 0.55 + LASER_PAST_FRONT;
  const LASER_MAX_RANGE = 14;

  const laserMount = new THREE.Mesh(
    new THREE.BoxGeometry(ROBOT_WIDTH * 0.2, 0.01, ROBOT_LENGTH * 0.18),
    barrelMat,
  );
  laserMount.position.set(0, ROBOT_HEIGHT + 0.004, 0);
  laserMount.castShadow = false;
  laserMount.layers.set(1);
  car.add(laserMount);

  const laserBarrel = new THREE.Mesh(
    new THREE.CylinderGeometry(0.0032, 0.0038, barrelLength, 12),
    barrelMat,
  );
  laserBarrel.rotation.x = Math.PI / 2;
  laserBarrel.position.set(0, laserY, laserTipZ - barrelLength / 2);
  laserBarrel.castShadow = false;
  laserBarrel.layers.set(1);
  car.add(laserBarrel);

  const laserDiode = new THREE.Mesh(new THREE.SphereGeometry(0.0042, 10, 8), diodeMat);
  laserDiode.position.set(0, laserY, laserTipZ);
  laserDiode.castShadow = false;
  laserDiode.layers.set(1);
  car.add(laserDiode);

  // Beam + spot stay on layer 0 so FPV can still see the aim laser
  const laserBeam = new THREE.Mesh(
    new THREE.CylinderGeometry(0.0011, 0.0011, 1, 8),
    beamMat,
  );
  laserBeam.rotation.x = Math.PI / 2;
  laserBeam.visible = false;
  laserBeam.castShadow = false;
  laserBeam.renderOrder = 2;
  car.add(laserBeam);

  // Sphere (not a surface disc) so the hit reads as a full round dot from FPV
  const laserSpot = new THREE.Mesh(new THREE.SphereGeometry(0.01, 14, 12), spotMat);
  laserSpot.visible = false;
  laserSpot.castShadow = false;
  laserSpot.renderOrder = 3;
  car.add(laserSpot);

  car.userData.laser = {
    diode: laserDiode,
    diodeMat,
    beam: laserBeam,
    spot: laserSpot,
    tipLocal: new THREE.Vector3(0, laserY, laserTipZ),
    maxRange: LASER_MAX_RANGE,
    on: false,
  };

  return car;
}

const car = createCar();
car.position.set(0, 0, Z_MIN + 1.2);
scene.add(car);

type PtzUnit = {
  name: string;
  mount: THREE.Vector3;
  rig: THREE.Group;
  freeLookTarget: THREE.Vector3;
  freeFov: number;
  /** Yaw around world Y (0 = look toward +Z) */
  freeYaw: number;
  /** Pitch elevation: 0 = horizontal, + = look up, - = look down */
  freePitch: number;
};

function createCeilingPanTiltCamera(mount: THREE.Vector3): THREE.Group {
  const rig = new THREE.Group();
  rig.position.copy(mount);

  const metal = new THREE.MeshStandardMaterial({
    color: 0x2a2d33,
    roughness: 0.45,
    metalness: 0.75,
    envMapIntensity: 0.5,
  });
  const dark = new THREE.MeshStandardMaterial({
    color: 0x111317,
    roughness: 0.55,
    metalness: 0.4,
  });
  const lensGlass = new THREE.MeshStandardMaterial({
    color: 0x1a222e,
    roughness: 0.15,
    metalness: 0.9,
    envMapIntensity: 0.8,
  });

  const plate = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.012, 20), metal);
  plate.position.y = 0.06;
  rig.add(plate);

  const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.014, 0.1, 12), metal);
  stem.position.y = 0.01;
  rig.add(stem);

  const panYaw = new THREE.Group();
  panYaw.position.y = -0.04;
  rig.add(panYaw);

  const panHousing = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.038, 0.028, 20), metal);
  panYaw.add(panHousing);

  const tiltPitch = new THREE.Group();
  tiltPitch.position.y = -0.02;
  panYaw.add(tiltPitch);

  const body = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.04, 0.07), dark);
  body.position.z = 0.01;
  tiltPitch.add(body);

  const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.018, 0.045, 16), metal);
  barrel.rotation.x = Math.PI / 2;
  barrel.position.z = 0.055;
  tiltPitch.add(barrel);

  const lens = new THREE.Mesh(new THREE.CircleGeometry(0.014, 16), lensGlass);
  lens.position.z = 0.078;
  tiltPitch.add(lens);

  for (const mesh of [plate, stem, panHousing, body, barrel, lens]) {
    mesh.castShadow = false;
    mesh.receiveShadow = false;
  }

  rig.userData.panYaw = panYaw;
  rig.userData.tiltPitch = tiltPitch;
  return rig;
}

function makePtz(name: string, mount: THREE.Vector3): PtzUnit {
  const rig = createCeilingPanTiltCamera(mount);
  scene.add(rig);
  const target = new THREE.Vector3(0, ROBOT_HEIGHT * 0.55, ROOM_CENTER_Z);
  const dir = target.clone().sub(mount).normalize();
  return {
    name,
    mount,
    rig,
    freeLookTarget: target,
    freeFov: CEILING_CAM_FOV_WIDE,
    freeYaw: Math.atan2(dir.x, dir.z),
    freePitch: Math.atan2(dir.y, Math.hypot(dir.x, dir.z)),
  };
}

const ptzCams: PtzUnit[] = [
  makePtz("PTZ A", CEILING_CAM_A),
  makePtz("PTZ B", CEILING_CAM_B),
];

type PtzPadAction = "up" | "down" | "left" | "right" | "zoomin" | "zoomout";
const ptzPadHeld: Record<PtzPadAction, Set<number>> = {
  up: new Set(),
  down: new Set(),
  left: new Set(),
  right: new Set(),
  zoomin: new Set(),
  zoomout: new Set(),
};

/** Yaw / pitch rates (rad/s) — pad left-right / up-down */
const PTZ_YAW_SPEED = THREE.MathUtils.degToRad(70);
const PTZ_PITCH_SPEED = THREE.MathUtils.degToRad(55);
/** Allow looking up past horizontal toward the rafters */
const PTZ_PITCH_MIN = THREE.MathUtils.degToRad(-88);
const PTZ_PITCH_MAX = THREE.MathUtils.degToRad(60);
const PTZ_AIM_DISTANCE = 24;
/** Zoom factor units per second (optical ×) */
const PTZ_ZOOM_SPEED = 10;

function fovToZoom(fov: number): number {
  return CEILING_CAM_FOV_WIDE / Math.max(fov, CEILING_CAM_FOV_MIN);
}

function zoomToFov(zoom: number): number {
  const z = THREE.MathUtils.clamp(zoom, 1, CEILING_CAM_ZOOM_MAX);
  return CEILING_CAM_FOV_WIDE / z;
}

const input = {
  forward: false,
  backward: false,
  left: false,
  right: false,
};

const driveSpeed = 0.45;
const turnSpeed = 0.65;
/** Delayed control application for every input (seconds) */
const INPUT_LAG = 0.25;
/** Short ease onto / off of full speed (seconds to ramp 0→1) */
const MOVE_RAMP_TIME = 0.18;
const moveRampRate = 1 / MOVE_RAMP_TIME;
const carHalfLength = ROBOT_LENGTH / 2;
const carHalfWidth = ROBOT_WIDTH / 2;
// Driver POV ahead of the bumper so body trim isn't in frame
const cameraLocalOffset = new THREE.Vector3(0, ROBOT_HEIGHT * 0.92, ROBOT_LENGTH * 0.52);
const cameraLookLocal = new THREE.Vector3(0, ROBOT_HEIGHT * 0.85, 2);
const cameraWorldPos = new THREE.Vector3();
const cameraLookTarget = new THREE.Vector3();
const ceilingLookTarget = new THREE.Vector3();
const ceilingLookDir = new THREE.Vector3();

type DriveAction = keyof typeof input;

const pointerHeld: Record<DriveAction, Set<number>> = {
  forward: new Set(),
  backward: new Set(),
  left: new Set(),
  right: new Set(),
};

const keyHeld: Record<DriveAction, boolean> = {
  forward: false,
  backward: false,
  left: false,
  right: false,
};

const actionButtons = new Map<DriveAction, HTMLButtonElement>();

function syncAction(action: DriveAction) {
  const pressed = pointerHeld[action].size > 0 || keyHeld[action];
  input[action] = pressed;
  actionButtons.get(action)?.classList.toggle("is-active", pressed);
}

function setKeyAction(action: DriveAction, pressed: boolean) {
  keyHeld[action] = pressed;
  syncAction(action);
}

function ensurePtzFreeFromDpad() {
  if (cameraMode === "ceiling" && ceilingFollow) {
    enterFreeAim();
    refreshCeilingHud();
  }
}

controls.querySelectorAll<HTMLButtonElement>("button[data-action]").forEach((button) => {
  const action = button.dataset.action as DriveAction;
  actionButtons.set(action, button);

  button.addEventListener("pointerdown", (event) => {
    // Allow multiple fingers across buttons; ignore secondary mouse buttons.
    if (event.pointerType === "mouse" && event.button !== 0) return;
    event.preventDefault();
    event.stopPropagation();
    ensurePtzFreeFromDpad();
    pointerHeld[action].add(event.pointerId);
    syncAction(action);
  });

  const releasePointer = (pointerId: number) => {
    if (!pointerHeld[action].delete(pointerId)) return;
    syncAction(action);
  };

  button.addEventListener("pointerup", (event) => {
    event.preventDefault();
    releasePointer(event.pointerId);
  });

  button.addEventListener("pointercancel", (event) => {
    event.preventDefault();
    releasePointer(event.pointerId);
  });

  // If the finger slides off this button, drop only that pointer — do not
  // use pointerleave alone for press/release (breaks simultaneous holds).
  button.addEventListener("pointerout", (event) => {
    if (event.pointerType === "mouse") {
      releasePointer(event.pointerId);
    }
  });
});

// Catch releases that happen outside the original button hit target.
window.addEventListener("pointerup", (event) => {
  (Object.keys(pointerHeld) as DriveAction[]).forEach((action) => {
    if (pointerHeld[action].delete(event.pointerId)) syncAction(action);
  });
});

window.addEventListener("pointercancel", (event) => {
  (Object.keys(pointerHeld) as DriveAction[]).forEach((action) => {
    if (pointerHeld[action].delete(event.pointerId)) syncAction(action);
  });
});

controls.addEventListener("contextmenu", (event) => event.preventDefault());

window.addEventListener("keydown", (event) => {
  if (event.repeat) return;
  switch (event.key.toLowerCase()) {
    case "w":
    case "arrowup":
      ensurePtzFreeFromDpad();
      setKeyAction("forward", true);
      break;
    case "s":
    case "arrowdown":
      ensurePtzFreeFromDpad();
      setKeyAction("backward", true);
      break;
    case "a":
    case "arrowleft":
      ensurePtzFreeFromDpad();
      setKeyAction("left", true);
      break;
    case "d":
    case "arrowright":
      ensurePtzFreeFromDpad();
      setKeyAction("right", true);
      break;
  }
});

window.addEventListener("keyup", (event) => {
  switch (event.key.toLowerCase()) {
    case "w":
    case "arrowup":
      setKeyAction("forward", false);
      break;
    case "s":
    case "arrowdown":
      setKeyAction("backward", false);
      break;
    case "a":
    case "arrowleft":
      setKeyAction("left", false);
      break;
    case "d":
    case "arrowright":
      setKeyAction("right", false);
      break;
  }
});

window.addEventListener("resize", () => {
  layoutViewport();
});

/** Landscape immersive mode: real fullscreen where supported; Home Screen on iPhone. */
const FS_DISMISS_KEY = "rp_fs_dismissed";

function isStandaloneDisplay(): boolean {
  return (
    window.matchMedia("(display-mode: standalone)").matches ||
    window.matchMedia("(display-mode: fullscreen)").matches ||
    ("standalone" in navigator &&
      Boolean((navigator as Navigator & { standalone?: boolean }).standalone))
  );
}

function isLandscape(): boolean {
  return window.matchMedia("(orientation: landscape)").matches;
}

function isCoarsePointer(): boolean {
  return window.matchMedia("(pointer: coarse)").matches || "ontouchstart" in window;
}

function isIPhoneLike(): boolean {
  // iPhone/iPod — Element Fullscreen API is not available (video-only)
  return /iPhone|iPod/i.test(navigator.userAgent);
}

function isFullscreenActive(): boolean {
  const doc = document as Document & {
    webkitFullscreenElement?: Element | null;
  };
  return Boolean(document.fullscreenElement || doc.webkitFullscreenElement);
}

function canUseElementFullscreen(): boolean {
  if (isIPhoneLike()) return false;
  const doc = document as Document & { webkitFullscreenEnabled?: boolean };
  if (doc.fullscreenEnabled === false && !doc.webkitFullscreenEnabled) {
    return false;
  }
  const el = document.documentElement as HTMLElement & {
    requestFullscreen?: () => Promise<void>;
    webkitRequestFullscreen?: () => void;
    webkitRequestFullScreen?: () => void;
  };
  return (
    typeof el.requestFullscreen === "function" ||
    typeof el.webkitRequestFullscreen === "function" ||
    typeof el.webkitRequestFullScreen === "function"
  );
}

type FullscreenCapable = HTMLElement & {
  requestFullscreen?: (options?: FullscreenOptions) => Promise<void>;
  webkitRequestFullscreen?: () => void;
  webkitRequestFullScreen?: () => void;
};

async function tryFullscreenOn(el: FullscreenCapable): Promise<boolean> {
  try {
    if (typeof el.requestFullscreen === "function") {
      try {
        await el.requestFullscreen({ navigationUI: "hide" });
      } catch {
        // Older WebKit rejects the options bag — retry bare
        await el.requestFullscreen();
      }
      return isFullscreenActive();
    }
    if (typeof el.webkitRequestFullscreen === "function") {
      el.webkitRequestFullscreen();
      return true;
    }
    if (typeof el.webkitRequestFullScreen === "function") {
      el.webkitRequestFullScreen();
      return true;
    }
  } catch {
    // blocked / unsupported
  }
  return false;
}

async function requestAppFullscreen(): Promise<boolean> {
  if (isFullscreenActive() || isStandaloneDisplay()) return true;
  if (!canUseElementFullscreen()) return false;
  // Try several roots — iPad Safari is picky about the target node
  for (const el of [app, document.body, document.documentElement]) {
    if (await tryFullscreenOn(el as FullscreenCapable)) return true;
  }
  return isFullscreenActive();
}

async function exitAppFullscreen(): Promise<void> {
  const doc = document as Document & {
    webkitFullscreenElement?: Element | null;
    webkitExitFullscreen?: () => void;
    webkitCancelFullScreen?: () => void;
  };
  try {
    if (document.fullscreenElement && document.exitFullscreen) {
      await document.exitFullscreen();
    } else if (doc.webkitFullscreenElement && doc.webkitExitFullscreen) {
      doc.webkitExitFullscreen();
    } else if (doc.webkitCancelFullScreen) {
      doc.webkitCancelFullScreen();
    }
  } catch {
    // ignore
  }
}

function wasFsDismissed(): boolean {
  try {
    return sessionStorage.getItem(FS_DISMISS_KEY) === "1";
  } catch {
    return false;
  }
}

function dismissFsPrompt() {
  try {
    sessionStorage.setItem(FS_DISMISS_KEY, "1");
  } catch {
    // ignore
  }
  syncFullscreenPrompt();
}

const fsPrompt = document.createElement("div");
fsPrompt.className = "fs-prompt";
fsPrompt.hidden = true;
fsPrompt.innerHTML = `
  <div class="fs-prompt-card">
    <p class="fs-prompt-title">Play fullscreen</p>
    <p class="fs-prompt-body"></p>
    <div class="fs-prompt-actions">
      <button type="button" class="fs-prompt-primary"></button>
      <button type="button" class="fs-prompt-secondary">Not now</button>
    </div>
  </div>
`;
app.appendChild(fsPrompt);

const fsBody = fsPrompt.querySelector<HTMLParagraphElement>(".fs-prompt-body")!;
const fsPrimary = fsPrompt.querySelector<HTMLButtonElement>(".fs-prompt-primary")!;
const fsSecondary = fsPrompt.querySelector<HTMLButtonElement>(".fs-prompt-secondary")!;

function configureFsPrompt() {
  if (canUseElementFullscreen()) {
    fsBody.textContent = "Hide the browser bars for a larger view.";
    fsPrimary.textContent = "Go fullscreen";
    fsPrimary.onclick = () => {
      void requestAppFullscreen().then((ok) => {
        if (!ok) {
          // Fall through to Home Screen instructions if the API no-ops
          showHomeScreenHelp();
          return;
        }
        syncFullscreenPrompt();
      });
    };
  } else {
    showHomeScreenHelp();
  }
}

function showHomeScreenHelp() {
  fsBody.innerHTML =
    "iPhone Safari can’t hide the tab bar from a website. " +
    "Tap <strong>Share</strong> → <strong>Add to Home Screen</strong>, " +
    "then open <strong>Robot Puzzle</strong> from your Home Screen for true fullscreen.";
  fsPrimary.textContent = "Got it";
  fsPrimary.onclick = () => dismissFsPrompt();
}

fsSecondary.addEventListener("click", () => dismissFsPrompt());

function syncFullscreenPrompt() {
  const needsPrompt =
    isCoarsePointer() &&
    isLandscape() &&
    !isFullscreenActive() &&
    !isStandaloneDisplay() &&
    !wasFsDismissed();
  if (needsPrompt) configureFsPrompt();
  fsPrompt.hidden = !needsPrompt;
  document.body.classList.toggle("is-fullscreen", isFullscreenActive());
  document.body.classList.toggle("is-standalone", isStandaloneDisplay());
  layoutViewport();
}

window.addEventListener("orientationchange", () => {
  window.setTimeout(() => {
    if (!isLandscape() && isFullscreenActive()) {
      void exitAppFullscreen().finally(() => syncFullscreenPrompt());
    } else {
      syncFullscreenPrompt();
    }
  }, 250);
});

window
  .matchMedia("(orientation: landscape)")
  .addEventListener("change", () => syncFullscreenPrompt());

for (const evt of [
  "fullscreenchange",
  "webkitfullscreenchange",
] as const) {
  document.addEventListener(evt, () => syncFullscreenPrompt());
}

syncFullscreenPrompt();

const clock = new THREE.Clock();

type InputSnapshot = {
  t: number;
  forward: boolean;
  backward: boolean;
  left: boolean;
  right: boolean;
};

const inputHistory: InputSnapshot[] = [];
let driveAxis = 0;
let turnAxis = 0;

type PtzSnapshot = {
  t: number;
  up: boolean;
  down: boolean;
  left: boolean;
  right: boolean;
  zoomin: boolean;
  zoomout: boolean;
};
const ptzHistory: PtzSnapshot[] = [];

type ScheduledControl = { at: number; run: () => void };
const controlQueue: ScheduledControl[] = [];

function scheduleControl(run: () => void) {
  controlQueue.push({ at: clock.elapsedTime + INPUT_LAG, run });
}

function flushControlQueue() {
  const now = clock.elapsedTime;
  while (controlQueue.length > 0 && controlQueue[0].at <= now) {
    controlQueue.shift()!.run();
  }
}

function pruneHistory<T extends { t: number }>(history: T[], elapsed: number) {
  const pruneBefore = elapsed - INPUT_LAG - 0.25;
  while (history.length > 1 && history[0].t < pruneBefore) {
    history.shift();
  }
}

function sampleAtLag<T extends { t: number }>(
  history: T[],
  elapsed: number,
  empty: Omit<T, "t">,
): Omit<T, "t"> {
  const target = elapsed - INPUT_LAG;
  if (history.length === 0 || history[0].t > target) return empty;
  let sample = history[0];
  for (let i = 1; i < history.length; i++) {
    if (history[i].t <= target) sample = history[i];
    else break;
  }
  const { t: _t, ...rest } = sample;
  return rest;
}

function recordInputSample(elapsed: number) {
  inputHistory.push({
    t: elapsed,
    forward: input.forward,
    backward: input.backward,
    left: input.left,
    right: input.right,
  });
  pruneHistory(inputHistory, elapsed);
}

function getLaggedInput(elapsed: number): Omit<InputSnapshot, "t"> {
  return sampleAtLag(inputHistory, elapsed, {
    forward: false,
    backward: false,
    left: false,
    right: false,
  });
}

function recordPtzSample(elapsed: number) {
  // In PTZ mode the main D-pad steers the camera (not the car)
  const dpad = cameraMode === "ceiling";
  ptzHistory.push({
    t: elapsed,
    up: ptzPadHeld.up.size > 0 || (dpad && input.forward),
    down: ptzPadHeld.down.size > 0 || (dpad && input.backward),
    left: ptzPadHeld.left.size > 0 || (dpad && input.left),
    right: ptzPadHeld.right.size > 0 || (dpad && input.right),
    zoomin: ptzPadHeld.zoomin.size > 0,
    zoomout: ptzPadHeld.zoomout.size > 0,
  });
  pruneHistory(ptzHistory, elapsed);
}

function getLaggedPtz(elapsed: number): Omit<PtzSnapshot, "t"> {
  return sampleAtLag(ptzHistory, elapsed, {
    up: false,
    down: false,
    left: false,
    right: false,
    zoomin: false,
    zoomout: false,
  });
}

function approachAxis(current: number, target: number, delta: number): number {
  if (current < target) return Math.min(target, current + moveRampRate * delta);
  if (current > target) return Math.max(target, current - moveRampRate * delta);
  return target;
}

function updateCar(delta: number) {
  const elapsed = clock.elapsedTime;
  recordInputSample(elapsed);
  const lagged = getLaggedInput(elapsed);

  // D-pad is camera pan while a PTZ view is active; freeze while swapping packs
  const driveEnabled =
    cameraMode === "driver" && !batteryDead && !batteryChanging;
  let moveTarget = 0;
  let turnTarget = 0;
  if (driveEnabled) {
    if (lagged.forward) moveTarget += 1;
    if (lagged.backward) moveTarget -= 1;
    if (lagged.left) turnTarget += 1;
    if (lagged.right) turnTarget -= 1;
  }

  driveAxis = approachAxis(driveAxis, moveTarget, delta);
  turnAxis = approachAxis(turnAxis, turnTarget, delta);

  if (Math.abs(turnAxis) > 1e-4) {
    car.rotation.y += turnAxis * turnSpeed * delta;
  }

  if (Math.abs(driveAxis) > 1e-4) {
    const direction = new THREE.Vector3(0, 0, 1).applyQuaternion(car.quaternion);
    car.position.addScaledVector(direction, driveAxis * driveSpeed * delta);
  }

  const maxX = HALF_W - carHalfWidth - WALL_THICKNESS * 0.5;
  const minZ = Z_MIN + carHalfLength + WALL_THICKNESS * 0.5;
  const maxZ = Z_MAX - carHalfLength - WALL_THICKNESS * 0.5;
  const doorMargin = Math.max(carHalfWidth, carHalfLength);

  const inDoorLane =
    car.position.z >= DOOR_Z0 + doorMargin && car.position.z <= DOOR_Z1 - doorMargin;
  const inOpen2Lane =
    car.position.z >= OPEN2_Z0 + doorMargin && car.position.z <= OPEN2_Z1 - doorMargin;

  let minX = -maxX;
  if (inDoorLane) minX = DOOR_X0 + doorMargin;
  else if (inOpen2Lane) minX = OPEN2_X0 + doorMargin;

  car.position.x = THREE.MathUtils.clamp(car.position.x, minX, maxX);
  car.position.z = THREE.MathUtils.clamp(car.position.z, minZ, maxZ);

  if (car.position.x < -HALF_W) {
    if (inDoorLane || (car.position.z >= DOOR_Z0 && car.position.z <= DOOR_Z1)) {
      car.position.z = THREE.MathUtils.clamp(
        car.position.z,
        DOOR_Z0 + doorMargin,
        DOOR_Z1 - doorMargin,
      );
      // Keep the robot out of the exterior stair volume along the long wall
      const stairInnerX = -HALF_W - STAIR_WIDTH;
      if (car.position.z >= STAIR_START_Z) {
        car.position.x = THREE.MathUtils.clamp(
          car.position.x,
          DOOR_X0 + doorMargin,
          Math.min(maxX, stairInnerX - doorMargin),
        );
      } else {
        car.position.x = THREE.MathUtils.clamp(car.position.x, DOOR_X0 + doorMargin, maxX);
      }
    } else {
      car.position.z = THREE.MathUtils.clamp(
        car.position.z,
        OPEN2_Z0 + doorMargin,
        OPEN2_Z1 - doorMargin,
      );
      car.position.x = THREE.MathUtils.clamp(car.position.x, OPEN2_X0 + doorMargin, maxX);
    }
  }
}

function syncCeilingRigAim(ptz: PtzUnit, target: THREE.Vector3) {
  const panYaw = ptz.rig.userData.panYaw as THREE.Group;
  const tiltPitch = ptz.rig.userData.tiltPitch as THREE.Group;
  ceilingLookDir.subVectors(target, ptz.mount).normalize();
  panYaw.rotation.y = Math.atan2(ceilingLookDir.x, ceilingLookDir.z);
  tiltPitch.rotation.x = Math.atan2(
    -ceilingLookDir.y,
    Math.hypot(ceilingLookDir.x, ceilingLookDir.z),
  );
}

/** FOV that keeps ROBOT_LENGTH at CEILING_CAM_SCREEN_FRAC of the vertical frame. */
function ceilingFovForDistance(distance: number): number {
  const size = ROBOT_LENGTH;
  const safeDist = Math.max(distance, 0.35);
  const fovRad = 2 * Math.atan(size / (2 * safeDist * CEILING_CAM_SCREEN_FRAC));
  return THREE.MathUtils.clamp(
    THREE.MathUtils.radToDeg(fovRad),
    CEILING_CAM_FOV_MIN,
    CEILING_CAM_FOV_MAX,
  );
}

function activePtz(): PtzUnit {
  return ptzCams[activePtzIndex];
}

function syncFreeLookTargetFromAngles(ptz: PtzUnit) {
  const cp = Math.cos(ptz.freePitch);
  const sp = Math.sin(ptz.freePitch);
  const sy = Math.sin(ptz.freeYaw);
  const cy = Math.cos(ptz.freeYaw);
  // Pitch 0 = horizontal, +pitch looks up toward rafters/ceiling
  ceilingLookDir.set(sy * cp, sp, cy * cp);
  ptz.freeLookTarget.copy(ptz.mount).addScaledVector(ceilingLookDir, PTZ_AIM_DISTANCE);
}

function initFreeAimFromPoint(ptz: PtzUnit, target: THREE.Vector3) {
  ceilingLookDir.subVectors(target, ptz.mount).normalize();
  ptz.freeYaw = Math.atan2(ceilingLookDir.x, ceilingLookDir.z);
  ptz.freePitch = Math.atan2(
    ceilingLookDir.y,
    Math.hypot(ceilingLookDir.x, ceilingLookDir.z),
  );
  ptz.freePitch = THREE.MathUtils.clamp(ptz.freePitch, PTZ_PITCH_MIN, PTZ_PITCH_MAX);
  syncFreeLookTargetFromAngles(ptz);
}

function updateFreePtz(delta: number) {
  const ptz = activePtz();
  const lagged = getLaggedPtz(clock.elapsedTime);

  let yawInput = 0;
  let pitchInput = 0;
  if (lagged.left) yawInput += 1;
  if (lagged.right) yawInput -= 1;
  if (lagged.up) pitchInput += 1;
  if (lagged.down) pitchInput -= 1;

  if (yawInput !== 0 || pitchInput !== 0) {
    // Keep on-screen pan feel steady: angular rate falls as optical zoom rises
    const rateScale = 1 / Math.max(1, fovToZoom(ptz.freeFov));
    ptz.freeYaw += yawInput * PTZ_YAW_SPEED * rateScale * delta;
    ptz.freePitch = THREE.MathUtils.clamp(
      ptz.freePitch + pitchInput * PTZ_PITCH_SPEED * rateScale * delta,
      PTZ_PITCH_MIN,
      PTZ_PITCH_MAX,
    );
    syncFreeLookTargetFromAngles(ptz);
  }

  if (lagged.zoomin || lagged.zoomout) {
    let zoom = fovToZoom(ptz.freeFov);
    if (lagged.zoomin) zoom += PTZ_ZOOM_SPEED * delta;
    if (lagged.zoomout) zoom -= PTZ_ZOOM_SPEED * delta;
    ptz.freeFov = zoomToFov(zoom);
  }
}

function updateCamera(delta = 0) {
  const carTarget = ceilingLookTarget.set(
    car.position.x,
    ROBOT_HEIGHT * 0.55,
    car.position.z,
  );

  // Aim all PTZ bodies (follow car when not actively viewing free-aim elsewhere)
  for (let i = 0; i < ptzCams.length; i++) {
    const ptz = ptzCams[i];
    const aim =
      cameraMode === "ceiling" && i === activePtzIndex && !ceilingFollow
        ? ptz.freeLookTarget
        : carTarget;
    syncCeilingRigAim(ptz, aim);
  }

  if (cameraMode === "driver") {
    for (const ptz of ptzCams) ptz.rig.visible = true;
    cameraWorldPos.copy(cameraLocalOffset).applyQuaternion(car.quaternion).add(car.position);
    cameraLookTarget.copy(cameraLookLocal).applyQuaternion(car.quaternion).add(car.position);
    driverCamera.position.copy(cameraWorldPos);
    driverCamera.lookAt(cameraLookTarget);
    return;
  }

  if (!ceilingFollow) updateFreePtz(delta);

  const ptz = activePtz();
  for (let i = 0; i < ptzCams.length; i++) {
    ptzCams[i].rig.visible = i !== activePtzIndex;
  }

  const look = ceilingFollow ? carTarget : ptz.freeLookTarget;
  ceilingCamera.position.copy(ptz.mount);
  if (ceilingFollow) {
    const distance = ceilingCamera.position.distanceTo(look);
    ceilingCamera.fov = ceilingFovForDistance(distance);
  } else {
    ceilingCamera.fov = ptz.freeFov;
  }
  ceilingCamera.updateProjectionMatrix();
  ceilingCamera.lookAt(look);

  const zoom = fovToZoom(ceilingCamera.fov);
  const followLabel = ceilingFollow ? "tracking" : "free";
  hud.textContent = `${ptz.name} · ${followLabel} · ${zoom.toFixed(1)}×`;
}

function syncCamBar() {
  const active =
    cameraMode === "driver"
      ? "driver"
      : activePtzIndex === 0
        ? "ptz0"
        : "ptz1";
  camBar.querySelectorAll<HTMLButtonElement>(".cam-btn").forEach((btn) => {
    btn.classList.toggle("is-active", btn.dataset.cam === active);
  });
}

function syncPtzControlChrome() {
  const ptzOn = cameraMode === "ceiling";
  // D-pad + quad zoom replace the old screen-edge PTZ pad
  ptzPad.hidden = true;
  zoomInBtn.hidden = !ptzOn;
  zoomOutBtn.hidden = !ptzOn;
  controls.classList.toggle("is-ptz-mode", ptzOn);
  // Activate stays driver-only in the quad corner; zoom owns that cell in PTZ
  if (ptzOn) {
    activateBtn.classList.add("is-ptz-hidden");
  } else {
    activateBtn.classList.remove("is-ptz-hidden");
  }
}

function refreshCeilingHud() {
  const ptz = activePtz();
  const followLabel = ceilingFollow ? "tracking" : "free";
  const zoom = fovToZoom(ceilingFollow ? ceilingCamera.fov : ptz.freeFov);
  hud.textContent = `${ptz.name} · ${followLabel} · ${zoom.toFixed(1)}× (90° / 35×)`;
  freeCamToggle.hidden = false;
  freeCamToggle.textContent = ceilingFollow ? "Free Cam" : "Follow Car";
  freeCamToggle.classList.toggle("is-free", !ceilingFollow);
  syncPtzControlChrome();
  syncCamBar();
  layoutViewport();
}

function syncBatteryHudVisibility() {
  // Meter/warn on driver; blackout overlays stay on every camera
  batteryHud.hidden =
    !batteryDead && !batteryChanging && cameraMode !== "driver";
}

function enterBatteryDead() {
  batteryDead = true;
  batteryChanging = false;
  batteryHud.hidden = false;
  batteryHud.classList.remove("is-changing");
  batteryHud.classList.add("is-dead");
  batteryMeter.hidden = true;
  batteryWarn.hidden = true;
  batteryChangeBtn.hidden = true;
  batteryChangingMsg.hidden = true;
  batteryDeadMsg.hidden = false;
  document.body.classList.add("battery-dead");
  document.body.classList.remove("battery-changing");
}

function startBatteryChange(elapsed: number) {
  if (batteryDead || batteryChanging) return;
  if (batteryStartElapsed === null) batteryStartElapsed = elapsed;
  const remaining = Math.max(
    0,
    BATTERY_DURATION_SEC - (elapsed - batteryStartElapsed),
  );
  if (remaining / BATTERY_DURATION_SEC >= BATTERY_CHANGE_THRESHOLD) return;
  if (!carInBatteryStation()) return;

  batteryChanging = true;
  batteryChangeEndsAt = elapsed + BATTERY_CHANGE_DURATION_SEC;
  batteryHud.hidden = false;
  batteryHud.classList.add("is-changing");
  batteryMeter.hidden = true;
  batteryWarn.hidden = true;
  batteryChangeBtn.hidden = true;
  batteryDeadMsg.hidden = true;
  batteryChangingMsg.hidden = false;
  document.body.classList.add("battery-changing");
}

function finishBatteryChange(elapsed: number) {
  batteryChanging = false;
  batteryChangeEndsAt = 0;
  // Full charge: drain clock restarts now
  batteryStartElapsed = elapsed;
  batteryHud.classList.remove("is-changing");
  batteryChangingMsg.hidden = true;
  batteryMeter.hidden = false;
  document.body.classList.remove("battery-changing");
  syncBatteryHudVisibility();
}

function setCameraMode(mode: CameraMode) {
  cameraMode = mode;
  syncBatteryHudVisibility();
  if (mode === "driver") {
    ceilingFollow = true;
    freeCamToggle.hidden = true;
    freeCamToggle.classList.remove("is-free");
    hud.textContent = "12×31′ room · 7′ + 8″ rafters";
    syncPtzControlChrome();
    syncCamBar();
    layoutViewport();
  } else {
    refreshCeilingHud();
  }
}

function updateBatteryHud(elapsed: number) {
  if (batteryDead) return;

  if (batteryChanging) {
    if (elapsed >= batteryChangeEndsAt) {
      finishBatteryChange(elapsed);
    } else {
      return;
    }
  }

  if (batteryStartElapsed === null) batteryStartElapsed = elapsed;
  const remaining = Math.max(
    0,
    BATTERY_DURATION_SEC - (elapsed - batteryStartElapsed),
  );
  const frac = remaining / BATTERY_DURATION_SEC;
  batteryFill.style.transform = `scaleX(${frac})`;
  batteryHud.classList.toggle("is-low", remaining <= BATTERY_WARN_SEC);
  batteryHud.classList.toggle("is-critical", remaining <= 15);
  batteryHud.classList.toggle("is-empty", remaining <= 0);

  if (remaining <= 0) {
    enterBatteryDead();
    return;
  }

  const warn = remaining <= BATTERY_WARN_SEC && cameraMode === "driver";
  batteryWarn.hidden = !warn;
  if (warn) {
    batteryWarnSecs.textContent = String(Math.ceil(remaining));
  }

  const canChange =
    cameraMode === "driver" &&
    frac < BATTERY_CHANGE_THRESHOLD &&
    carInBatteryStation();
  batteryChangeBtn.hidden = !canChange;
}

batteryChangeBtn.addEventListener("pointerdown", (event) => {
  if (event.pointerType === "mouse" && event.button !== 0) return;
  event.preventDefault();
  event.stopPropagation();
  startBatteryChange(clock.elapsedTime);
});

function enterFreeAim() {
  if (!ceilingFollow) return;
  ceilingFollow = false;
  const ptz = activePtz();
  initFreeAimFromPoint(
    ptz,
    new THREE.Vector3(car.position.x, ROBOT_HEIGHT * 0.55, car.position.z),
  );
  ptz.freeFov = ceilingCamera.fov;
}

function selectCameraView(view: "driver" | "ptz0" | "ptz1") {
  if (view === "driver") {
    setCameraMode("driver");
    return;
  }
  const fromCeiling = cameraMode === "ceiling";
  activePtzIndex = view === "ptz0" ? 0 : 1;
  // Keep each PTZ's stored yaw/pitch/zoom; only leave follow when returning from driver
  if (!fromCeiling) ceilingFollow = false;
  syncFreeLookTargetFromAngles(activePtz());
  setCameraMode("ceiling");
}

function cycleCameraView() {
  if (cameraMode === "driver") {
    selectCameraView("ptz0");
    return;
  }
  if (activePtzIndex === 0) {
    selectCameraView("ptz1");
    return;
  }
  selectCameraView("driver");
}

function toggleFreeCam() {
  if (cameraMode !== "ceiling") return;
  if (ceilingFollow) {
    enterFreeAim();
  } else {
    ceilingFollow = true;
  }
  refreshCeilingHud();
}

camBar.querySelectorAll<HTMLButtonElement>(".cam-btn").forEach((button) => {
  button.addEventListener("pointerdown", (event) => {
    if (event.pointerType === "mouse" && event.button !== 0) return;
    event.preventDefault();
    const view = button.dataset.cam as "driver" | "ptz0" | "ptz1";
    scheduleControl(() => selectCameraView(view));
  });
});

freeCamToggle.addEventListener("pointerdown", (event) => {
  if (event.pointerType === "mouse" && event.button !== 0) return;
  event.preventDefault();
  scheduleControl(() => toggleFreeCam());
});

function bindPtzHoldButton(button: HTMLButtonElement) {
  const action = button.dataset.ptz as PtzPadAction;
  button.addEventListener("pointerdown", (event) => {
    if (event.pointerType === "mouse" && event.button !== 0) return;
    event.preventDefault();
    event.stopPropagation();
    ensurePtzFreeFromDpad();
    ptzPadHeld[action].add(event.pointerId);
    button.classList.add("is-active");
  });
  const release = (pointerId: number) => {
    if (!ptzPadHeld[action].delete(pointerId)) return;
    if (ptzPadHeld[action].size === 0) button.classList.remove("is-active");
  };
  button.addEventListener("pointerup", (event) => {
    event.preventDefault();
    release(event.pointerId);
  });
  button.addEventListener("pointercancel", (event) => {
    event.preventDefault();
    release(event.pointerId);
  });
  button.addEventListener("pointerout", (event) => {
    if (event.pointerType === "mouse") release(event.pointerId);
  });
}

ptzPad.querySelectorAll<HTMLButtonElement>("button[data-ptz]").forEach(bindPtzHoldButton);
controls.querySelectorAll<HTMLButtonElement>("button[data-ptz]").forEach(bindPtzHoldButton);

window.addEventListener("pointerup", (event) => {
  (Object.keys(ptzPadHeld) as PtzPadAction[]).forEach((action) => {
    if (ptzPadHeld[action].delete(event.pointerId)) {
      document
        .querySelectorAll(`button[data-ptz="${action}"]`)
        .forEach((btn) => btn.classList.remove("is-active"));
    }
  });
});

type LaserState = {
  diode: THREE.Mesh;
  diodeMat: THREE.MeshStandardMaterial;
  beam: THREE.Mesh;
  spot: THREE.Mesh;
  tipLocal: THREE.Vector3;
  maxRange: number;
  on: boolean;
};

const laserRaycaster = new THREE.Raycaster();
const laserOriginWorld = new THREE.Vector3();
const laserDirWorld = new THREE.Vector3();
const laserHitPoint = new THREE.Vector3();

function setActivateAvailable(available: boolean) {
  activateBtn.hidden = !available;
  activateBtn.disabled = !available;
  activateBtn.classList.toggle("is-ready", available);
}

function setLaserOn(on: boolean) {
  const laser = car.userData.laser as LaserState;
  laser.on = on;
  laser.beam.visible = on;
  laser.spot.visible = on;
  laser.diodeMat.emissiveIntensity = on ? 2.4 : 0;
  laserLabelFull.textContent = on ? "Laser Off" : "Laser On";
  laserToggle.querySelector<HTMLSpanElement>(".label-short")!.textContent = on
    ? "Off"
    : "Laser";
  laserToggle.classList.toggle("is-on", on);
  laserToggle.setAttribute("aria-pressed", on ? "true" : "false");
  setActivateAvailable(on);
  if (!on) {
    keypad.armedDigit = null;
    for (const btn of keypad.buttons) btn.mat.emissiveIntensity = 0;
  }
}

function typeKeypadDigit(digit: number) {
  keypad.code = (keypad.code + String(digit)).slice(-8);
  keypad.lastTypedDigit = digit;
  keypad.lastTypedAt = keypadTime;
  drawLcd();
}

function updateKeypadFromHit(hitObject: THREE.Object3D | null) {
  let digit: number | null = null;
  let obj: THREE.Object3D | null = hitObject;
  while (obj) {
    if (typeof obj.userData.keypadDigit === "number") {
      digit = obj.userData.keypadDigit;
      break;
    }
    obj = obj.parent;
  }

  for (const btn of keypad.buttons) {
    const lit = digit === btn.digit;
    // Bright enough to read clearly under the dim scene lighting
    btn.mat.emissiveIntensity = lit ? 4.5 : 0;
  }

  // Laser only aims/highlights — pressing happens via Activate
  keypad.armedDigit = digit;
}

function updateLaser() {
  const laser = car.userData.laser as LaserState;
  if (!laser.on) {
    updateKeypadFromHit(null);
    return;
  }

  laserOriginWorld.copy(laser.tipLocal).applyMatrix4(car.matrixWorld);
  laserDirWorld.set(0, 0, 1).applyQuaternion(car.quaternion).normalize();

  laserRaycaster.set(laserOriginWorld, laserDirWorld);
  laserRaycaster.far = laser.maxRange;
  const hits = laserRaycaster.intersectObject(scene, true);
  let length = laser.maxRange;
  laserHitPoint.copy(laserOriginWorld).addScaledVector(laserDirWorld, length);
  let hitObject: THREE.Object3D | null = null;

  // Prefer keypad digits if any hit in the beam path is a button/label,
  // even when the wall/baseboard ranks slightly nearer at grazing angles.
  let keypadHit: THREE.Intersection | null = null;
  let firstSolid: THREE.Intersection | null = null;
  for (const hit of hits) {
    let obj: THREE.Object3D | null = hit.object;
    let skip = false;
    let isKeypad = false;
    while (obj) {
      if (obj === car) {
        skip = true;
        break;
      }
      if (typeof obj.userData.keypadDigit === "number") isKeypad = true;
      obj = obj.parent;
    }
    if (skip) continue;
    if (isKeypad && !keypadHit) keypadHit = hit;
    if (!firstSolid) firstSolid = hit;
    if (keypadHit && firstSolid) break;
  }
  const chosen = keypadHit ?? firstSolid;
  if (chosen) {
    length = chosen.distance;
    laserHitPoint.copy(chosen.point);
    hitObject = chosen.object;
  }

  laser.beam.position.set(
    laser.tipLocal.x,
    laser.tipLocal.y,
    laser.tipLocal.z + length / 2,
  );
  laser.beam.scale.set(1, length, 1);

  // Pull the dot slightly off the surface toward the laser to avoid z-fight
  laserHitPoint.addScaledVector(laserDirWorld, -0.006);
  laser.spot.position.copy(car.worldToLocal(laserHitPoint.clone()));
  laser.spot.quaternion.identity();

  updateKeypadFromHit(hitObject);
}

laserToggle.addEventListener("pointerdown", (event) => {
  if (event.pointerType === "mouse" && event.button !== 0) return;
  event.preventDefault();
  const laser = car.userData.laser as LaserState;
  const next = !laser.on;
  scheduleControl(() => setLaserOn(next));
});

activateBtn.addEventListener("pointerdown", (event) => {
  if (event.pointerType === "mouse" && event.button !== 0) return;
  event.preventDefault();
  scheduleControl(() => {
    const laser = car.userData.laser as LaserState;
    if (!laser.on || keypad.armedDigit === null) return;
    typeKeypadDigit(keypad.armedDigit);
  });
});

window.addEventListener("keydown", (event) => {
  if (event.repeat) return;
  if (event.key.toLowerCase() === "c") {
    scheduleControl(() => cycleCameraView());
  }
  if (event.key.toLowerCase() === "f") {
    scheduleControl(() => toggleFreeCam());
  }
  if (event.key.toLowerCase() === "l") {
    const laser = car.userData.laser as LaserState;
    const next = !laser.on;
    scheduleControl(() => setLaserOn(next));
  }
});

function animate() {
  const delta = Math.min(clock.getDelta(), 0.05);
  keypadTime = clock.elapsedTime;
  flushControlQueue();
  recordPtzSample(keypadTime);
  if (keypad.flashMessage && keypadTime >= keypad.flashUntil) {
    keypad.flashMessage = null;
    drawLcd();
  }
  updateBatteryHud(keypadTime);
  updateCar(delta);
  car.updateMatrixWorld(true);
  updateLaser();
  updateCamera(delta);
  if (cameraMode === "driver") {
    updateFilmGrainStutter(delta);
    fpvComposer.render(delta);
  } else {
    renderer.render(scene, ceilingCamera);
  }
  requestAnimationFrame(animate);
}

await loadEnvironment();
animate();
