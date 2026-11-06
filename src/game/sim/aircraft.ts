// 6-DOF flight model for the P-51. Pure TypeScript: no React, no three.js.
//
// Body axes (same as the glTF model): +Z forward (nose), +Y up, +X left wing.
// Conventional rates: p = roll (+ right wing down), q = pitch (+ nose up),
// r = yaw (+ nose right). Mapping to body angular velocity w:
//   p = w.z, q = -w.x, r = -w.y
import {
  add,
  addScaled,
  clamp,
  cross,
  dot,
  len,
  moveTowards,
  norm,
  qFromAxisAngle,
  qIntegrate,
  qRotate,
  qRotateInv,
  scale,
  smoothstep,
  sub,
  v3,
  type Quat,
  type V3,
} from "./math";

/** Feel / airframe constants. Tune these, not the model. */
export const AIRFRAME = {
  mass: 3800, // kg (lighter than a real P-51 so loops and turns are tighter)
  wingArea: 21.65, // m^2
  span: 11.28, // m
  chord: 2.0, // m (mean aerodynamic chord)
  inertia: { pitch: 9000, yaw: 15000, roll: 6000 }, // kg m^2
  // Engine & propeller
  power: 2.45e6, // W at full throttle: level top speed ~450 mph (~390 kt) at sea level
  propEfficiency: 0.85,
  staticThrust: 16000, // N
  engineSpool: 2.5, // 1/s throttle response
  // Lift / drag
  CL0: -0.1, // with the high three-point attitude, sets liftoff at ~85 kt
  CLalpha: 5.5, // per rad
  CLmax: 2.0,
  CLmin: -1.5,
  CD0: 0.019,
  inducedK: 0.068,
  // Pitch
  Cm0: 0.086, // trims to ~190 kt with the stick centred
  Cm_alpha: -1.2, // stiff pitch stability: crisp, no porpoising
  Cm_q: -30, // strong pitch damping: no porpoising after a pull
  Cm_elevator: 0.42, // per unit stick: pitch damping keeps a full-stick loop just under the stall
  Cm_stall: -0.12, // nose-down pitch break once the wing stalls
  // Roll
  Cl_aileron: 0.075, // ~160 deg/s full-stick roll rate at 200 kt
  Cl_p: -0.5,
  Cl_beta: -0.02, // weak dihedral: the wings hold whatever bank the pilot sets
  Cl_r: 0.12,
  // Yaw
  Cn_beta: 0.03, // weak weathercock: the nose keeps the heading the rudder gave it
  Cn_r: -1.5, // heavy yaw damping: no fishtailing
  Cn_p: -0.02, // adverse yaw from roll rate
  Cn_aileron: -0.002, // adverse yaw from aileron
  Cn_rudder: 0.013,
  CY_beta: -6, // strong side force: the flight path follows the nose, so sideslip dies out fast
  propDiskArea: 9.1, // m^2 (3.4 m propeller)
  tailInSlipstream: 0.25, // share of the slipstream that reaches the tail surfaces
  // Control surface actuator speed (units/s)
  surfaceRate: 5,
};

export const GEAR = {
  spring: 200000,
  damper: 22000,
  rolling: 0.025,
  brake: 0.32,
  lateral: 0.9,
  cornering: 6, // tyre side force per radian of slip, as a multiple of load
  tailSteer: 0.35, // rad at full pedal
  maxSinkRate: 7, // m/s — harder touchdowns break the gear
  cycleTime: 4, // s for the gear to fully retract or extend
  dragCD: 0.016, // extra drag coefficient with the gear fully down
};

/** Contact points in body space (metres from centre of gravity). */
/** steer: 1 = tail wheel, -1 = nose wheel, 0 = fixed. Mutated in place by applyAirframe. */
export const WHEELS: { r: V3; steer: number; brake: boolean }[] = [
  { r: v3(1.6, -2.0, 0.78), steer: 0, brake: true },
  { r: v3(-1.6, -2.0, 0.78), steer: 0, brake: true },
  { r: v3(0, -0.62, -3.81), steer: 1, brake: false },
];

