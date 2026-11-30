import "./style.css";
import * as THREE from "three";
import { createWarmLvpFloorMaterial } from "./woodFloor";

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
const DOOR_WIDTH = 3 * FT;
const DOOR_Z0 = Z_MIN;
const DOOR_Z1 = Z_MIN + DOOR_WIDTH;
const DOOR_X0 = -HALF_W - DOOR_DEPTH;

const app = document.querySelector<HTMLDivElement>("#app")!;

const hud = document.createElement("div");
hud.className = "hud";
hud.textContent = "12×31′ room · 7′ + 8″ rafters";
app.appendChild(hud);

const controls = document.createElement("div");
controls.className = "controls";
controls.innerHTML = `
  <button type="button" data-action="forward">Forward</button>
  <button type="button" data-action="backward">Backward</button>
  <button type="button" data-action="left">Rotate Left</button>
  <button type="button" data-action="right">Rotate Right</button>
`;
app.appendChild(controls);

const scene = new THREE.Scene();
scene.background = new THREE.Color(0xc9d4e3);

/** Fixed camera POV: half of 2048×1536 */
const VIEW_WIDTH = 1024;
const VIEW_HEIGHT = 768;
const VIEW_ASPECT = VIEW_WIDTH / VIEW_HEIGHT;

const camera = new THREE.PerspectiveCamera(69, VIEW_ASPECT, 0.05, 50);

const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(1);
renderer.setSize(VIEW_WIDTH, VIEW_HEIGHT, false);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.12;
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.domElement.classList.add("viewport");
app.appendChild(renderer.domElement);

function layoutViewport() {
  const winW = window.innerWidth;
  const winH = window.innerHeight;
  const winAspect = winW / winH;
  let cssW: number;
  let cssH: number;
  if (winAspect > VIEW_ASPECT) {
    cssH = winH;
    cssW = winH * VIEW_ASPECT;
  } else {
    cssW = winW;
    cssH = winW / VIEW_ASPECT;
  }
  const canvas = renderer.domElement;
  canvas.style.width = `${cssW}px`;
  canvas.style.height = `${cssH}px`;
}

layoutViewport();

const hemi = new THREE.HemisphereLight(0xfff4e6, 0x7a6550, 0.28);
scene.add(hemi);

const DISC_DIAMETER = 2 * IN;
const DISC_RADIUS = DISC_DIAMETER / 2;
const LIGHT_COLS = 3;
const LIGHT_ROWS = 6;

function createCeilingDiscLights(parent: THREE.Group) {
  const lensMat = new THREE.MeshStandardMaterial({
    color: 0xfff8ee,
    emissive: new THREE.Color(0xffe8c4),
    emissiveIntensity: 2.8,
    roughness: 0.22,
    metalness: 0.05,
  });
  const bezelMat = new THREE.MeshStandardMaterial({
    color: 0xcfc6b8,
    roughness: 0.45,
    metalness: 0.7,
  });

  const lensGeo = new THREE.CylinderGeometry(DISC_RADIUS * 0.92, DISC_RADIUS * 0.92, 0.006, 32);
  const bezelGeo = new THREE.CylinderGeometry(DISC_RADIUS, DISC_RADIUS, 0.004, 32);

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
      fixture.add(bezel);

      const lens = new THREE.Mesh(lensGeo, lensMat);
      lens.position.y = -0.002;
      fixture.add(lens);

      const light = new THREE.PointLight(0xfff1df, 1.05, 4.8, 2);
      light.position.set(0, -0.04, 0);
      // One central fixture casts soft shadows for the robot
      if (row === 2 && col === 1) {
        light.castShadow = true;
        light.shadow.mapSize.set(1024, 1024);
        light.shadow.bias = -0.0002;
        light.shadow.normalBias = 0.015;
        light.shadow.camera.near = 0.05;
        light.shadow.camera.far = ROOM_HEIGHT + 1;
      }
      fixture.add(light);

      parent.add(fixture);
    }
  }
}

