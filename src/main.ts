import "./style.css";

const LIVE_CAM_URL =
  (import.meta.env.VITE_LIVE_CAM_URL as string | undefined)?.trim() ?? "";
/** Robot POST /drive endpoint (public proxy → Pi :82), e.g. https://robot-cam.nathanh.app/robot/drive */
const DRIVE_URL =
  (import.meta.env.VITE_ROBOT_DRIVE_URL as string | undefined)?.trim() ?? "";

const DRIVE_HZ = 15; // UI poll rate; actual posts chain as soon as each fetch settles
const DRIVE_SPEED = 0.55;

const app = document.querySelector<HTMLDivElement>("#app")!;

const stage = document.createElement("div");
stage.className = "stage";
app.appendChild(stage);

const videoShell = document.createElement("div");
videoShell.className = "video-shell";
stage.appendChild(videoShell);

const liveFeed = document.createElement("img");
liveFeed.className = "live-feed";
liveFeed.alt = "Live robot camera";
liveFeed.decoding = "async";
videoShell.appendChild(liveFeed);

const statusHud = document.createElement("div");
statusHud.className = "status-hud";
statusHud.textContent = DRIVE_URL ? "Drive: connecting…" : "Drive URL not set";
app.appendChild(statusHud);

const controls = document.createElement("div");
controls.className = "controls";
controls.innerHTML = `
  <button type="button" class="ctrl-drive ctrl-up" data-action="forward" aria-label="Forward">
    <span class="label-full">Forward</span>
    <span class="label-arrow" aria-hidden="true">▲</span>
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
`;
app.appendChild(controls);

type DriveAction = "forward" | "backward" | "left" | "right";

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

function actionActive(action: DriveAction): boolean {
  return keyHeld[action] || pointerHeld[action].size > 0;
}

function syncButton(action: DriveAction) {
  const btn = controls.querySelector<HTMLButtonElement>(
    `button[data-action="${action}"]`,
  );
  btn?.classList.toggle("is-active", actionActive(action));
}

function setKeyAction(action: DriveAction, pressed: boolean) {
  keyHeld[action] = pressed;
  syncButton(action);
}

controls.querySelectorAll<HTMLButtonElement>("button[data-action]").forEach((button) => {
  const action = button.dataset.action as DriveAction;

  const down = (event: PointerEvent) => {
    event.preventDefault();
    button.setPointerCapture(event.pointerId);
    pointerHeld[action].add(event.pointerId);
    syncButton(action);
  };
  const up = (event: PointerEvent) => {
    pointerHeld[action].delete(event.pointerId);
    syncButton(action);
  };

  button.addEventListener("pointerdown", down);
  button.addEventListener("pointerup", up);
  button.addEventListener("pointercancel", up);
  button.addEventListener("lostpointercapture", up);
});

controls.addEventListener("contextmenu", (event) => event.preventDefault());

window.addEventListener("keydown", (event) => {
  if (event.repeat) return;
  switch (event.key) {
    case "w":
    case "W":
    case "ArrowUp":
      setKeyAction("forward", true);
      break;
    case "s":
    case "S":
    case "ArrowDown":
      setKeyAction("backward", true);
      break;
    case "a":
    case "A":
    case "ArrowLeft":
      setKeyAction("left", true);
      break;
    case "d":
    case "D":
    case "ArrowRight":
      setKeyAction("right", true);
      break;
    default:
      return;
  }
  event.preventDefault();
});

window.addEventListener("keyup", (event) => {
  switch (event.key) {
    case "w":
    case "W":
    case "ArrowUp":
      setKeyAction("forward", false);
      break;
    case "s":
    case "S":
    case "ArrowDown":
      setKeyAction("backward", false);
      break;
    case "a":
    case "A":
    case "ArrowLeft":
      setKeyAction("left", false);
      break;
    case "d":
    case "D":
    case "ArrowRight":
      setKeyAction("right", false);
      break;
  }
});

window.addEventListener("blur", () => {
  (Object.keys(keyHeld) as DriveAction[]).forEach((a) => {
    keyHeld[a] = false;
    pointerHeld[a].clear();
    syncButton(a);
  });
});

