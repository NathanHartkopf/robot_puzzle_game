"use client";

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from "react";

type DriveAction = "forward" | "backward" | "left" | "right";

const DRIVE_HZ = 15;
const DRIVE_SPEED = 0.55;
const ACTIONS: DriveAction[] = ["forward", "backward", "left", "right"];

function clamp(v: number, lo: number, hi: number) {
  return Math.min(hi, Math.max(lo, v));
}

function isMoving(cmd: { left: number; right: number }) {
  return Math.abs(cmd.left) > 1e-3 || Math.abs(cmd.right) > 1e-3;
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
    left: new Set(),
    right: new Set(),
  });
  const keyHeld = useRef<Record<DriveAction, boolean>>({
    forward: false,
    backward: false,
    left: false,
    right: false,
  });
  const desired = useRef({ left: 0, right: 0 });
  const lastPosted = useRef({ left: NaN, right: NaN });
  const inFlight = useRef(false);

  const [active, setActive] = useState<Record<DriveAction, boolean>>({
    forward: false,
    backward: false,
    left: false,
    right: false,
  });
  const [status, setStatus] = useState(
    driveUrl ? "Drive: connecting…" : "Drive URL not set",
  );
  const [statusError, setStatusError] = useState(!driveUrl);
  const [feedSrc, setFeedSrc] = useState(liveCamUrl);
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
      left: actionActive("left"),
      right: actionActive("right"),
    });
  }, [actionActive]);

  const currentCommand = useCallback(() => {
    let throttle = 0;
    let turn = 0;
    if (actionActive("forward")) throttle += 1;
    if (actionActive("backward")) throttle -= 1;
    if (actionActive("right")) turn += 1;
    if (actionActive("left")) turn -= 1;
    return {
      left: clamp((throttle - turn) * DRIVE_SPEED, -1, 1),
      right: clamp((throttle + turn) * DRIVE_SPEED, -1, 1),
    };
  }, [actionActive]);

  const pumpDrive = useCallback(async () => {
    if (!driveUrl || inFlight.current) return;

    const cmd = desired.current;
    const moving = isMoving(cmd);
    const changed =
      cmd.left !== lastPosted.current.left ||
      cmd.right !== lastPosted.current.right;
    if (!moving && !changed) return;
    if (
      !moving &&
      lastPosted.current.left === 0 &&
      lastPosted.current.right === 0
    ) {
      return;
    }

    inFlight.current = true;
    lastPosted.current = { left: cmd.left, right: cmd.right };
    try {
      const body = `V1 ${cmd.left.toFixed(3)} ${cmd.right.toFixed(3)}\n`;
      const res = await fetch(driveUrl, {
        method: "POST",
        body,
        headers: { "Content-Type": "text/plain" },
        mode: "cors",
        cache: "no-store",
      });
      if (res.ok) {
        setStatus(
          `Drive L ${cmd.left.toFixed(2)}  R ${cmd.right.toFixed(2)}`,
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
        desired.current.left !== lastPosted.current.left ||
        desired.current.right !== lastPosted.current.right;
      if (needAgain) {
        void pumpDrive();
      }
    }
  }, [driveUrl]);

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
      const bottom = portrait ? 200 : 120;
      const availW = window.innerWidth;
      const availH = Math.max(160, window.innerHeight - bottom);
      shell.style.width = `${availW}px`;
      shell.style.height = `${availH}px`;
      shell.style.setProperty("--video-w", `${availW}px`);
      shell.style.setProperty("--video-h", `${availH}px`);
    };

    layout();
    window.addEventListener("resize", layout);
    return () => {
      window.removeEventListener("resize", layout);
      document.body.classList.remove("is-portrait");
    };
  }, []);

  useEffect(() => {
    const setKeyAction = (action: DriveAction, pressed: boolean) => {
      keyHeld.current[action] = pressed;
      syncActive();
    };

    const onKeyDown = (event: KeyboardEvent) => {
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
          setKeyAction("left", false);
          break;
        case "d":
        case "D":
        case "ArrowRight":
          setKeyAction("right", false);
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
      desired.current = currentCommand();
      void pumpDrive();
    }, 1000 / DRIVE_HZ);
    return () => window.clearInterval(id);
  }, [currentCommand, pumpDrive]);

  const onPointerDown = (
    action: DriveAction,
    event: ReactPointerEvent<HTMLButtonElement>,
  ) => {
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

  const onFeedError = () => {
    if (!liveCamUrl) return;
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
          {/* MJPEG stream — next/image is not appropriate for continuous feeds */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            className="live-feed"
            src={feedSrc || undefined}
            alt={feedAlt}
            decoding="async"
            onError={onFeedError}
          />
        </div>
      </div>

      <div className={`status-hud${statusError ? " is-error" : ""}`}>
        {status}
      </div>

      <div
        className="controls"
        onContextMenu={(event) => event.preventDefault()}
      >
        <button
          type="button"
          className={`ctrl-drive ctrl-up${active.forward ? " is-active" : ""}`}
          aria-label="Forward"
          onPointerDown={(e) => onPointerDown("forward", e)}
          onPointerUp={(e) => onPointerUp("forward", e)}
          onPointerCancel={(e) => onPointerUp("forward", e)}
          onLostPointerCapture={(e) => onPointerUp("forward", e)}
        >
          <span className="label-full">Forward</span>
          <span className="label-arrow" aria-hidden="true">
            ▲
          </span>
        </button>
        <button
          type="button"
          className={`ctrl-drive ctrl-left${active.left ? " is-active" : ""}`}
          aria-label="Rotate left"
          onPointerDown={(e) => onPointerDown("left", e)}
          onPointerUp={(e) => onPointerUp("left", e)}
          onPointerCancel={(e) => onPointerUp("left", e)}
          onLostPointerCapture={(e) => onPointerUp("left", e)}
        >
          <span className="label-full">Rotate Left</span>
          <span className="label-arrow" aria-hidden="true">
            ◀
          </span>
        </button>
        <div className="ctrl-pad" aria-hidden="true" />
        <button
          type="button"
          className={`ctrl-drive ctrl-right${active.right ? " is-active" : ""}`}
          aria-label="Rotate right"
          onPointerDown={(e) => onPointerDown("right", e)}
          onPointerUp={(e) => onPointerUp("right", e)}
          onPointerCancel={(e) => onPointerUp("right", e)}
          onLostPointerCapture={(e) => onPointerUp("right", e)}
        >
          <span className="label-full">Rotate Right</span>
          <span className="label-arrow" aria-hidden="true">
            ▶
          </span>
        </button>
        <button
          type="button"
          className={`ctrl-drive ctrl-down${active.backward ? " is-active" : ""}`}
          aria-label="Backward"
          onPointerDown={(e) => onPointerDown("backward", e)}
          onPointerUp={(e) => onPointerUp("backward", e)}
          onPointerCancel={(e) => onPointerUp("backward", e)}
          onLostPointerCapture={(e) => onPointerUp("backward", e)}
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
