// Wingman + enemy flight: spawning, AI decisions, damage. Pure TypeScript.
// Every AI aircraft is flown by the same flight model as the player; profiles other
// than the player's are swapped in only while those aircraft are stepped.
import { steer, takeoff, toward, forwardOf, rightOf } from "./ai";
import { createAircraft, stepAircraft, type AircraftState, type Controls, type WorldQuery } from "./aircraft";
import { applyAirframe, profileGuns, type AircraftType } from "./airframes";
import { bullets, fireGuns, GUN_BORE, GUNS, moveBullets, MUZZLE_SPEED, newGunner, playerGunner, type Bullet, type Gunner, type Team } from "./bullets";
import { dot, len, norm, qRotate, sub, v3, type V3 } from "./math";
import { RUNWAY } from "./terrain";
import { spawnOnRunway } from "./world";

/** Health pools. */
export const HP = { player: 400, wingman: 200, enemy: 100 };
export const ENEMY_COUNT = 4;
export const ENEMY_TYPE: AircraftType = "sanka";
/** Enemies appear this far (m) from the player and wingman. */
export const ENEMY_RANGE = 7000;
/** Damage per round that connects. */
export const DAMAGE = { player: 10, ai: 3, enemy: 2 };
export const WINGMAN_FORMATION = { side: 25, back: 18, above: 3, engageRange: 1200 };
export const ENEMY_GUNNERY = { spread: 0.028, spreadVariation: 0.012, range: 450, burst: 0.25, burstVariation: 0.2, rest: 1.8, restVariation: 1.2 };
/** Hit sphere around each aircraft (m). */
export const HIT_RADIUS = 5;
/** Wingman counts as airborne (enemies may spawn) above this height (m). */
const AIRBORNE_AGL = 60;
const H = 1 / 240;

export type Role = "wingman" | "enemy";
export type Phase = "idle" | "wingman" | "battle";

export interface AiPlane {
  id: number;
  role: Role;
  team: Team;
  type: AircraftType;
  ac: AircraftState;
  hp: number;
  maxHp: number;
  controls: Controls;
  guns: Gunner;
  acc: number;
  firing: boolean;
  /** Id of the aircraft it is chasing (0 = player), or -1. */
  target: number;
  /** Trigger discipline: seconds left in this burst / until the next. */
  burst: number;
  rest: number;
  /** Per-pilot gunnery scatter (rad) and formation slot side. */
  spread: number;
  side: number;
}

/** The player as a combat participant (state lives in runtime). */
interface Blue {
  id: number;
  ac: AircraftState;
  alive: boolean;
}

export const combat = {
  phase: "idle" as Phase,
  playerHp: HP.player,
  wingman: null as AiPlane | null,
  enemies: [] as AiPlane[],
};

let nextId = 1;

export function resetCombat() {
  combat.phase = "idle";
  combat.playerHp = HP.player;
  combat.wingman = null;
  combat.enemies = [];
  bullets.length = 0;
  playerGunner.cooldown = 0;
}

export const playerDown = () => combat.playerHp <= 0;
export const aiPlanes = (): AiPlane[] => (combat.wingman ? [combat.wingman, ...combat.enemies] : combat.enemies);
const isAlive = (p: AiPlane) => p.hp > 0 && !p.ac.crashed;

function makePlane(role: Role, type: AircraftType, ac: AircraftState): AiPlane {
  return {
    id: nextId++,
    role,
    team: role === "wingman" ? "blue" : "red",
    type,
    ac,
    hp: role === "wingman" ? HP.wingman : HP.enemy,
    maxHp: role === "wingman" ? HP.wingman : HP.enemy,
    controls: { pitch: 0, roll: 0, yaw: 0, throttle: 1, assist: true },
    guns: newGunner(),
    acc: 0,
    firing: false,
    target: -1,
    burst: 0,
    rest: Math.random(),
    spread: role === "wingman" ? 0.008 : ENEMY_GUNNERY.spread + Math.random() * ENEMY_GUNNERY.spreadVariation,
    side: 1,
  };
}

/** Wingman on the runway start, identical to the player's aircraft (active airframe). */
export function spawnWingman(type: AircraftType) {
  const s = spawnOnRunway();
  combat.wingman = makePlane("wingman", type, s);
  combat.phase = "wingman";
}

