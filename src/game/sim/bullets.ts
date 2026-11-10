// Gun rounds for every aircraft. Pure TypeScript: the combat system decides what a hit does.
import type { AircraftState } from "./aircraft";
import { qRotate, v3, type V3 } from "./math";

export type Team = "blue" | "red";

export interface Bullet {
  pos: V3;
  vel: V3;
  /** Muzzle position at the moment of firing (world space): the smoke trail starts here. */
  origin: V3;
  /** Seconds since the round left the barrel. */
  age: number;
  life: number;
  team: Team;
  /** Id of the aircraft that fired it (0 = player) so it never hits its own shooter. */
  owner: number;
  damage: number;
}

/** One aircraft's trigger state: time to the next pair and which barrel fires next. */
export interface Gunner {
  cooldown: number;
  index: number;
}

export const MAX_BULLETS = 400;
export const MUZZLE_SPEED = 880; // m/s
const FIRE_INTERVAL = 1 / 18; // s between tracer pairs
/** Bore line in body space: guns point a hair below the fuselage axis. */
export const GUN_BORE = v3(0, -0.01, 1);
/** Muzzle positions in body space; swapped in place by applyAirframe. */
export const GUNS: V3[] = [v3(2.75, -0.3, 0.9), v3(-2.75, -0.3, 0.9), v3(3.1, -0.28, 0.75), v3(-3.1, -0.28, 0.75)];

export const bullets: Bullet[] = [];
export const newGunner = (): Gunner => ({ cooldown: 0, index: 0 });
export const playerGunner = newGunner();

export function clearBullets() {
  bullets.length = 0;
  playerGunner.cooldown = 0;
}

/**
 * Moves rounds already in flight. `hit` gets each round's path this frame
 * (from -> to) and returns true when it struck something (the round is removed).
 */
export function moveBullets(
  dt: number,
  surface: (x: number, z: number) => number,
  hit?: (b: Bullet, from: V3, to: V3) => boolean,
) {
  const from = v3();
  for (let i = bullets.length - 1; i >= 0; i--) {
    const b = bullets[i]!;
    b.life -= dt;
    b.age += dt;
    from.x = b.pos.x;
    from.y = b.pos.y;
    from.z = b.pos.z;
    b.vel.y -= 9.81 * dt;
    b.pos.x += b.vel.x * dt;
    b.pos.y += b.vel.y * dt;
    b.pos.z += b.vel.z * dt;
    if (b.life <= 0 || b.pos.y < surface(b.pos.x, b.pos.z) || (hit && hit(b, from, b.pos))) bullets.splice(i, 1);
  }
}

/**
 * Fires new rounds from `guns` (body space) at the aircraft's current pose; each is
 * advanced only by the part of the frame since it was fired (sub-frame timing).
 * `spread` (rad) scatters rounds for less-than-perfect AI gunnery.
 */
export function fireGuns(
  g: Gunner,
  dt: number,
  firing: boolean,
  ac: AircraftState,
  guns: V3[],
  team: Team,
  owner: number,
  damage: number,
  spread = 0,
) {
  g.cooldown -= dt;
  if (!firing || ac.crashed) {
    if (g.cooldown < 0) g.cooldown = 0;
    return;
  }
  while (g.cooldown <= 0) {
    const late = Math.min(-g.cooldown, dt);
    g.cooldown += FIRE_INTERVAL;
    for (let k = 0; k < 2; k++) {
      const gun = guns[g.index++ % guns.length]!;
      const p = qRotate(ac.q, gun);
      const bore = spread
        ? v3(GUN_BORE.x + (Math.random() - 0.5) * 2 * spread, GUN_BORE.y + (Math.random() - 0.5) * 2 * spread, 1)
        : GUN_BORE;
      const f = qRotate(ac.q, bore);
      const origin = { x: ac.pos.x + p.x, y: ac.pos.y + p.y, z: ac.pos.z + p.z };
      const vel = { x: ac.vel.x + f.x * MUZZLE_SPEED, y: ac.vel.y + f.y * MUZZLE_SPEED, z: ac.vel.z + f.z * MUZZLE_SPEED };
      if (bullets.length >= MAX_BULLETS) bullets.shift();
      bullets.push({
        origin,
        pos: { x: origin.x + vel.x * late, y: origin.y + vel.y * late, z: origin.z + vel.z * late },
        vel,
        age: late,
        life: 1.8 - late,
        team,
        owner,
        damage,
      });
    }
  }
}

/** Player-only guns (used until the combat system is wired into the game loop). */
export function updateBullets(
  dt: number,
  firing: boolean,
  ac: AircraftState | null,
  surface: (x: number, z: number) => number,
) {
  moveBullets(dt, surface);
  if (ac) fireGuns(playerGunner, dt, firing, ac, GUNS, "blue", 0, 10);
}
