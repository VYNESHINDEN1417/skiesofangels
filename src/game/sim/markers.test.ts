import { describe, expect, it } from "vitest";
import { ENEMY_MARKER_DISTANCE, enemyMarkerVisible } from "./markers";

describe("enemy marker rules", () => {
  it("shows a living on-screen enemy only at or beyond 500 metres", () => {
    expect(ENEMY_MARKER_DISTANCE).toBe(500);
    expect(enemyMarkerVisible(499.9, true, true)).toBe(false);
    expect(enemyMarkerVisible(500, true, true)).toBe(true);
  });

  it("never marks off-screen or destroyed enemies", () => {
    expect(enemyMarkerVisible(7000, false, true)).toBe(false);
    expect(enemyMarkerVisible(7000, true, false)).toBe(false);
  });
});