/** Four enemies in a finger-four, ENEMY_RANGE from the centre of the friendly pair, heading for them. */
export function spawnEnemies(centre: V3, world: WorldQuery, bearing = Math.random() * Math.PI * 2) {
  const dx = Math.sin(bearing);
  const dz = Math.cos(bearing);
  const heading = Math.atan2(-dx, -dz); // face back towards the centre (heading 0 = +Z)
  const alt = Math.min(2500, Math.max(500, centre.y + 150));
  // Finger-four offsets: lead, wingman, element lead, element wingman (right, back).
  const slots: [number, number][] = [
    [0, 0],
    [-60, -50],
    [90, -40],
    [150, -90],
  ];
  combat.enemies = slots.slice(0, ENEMY_COUNT).map(([side, back]) => {
    // side/back are in the formation frame: forward = towards the centre, right = pilot's right.
    const fx = -dx;
    const fz = -dz;
    const x = centre.x + dx * ENEMY_RANGE - fz * side + fx * back;
    const z = centre.z + dz * ENEMY_RANGE + fx * side + fz * back;
    const ground = Math.max(world.groundHeight(x, z), world.waterLevel);
    const s = createAircraft(v3(x, Math.max(alt, ground + 350), z), heading, 0, 140);
    s.engine = 1;
    s.gearDown = false;
    s.gear = 0;
    return makePlane("enemy", ENEMY_TYPE, s);
  });
  combat.phase = "battle";
}

function segmentHitsSphere(a: V3, b: V3, c: V3, r: number) {
  const abx = b.x - a.x;
  const aby = b.y - a.y;
  const abz = b.z - a.z;
  const l2 = abx * abx + aby * aby + abz * abz || 1;
  let t = ((c.x - a.x) * abx + (c.y - a.y) * aby + (c.z - a.z) * abz) / l2;
  t = t < 0 ? 0 : t > 1 ? 1 : t;
  const x = a.x + abx * t - c.x;
  const y = a.y + aby * t - c.y;
  const z = a.z + abz * t - c.z;
  return x * x + y * y + z * z < r * r;
}

/** Bullet vs aircraft: friendly rounds pass through friends. */
function bulletHit(player: AircraftState) {
  return (b: Bullet, from: V3, to: V3) => {
    if (b.team === "red" && combat.playerHp > 0 && !player.crashed && segmentHitsSphere(from, to, player.pos, HIT_RADIUS)) {
      combat.playerHp = Math.max(0, combat.playerHp - b.damage);
      return true;
    }
    for (const p of aiPlanes()) {
      if (p.team === b.team || p.id === b.owner || p.hp <= 0 || p.ac.crashed) continue;
      if (segmentHitsSphere(from, to, p.ac.pos, HIT_RADIUS)) {
        p.hp = Math.max(0, p.hp - b.damage);
        return true;
      }
    }
    return false;
  };
}

/** Lead point for guns: where to point so rounds meet the target. */
function gunLead(me: AircraftState, t: AircraftState) {
  const dist = len(sub(t.pos, me.pos));
  const tof = dist / MUZZLE_SPEED;
  return v3(
    t.pos.x + (t.vel.x - me.vel.x) * tof,
    t.pos.y + (t.vel.y - me.vel.y) * tof + 4.9 * tof * tof,
    t.pos.z + (t.vel.z - me.vel.z) * tof,
  );
}

