import { describe, expect, it } from "vitest";
import { RUNWAY } from "./terrain";
import {
  createAircraft,
  bankAngle,
  liftCoefficient,
  STALL_ALPHA,
  stepAircraft,
  toKnots,
  type AircraftState,
  type Controls,
  type WorldQuery,
} from "./aircraft";
import { DEFAULT_CALIBRATION, gravityInScreen, tiltAngles, tiltToStick } from "./gyro";
import { qRotate, v3 } from "./math";
import { spawnInAir, spawnOnRunway, WORLD } from "./world";

const H = 1 / 240;
const run = (s: AircraftState, secs: number, c: (s: AircraftState) => Partial<Controls>, world: WorldQuery = WORLD) => {
  for (let t = 0; t < secs; t += H) {
    stepAircraft(s, { pitch: 0, roll: 0, yaw: 0, throttle: 1, assist: false, ...c(s) }, world, H);
    if (s.crashed) break;
  }
};
// open sky far above everything, for pure aerodynamics checks
const SKY: WorldQuery = { groundHeight: () => -1e4, groundNormal: () => v3(0, 1, 0), isWater: () => false, waterLevel: -1e4 };

describe("airspeed units", () => {
  it("shows knots: 100 m/s is 194 kt", () => {
    expect(Math.round(toKnots(100))).toBe(194);
  });
});

describe("stall", () => {
  it("loses lift past the critical angle of attack", () => {
    expect(liftCoefficient(STALL_ALPHA + 0.25)).toBeLessThan(liftCoefficient(STALL_ALPHA) * 0.6);
  });
});

describe("aerobatics emerge from physics", () => {
  it("full aileron rolls a complete 360 without being forced upright", () => {
    const s = spawnInAir(3000, 130);
    let turned = 0;
    let last = bankAngle(s.q);
    let wentInverted = false;
    for (let t = 0; t < 4; t += H) {
      stepAircraft(s, { pitch: 0.1, roll: 1, yaw: 0, throttle: 1, assist: true }, SKY, H);
      const up = qRotate(s.q, v3(0, 1, 0));
      if (up.y < -0.9) wentInverted = true;
      const b = bankAngle(s.q);
      turned += Math.abs(b - last);
      last = b;
    }
    expect(wentInverted).toBe(true);
    expect(turned).toBeGreaterThan(Math.PI); // bank swept through every quadrant
  });

  it("can hold inverted flight with forward stick", () => {
    const s = spawnInAir(3000, 140);
    run(s, 1.4, () => ({ roll: 1 }), SKY);
    run(s, 0.6, (st) => ({ roll: -st.w.z * 0.5 }), SKY);
    const startAlt = s.pos.y;
    run(s, 6, (st) => ({ pitch: -0.45, roll: -st.w.z * 0.5 }), SKY);
    const up = qRotate(s.q, v3(0, 1, 0));
    expect(up.y).toBeLessThan(-0.3); // still upside down
    expect(s.pos.y).toBeGreaterThan(startAlt - 150); // not falling out of the sky
  });

  it("pulling back from fast level flight goes over the top (loop)", () => {
    const s = spawnInAir(3000, 160);
    let minUpY = 1;
    run(s, 8, (st) => {
      minUpY = Math.min(minUpY, qRotate(st.q, v3(0, 1, 0)).y);
      return { pitch: 0.6 };
    }, SKY);
    expect(minUpY).toBeLessThan(-0.8);
  });
});

describe("takeoff", () => {
  it("gets airborne from the runway at full power", () => {
    const s = spawnOnRunway();
    const startY = s.pos.y;
    // simple pilot: tail up early, then hold ~8° nose-up attitude
    run(s, 40, (st) => {
      const nose = Math.asin(qRotate(st.q, v3(0, 0, 1)).y);
      if (st.airspeed < 40) return { pitch: -0.4 };
      return { pitch: Math.max(-1, Math.min(1, (0.14 - nose) * 3 - st.w.x * -0.5)) };
    });
    expect(s.crashed).toBeNull();
    expect(s.pos.y - startY).toBeGreaterThan(50);
  });
});

describe("landing", () => {
  it("touches down on the runway and brakes to a stop at idle", () => {
    const s = createAircraft({ x: 0, y: RUNWAY.height + 45, z: -1600 }, 0, 0.05, 62);
    s.engine = 0.3;
    let touched = false;
    for (let t = 0; t < 70 && !s.crashed; t += H) {
      const agl = s.pos.y - RUNWAY.height;
      let pitch = Math.max(-1, Math.min(1, ((agl > 8 ? -3.5 : -1.2) - s.vel.y) * 0.08 + (agl < 8 ? 0.12 : 0) + s.w.x * 0.4));
      if (s.onGround) {
        touched = true;
        pitch = 0.3;
      }
      stepAircraft(s, { pitch, roll: 0, yaw: 0, throttle: touched ? 0 : 0.28, assist: true }, WORLD, H);
    }
    expect(s.crashed).toBeNull();
    expect(touched).toBe(true);
    expect(s.airspeed).toBeLessThan(1);
    expect(Math.abs(s.pos.z)).toBeLessThan(RUNWAY.halfLength);
  });
});

describe("tilt controls", () => {
  // Landscape (screen angle 90): phone held like a steering wheel, tilted 35° back.
  const neutral = tiltAngles(gravityInScreen(0, -35, 90));

  it("reads the calibrated neutral as zero input", () => {
    const stick = tiltToStick(neutral, neutral, 1, 2);
    expect(stick.pitch).toBe(0);
    expect(stick.roll).toBe(0);
  });

  it("tilting the top of the phone toward you pitches the nose up", () => {
    const back = tiltAngles(gravityInScreen(0, -55, 90));
    expect(tiltToStick(back, neutral, 1, 2).pitch).toBeGreaterThan(0.5);
  });

  it("turning the phone clockwise rolls right", () => {
    const right = tiltAngles(gravityInScreen(20, -35, 90));
    const stick = tiltToStick(right, neutral, 1, 2);
    expect(stick.roll).toBeGreaterThan(0.5);
    expect(Math.abs(stick.pitch)).toBeLessThan(0.1);
  });

  it("ignores movement inside the dead zone", () => {
    const tiny = { pitch: neutral.pitch + 1.5, roll: neutral.roll - 1.5 };
    expect(tiltToStick(tiny, neutral, 1, 2)).toEqual({ pitch: 0, roll: 0 });
  });

  it("higher sensitivity gives more deflection for the same tilt", () => {
    const tilt = { pitch: neutral.pitch + 10, roll: 0 };
    expect(tiltToStick(tilt, neutral, 2, 2).pitch).toBeGreaterThan(tiltToStick(tilt, neutral, 1, 2).pitch);
  });

  it("defaults to a 35° neutral before calibration", () => {
    expect(DEFAULT_CALIBRATION.pitch).toBe(35);
  });
});
