// Selectable aircraft. Each profile overrides the shared AIRFRAME constants and
// swaps the wheel and crash-point layout in place, so the one flight model flies both.
import { AIRFRAME, CRASH_POINTS, WHEELS } from "./aircraft";
import { v3, type V3 } from "./math";

export type AircraftType = "p51" | "j7w";

export const AIRCRAFT_NAMES: Record<AircraftType, string> = {
  p51: "P-51D Mustang",
  j7w: "J7W1 Shinden",
};

interface Profile {
  airframe: Partial<typeof AIRFRAME>;
  wheels: typeof WHEELS;
  crash: V3[];
}

const copyWheels = (w: typeof WHEELS) => w.map((x) => ({ ...x, r: { ...x.r } }));

/** Snapshot of the default (P-51) values, taken before anything is mutated. */
const P51: Profile = {
  airframe: { ...AIRFRAME },
  wheels: copyWheels(WHEELS),
  crash: CRASH_POINTS.map((p) => ({ ...p })),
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

const PROFILES: Record<AircraftType, Profile> = { p51: P51, j7w: J7W };

export function applyAirframe(type: AircraftType) {
  const p = PROFILES[type] ?? P51;
  Object.assign(AIRFRAME, P51.airframe, p.airframe);
  WHEELS.splice(0, WHEELS.length, ...copyWheels(p.wheels));
  CRASH_POINTS.splice(0, CRASH_POINTS.length, ...p.crash.map((c) => ({ ...c })));
}
