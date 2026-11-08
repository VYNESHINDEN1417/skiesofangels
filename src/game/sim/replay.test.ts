import { describe, expect, it } from "vitest";
import { createAircraft } from "./aircraft";
import { clearTape, createTape, recordSample, REPLAY, samplePose, tapeDuration } from "./replay";

describe("flight replay recorder", () => {
  it("records at 30 Hz and plays back the flown path", () => {
    const tape = createTape();
    const ac = createAircraft({ x: 0, y: 500, z: 0 }, 0, 0, 100);
    for (let i = 0; i <= 240 * 4; i++) {
      ac.time = i / 240;
      ac.pos.z = 100 * ac.time; // straight line at 100 m/s
      recordSample(tape, ac);
    }
    expect(tape.count).toBeGreaterThanOrEqual(4 * REPLAY.hz);
    expect(tape.count).toBeLessThanOrEqual(4 * REPLAY.hz + 2);
    expect(tapeDuration(tape)).toBeCloseTo(4, 1);
    expect(samplePose(tape, 2.01).pos.z).toBeCloseTo(201, 0);
    clearTape(tape);
    expect(tapeDuration(tape)).toBe(0);
  });

  it("keeps the newest flight when the tape is full", () => {
    const tape = createTape();
    const ac = createAircraft({ x: 0, y: 500, z: 0 }, 0, 0, 100);
    const total = REPLAY.maxSeconds + 60;
    for (let i = 0; i <= total * REPLAY.hz; i++) {
      ac.time = i / REPLAY.hz;
      ac.pos.z = ac.time;
      recordSample(tape, ac);
    }
    const end = samplePose(tape, tapeDuration(tape)).pos.z;
    expect(end).toBeCloseTo(total, 0);
  });
});
