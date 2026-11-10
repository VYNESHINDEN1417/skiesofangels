// Selectable aircraft. Each profile overrides the shared AIRFRAME constants and
// swaps the wheel and crash-point layout in place, so the one flight model flies both.
import { AIRFRAME, CRASH_POINTS, WHEELS } from "./aircraft";
import { GUNS } from "./bullets";
import { v3, type V3 } from "./math";

export type AircraftType = "p51" | "j7w" | "sanka";

export const AIRCRAFT_NAMES: Record<AircraftType, string> = {
  p51: "P-51D Mustang",
  j7w: "J7W1 Shinden",
  sanka: "Sanka Mk. B",
};

interface Profile {
  airframe: Partial<typeof AIRFRAME>;
  wheels: typeof WHEELS;
  crash: V3[];
  /** Muzzle positions in body space; defaults to the P-51 wing guns. */
  guns?: V3[];
}

const copyWheels = (w: typeof WHEELS) => w.map((x) => ({ ...x, r: { ...x.r } }));

/** Snapshot of the default (P-51) values, taken before anything is mutated. */
const P51: Profile = {
  airframe: { ...AIRFRAME },
  wheels: copyWheels(WHEELS),
  crash: CRASH_POINTS.map((p) => ({ ...p })),
  guns: GUNS.map((g) => ({ ...g })),
};

/**
 * Kyushu J7W1: canard pusher, tricycle gear, sits level on the ground.
 * Higher CL0 (level ground attitude) with Cm0 re-trimmed to the same ~190 kt cruise.
 */
const J7W: Profile = {
  airframe: { power: 2.6e6, staticThrust: 17000, CL0: 0.15, Cm0: 0.032 },
  wheels: [
    { r: v3(1.5, -2.6, -0.9), steer: 0, brake: true },
    { r: v3(-1.5, -2.6, -0.9), steer: 0, brake: true },
    { r: v3(0, -2.6, 2.4), steer: -1, brake: false },
  ],
  crash: [
    v3(0, -0.05, 4.75), // nose
    v3(5.55, -0.2, -1.9), // left wingtip
    v3(-5.55, -0.2, -1.9), // right wingtip
    v3(0, -1.55, -4.45), // lowest propeller tip
    v3(0, -0.62, 0.5), // belly (index 4: belly-landing message)
    v3(0, 0.95, 0.3), // canopy
    v3(2.0, 1.1, -2.5), // fin tops
    v3(-2.0, 1.1, -2.5),
    v3(2.0, -1.05, -2.3), // fin bottoms
    v3(-2.0, -1.05, -2.3),
  ],
};

/**
 * Rostock Sanka Mk. B (user's model): canard pusher with contra-rotating props
 * (no torque), tricycle gear, four cannons low on the nose.
 * Tuned for 430 kt top speed, ~82 kt liftoff and a 13% wider full-stick turn than the P-51.
 * Body space: model metres with the CG at (0, 3.55, -0.9) of the original file.
 */
const SANKA: Profile = {
  airframe: { power: 3.28e6, staticThrust: 17000, CL0: 0.15, Cm0: 0.032, Cm_elevator: 0.4, tailInSlipstream: 0 },
  wheels: [
    { r: v3(1.34, -1.83, -0.38), steer: 0, brake: true },
    { r: v3(-1.34, -1.83, -0.38), steer: 0, brake: true },
    { r: v3(0, -1.83, 3.21), steer: -1, brake: false },
    // Small bumper wheels under the fins catch over-rotation on takeoff and landing.
    { r: v3(2.03, -1.6, -1.27), steer: 0, brake: false },
    { r: v3(-2.03, -1.6, -1.27), steer: 0, brake: false },
  ],
  crash: [
    v3(0, 0.05, 5.43), // nose
    v3(4.1, -0.5, -1.67), // left wingtip
    v3(-4.1, -0.5, -1.67), // right wingtip
    v3(0, -0.98, -2.53), // lowest propeller tip
    v3(0, -0.4, 1.23), // belly (index 4: belly-landing message)
    v3(0, 0.75, 1.53), // canopy
    v3(2.03, 1.14, -1.27), // fin tops
    v3(-2.03, 1.14, -1.27),
    v3(2.03, -1.4, -1.27), // fin roots above the bumper wheels
    v3(-2.03, -1.4, -1.27),
  ],
  guns: [v3(0.355, -0.24, 2.68), v3(-0.355, -0.24, 2.68), v3(0.38, -0.135, 3.14), v3(-0.38, -0.135, 3.14)],
};

const PROFILES: Record<AircraftType, Profile> = { p51: P51, j7w: J7W, sanka: SANKA };

export function applyAirframe(type: AircraftType) {
  const p = PROFILES[type] ?? P51;
  Object.assign(AIRFRAME, P51.airframe, p.airframe);
  WHEELS.splice(0, WHEELS.length, ...copyWheels(p.wheels));
  CRASH_POINTS.splice(0, CRASH_POINTS.length, ...p.crash.map((c) => ({ ...c })));
  const guns = p.guns ?? P51.guns!;
  GUNS.splice(0, GUNS.length, ...guns.map((g) => ({ ...g })));
}

/** Muzzle positions (body space) for a type, without touching the active airframe. */
export function profileGuns(type: AircraftType): V3[] {
  return (PROFILES[type] ?? P51).guns ?? P51.guns!;
}