/** Airframe points that must never touch the ground. */
export const CRASH_POINTS: V3[] = [
  v3(0, 0.03, 3.72), // spinner
  v3(5.64, -0.2, -0.79), // left wingtip
  v3(-5.64, -0.2, -0.79), // right wingtip
  v3(0, 1.76, -5.65), // fin top
  v3(0, -1.08, -1.58), // belly scoop
  v3(0, 1.02, -1.18), // canopy
  v3(0, 0.2, -5.4), // tail cone
];

export const STALL_ALPHA = (AIRFRAME.CLmax - AIRFRAME.CL0) / AIRFRAME.CLalpha; // P-51: ~0.38 rad (21.9°)
// Live values follow the active airframe.
const stallPos = () => (AIRFRAME.CLmax - AIRFRAME.CL0) / AIRFRAME.CLalpha;
const stallNeg = () => (AIRFRAME.CLmin - AIRFRAME.CL0) / AIRFRAME.CLalpha;

export interface Controls {
  pitch: number; // -1..1, + nose up
  roll: number; // -1..1, + right
  yaw: number; // -1..1, + right
  throttle: number; // 0..1
  assist: boolean;
}

export interface AircraftState {
  pos: V3;
  vel: V3;
  q: Quat;
  w: V3; // body angular velocity (rad/s)
  engine: number; // spooled throttle 0..1
  elevator: number; // actual surface positions -1..1
  aileron: number;
  rudder: number;
  propAngle: number;
  time: number;
  // Derived each step (read-only outside the sim)
  airspeed: number; // m/s true airspeed
  alpha: number;
  beta: number;
  stall: number; // 0..1 how deep into the stall
  gLoad: number;
  onGround: boolean;
  crashed: string | null;
  /** Landing gear: selected position (pilot's lever) and actual position, 1 = down and locked. */
  gearDown: boolean;
  gear: number;
}

export interface WorldQuery {
  groundHeight(x: number, z: number): number;
  groundNormal(x: number, z: number): V3;
  isWater(x: number, z: number): boolean;
  waterLevel: number;
}

export function airDensity(altitude: number) {
  return 1.225 * Math.exp(-Math.max(0, altitude) / 8500);
}

/** Lift coefficient over the full angle-of-attack range (incl. inverted). */
export function liftCoefficient(alpha: number): number {
  const a = Math.atan2(Math.sin(alpha), Math.cos(alpha));
  const { CL0, CLalpha, CLmax, CLmin } = AIRFRAME;
  const STALL_ALPHA = stallPos();
  const STALL_ALPHA_NEG = stallNeg();
  const flat = 0.8 * Math.sin(2 * a);
  if (a >= STALL_ALPHA_NEG && a <= STALL_ALPHA) return CL0 + CLalpha * a;
  if (a > STALL_ALPHA) {
    const t = smoothstep(STALL_ALPHA, STALL_ALPHA + 0.15, a);
    return CLmax * (1 - t) + flat * t;
  }
  const t = smoothstep(STALL_ALPHA_NEG, STALL_ALPHA_NEG - 0.15, a);
  return CLmin * (1 - t) + flat * t;
}

/** 0 when the wing is flying, 1 when fully stalled. */
export function stallAmount(alpha: number): number {
  const a = Math.atan2(Math.sin(alpha), Math.cos(alpha));
  const STALL_ALPHA = stallPos();
  const STALL_ALPHA_NEG = stallNeg();
  if (a > 0) return smoothstep(STALL_ALPHA - 0.02, STALL_ALPHA + 0.12, a);
  return smoothstep(STALL_ALPHA_NEG + 0.02, STALL_ALPHA_NEG - 0.12, a);
}

