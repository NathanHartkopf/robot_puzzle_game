"use client";

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from "react";

type DriveAction =
  | "forward"
  | "backward"
  | "strafeLeft"
  | "strafeRight"
  | "rotateLeft"
  | "rotateRight";

const DRIVE_HZ = 15;
const SPEED_KEY = "enigmachina.driveSpeed";
/** 25% = slowest selectable; 125% = full PWM on the controller. */
const SPEED_OPTIONS: { value: number; label: string }[] = [
  { value: 0.25, label: "25%" },
  { value: 0.5, label: "50%" },
  { value: 0.75, label: "75%" },
  { value: 1.0, label: "100%" },
  { value: 1.25, label: "125%" },
];
const DEFAULT_SPEED = 1.0;
const ACTIONS: DriveAction[] = [
  "forward",
  "backward",
  "strafeLeft",
  "strafeRight",
  "rotateLeft",
  "rotateRight",
];

type DriveCmd = { fwd: number; strafe: number; yaw: number; speed: number };

function clamp(v: number, lo: number, hi: number) {
  return Math.min(hi, Math.max(lo, v));
}

function isMoving(cmd: DriveCmd) {
  return (
    Math.abs(cmd.fwd) > 1e-3 ||
    Math.abs(cmd.strafe) > 1e-3 ||
    Math.abs(cmd.yaw) > 1e-3
  );
}

function cmdsEqual(a: DriveCmd, b: DriveCmd) {
  return (
    a.fwd === b.fwd &&
    a.strafe === b.strafe &&
    a.yaw === b.yaw &&
    a.speed === b.speed
  );
}

function loadSpeed(): number {
  try {
    const raw = localStorage.getItem(SPEED_KEY);
    if (raw == null) return DEFAULT_SPEED;
    const n = Number(raw);
    if (SPEED_OPTIONS.some((o) => o.value === n)) return n;
  } catch {
    /* ignore */
  }
  return DEFAULT_SPEED;
}

type Props = {
  liveCamUrl: string;
  driveUrl: string;
};