/** Attack (or defend against) a target. Returns controls; sets p.firing. */
function fight(p: AiPlane, target: AircraftState, threats: AircraftState[], world: WorldQuery, dt: number): Controls {
  const me = p.ac;
  const { dir, dist } = toward(me.pos, target.pos);
  // Someone on my tail and in guns range: break hard into him.
  for (const t of threats) {
    const away = toward(t.pos, me.pos);
    if (away.dist < (p.role === "enemy" ? 250 : 550) && dot(forwardOf(t), away.dir) > 0.96 && dot(forwardOf(me), away.dir) > 0.3) {
      p.firing = false;
      return steer(me, norm(sub(t.pos, me.pos)), 1, world, false);
    }
  }
  // Too close: break away to avoid a collision, then come round again.
  if (dist < 70) {
    p.firing = false;
    const r = rightOf(me);
    return steer(me, norm(v3(r.x * p.side + dir.x * -0.3, 0.3, r.z * p.side + dir.z * -0.3)), 1, world, false);
  }
  // Out of energy and no shot: extend in a shallow dive to get speed back.
  const off = Math.acos(Math.min(1, dot(forwardOf(me), dir)));
  if (me.airspeed < 62 && (dist > 300 || off > 0.5)) {
    p.firing = false;
    const f = forwardOf(me);
    const h = Math.hypot(f.x, f.z) || 1;
    return steer(me, norm(v3(f.x / h + dir.x * 0.3, -0.3, f.z / h + dir.z * 0.3)), 1, world, false);
  }
  const lead = dist < 900 ? gunLead(me, target) : v3(target.pos.x + target.vel.x * 2, target.pos.y + target.vel.y * 2, target.pos.z + target.vel.z * 2);
  const aim = norm(sub(lead, me.pos));
  // Closing too fast from behind: chop power so we don't overshoot.
  const closing = dot(sub(me.vel, target.vel), dir);
  const throttle = dist < 300 && closing > 35 ? 0.35 : 1;
  const c = steer(me, aim, throttle, world);

  // Trigger: only with the lead point under the gun line, in short bursts.
  const bore = qRotate(me.q, GUN_BORE);
  const enemy = p.role === "enemy";
  const onTarget = dist < (enemy ? ENEMY_GUNNERY.range : 650) && dot(norm(bore), aim) > Math.cos(0.035 + 4 / Math.max(dist, 1));
  if (p.burst > 0) p.burst -= dt;
  else if (p.rest > 0) p.rest -= dt;
  if (onTarget && p.burst <= 0 && p.rest <= 0) {
    p.burst = enemy ? ENEMY_GUNNERY.burst + Math.random() * ENEMY_GUNNERY.burstVariation : 0.5 + Math.random() * 0.4;
    p.rest = enemy ? ENEMY_GUNNERY.rest + Math.random() * ENEMY_GUNNERY.restVariation : 0.8 + Math.random() * 0.8;
  }
  p.firing = onTarget && p.burst > 0;
  return c;
}

/** Wingman: take off, join on the player's right, engage enemies that come close. */
function flyWingman(p: AiPlane, player: Blue, world: WorldQuery, dt: number): Controls {
  const me = p.ac;
  const agl = me.pos.y - Math.max(world.groundHeight(me.pos.x, me.pos.z), world.waterLevel);
  if (me.onGround || agl < 40) {
    if (agl > 20) me.gearDown = false;
    p.firing = false;
    if (me.onGround) return takeoff(me, RUNWAY.x, 44);
    const f = forwardOf(me);
    const h = Math.hypot(f.x, f.z) || 1;
    return steer(me, norm(v3(f.x / h, 0.14, f.z / h)), 1, world);
  }
  me.gearDown = false;
  // Stay in close escort until an enemy threatens the friendly pair.
  let best: AiPlane | null = null;
  let bestD = WINGMAN_FORMATION.engageRange;
  for (const e of combat.enemies) {
    if (!isAlive(e)) continue;
    const d = Math.min(len(sub(e.ac.pos, me.pos)), player.alive ? len(sub(e.ac.pos, player.ac.pos)) : Infinity);
    if (d < bestD) {
      bestD = d;
      best = e;
    }
  }
  const threats = combat.enemies.filter(isAlive).map((e) => e.ac);
  if (best) {
    p.target = best.id;
    return fight(p, best.ac, threats, world, dt);
  }
  p.target = -1;
  p.firing = false;
  if (!player.alive) {
    // Orbit high over the airfield.
    return steer(me, norm(sub(v3(RUNWAY.x + 600, 700, RUNWAY.z), me.pos)), 0.75, world);
  }
  // Close formation: right and a little behind and above the player.
  const pa = player.ac;
  const pv = Math.hypot(pa.vel.x, pa.vel.y, pa.vel.z);
  const fwd = pv > 20 ? v3(pa.vel.x / pv, pa.vel.y / pv, pa.vel.z / pv) : forwardOf(pa);
  const rh = norm(v3(-fwd.z, 0, fwd.x)); // horizontal right of the flight path
  const slot = v3(pa.pos.x + rh.x * WINGMAN_FORMATION.side - fwd.x * WINGMAN_FORMATION.back, pa.pos.y + WINGMAN_FORMATION.above - fwd.y * WINGMAN_FORMATION.back, pa.pos.z + rh.z * WINGMAN_FORMATION.side - fwd.z * WINGMAN_FORMATION.back);
  const toSlot = sub(slot, me.pos);
  const dist = len(toSlot);
  const aimPt =
    dist > 500
      ? v3(slot.x + pa.vel.x * 3, slot.y + pa.vel.y * 3, slot.z + pa.vel.z * 3)
      : v3(slot.x + fwd.x * 160, slot.y + fwd.y * 160, slot.z + fwd.z * 160);
  const along = dot(toSlot, fwd);
  const relV = dot(sub(pa.vel, me.vel), fwd);
  const throttle = dist > 500 ? 1 : pa.engine + along * 0.012 + relV * 0.04;
  return steer(me, norm(sub(aimPt, me.pos)), throttle, world);
}