function clamp(v: number, lo: number, hi: number) {
  return Math.min(hi, Math.max(lo, v));
}

/** Arcade mix → skid-steer L/R in [-1, 1]. */
function currentCommand(): { left: number; right: number } {
  let throttle = 0;
  let turn = 0;
  if (actionActive("forward")) throttle += 1;
  if (actionActive("backward")) throttle -= 1;
  if (actionActive("right")) turn += 1;
  if (actionActive("left")) turn -= 1;
  const left = clamp((throttle - turn) * DRIVE_SPEED, -1, 1);
  const right = clamp((throttle + turn) * DRIVE_SPEED, -1, 1);
  return { left, right };
}

let desired = { left: 0, right: 0 };
let lastPosted = { left: NaN, right: NaN };
let driveOk = false;
let inFlight = false;

function isMoving(cmd: { left: number; right: number }) {
  return Math.abs(cmd.left) > 1e-3 || Math.abs(cmd.right) > 1e-3;
}

/**
 * Post the latest stick command. While a fetch is in flight we only update
 * `desired` — previously we dropped ticks (inFlight guard), so public-tunnel
 * RTT > failsafe made motors pulse on/off. On settle we immediately post again
 * if still moving or the stick changed.
 */
async function pumpDrive() {
  if (!DRIVE_URL || inFlight) return;

  const cmd = desired;
  const moving = isMoving(cmd);
  const changed =
    cmd.left !== lastPosted.left || cmd.right !== lastPosted.right;
  if (!moving && !changed) return;
  if (!moving && lastPosted.left === 0 && lastPosted.right === 0) return;

  inFlight = true;
  lastPosted = { left: cmd.left, right: cmd.right };
  try {
    const body = `V1 ${cmd.left.toFixed(3)} ${cmd.right.toFixed(3)}\n`;
    const res = await fetch(DRIVE_URL, {
      method: "POST",
      body,
      headers: { "Content-Type": "text/plain" },
      mode: "cors",
      cache: "no-store",
    });
    driveOk = res.ok;
    statusHud.textContent = driveOk
      ? `Drive L ${cmd.left.toFixed(2)}  R ${cmd.right.toFixed(2)}`
      : `Drive error ${res.status}`;
    statusHud.classList.toggle("is-error", !driveOk);
  } catch {
    driveOk = false;
    statusHud.textContent = "Drive offline";
    statusHud.classList.add("is-error");
  } finally {
    inFlight = false;
    const needAgain =
      isMoving(desired) ||
      desired.left !== lastPosted.left ||
      desired.right !== lastPosted.right;
    if (needAgain) {
      void pumpDrive();
    }
  }
}

function tickDrive() {
  desired = currentCommand();
  void pumpDrive();
}

setInterval(tickDrive, 1000 / DRIVE_HZ);

function layout() {
  const portrait = window.innerHeight >= window.innerWidth;
  document.body.classList.toggle("is-portrait", portrait);

  const top = 0;
  const bottom = portrait ? 200 : 120;
  const availW = window.innerWidth;
  const availH = Math.max(160, window.innerHeight - top - bottom);
  videoShell.style.width = `${availW}px`;
  videoShell.style.height = `${availH}px`;
  // Used by portrait feed counter-rotation (swapped box after rotate(-90deg)).
  videoShell.style.setProperty("--video-w", `${availW}px`);
  videoShell.style.setProperty("--video-h", `${availH}px`);
}

window.addEventListener("resize", layout);
layout();

if (LIVE_CAM_URL) {
  liveFeed.src = LIVE_CAM_URL;
  liveFeed.addEventListener("error", () => {
    statusHud.textContent = "Camera feed error — retrying…";
    statusHud.classList.add("is-error");
    window.setTimeout(() => {
      liveFeed.src = `${LIVE_CAM_URL}${LIVE_CAM_URL.includes("?") ? "&" : "?"}_=${Date.now()}`;
    }, 1500);
  });
} else {
  liveFeed.alt = "Set VITE_LIVE_CAM_URL";
  statusHud.textContent = "Camera URL not set";
  statusHud.classList.add("is-error");
}

if (!DRIVE_URL) {
  console.warn("Set VITE_ROBOT_DRIVE_URL to the robot /drive endpoint");
}
