import { describe, expect, it } from "vitest";
import { ORBIT, orbitDrag, orbitFollow } from "./orbit";

describe("camera orbit", () => {
  it("swiping moves the camera around the aircraft and clamps how far over/under it goes", () => {
    const o = orbitDrag({ yaw: 0, pitch: 0 }, 100, 0);
    expect(o.yaw).toBeCloseTo(-100 * ORBIT.radPerPx);
    expect(orbitDrag({ yaw: 0, pitch: 0 }, 0, 10000).pitch).toBe(ORBIT.pitchMax);
    expect(orbitDrag({ yaw: 0, pitch: 0 }, 0, -10000).pitch).toBe(ORBIT.pitchMin);
  });

  it("after a double tap resets the target, the view glides back to default", () => {
    let shown = { yaw: 2.5, pitch: 0.8 };
    for (let i = 0; i < 120; i++) shown = orbitFollow(shown, { yaw: 0, pitch: 0 }, 1 / 60);
    expect(Math.abs(shown.yaw)).toBeLessThan(0.01);
    expect(Math.abs(shown.pitch)).toBeLessThan(0.01);
  });

  it("glides the short way round when crossing behind the aircraft", () => {
    const next = orbitFollow({ yaw: 3.1, pitch: 0 }, { yaw: -3.1, pitch: 0 }, 1 / 60);
    expect(next.yaw).toBeGreaterThan(3.1);
  });
});
