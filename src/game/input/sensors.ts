// Browser-side input wiring: tilt sensor, keyboard, first-tap fullscreen.
import { useEffect } from "react";
import { runtime, toggleGear } from "../runtime";
import { useGameUi, useSettings } from "../settings";
import { gravityInScreen, lowPass, tiltAngles, type Vec } from "../sim/gyro";

type PermissionFn = () => Promise<"granted" | "denied">;
const getPermissionFn = (): PermissionFn | null => {
  if (typeof window === "undefined" || typeof DeviceOrientationEvent === "undefined") return null;
  const fn = (DeviceOrientationEvent as unknown as { requestPermission?: PermissionFn }).requestPermission;
  return typeof fn === "function" ? fn.bind(DeviceOrientationEvent) : null;
};

let permission: "unknown" | "granted" | "denied" = "unknown";
let listeners: (() => void)[] = [];

/** Must be called from a user gesture (tap) on iOS. */
export async function requestGyroPermission() {
  const fn = getPermissionFn();
  if (!fn) {
    permission = "granted";
  } else {
    try {
      permission = (await fn()) === "granted" ? "granted" : "denied";
    } catch {
      permission = "denied";
    }
  }
  listeners.forEach((l) => l());
}

const screenAngle = () => {
  const o = window.screen?.orientation?.angle;
  if (typeof o === "number") return o;
  const legacy = (window as unknown as { orientation?: number }).orientation;
  return typeof legacy === "number" ? legacy : 0;
};

/** Ramp so a fresh sensor or recalibration never jerks the aircraft. */
export const gyroRamp = { start: 0 };
export function restartGyroRamp() {
  gyroRamp.start = performance.now();
}

export function useTiltSensor() {
  const enabled = useSettings((s) => s.gyroEnabled);
  const setSensor = useGameUi((s) => s.setSensor);

  useEffect(() => {
    let disposed = false;
    let cleanup = () => {};

    const start = () => {
      cleanup();
      runtime.gyro.pitch = 0;
      runtime.gyro.roll = 0;
      if (!enabled) {
        setSensor("disabled");
        return;
      }
      if (typeof window === "undefined" || typeof DeviceOrientationEvent === "undefined") {
        setSensor("unavailable");
        return;
      }
      if (getPermissionFn() && permission !== "granted") {
        setSensor(permission === "denied" ? "denied" : "needs-permission");
        return;
      }
      setSensor("checking");
      const filtered: Vec = { x: 0, y: 0, z: 0 };
      let have = false;
      let lastT = 0;
      const onOrient = (e: DeviceOrientationEvent) => {
        if (e.beta == null || e.gamma == null) return;
        const g = gravityInScreen(e.beta, e.gamma, screenAngle());
        const now = performance.now();
        if (!have) {
          Object.assign(filtered, g);
          have = true;
          restartGyroRamp();
          setSensor("active");
          const st = useSettings.getState();
          if (!st.calibration) st.set({ calibration: tiltAngles(g) });
        } else {
          const dt = Math.min(0.1, Math.max(0.001, (now - lastT) / 1000));
          filtered.x = lowPass(filtered.x, g.x, dt, 0.05);
          filtered.y = lowPass(filtered.y, g.y, dt, 0.05);
          filtered.z = lowPass(filtered.z, g.z, dt, 0.05);
        }
        lastT = now;
        runtime.gyro.angles = tiltAngles(filtered);
        runtime.gyro.lastEventAt = now;
      };
      window.addEventListener("deviceorientation", onOrient);
      const timer = window.setTimeout(() => {
        if (!disposed && !have) setSensor("unavailable");
      }, 1800);
      cleanup = () => {
        window.removeEventListener("deviceorientation", onOrient);
        window.clearTimeout(timer);
        runtime.gyro.angles = null;
      };
    };

    listeners.push(start);
    start();
    return () => {
      disposed = true;
      listeners = listeners.filter((l) => l !== start);
      cleanup();
    };
  }, [enabled, setSensor]);
}

const GAME_KEYS = new Set([
  "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Space",
  "KeyW", "KeyA", "KeyS", "KeyD", "KeyQ", "KeyE", "KeyR", "KeyF", "ShiftLeft", "ControlLeft",
]);

export function useKeyboard() {
  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement) return;
      if (useGameUi.getState().inMenu) return;
      if (e.code === "Escape" || e.code === "KeyP") {
        const ui = useGameUi.getState();
        ui.setPaused(!ui.paused);
        return;
      }
      if (e.code === "KeyG" && !e.repeat) {
        if (!useGameUi.getState().paused) toggleGear();
        return;
      }
      if (GAME_KEYS.has(e.code)) e.preventDefault();
      runtime.input.keys.add(e.code);
    };
    const up = (e: KeyboardEvent) => runtime.input.keys.delete(e.code);
    const blur = () => runtime.input.keys.clear();
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    window.addEventListener("blur", blur);
    return () => {
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
      window.removeEventListener("blur", blur);
    };
  }, []);
}

/** On phones, the first tap asks for the tilt sensor, fullscreen and a landscape lock. */
export function useFirstTap() {
  useEffect(() => {
    const onTap = () => {
      window.removeEventListener("pointerdown", onTap, true);
      if (permission !== "granted" && getPermissionFn()) void requestGyroPermission();
      const coarse = window.matchMedia?.("(pointer: coarse)").matches;
      if (!coarse) return;
      const el = document.documentElement;
      const lock = () => {
        const o = window.screen?.orientation as ScreenOrientation & { lock?: (o: string) => Promise<void> };
        o?.lock?.("landscape").catch(() => {});
      };
      if (el.requestFullscreen && !document.fullscreenElement) {
        el.requestFullscreen({ navigationUI: "hide" }).then(lock).catch(() => {});
      } else lock();
    };
    window.addEventListener("pointerdown", onTap, true);
    return () => window.removeEventListener("pointerdown", onTap, true);
  }, []);
}
