import "./style.css";
import * as THREE from "three";

const app = document.querySelector<HTMLDivElement>("#app")!;

const hud = document.createElement("div");
hud.className = "hud";
hud.textContent = "Drive the car";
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
scene.background = new THREE.Color(0xd6e2f0);
scene.fog = new THREE.Fog(0xd6e2f0, 40, 120);

const camera = new THREE.PerspectiveCamera(
  75,
  window.innerWidth / window.innerHeight,
  0.1,
  200,
);
camera.position.set(0, 1.35, 0.2);

const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = true;
app.appendChild(renderer.domElement);

const hemi = new THREE.HemisphereLight(0xf5f8ff, 0xb8c4d4, 1.1);
scene.add(hemi);

const sun = new THREE.DirectionalLight(0xffffff, 1.35);
sun.position.set(12, 22, 8);
sun.castShadow = true;
sun.shadow.mapSize.set(1024, 1024);
sun.shadow.camera.near = 1;
sun.shadow.camera.far = 60;
sun.shadow.camera.left = -25;
sun.shadow.camera.right = 25;
sun.shadow.camera.top = 25;
sun.shadow.camera.bottom = -25;
scene.add(sun);

const ground = new THREE.Mesh(
  new THREE.PlaneGeometry(200, 200),
  new THREE.MeshStandardMaterial({
    color: 0xe8edf4,
    roughness: 0.95,
    metalness: 0.02,
  }),
);
ground.rotation.x = -Math.PI / 2;
ground.receiveShadow = true;
scene.add(ground);

const grid = new THREE.GridHelper(200, 80, 0xc5cedb, 0xd7dee8);
grid.position.y = 0.01;
scene.add(grid);

function createCar(): THREE.Group {
  const car = new THREE.Group();

  const bodyMat = new THREE.MeshStandardMaterial({
    color: 0x2f6fed,
    roughness: 0.45,
    metalness: 0.2,
  });
  const cabinMat = new THREE.MeshStandardMaterial({
    color: 0xb8d4ff,
    roughness: 0.25,
    metalness: 0.15,
  });
  const wheelMat = new THREE.MeshStandardMaterial({
    color: 0x222833,
    roughness: 0.9,
    metalness: 0.05,
  });
  const trimMat = new THREE.MeshStandardMaterial({
    color: 0xf2f5fa,
    roughness: 0.55,
    metalness: 0.1,
  });

  const body = new THREE.Mesh(new THREE.BoxGeometry(1.8, 0.45, 3.2), bodyMat);
  body.position.y = 0.55;
  body.castShadow = true;
  body.receiveShadow = true;
  car.add(body);

  const hood = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.18, 0.9), trimMat);
  hood.position.set(0, 0.82, 0.85);
  hood.castShadow = true;
  car.add(hood);

  const cabin = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.55, 1.4), cabinMat);
  cabin.position.set(0, 1.05, -0.15);
  cabin.castShadow = true;
  car.add(cabin);

  const bumperFront = new THREE.Mesh(
    new THREE.BoxGeometry(1.85, 0.22, 0.22),
    trimMat,
  );
  bumperFront.position.set(0, 0.4, 1.55);
  bumperFront.castShadow = true;
  car.add(bumperFront);

  const bumperRear = bumperFront.clone();
  bumperRear.position.z = -1.55;
  car.add(bumperRear);

  const wheelGeo = new THREE.CylinderGeometry(0.35, 0.35, 0.28, 18);
  const wheelOffsets: Array<[number, number, number]> = [
    [-0.95, 0.35, 1.05],
    [0.95, 0.35, 1.05],
    [-0.95, 0.35, -1.05],
    [0.95, 0.35, -1.05],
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
scene.add(car);

const input = {
  forward: false,
  backward: false,
  left: false,
  right: false,
};

const driveSpeed = 8;
const turnSpeed = 2.2;
const cameraLocalOffset = new THREE.Vector3(0, 1.35, 0.15);
const cameraLookLocal = new THREE.Vector3(0, 1.35, 8);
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

  car.position.x = THREE.MathUtils.clamp(car.position.x, -90, 90);
  car.position.z = THREE.MathUtils.clamp(car.position.z, -90, 90);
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
