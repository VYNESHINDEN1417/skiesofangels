// Flight data recorder for the post-crash replay. Pure TypeScript.
// Samples the aircraft at a fixed rate into one preallocated Float32Array
// (~1.6 KB/s) and plays it back with smooth interpolation.
import type { AircraftState } from "./aircraft";
import type { Quat, V3 } from "./math";

export const REPLAY = {
  hz: 30, // samples per second of sim time
  maxSeconds: 900, // oldest flight data is dropped beyond this
};

// t, pos xyz, quat xyzw, elevator, aileron, rudder, gear, engine
const STRIDE = 13;

export interface Tape {
  data: Float32Array;
  count: number;
  /** Sim time of the first sample; stored times are relative to it. */
  t0: number;
}

export interface ReplayPose {
  pos: V3;
  q: Quat;
  elevator: number;
  aileron: number;
  rudder: number;
  gear: number;
  engine: number;
}

export const createTape = (): Tape => ({
  data: new Float32Array(Math.ceil(REPLAY.hz * REPLAY.maxSeconds) * STRIDE),
  count: 0,
  t0: 0,
});

export function clearTape(tape: Tape) {
  tape.count = 0;
  tape.t0 = 0;
}

export const tapeDuration = (tape: Tape) => (tape.count ? tape.data[(tape.count - 1) * STRIDE]! : 0);
export const tapeTime = (tape: Tape, i: number) => tape.data[i * STRIDE]!;

/** Record a sample if one is due (`force` always records, e.g. the crash frame). */
export function recordSample(tape: Tape, ac: AircraftState, force = false) {
  const d = tape.data;
  if (tape.count === 0) tape.t0 = ac.time;
  const t = ac.time - tape.t0;
  if (tape.count > 0) {
    const last = d[(tape.count - 1) * STRIDE]!;
    if (t <= last) return;
    if (!force && t - last < 1 / REPLAY.hz - 1e-6) return;
  }
  const cap = d.length / STRIDE;
  if (tape.count >= cap) {
    // Drop the oldest half and keep times relative to the new first sample.
    const keep = Math.floor(cap / 2);
    d.copyWithin(0, (cap - keep) * STRIDE, cap * STRIDE);
    tape.count = keep;
    const shift = d[0]!;
    for (let i = 0; i < keep; i++) d[i * STRIDE] = d[i * STRIDE]! - shift;
    tape.t0 += shift;
    return recordSample(tape, ac, force);
  }
  const o = tape.count * STRIDE;
  d[o] = t;
  d[o + 1] = ac.pos.x;
  d[o + 2] = ac.pos.y;
  d[o + 3] = ac.pos.z;
  d[o + 4] = ac.q.x;
  d[o + 5] = ac.q.y;
  d[o + 6] = ac.q.z;
  d[o + 7] = ac.q.w;
  d[o + 8] = ac.elevator;
  d[o + 9] = ac.aileron;
  d[o + 10] = ac.rudder;
  d[o + 11] = ac.gear;
  d[o + 12] = ac.engine;
  tape.count++;
}

/** Index of the last sample at or before `t`. */
export function sampleIndex(tape: Tape, t: number) {
  const d = tape.data;
  let lo = 0;
  let hi = tape.count - 1;
  if (hi <= 0 || t <= 0) return 0;
  if (t >= d[hi * STRIDE]!) return hi;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (d[mid * STRIDE]! <= t) lo = mid;
    else hi = mid;
  }
  return lo;
}

const catmull = (p0: number, p1: number, p2: number, p3: number, u: number) =>
  0.5 * (2 * p1 + (-p0 + p2) * u + (2 * p0 - 5 * p1 + 4 * p2 - p3) * u * u + (-p0 + 3 * p1 - 3 * p2 + p3) * u * u * u);

export const emptyPose = (): ReplayPose => ({
  pos: { x: 0, y: 0, z: 0 },
  q: { x: 0, y: 0, z: 0, w: 1 },
  elevator: 0,
  aileron: 0,
  rudder: 0,
  gear: 1,
  engine: 0,
});

/** Interpolated aircraft pose at replay time `t` (Catmull-Rom position, normalized quaternion blend). */
export function samplePose(tape: Tape, t: number, out: ReplayPose = emptyPose()): ReplayPose {
  const n = tape.count;
  if (n === 0) return out;
  const d = tape.data;
  const i1 = sampleIndex(tape, t);
  const i2 = Math.min(n - 1, i1 + 1);
  const i0 = Math.max(0, i1 - 1);
  const i3 = Math.min(n - 1, i1 + 2);
  const a = i1 * STRIDE;
  const b = i2 * STRIDE;
  const span = d[b]! - d[a]!;
  const u = span > 0 ? Math.min(1, Math.max(0, (t - d[a]!) / span)) : 0;
  const c = (k: number) => catmull(d[i0 * STRIDE + k]!, d[a + k]!, d[b + k]!, d[i3 * STRIDE + k]!, u);
  out.pos.x = c(1);
  out.pos.y = c(2);
  out.pos.z = c(3);
  // Quaternion: shortest-arc normalized lerp (samples are 1/30 s apart).
  const sgn = d[a + 4]! * d[b + 4]! + d[a + 5]! * d[b + 5]! + d[a + 6]! * d[b + 6]! + d[a + 7]! * d[b + 7]! < 0 ? -1 : 1;
  const qx = d[a + 4]! + (sgn * d[b + 4]! - d[a + 4]!) * u;
  const qy = d[a + 5]! + (sgn * d[b + 5]! - d[a + 5]!) * u;
  const qz = d[a + 6]! + (sgn * d[b + 6]! - d[a + 6]!) * u;
  const qw = d[a + 7]! + (sgn * d[b + 7]! - d[a + 7]!) * u;
  const l = Math.hypot(qx, qy, qz, qw) || 1;
  out.q.x = qx / l;
  out.q.y = qy / l;
  out.q.z = qz / l;
  out.q.w = qw / l;
  const lin = (k: number) => d[a + k]! + (d[b + k]! - d[a + k]!) * u;
  out.elevator = lin(8);
  out.aileron = lin(9);
  out.rudder = lin(10);
  out.gear = lin(11);
  out.engine = lin(12);
  return out;
}
