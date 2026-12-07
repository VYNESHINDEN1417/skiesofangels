// Virtual pilot: turns a goal (fly towards a point, at a throttle) into stick,
// rudder and throttle for the same flight model the player flies. No canned
// manoeuvres: rolls, pulls and breaks emerge from the physics.
import { bankAngle, type AircraftState, type Controls, type WorldQuery } from "./aircraft";
import { clamp, len, norm, qRotate, qRotateInv, smoothstep, sub, v3, type V3 } from "./math";

/** Pilot feel constants. */
export const PILOT = {
  rollGain: 2.6,
  rollDamp: 0.35,
  pitchGain: 3.5,
  pitchDamp: 0.3,
  /** Seconds of flight path checked for terrain ahead. */
  lookAhead: 6,
  /** Metres above the surface the pilot refuses to go below. */
  floor: 140,
  /** Below this airspeed (m/s) the pilot eases the pull to stay out of a stall. */
  slow: 62,
};

const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

/** Pilot tolerance, not an artificial clamp on the aircraft's physics. */
export const AI_G_LIMIT = { ease: 4.5, max: 6, min: -2.5, recovery: 1.2, settled: 2.2 };
export interface LoadRecovery { remaining: number }

/** Feedback at each physics tick unloads the elevator before the next force calculation. */
export function limitPilotPitch(ac: AircraftState, controls: Controls): Controls {
  if (ac.onGround) return controls;
  const pullCap = clamp((AI_G_LIMIT.max - ac.gLoad) / (AI_G_LIMIT.max - AI_G_LIMIT.ease), -0.25, 1);
  const pushCap = clamp((AI_G_LIMIT.min - ac.gLoad) / 1.5, -1, 0.25);
  return { ...controls, pitch: clamp(controls.pitch, pushCap, pullCap) };
}

/** High load breaks the attack into a short, wings-level recovery along the current heading. */
export function recoverFromLoad(ac: AircraftState, controls: Controls, state: LoadRecovery, world: WorldQuery, dt: number, variation = 0): Controls {
  if (ac.onGround) { state.remaining = 0; return controls; }
  if (ac.gLoad >= AI_G_LIMIT.max || ac.gLoad <= AI_G_LIMIT.min) {
    state.remaining = Math.max(state.remaining, AI_G_LIMIT.recovery + variation);
  }
  const safe = clearance(ac, world);
  // Terrain avoidance takes priority over comfort, including during recovery.
  if (safe.ahead < PILOT.floor || safe.now < PILOT.floor * 0.6) return controls;
  if (state.remaining > 0) {
    if (Math.abs(ac.gLoad) <= AI_G_LIMIT.settled) state.remaining = Math.max(0, state.remaining - dt);
    const f = forwardOf(ac);
    const h = Math.hypot(f.x, f.z);
    const dir = h > 0.01 ? v3(f.x / h, 0, f.z / h) : norm(v3(ac.vel.x, 0, ac.vel.z));
    const level = steer(ac, dir, 0.85, world, false);
    // atan2, unlike asin(bankAngle), also rights an inverted aircraft.
    const up = qRotate(ac.q, v3(0, 1, 0));
    const left = qRotate(ac.q, v3(1, 0, 0));
    level.roll = clamp(-Math.atan2(left.y, up.y) * PILOT.rollGain - ac.w.z * PILOT.rollDamp, -0.55, 0.55);
    return limitPilotPitch(ac, level);
  }
  return limitPilotPitch(ac, controls);
}

/** Height above ground or water at the aircraft and a few seconds ahead (the lower). */
export function clearance(ac: AircraftState, world: WorldQuery) {
  const surf = (x: number, z: number) => Math.max(world.groundHeight(x, z), world.waterLevel);
  const now = ac.pos.y - surf(ac.pos.x, ac.pos.z);
  let ahead = now;
  for (const t of [2, 4, PILOT.lookAhead]) {
    const x = ac.pos.x + ac.vel.x * t;
    const y = ac.pos.y + ac.vel.y * t;
    const z = ac.pos.z + ac.vel.z * t;
    ahead = Math.min(ahead, y - surf(x, z));
  }
  return { now, ahead };
}

