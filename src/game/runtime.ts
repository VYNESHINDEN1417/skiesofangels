// Mutable per-frame state shared between input, the stepper, the scene and the
// HUD. Lives outside React so nothing re-renders at 60 Hz.
import type { AircraftState } from "./sim/aircraft";
import type { Calibration } from "./sim/gyro";
import { resetCombat } from "./sim/combat";
import { MENU_CAM } from "./sim/orbit";
import { clearTape, createTape } from "./sim/replay";
import { useGameUi } from "./settings";
import { parkInHangar, spawnOnRunway } from "./sim/world";

export interface Rig {
  spinner?: (angle: number) => void;
  surfaces?: (elevator: number, aileron: number, rudder: number) => void;
  /** Landing gear legs and doors; 1 = down and locked, 0 = stowed. */
  gear?: (position: number) => void;
}

export const runtime = {
  aircraft: null as AircraftState | null,
  input: {
    pedalLeft: false,
    pedalRight: false,
    fire: false,
    keys: new Set<string>(),
    kbPitch: 0,
    kbRoll: 0,
    yaw: 0,
  },
  gyro: {
    /** Latest filtered tilt angles in degrees (null until the first reading). */
    angles: null as Calibration | null,
    pitch: 0,
    roll: 0,
    lastEventAt: 0,
  },
  /** Swipe-to-orbit offset around the aircraft (radians); double tap zeroes it. */
  orbit: { yaw: 0, pitch: 0 },
  /** Hangar menu camera: orbit around the parked aircraft and zoom distance. */
  menuCam: { yaw: MENU_CAM.yaw, pitch: MENU_CAM.pitch, dist: MENU_CAM.dist },
  rig: {} as Rig,
  /** Point the world streams around (aircraft position). */
  focus: { x: 0, y: 0, z: 0 },
  crashTimer: 0,
  /** Post-crash replay: flight recorder tape, playhead and camera state. */
  replay: {
    tape: createTape(),
    t: 0,
    playing: true,
    speed: 1,
    /** True while the video renderer drives the playhead frame by frame. */
    rendering: false,
    orbit: { yaw: 0, pitch: 0.25, dist: 24 },
    free: { x: 0, y: 0, z: 0, yaw: 0, pitch: 0, moveX: 0, moveY: 0, vert: 0, ready: false },
  },
};

export function getAircraft(): AircraftState {
  // The game opens on the hangar menu, so the first aircraft is the parked one.
  if (!runtime.aircraft) runtime.aircraft = parkInHangar();
  return runtime.aircraft;
}

export function resetAircraft(state?: AircraftState) {
  resetCombat();
  runtime.aircraft = state ?? spawnOnRunway();
  runtime.crashTimer = 0;
  clearTape(runtime.replay.tape);
}

/** After a crash: back to the runway with a fresh flight recording. */
export function respawn() {
  resetAircraft();
  const ui = useGameUi.getState();
  ui.setThrottle(0);
  ui.setCrashed(null);
  ui.setReplay(false);
}

/** Flip the landing gear lever (the sim moves the gear and refuses to raise it on the ground). */
export function toggleGear() {
  const ac = getAircraft();
  if (!ac.crashed) ac.gearDown = !ac.gearDown;
}