export function DriveApp({ liveCamUrl, driveUrl }: Props) {
  const videoShellRef = useRef<HTMLDivElement>(null);
  const pointerHeld = useRef<Record<DriveAction, Set<number>>>({
    forward: new Set(),
    backward: new Set(),
    strafeLeft: new Set(),
    strafeRight: new Set(),
    rotateLeft: new Set(),
    rotateRight: new Set(),
  });
  const keyHeld = useRef<Record<DriveAction, boolean>>({
    forward: false,
    backward: false,
    strafeLeft: false,
    strafeRight: false,
    rotateLeft: false,
    rotateRight: false,
  });
  const desired = useRef<DriveCmd>({
    fwd: 0,
    strafe: 0,
    yaw: 0,
    speed: DEFAULT_SPEED,
  });
  const lastPosted = useRef<DriveCmd>({
    fwd: NaN,
    strafe: NaN,
    yaw: NaN,
    speed: NaN,
  });
  const inFlight = useRef(false);
  const driveSpeed = useRef(DEFAULT_SPEED);

  const [active, setActive] = useState<Record<DriveAction, boolean>>({
    forward: false,
    backward: false,
    strafeLeft: false,
    strafeRight: false,
    rotateLeft: false,
    rotateRight: false,
  });
  const [speed, setSpeed] = useState(DEFAULT_SPEED);
  const [status, setStatus] = useState(
    driveUrl ? "Drive: connecting…" : "Drive URL not set",
  );
  const [statusError, setStatusError] = useState(!driveUrl);
  const [feedStarted, setFeedStarted] = useState(false);
  const feedStartedRef = useRef(false);
  const [feedSrc, setFeedSrc] = useState("");
  const feedAlt = liveCamUrl
    ? "Live robot camera"
    : "Set NEXT_PUBLIC_LIVE_CAM_URL";

  const actionActive = useCallback((action: DriveAction) => {
    return keyHeld.current[action] || pointerHeld.current[action].size > 0;
  }, []);

  const syncActive = useCallback(() => {
    setActive({
      forward: actionActive("forward"),
      backward: actionActive("backward"),
      strafeLeft: actionActive("strafeLeft"),
      strafeRight: actionActive("strafeRight"),
      rotateLeft: actionActive("rotateLeft"),
      rotateRight: actionActive("rotateRight"),
    });
  }, [actionActive]);

  const currentCommand = useCallback((): DriveCmd => {
    let fwd = 0;
    let strafe = 0;
    let yaw = 0;
    if (actionActive("forward")) fwd += 1;
    if (actionActive("backward")) fwd -= 1;
    if (actionActive("strafeRight")) strafe += 1;
    if (actionActive("strafeLeft")) strafe -= 1;
    // Signs flipped so on-screen Rotate Left/Right match robot yaw.
    if (actionActive("rotateRight")) yaw -= 1;
    if (actionActive("rotateLeft")) yaw += 1;
    return {
      fwd: clamp(fwd, -1, 1),
      strafe: clamp(strafe, -1, 1),
      yaw: clamp(yaw, -1, 1),
      speed: driveSpeed.current,
    };
  }, [actionActive]);

  const pumpDrive = useCallback(async () => {
    if (!driveUrl || inFlight.current || !feedStartedRef.current) return;

    const cmd = desired.current;
    const moving = isMoving(cmd);
    const changed = !cmdsEqual(cmd, lastPosted.current);
    if (!moving && !changed) return;
    if (
      !moving &&
      lastPosted.current.fwd === 0 &&
      lastPosted.current.strafe === 0 &&
      lastPosted.current.yaw === 0 &&
      lastPosted.current.speed === cmd.speed
    ) {
      return;
    }

    inFlight.current = true;
    lastPosted.current = { ...cmd };
    try {
      const body = `V2 ${cmd.fwd.toFixed(3)} ${cmd.strafe.toFixed(3)} ${cmd.yaw.toFixed(3)} ${cmd.speed.toFixed(3)}\n`;
      const res = await fetch(driveUrl, {
        method: "POST",
        body,
        headers: { "Content-Type": "text/plain" },
        mode: "cors",
        cache: "no-store",
      });
      if (res.ok) {
        setStatus(
          `F ${cmd.fwd.toFixed(2)}  S ${cmd.strafe.toFixed(2)}  Y ${cmd.yaw.toFixed(2)}  ×${Math.round(cmd.speed * 100)}%`,
        );
        setStatusError(false);
      } else {
        setStatus(`Drive error ${res.status}`);
        setStatusError(true);
      }
    } catch {
      setStatus("Drive offline");
      setStatusError(true);
    } finally {
      inFlight.current = false;
      const needAgain =
        isMoving(desired.current) ||
        !cmdsEqual(desired.current, lastPosted.current);
      if (needAgain) {
        void pumpDrive();
      }
    }
  }, [driveUrl]);

  useEffect(() => {
    const initial = loadSpeed();
    driveSpeed.current = initial;
    setSpeed(initial);
  }, []);

  const onSpeedChange = (value: number) => {
    driveSpeed.current = value;
    setSpeed(value);
    try {
      localStorage.setItem(SPEED_KEY, String(value));
    } catch {
      /* ignore */
    }
    desired.current = { ...desired.current, speed: value };
    // Only push to the robot once the camera feed is active.
    if (feedStartedRef.current) void pumpDrive();
  };

  useEffect(() => {
    if (!liveCamUrl) {
      setStatus("Camera URL not set");
      setStatusError(true);
    }
    if (!driveUrl) {
      console.warn(
        "Set NEXT_PUBLIC_ROBOT_DRIVE_URL to the robot /drive endpoint",
      );
    }
  }, [liveCamUrl, driveUrl]);

  useEffect(() => {
    const layout = () => {
      const portrait = window.innerHeight >= window.innerWidth;
      document.body.classList.toggle("is-portrait", portrait);

      const shell = videoShellRef.current;
      if (!shell) return;
      const bottom = portrait ? 220 : 140;
      // Full screen width; height follows 16:9, capped by space above controls.
      const availW = document.documentElement.clientWidth;
      const maxH = Math.max(160, window.innerHeight - bottom);
      const fitH = Math.min(maxH, Math.round((availW * 9) / 16));
      shell.style.width = "100%";
      shell.style.height = `${fitH}px`;
    };

    layout();
    window.addEventListener("resize", layout);
    window.addEventListener("orientationchange", layout);
    return () => {
      window.removeEventListener("resize", layout);
      window.removeEventListener("orientationchange", layout);
      document.body.classList.remove("is-portrait");
    };
  }, []);

  useEffect(() => {
    const setKeyAction = (action: DriveAction, pressed: boolean) => {
      keyHeld.current[action] = pressed;
      syncActive();
    };

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.repeat || !feedStartedRef.current) return;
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
          setKeyAction("strafeLeft", true);
          break;
        case "d":
        case "D":
        case "ArrowRight":
          setKeyAction("strafeRight", true);
          break;
        case "q":
        case "Q":
          setKeyAction("rotateLeft", true);
          break;
        case "e":
        case "E":
          setKeyAction("rotateRight", true);
          break;
        default:
          return;
      }
      event.preventDefault();
    };

    const onKeyUp = (event: KeyboardEvent) => {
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
          setKeyAction("strafeLeft", false);
          break;
        case "d":
        case "D":
        case "ArrowRight":
          setKeyAction("strafeRight", false);
          break;
        case "q":
        case "Q":
          setKeyAction("rotateLeft", false);
          break;
        case "e":
        case "E":
          setKeyAction("rotateRight", false);
          break;
      }
    };

    const onBlur = () => {
      for (const a of ACTIONS) {
        keyHeld.current[a] = false;
        pointerHeld.current[a].clear();
      }
      syncActive();
    };

    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    window.addEventListener("blur", onBlur);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("blur", onBlur);
    };
  }, [syncActive]);

  useEffect(() => {
    const id = window.setInterval(() => {
      if (!feedStartedRef.current) {
        desired.current = {
          fwd: 0,
          strafe: 0,
          yaw: 0,
          speed: driveSpeed.current,
        };
        return;
      }
      desired.current = currentCommand();
      void pumpDrive();
    }, 1000 / DRIVE_HZ);
    return () => window.clearInterval(id);
  }, [currentCommand, pumpDrive]);

  const onPointerDown = (
    action: DriveAction,
    event: ReactPointerEvent<HTMLButtonElement>,
  ) => {
    if (!feedStartedRef.current) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    pointerHeld.current[action].add(event.pointerId);
    syncActive();
  };

  const onPointerUp = (
    action: DriveAction,
    event: ReactPointerEvent<HTMLButtonElement>,
  ) => {
    pointerHeld.current[action].delete(event.pointerId);
    syncActive();
  };

  const bind = (action: DriveAction) => ({
    disabled: !feedStarted,
    onPointerDown: (e: ReactPointerEvent<HTMLButtonElement>) =>
      onPointerDown(action, e),
    onPointerUp: (e: ReactPointerEvent<HTMLButtonElement>) =>
      onPointerUp(action, e),
    onPointerCancel: (e: ReactPointerEvent<HTMLButtonElement>) =>
      onPointerUp(action, e),
    onLostPointerCapture: (e: ReactPointerEvent<HTMLButtonElement>) =>
      onPointerUp(action, e),
  });

  const startFeed = () => {
    if (!liveCamUrl) {
      setStatus("Camera URL not set");
      setStatusError(true);
      return;
    }
    feedStartedRef.current = true;
    setFeedStarted(true);
    setFeedSrc(liveCamUrl);
    setStatus("Camera starting…");
    setStatusError(false);
  };

  const onFeedError = () => {
    if (!liveCamUrl || !feedStarted) return;
    setStatus("Camera feed error — retrying…");
    setStatusError(true);
    window.setTimeout(() => {
      const sep = liveCamUrl.includes("?") ? "&" : "?";
      setFeedSrc(`${liveCamUrl}${sep}_=${Date.now()}`);
    }, 1500);
  };

  return (
    <div id="app">
      <div className="stage">
        <div className="video-shell" ref={videoShellRef}>
          {feedStarted && feedSrc ? (
            /* MJPEG stream — next/image is not appropriate for continuous feeds */
            /* eslint-disable-next-line @next/next/no-img-element */
            <img
              className="live-feed"
              src={feedSrc}
              alt={feedAlt}
              decoding="sync"
              onError={onFeedError}
            />
          ) : (
            <button
              type="button"
              className="feed-start"
              onClick={startFeed}
              disabled={!liveCamUrl}
            >
              Start camera
            </button>
          )}
        </div>
      </div>

      <div className={`status-hud${statusError ? " is-error" : ""}`}>
        {status}
      </div>

      <label className="speed-picker">
        <span className="speed-picker-label">Speed</span>
        <select
          value={speed}
          aria-label="Drive speed"
          onChange={(e) => onSpeedChange(Number(e.target.value))}
        >
          {SPEED_OPTIONS.map((opt) => (
            <option key={opt.value} value={opt.value}>
              {opt.label}
            </option>
          ))}
        </select>
      </label>

      <div
        className="controls"
        onContextMenu={(event) => event.preventDefault()}
      >
        <button
          type="button"
          className={`ctrl-drive ctrl-rot-left${active.rotateLeft ? " is-active" : ""}`}
          aria-label="Rotate left"
          {...bind("rotateLeft")}
        >
          <span className="label-full">Rotate Left</span>
          <span className="label-arrow" aria-hidden="true">
            ↺
          </span>
        </button>
        <button
          type="button"
          className={`ctrl-drive ctrl-up${active.forward ? " is-active" : ""}`}
          aria-label="Forward"
          {...bind("forward")}
        >
          <span className="label-full">Forward</span>
          <span className="label-arrow" aria-hidden="true">
            ▲
          </span>
        </button>
        <button
          type="button"
          className={`ctrl-drive ctrl-rot-right${active.rotateRight ? " is-active" : ""}`}
          aria-label="Rotate right"
          {...bind("rotateRight")}
        >
          <span className="label-full">Rotate Right</span>
          <span className="label-arrow" aria-hidden="true">
            ↻
          </span>
        </button>
        <button
          type="button"
          className={`ctrl-drive ctrl-left${active.strafeLeft ? " is-active" : ""}`}
          aria-label="Strafe left"
          {...bind("strafeLeft")}
        >
          <span className="label-full">Strafe Left</span>
          <span className="label-arrow" aria-hidden="true">
            ◀
          </span>
        </button>
        <div className="ctrl-pad" aria-hidden="true" />
        <button
          type="button"
          className={`ctrl-drive ctrl-right${active.strafeRight ? " is-active" : ""}`}
          aria-label="Strafe right"
          {...bind("strafeRight")}
        >
          <span className="label-full">Strafe Right</span>
          <span className="label-arrow" aria-hidden="true">
            ▶
          </span>
        </button>
        <button
          type="button"
          className={`ctrl-drive ctrl-down${active.backward ? " is-active" : ""}`}
          aria-label="Backward"
          {...bind("backward")}
        >
          <span className="label-full">Backward</span>
          <span className="label-arrow" aria-hidden="true">
            ▼
          </span>
        </button>
      </div>
    </div>
  );
}