/** Escape direction when the ground is close: level the wings and climb along the current track. */
function pullUp(ac: AircraftState): V3 {
  const h = Math.hypot(ac.vel.x, ac.vel.z) || 1;
  return norm(v3(ac.vel.x / h, 0.9, ac.vel.z / h));
}

/**
 * Steers towards a world direction: roll the target into the lift plane and pull,
 * or push for small corrections below the nose; rudder keeps the ball centred and
 * fine-aims once the target is near the nose.
 */
export function steer(ac: AircraftState, dirWorld: V3, throttle: number, world: WorldQuery, aimYaw = true): Controls {
  // Terrain beats everything.
  const c = clearance(ac, world);
  let dir = dirWorld;
  if (c.ahead < PILOT.floor || c.now < PILOT.floor * 0.6) {
    const urgency = smoothstep(PILOT.floor, PILOT.floor * 0.3, Math.min(c.ahead, c.now));
    const up = pullUp(ac);
    dir = norm(v3(dir.x * (1 - urgency) + up.x * 2 * urgency, Math.max(dir.y, 0) + up.y * 2 * urgency, dir.z * (1 - urgency) + up.z * 2 * urgency));
  }

  const d = norm(qRotateInv(ac.q, dir)); // body: +X left, +Y up, +Z forward
  const off = Math.acos(clamp(d.z, -1, 1));
  const p = ac.w.z;
  const qr = -ac.w.x;

  // Roll angle (+ right) that puts the target straight "up" from the pilot's seat.
  const theta = Math.atan2(-d.x, d.y);
  let rollErr = theta;
  let push = false;
  if (d.y < 0 && off < 0.3 && Math.abs(d.x) < -d.y * 0.8) {
    // Slightly below the nose: keep the wings near level and push instead of rolling over.
    rollErr = wrap(theta - Math.PI);
    push = true;
  }
  // Near the nose the roll direction is noisy: blend towards wings level.
  const w = smoothstep(0.03, 0.22, off);
  const roll = clamp((rollErr * w + -bankAngle(ac.q) * (1 - w) * 0.6) * PILOT.rollGain - p * PILOT.rollDamp, -1, 1);

  const pitchErr = Math.atan2(d.y, Math.max(d.z, 0.05));
  const aligned = push ? 1 : Math.max(0.15, Math.cos(clamp(rollErr, -Math.PI / 2, Math.PI / 2)));
  let pitch = (off > 1.2 && !push ? 1 : clamp(pitchErr * PILOT.pitchGain, -0.5, 1)) * aligned - qr * PILOT.pitchDamp;
  // Stay out of the stall: ease off as speed bleeds or the wing starts to stall.
  const slowCap = clamp((ac.airspeed - 38) / (PILOT.slow - 38), 0.15, 1);
  pitch = Math.min(pitch, slowCap) - ac.stall * 2;

  let yaw = ac.beta * 1.5;
  if (aimYaw && off < 0.15) yaw += -d.x * 4;
  return { pitch: clamp(pitch, -1, 1), roll, yaw: clamp(yaw, -1, 1), throttle: clamp(throttle, 0, 1), assist: true };
}

/** Direction from a to b (unit) and the distance. */
export function toward(a: V3, b: V3) {
  const d = sub(b, a);
  const l = len(d) || 1;
  return { dir: v3(d.x / l, d.y / l, d.z / l), dist: l };
}

/** Body forward / right of an aircraft in world space. */
export const forwardOf = (ac: AircraftState) => qRotate(ac.q, v3(0, 0, 1));
export const rightOf = (ac: AircraftState) => qRotate(ac.q, v3(-1, 0, 0));

/** Runway takeoff roll: full power, hold the centreline, rotate at `rotateSpeed`. */
export function takeoff(ac: AircraftState, centreX: number, rotateSpeed: number): Controls {
  const f = forwardOf(ac);
  const heading = Math.atan2(f.x, f.z); // + = pointing towards +X (left of a +Z runway)
  const want = -clamp((ac.pos.x - centreX) * 0.04, -0.15, 0.15);
  const r = -ac.w.y;
  const yaw = clamp((heading - want) * 5 - r * 0.8, -1, 1);
  const pitch = ac.airspeed > rotateSpeed ? 0.55 : 0;
  return { pitch, roll: clamp(-bankAngle(ac.q) * 3 - ac.w.z * 0.5, -1, 1), yaw, throttle: 1, assist: true };
}