export function dragCoefficient(alpha: number, CL: number, beta: number, gear = 0): number {
  const s = Math.sin(alpha);
  const ss = Math.sin(stallPos());
  return (
    AIRFRAME.CD0 +
    GEAR.dragCD * gear +
    AIRFRAME.inducedK * Math.min(CL * CL, 2.6) +
    1.3 * Math.max(0, s * s - ss * ss) +
    0.5 * Math.sin(beta) ** 2
  );
}

export function propThrust(throttle: number, airspeed: number) {
  const { power, propEfficiency, staticThrust } = AIRFRAME;
  return throttle * Math.min(staticThrust, (power * propEfficiency) / Math.max(airspeed, 1));
}

export function createAircraft(pos: V3, heading = 0, pitch = 0, speed = 0): AircraftState {
  const qYaw = qFromAxisAngle(v3(0, 1, 0), heading);
  const qPitch = qFromAxisAngle(v3(1, 0, 0), -pitch);
  const q = (() => {
    // q = yaw * pitch
    const a = qYaw;
    const b = qPitch;
    return {
      w: a.w * b.w - a.x * b.x - a.y * b.y - a.z * b.z,
      x: a.w * b.x + a.x * b.w + a.y * b.z - a.z * b.y,
      y: a.w * b.y - a.x * b.z + a.y * b.w + a.z * b.x,
      z: a.w * b.z + a.x * b.y - a.y * b.x + a.z * b.w,
    };
  })();
  const fwd = qRotate(q, v3(0, 0, 1));
  return {
    pos: { ...pos },
    vel: scale(fwd, speed),
    q,
    w: v3(),
    engine: 0,
    elevator: 0,
    aileron: 0,
    rudder: 0,
    propAngle: 0,
    time: 0,
    airspeed: speed,
    alpha: 0,
    beta: 0,
    stall: 0,
    gLoad: 1,
    onGround: false,
    crashed: null,
    gearDown: true,
    gear: 1,
  };
}

/** Bank angle in radians (+ right wing down), from orientation. */
export function bankAngle(q: Quat) {
  const right = qRotate(q, v3(-1, 0, 0));
  return Math.asin(clamp(-right.y, -1, 1));
}

const G = 9.81;

