import { describe, expect, it } from "vitest";
import { cloudFragmentOpacity, cloudTerminationOpacity, shouldDissolveCloud } from "./clouds";

describe("cloud carving lifetime", () => {
  it("keeps dragged shards for 16 seconds and starts fading at 7 seconds", () => {
    expect(cloudFragmentOpacity(6.99)).toBe(1);
    expect(cloudFragmentOpacity(7)).toBe(1);
    expect(cloudFragmentOpacity(11.5)).toBeCloseTo(0.5);
    expect(cloudFragmentOpacity(16)).toBe(0);
  });

  it("waits one second, then fades a terminated cloud over eight seconds", () => {
    expect(cloudTerminationOpacity(0)).toBe(1);
    expect(cloudTerminationOpacity(1)).toBe(1);
    expect(cloudTerminationOpacity(5)).toBeCloseTo(0.5);
    expect(cloudTerminationOpacity(9)).toBe(0);
  });

  it("dissolves clouds below 40 percent volume or with only two high-detail puffs left", () => {
    expect(shouldDissolveCloud(100, 40, 4, 6)).toBe(true);
    expect(shouldDissolveCloud(100, 41, 4, 6)).toBe(false);
    expect(shouldDissolveCloud(100, 80, 2, 6)).toBe(true);
    expect(shouldDissolveCloud(100, 80, 2, 4)).toBe(false);
  });
});