function createRafterCeiling(parent: THREE.Group) {
  const rafterMat = new THREE.MeshStandardMaterial({
    color: 0x0a0a0a,
    roughness: 0.96,
    metalness: 0.0,
  });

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
    rafter.castShadow = true;
    rafter.receiveShadow = true;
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
  const wall = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  wall.position.set(x, y, z);
  wall.receiveShadow = true;
  wall.castShadow = true;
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

function createDoorOpening(
  parent: THREE.Group,
  wallMat: THREE.Material,
  blackMat: THREE.Material,
) {
  const trimMat = new THREE.MeshStandardMaterial({
    color: 0xe8e0d4,
    roughness: 0.72,
    metalness: 0.02,
  });
  const exteriorMat = new THREE.MeshStandardMaterial({
    color: 0x1a1a1a,
    roughness: 0.95,
    metalness: 0.0,
  });

  // Vestibule floor (continues LVP into the 4' deep opening)
  const doorFloor = new THREE.Mesh(
    new THREE.PlaneGeometry(DOOR_DEPTH, DOOR_WIDTH),
    createWarmLvpFloorMaterial(DOOR_DEPTH, DOOR_WIDTH),
  );
  doorFloor.rotation.x = -Math.PI / 2;
  doorFloor.position.set(-HALF_W - DOOR_DEPTH / 2, 0.001, DOOR_Z0 + DOOR_WIDTH / 2);
  doorFloor.receiveShadow = true;
  parent.add(doorFloor);

  // Side wall of vestibule (interior jamb along +Z of opening)
  addWall(
    parent,
    wallMat,
    DOOR_DEPTH,
    DOOR_HEIGHT,
    WALL_THICKNESS,
    -HALF_W - DOOR_DEPTH / 2,
    DOOR_HEIGHT / 2,
    DOOR_Z1,
  );

  // Outer side wall (corner / -Z), extends the short-wall line outward
  addRoomWall(
    parent,
    wallMat,
    blackMat,
    DOOR_DEPTH,
    WALL_THICKNESS,
    -HALF_W - DOOR_DEPTH / 2,
    DOOR_Z0,
  );

  // Vestibule ceiling / soffit at 6'9"
  addWall(
    parent,
    wallMat,
    DOOR_DEPTH,
    WALL_THICKNESS,
    DOOR_WIDTH,
    -HALF_W - DOOR_DEPTH / 2,
    DOOR_HEIGHT + WALL_THICKNESS / 2,
    DOOR_Z0 + DOOR_WIDTH / 2,
  );

  // Dark end wall at the far side of the 4' opening
  addWall(
    parent,
    exteriorMat,
    WALL_THICKNESS,
    DOOR_HEIGHT,
    DOOR_WIDTH,
    DOOR_X0,
    DOOR_HEIGHT / 2,
    DOOR_Z0 + DOOR_WIDTH / 2,
  );

  // Simple casing trim around the room-side opening
  const trimDepth = 0.03;
  const trimThick = 0.04;
  addWall(
    parent,
    trimMat,
    trimDepth,
    DOOR_HEIGHT,
    trimThick,
    -HALF_W + trimDepth / 2,
    DOOR_HEIGHT / 2,
    DOOR_Z1,
  );
  addWall(
    parent,
    trimMat,
    trimDepth,
    trimThick,
    DOOR_WIDTH + trimThick,
    -HALF_W + trimDepth / 2,
    DOOR_HEIGHT,
    DOOR_Z0 + DOOR_WIDTH / 2,
  );
}

function createRoom(): THREE.Group {
  const room = new THREE.Group();

  const floorMat = createWarmLvpFloorMaterial(ROOM_WIDTH, ROOM_LENGTH);
  const wallMat = new THREE.MeshStandardMaterial({
    color: 0xf3eee6,
    roughness: 0.9,
    metalness: 0.01,
    side: THREE.DoubleSide,
  });
  const blackWallMat = new THREE.MeshStandardMaterial({
    color: 0x0a0a0a,
    roughness: 0.96,
    metalness: 0.0,
    side: THREE.DoubleSide,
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

  // -X long wall with door cutout at -Z corner
  const longRemain = Z_MAX - DOOR_Z1;
  addRoomWall(
    room,
    wallMat,
    blackWallMat,
    WALL_THICKNESS,
    longRemain,
    -HALF_W,
    DOOR_Z1 + longRemain / 2,
  );
  // Header above the 6'9" opening (cream to light plane, black above)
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

  createDoorOpening(room, wallMat, blackWallMat);
  createRafterCeiling(room);
  createCeilingDiscLights(room);

  return room;
}

scene.add(createRoom());

function createCar(): THREE.Group {
  const car = new THREE.Group();

  const bodyMat = new THREE.MeshStandardMaterial({
    color: 0x2f6fed,
    roughness: 0.45,
    metalness: 0.2,
  });
  const trimMat = new THREE.MeshStandardMaterial({
    color: 0xf2f5fa,
    roughness: 0.55,
    metalness: 0.1,
  });
  const wheelMat = new THREE.MeshStandardMaterial({
    color: 0x222833,
    roughness: 0.9,
    metalness: 0.05,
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

  return car;
}

const car = createCar();
car.position.set(0, 0, Z_MIN + 1.2);
scene.add(car);

const input = {
  forward: false,
  backward: false,
  left: false,
  right: false,
};

const driveSpeed = 0.9;
const turnSpeed = 2.6;
const carHalfLength = ROBOT_LENGTH / 2;
const carHalfWidth = ROBOT_WIDTH / 2;
const cameraLocalOffset = new THREE.Vector3(0, ROBOT_HEIGHT * 0.92, ROBOT_LENGTH * 0.05);
const cameraLookLocal = new THREE.Vector3(0, ROBOT_HEIGHT * 0.85, 2);
const cameraWorldPos = new THREE.Vector3();
const cameraLookTarget = new THREE.Vector3();

function setAction(action: string, pressed: boolean) {
  if (action in input) {
    input[action as keyof typeof input] = pressed;
  }
}

controls.querySelectorAll<HTMLButtonElement>("button[data-action]").forEach((button) => {
  const action = button.dataset.action!;

  const press = (event: Event) => {
    event.preventDefault();
    setAction(action, true);
    button.classList.add("is-active");
  };

  const release = (event: Event) => {
    event.preventDefault();
    setAction(action, false);
    button.classList.remove("is-active");
  };

  button.addEventListener("pointerdown", press);
  button.addEventListener("pointerup", release);
  button.addEventListener("pointerleave", release);
  button.addEventListener("pointercancel", release);
});

window.addEventListener("keydown", (event) => {
  if (event.repeat) return;
  switch (event.key.toLowerCase()) {
    case "w":
    case "arrowup":
      setAction("forward", true);
      break;
    case "s":
    case "arrowdown":
      setAction("backward", true);
      break;
    case "a":
    case "arrowleft":
      setAction("left", true);
      break;
    case "d":
    case "arrowright":
      setAction("right", true);
      break;
  }
});

window.addEventListener("keyup", (event) => {
  switch (event.key.toLowerCase()) {
    case "w":
    case "arrowup":
      setAction("forward", false);
      break;
    case "s":
    case "arrowdown":
      setAction("backward", false);
      break;
    case "a":
    case "arrowleft":
      setAction("left", false);
      break;
    case "d":
    case "arrowright":
      setAction("right", false);
      break;
  }
});

window.addEventListener("resize", () => {
  layoutViewport();
});

const clock = new THREE.Clock();

function updateCar(delta: number) {
  if (input.left) car.rotation.y += turnSpeed * delta;
  if (input.right) car.rotation.y -= turnSpeed * delta;

  let move = 0;
  if (input.forward) move += 1;
  if (input.backward) move -= 1;

  if (move !== 0) {
    const direction = new THREE.Vector3(0, 0, 1).applyQuaternion(car.quaternion);
    car.position.addScaledVector(direction, move * driveSpeed * delta);
  }

  const maxX = HALF_W - carHalfWidth - WALL_THICKNESS * 0.5;
  const minZ = Z_MIN + carHalfLength + WALL_THICKNESS * 0.5;
  const maxZ = Z_MAX - carHalfLength - WALL_THICKNESS * 0.5;
  const doorMargin = Math.max(carHalfWidth, carHalfLength);
  const inDoorLane =
    car.position.z >= DOOR_Z0 + doorMargin && car.position.z <= DOOR_Z1 - doorMargin;

  const minX = inDoorLane
    ? DOOR_X0 + doorMargin
    : -maxX;

  car.position.x = THREE.MathUtils.clamp(car.position.x, minX, maxX);
  car.position.z = THREE.MathUtils.clamp(car.position.z, minZ, maxZ);

  if (car.position.x < -HALF_W) {
    car.position.z = THREE.MathUtils.clamp(
      car.position.z,
      DOOR_Z0 + doorMargin,
      DOOR_Z1 - doorMargin,
    );
  }
}

function updateCamera() {
  cameraWorldPos.copy(cameraLocalOffset).applyQuaternion(car.quaternion).add(car.position);
  cameraLookTarget.copy(cameraLookLocal).applyQuaternion(car.quaternion).add(car.position);
  camera.position.copy(cameraWorldPos);
  camera.lookAt(cameraLookTarget);
}

function animate() {
  const delta = Math.min(clock.getDelta(), 0.05);
  updateCar(delta);
  updateCamera();
  renderer.render(scene, camera);
  requestAnimationFrame(animate);
}

animate();