/** Advance the aircraft by dt seconds (call at a fixed rate, e.g. 240 Hz). */
export function stepAircraft(s: AircraftState, c: Controls, world: WorldQuery, dt: number) {
  if (s.crashed) return;
  const A = AIRFRAME;
  s.time += dt;

  // --- Atmosphere & air-relative velocity -------------------------------
  const rho = airDensity(s.pos.y);
  const vb = qRotateInv(s.q, s.vel);
  const V = len(vb);
  const qbar = 0.5 * rho * V * V;
  const alpha = V > 0.5 ? Math.atan2(-vb.y, vb.z) : 0;
  const beta = V > 0.5 ? Math.asin(clamp(-vb.x / V, -1, 1)) : 0;
  const stall = stallAmount(alpha);

  const p = s.w.z;
  const qr = -s.w.x;
  const r = -s.w.y;

  // --- Controls: optional assist adds to (never replaces) pilot input ----
  let pitchCmd = c.pitch;
  let rollCmd = c.roll;
  let yawCmd = c.yaw;
  if (c.assist && !s.onGround && V > 25) {
    // Roll: damp the roll rate only. Never levels the wings: the bank the pilot sets is held.
    const rollFree = 1 - Math.min(1, Math.abs(c.roll) / 0.15);
    rollCmd += clamp(-p * 0.25, -0.3, 0.3) * rollFree;
    const yawFree = 1 - Math.min(1, Math.abs(c.yaw) / 0.15);
    yawCmd += clamp(beta * 0.5, -0.3, 0.3) * yawFree;
    const pitchFree = 1 - Math.min(1, Math.abs(c.pitch) / 0.15);
    pitchCmd += clamp(-qr * 0.12, -0.2, 0.2) * pitchFree;
  } else if (c.assist && s.onGround) {
    // Tail-draggers want to ground-loop; assist damps yaw rate with rudder.
    const yawFree = 1 - Math.min(1, Math.abs(c.yaw) / 0.15);
    yawCmd += clamp(beta * 6 - r * 1.5, -1, 1) * yawFree;
  }
  const rate = A.surfaceRate * dt;
  s.elevator = moveTowards(s.elevator, clamp(pitchCmd, -1, 1), rate);
  s.aileron = moveTowards(s.aileron, clamp(rollCmd, -1, 1), rate);
  s.rudder = moveTowards(s.rudder, clamp(yawCmd, -1, 1), rate);
  s.engine += (clamp(c.throttle, 0, 1) - s.engine) * (1 - Math.exp(-A.engineSpool * dt));
  // Weight on wheels locks the gear down, so it only retracts once airborne.
  s.gear = moveTowards(s.gear, s.gearDown || s.onGround ? 1 : 0, dt / GEAR.cycleTime);

  // --- Aerodynamic forces (body frame) -----------------------------------
  const F = v3();
  const CL = liftCoefficient(alpha);
  const CD = dragCoefficient(alpha, CL, beta, s.gear);
  if (V > 0.5) {
    const vh = scale(vb, 1 / V);
    // lift is perpendicular to the airflow, in the plane of symmetry
    const liftDir = norm(v3(0, vh.z, -vh.y));
    addScaled(F, liftDir, qbar * A.wingArea * CL);
    addScaled(F, vh, -qbar * A.wingArea * CD);
    // side force opposes sideslip (+right force = -X)
    F.x -= qbar * A.wingArea * A.CY_beta * beta;
  }
  const thrust = propThrust(s.engine, Math.max(0, vb.z));
  F.z += thrust;

  // --- Aerodynamic moments (conventional L, M, N) -------------------------
  const qS = qbar * A.wingArea;
  // Slipstream over the tail (momentum theory: dq = T / disc area) — strong
  // when slow at high power, a small bonus at cruise speed.
  const qCtrl = qbar + (A.tailInSlipstream * thrust) / A.propDiskArea;
  const dampRoll = 0.25 * rho * V * A.wingArea * A.span * A.span;
  const dampPitch = 0.25 * rho * V * A.wingArea * A.chord * A.chord;
  const Clp = A.Cl_p + 0.45 * stall; // wing loses roll damping in a stall
  const buffet = stall * 0.015 * Math.sin(s.time * 7.3) * Math.sin(s.time * 2.1);
  const L =
    qS * A.span * (A.Cl_aileron * s.aileron * (1 - 0.5 * stall) + A.Cl_beta * Math.sin(beta) + buffet) +
    dampRoll * (Clp * p + A.Cl_r * r);
  const M =
    qS * A.chord * (A.Cm0 + A.Cm_alpha * Math.sin(alpha) + A.Cm_stall * stall * Math.sign(alpha)) +
    qCtrl * A.wingArea * A.chord * A.Cm_elevator * s.elevator +
    dampPitch * A.Cm_q * qr;
  const N =
    qS * A.span * (A.Cn_beta * Math.sin(beta) + A.Cn_aileron * s.aileron) +
    qCtrl * A.wingArea * A.span * A.Cn_rudder * s.rudder +
    dampRoll * (A.Cn_r * r + A.Cn_p * p);

  const torque = v3(-M, -N, L);

  // --- World forces ----------------------------------------------------
  const Fw = qRotate(s.q, F);
  const aeroUpG = (F.y) / (A.mass * G);
  Fw.y -= A.mass * G;

  // --- Ground contact --------------------------------------------------
  s.onGround = false;
  const ground = world.groundHeight(s.pos.x, s.pos.z);
  if (s.pos.y - Math.max(ground, 0) < 16) {
    const wWorld = qRotate(s.q, s.w);
    const torqueWorld = v3();
    for (const wheel of WHEELS) {
      let local = wheel.r;
      const rw = qRotate(s.q, local);
      const pw = add(s.pos, rw);
      const h = world.groundHeight(pw.x, pw.z);
      const depth = h - pw.y;
      if (depth <= 0) continue;
      if (s.gear < 0.98) {
        // Stowed wheels sit inside the wings; a half-extended leg folds on contact.
        if (s.gear > 0.3) {
          s.crashed = "Landing gear collapsed";
          return;
        }
        continue;
      }
      if (world.isWater(pw.x, pw.z)) {
        s.crashed = "Ditched in the water";
        return;
      }
      const n = world.groundNormal(pw.x, pw.z);
      const vc = add(s.vel, cross(wWorld, rw));
      const vn = dot(vc, n);
      if (-vn > GEAR.maxSinkRate) {
        s.crashed = "Landing gear collapsed";
        return;
      }
      s.onGround = true;
      const Fn = Math.max(0, GEAR.spring * depth - GEAR.damper * vn);
      const steer = s.rudder * GEAR.tailSteer * wheel.steer;
      local = v3(Math.sin(steer), 0, Math.cos(steer));
      let fwd = qRotate(s.q, local);
      fwd = norm(sub(fwd, scale(n, dot(fwd, n))));
      const side = cross(n, fwd);
      const vf = dot(vc, fwd);
      const vs = dot(vc, side);
      const braking = wheel.brake && c.throttle < 0.03;
      const muF = braking ? GEAR.brake : GEAR.rolling;
      const Ff = -clamp(vf * 9000, -muF * Fn, muF * Fn);
      const slip = Math.atan2(vs, Math.max(Math.abs(vf), 3));
      const Fs = -clamp(slip * GEAR.cornering * Fn, -GEAR.lateral * Fn, GEAR.lateral * Fn);
      const Fc = add(add(scale(n, Fn), scale(fwd, Ff)), scale(side, Fs));
      addScaled(Fw, Fc, 1);
      addScaled(torqueWorld, cross(rw, Fc), 1);
    }
    const tb = qRotateInv(s.q, torqueWorld);
    addScaled(torque, tb, 1);

    for (const cp of CRASH_POINTS) {
      const pw = add(s.pos, qRotate(s.q, cp));
      const surf = Math.max(world.groundHeight(pw.x, pw.z), world.waterLevel);
      if (pw.y < surf) {
        s.crashed = world.isWater(pw.x, pw.z)
          ? "Ditched in the water"
          : s.gear < 0.3 && cp === CRASH_POINTS[4]
            ? "Belly landing — the gear was up"
            : "Crashed into the terrain";
        return;
      }
    }
  }

  // --- Integrate (semi-implicit Euler) -----------------------------------
  const I = A.inertia;
  const Ix = I.pitch;
  const Iy = I.yaw;
  const Iz = I.roll;
  const w = s.w;
  // Euler's equations with gyroscopic coupling: I dw = tau - w x (I w)
  const gx = w.y * (Iz * w.z) - w.z * (Iy * w.y);
  const gy = w.z * (Ix * w.x) - w.x * (Iz * w.z);
  const gz = w.x * (Iy * w.y) - w.y * (Ix * w.x);
  w.x += ((torque.x - gx) / Ix) * dt;
  w.y += ((torque.y - gy) / Iy) * dt;
  w.z += ((torque.z - gz) / Iz) * dt;

  addScaled(s.vel, Fw, dt / A.mass);
  addScaled(s.pos, s.vel, dt);
  s.q = qIntegrate(s.q, w, dt);

  s.propAngle = (s.propAngle + (8 + s.engine * 140) * dt) % (Math.PI * 2);
  s.airspeed = V;
  s.alpha = alpha;
  s.beta = beta;
  s.stall = V > 8 && !s.onGround ? stall : 0;
  s.gLoad = aeroUpG;

  if (!Number.isFinite(s.pos.x + s.pos.y + s.pos.z + s.vel.x + s.w.x + s.q.w)) {
    s.crashed = "Simulation reset";
  }
}

/** Speed helpers */
export const MS_TO_KNOTS = 1.943844;
export const toKnots = (ms: number) => ms * MS_TO_KNOTS;
