import { afterAll, describe, expect, it } from "vitest";
import {
  AIRFRAME,
  airDensity,
  createAircraft,
  dragCoefficient,
  propThrust,
  stepAircraft,
  toKnots,
  WHEELS,
  type WorldQuery,
} from "./aircraft";
import { applyAirframe } from "./airframes";
import { GUNS } from "./bullets";
import { qRotate, v3 } from "./math";
import { groundAttitude } from "./world";

const flat: WorldQuery = { groundHeight: () => 0, groundNormal: () => v3(0, 1, 0), isWater: () => false, waterLevel: -100 };
const DT = 1 / 240;

function levelTopSpeedKt() {
  let best = 0;
  for (let V = 60; V < 300; V += 0.25) {
    const q = 0.5 * airDensity(0) * V * V;
    const S = AIRFRAME.wingArea;
    const CL = (AIRFRAME.mass * 9.81) / (q * S);
    const a = (CL - AIRFRAME.CL0) / AIRFRAME.CLalpha;
    if (propThrust(1, V) > q * S * dragCoefficient(a, CL, 0, 0)) best = V;
  }
  return toKnots(best);
}

function liftoffKt() {
  const s = createAircraft(v3(0, 0, 0), 0, groundAttitude(), 0);
  s.pos.y = -qRotate(s.q, WHEELS[0]!.r).y + 0.02;
  s.onGround = true;
  let air = 0;
  let v = 0;
  for (let i = 0; i < 240 * 60; i++) {
    stepAircraft(s, { pitch: s.airspeed > 30 ? 1 : 0, roll: 0, yaw: 0, throttle: 1, assist: true }, flat, DT);
    if (s.crashed) throw new Error(s.crashed);
    air = s.onGround ? 0 : air + 1;
    if (air === 1) v = toKnots(s.airspeed);
    if (air > 240) return v;
  }
  return Infinity;
}

/** Full-stick pull from level flight: radius of the flight path (m). */
function pullRadius(kt: number) {
  const s = createAircraft(v3(0, 1500, 0), 0, 0, kt / 1.943844);
  s.engine = 1;
  s.gearDown = false;
  s.gear = 0;
  let rate = 0;
  let speed = 0;
  let n = 0;
  for (let i = 0; i < 480; i++) {
    stepAircraft(s, { pitch: 1, roll: 0, yaw: 0, throttle: 1, assist: true }, flat, DT);
    if (i > 120) {
      rate += -s.w.x;
      speed += s.airspeed;
      n++;
    }
  }
  return speed / n / (rate / n);
}

describe("Rostock Sanka Mk. B", () => {
  afterAll(() => applyAirframe("p51"));

  it("tops out at about 430 kt in level flight", () => {
    applyAirframe("sanka");
    expect(levelTopSpeedKt()).toBeGreaterThan(425);
    expect(levelTopSpeedKt()).toBeLessThan(435);
  });

  it("lifts off at about 82 kt", () => {
    applyAirframe("sanka");
    const v = liftoffKt();
    expect(v).toBeGreaterThan(79);
    expect(v).toBeLessThan(85);
  });

  it("turns about 13% wider than the P-51 with full stick", () => {
    applyAirframe("p51");
    const p51 = (pullRadius(200) + pullRadius(300)) / 2;
    applyAirframe("sanka");
    const sanka = (pullRadius(200) + pullRadius(300)) / 2;
    expect(sanka / p51).toBeGreaterThan(1.09);
    expect(sanka / p51).toBeLessThan(1.17);
  });

  it("fires from four cannons low on the nose, two each side", () => {
    applyAirframe("sanka");
    expect(GUNS).toHaveLength(4);
    expect(GUNS.filter((g) => g.x > 0)).toHaveLength(2);
    expect(GUNS.filter((g) => g.x < 0)).toHaveLength(2);
    for (const g of GUNS) {
      expect(g.y).toBeLessThan(0); // below the centreline
      expect(g.z).toBeGreaterThan(2); // forward, on the nose
    }
  });
});
