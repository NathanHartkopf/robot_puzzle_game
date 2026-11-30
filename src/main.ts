import "./style.css";
import * as THREE from "three";
import { createWarmLvpFloorMaterial } from "./woodFloor";

const FT = 0.3048;
const IN = FT / 12;
const ROOM_WIDTH = 12 * FT;
const ROOM_LENGTH = 24 * FT;
const ROOM_HEIGHT = 7 * FT;
const WALL_THICKNESS = 0.15;
const HALF_W = ROOM_WIDTH / 2;
const HALF_L = ROOM_LENGTH / 2;

const ROBOT_LENGTH = 4 * IN;
const ROBOT_WIDTH = 3 * IN;
const ROBOT_HEIGHT = 2 * IN;

const app = document.querySelector<HTMLDivElement>("#app")!;

const hud = document.createElement("div");
hud.className = "hud";
hud.textContent = "12×24′ room · 7′ ceiling";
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

const camera = new THREE.PerspectiveCamera(
  69,
  window.innerWidth / window.innerHeight,
  0.05,
  50,
);

const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;
renderer.outputColorSpace = THREE.SRGBColorSpace;
app.appendChild(renderer.domElement);

const hemi = new THREE.HemisphereLight(0xfff6ea, 0x8a735c, 0.7);
scene.add(hemi);

const ceilingLight = new THREE.DirectionalLight(0xfff3e4, 1.35);
ceilingLight.position.set(1.2, ROOM_HEIGHT - 0.1, 0.8);
ceilingLight.target.position.set(0, 0, 0);
ceilingLight.castShadow = true;
ceilingLight.shadow.mapSize.set(2048, 2048);
ceilingLight.shadow.bias = -0.00015;
ceilingLight.shadow.normalBias = 0.02;
ceilingLight.shadow.camera.near = 0.1;
ceilingLight.shadow.camera.far = ROOM_HEIGHT + 2;
ceilingLight.shadow.camera.left = -HALF_W;
ceilingLight.shadow.camera.right = HALF_W;
ceilingLight.shadow.camera.top = HALF_L;
ceilingLight.shadow.camera.bottom = -HALF_L;
scene.add(ceilingLight);
scene.add(ceilingLight.target);

const fill = new THREE.PointLight(0xffe0b8, 0.55, 22);
fill.position.set(-1.4, ROOM_HEIGHT * 0.65, -2.2);
scene.add(fill);

const rim = new THREE.PointLight(0xffd7a8, 0.28, 18);
rim.position.set(1.6, ROOM_HEIGHT * 0.55, 3.5);
scene.add(rim);

function createRoom(): THREE.Group {
  const room = new THREE.Group();

  const floorMat = createWarmLvpFloorMaterial(ROOM_WIDTH, ROOM_LENGTH);
  const wallMat = new THREE.MeshStandardMaterial({
    color: 0xf3eee6,
    roughness: 0.9,
    metalness: 0.01,
    side: THREE.DoubleSide,
  });
  const ceilingMat = new THREE.MeshStandardMaterial({
    color: 0xfaf7f2,
    roughness: 0.95,
    metalness: 0.01,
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
  floor.receiveShadow = true;
  room.add(floor);

  const ceiling = new THREE.Mesh(
    new THREE.PlaneGeometry(ROOM_WIDTH, ROOM_LENGTH),
    ceilingMat,
  );
  ceiling.rotation.x = Math.PI / 2;
  ceiling.position.y = ROOM_HEIGHT;
  room.add(ceiling);

  const walls: Array<{ w: number; h: number; d: number; x: number; z: number }> = [
    { w: ROOM_WIDTH, h: ROOM_HEIGHT, d: WALL_THICKNESS, x: 0, z: HALF_L },
    { w: ROOM_WIDTH, h: ROOM_HEIGHT, d: WALL_THICKNESS, x: 0, z: -HALF_L },
    { w: WALL_THICKNESS, h: ROOM_HEIGHT, d: ROOM_LENGTH, x: HALF_W, z: 0 },
    { w: WALL_THICKNESS, h: ROOM_HEIGHT, d: ROOM_LENGTH, x: -HALF_W, z: 0 },
  ];

  for (const spec of walls) {
    const wall = new THREE.Mesh(
      new THREE.BoxGeometry(spec.w, spec.h, spec.d),
      wallMat,
    );
    wall.position.set(spec.x, ROOM_HEIGHT / 2, spec.z);
    wall.receiveShadow = true;
    wall.castShadow = true;
    room.add(wall);
  }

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
car.position.set(0, 0, -HALF_L + 1.2);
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
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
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
  const maxZ = HALF_L - carHalfLength - WALL_THICKNESS * 0.5;
  car.position.x = THREE.MathUtils.clamp(car.position.x, -maxX, maxX);
  car.position.z = THREE.MathUtils.clamp(car.position.z, -maxZ, maxZ);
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