function flyEnemy(p: AiPlane, index: number, blues: Blue[], world: WorldQuery, dt: number): Controls {
  const alive = blues.filter((b) => b.alive);
  if (!alive.length) {
    p.firing = false;
    p.target = -1;
    return steer(p.ac, norm(sub(v3(RUNWAY.x, 900, RUNWAY.z), p.ac.pos)), 0.8, world);
  }
  // First two go for the player, the other two for the wingman; switch when one is down.
  const preferred = blues[index < 2 ? 0 : 1];
  const t = preferred && preferred.alive ? preferred : alive[0];
  if (!t) return { pitch: 0, roll: 0, yaw: 0, throttle: 0.8, assist: true };
  p.target = t.id;
  return fight(p, t.ac, alive.map((b) => b.ac), world, dt);
}

/** Shot-down aircraft: controls shot away, engine dead, rolling towards the ground. */
const DEAD: Controls = { pitch: 0.35, roll: 1, yaw: 0.4, throttle: 0, assist: false };

/**
 * One frame of combat: spawn triggers, AI pilots, AI physics, all guns and hits.
 * `firing` is the player's trigger. The player's own physics is stepped by the caller.
 */
export function stepCombat(
  dt: number,
  player: AircraftState,
  playerType: AircraftType,
  firing: boolean,
  world: WorldQuery,
  surface: (x: number, z: number) => number,
) {
  const playerAlive = combat.playerHp > 0 && !player.crashed;
  const agl = player.pos.y - surface(player.pos.x, player.pos.z);

  // ---- Spawn triggers -------------------------------------------------
  if (combat.phase === "idle" && playerAlive && !player.onGround && agl > 8 && player.airspeed > 35) {
    spawnWingman(playerType);
  }
  const wm = combat.wingman;
  if (combat.phase === "wingman" && playerAlive && !player.onGround && agl > 30) {
    const wmUp = wm && !wm.ac.onGround && wm.ac.pos.y - surface(wm.ac.pos.x, wm.ac.pos.z) > AIRBORNE_AGL;
    if (wmUp && wm && isAlive(wm)) {
      const c = wm && isAlive(wm)
        ? v3((player.pos.x + wm.ac.pos.x) / 2, (player.pos.y + wm.ac.pos.y) / 2, (player.pos.z + wm.ac.pos.z) / 2)
        : v3(player.pos.x, player.pos.y, player.pos.z);
      spawnEnemies(c, world);
    }
  }

  // ---- Pilots -----------------------------------------------------------
  const playerBlue: Blue = { id: 0, ac: player, alive: playerAlive };
  const blues: Blue[] = [playerBlue];
  if (wm) blues.push({ id: wm.id, ac: wm.ac, alive: isAlive(wm) });
  if (wm && !wm.ac.crashed) wm.controls = wm.hp > 0 ? flyWingman(wm, playerBlue, world, dt) : DEAD;
  combat.enemies.forEach((e, i) => {
    if (e.ac.crashed) return;
    e.controls = e.hp > 0 ? flyEnemy(e, i, blues, world, dt) : DEAD;
    if (e.hp <= 0) e.firing = false;
  });
  if (wm && wm.hp <= 0) wm.firing = false;

  // ---- Physics: same flight model, each type's profile swapped in ---------
  const planes = aiPlanes();
  const types = new Set(planes.map((p) => p.type));
  for (const type of types) {
    const swap = type !== playerType;
    if (swap) applyAirframe(type);
    for (const p of planes) {
      if (p.type !== type || p.ac.crashed) continue;
      p.acc += dt;
      while (p.acc >= H) {
        stepAircraft(p.ac, p.controls, world, H);
        p.acc -= H;
        if (p.ac.crashed) break;
      }
    }
    if (swap) applyAirframe(playerType);
  }

  // ---- Guns ---------------------------------------------------------------
  moveBullets(dt, surface, bulletHit(player));
  fireGuns(playerGunner, dt, firing && playerAlive, player, GUNS, "blue", 0, DAMAGE.player);
  for (const p of planes) {
    if (p.ac.crashed) continue;
    fireGuns(p.guns, dt, p.firing && p.hp > 0, p.ac, profileGuns(p.type), p.team, p.id, p.role === "enemy" ? DAMAGE.enemy : DAMAGE.ai, p.spread);
  }
}

export const enemiesLeft = () => combat.enemies.filter((e) => e.hp > 0 && !e.ac.crashed).length;
