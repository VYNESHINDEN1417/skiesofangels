// Gun rounds (visual only; no targets yet).
import type { AircraftState } from "./aircraft";
import { qRotate, v3, type V3 } from "./math";

export interface Bullet {
  pos: V3;
  vel: V3;
  /** Muzzle position at the moment of firing (world space): the smoke trail starts here. */
  origin: V3;
  /** Seconds since the round left the barrel. */
  age: number;
  life: number;
}

export const MAX_BULLETS = 160;
const MUZZLE_SPEED = 880; // m/s
const FIRE_INTERVAL = 1 / 18; // s between tracer pairs
/** Muzzle positions in body space; swapped in place by applyAirframe. */
export const GUNS: V3[] = [v3(2.75, -0.3, 0.9), v3(-2.75, -0.3, 0.9), v3(3.1, -0.28, 0.75), v3(-3.1, -0.28, 0.75)];

export const bullets: Bullet[] = [];
let cooldown = 0;
let gunIndex = 0;

export function updateBullets(
  dt: number,
  firing: boolean,
  ac: AircraftState | null,
  surface: (x: number, z: number) => number,
) {
  // Move rounds already in flight.
  for (let i = bullets.length - 1; i >= 0; i--) {
    const b = bullets[i]!;
    b.life -= dt;
    b.age += dt;
    b.vel.y -= 9.81 * dt;
    b.pos.x += b.vel.x * dt;
    b.pos.y += b.vel.y * dt;
    b.pos.z += b.vel.z * dt;
    if (b.life <= 0 || b.pos.y < surface(b.pos.x, b.pos.z)) bullets.splice(i, 1);
  }

  // Fire new rounds from the barrels at the aircraft's current pose; each is
  // advanced only by the part of the frame since it was fired (sub-frame timing).
  cooldown -= dt;
  if (firing && ac && !ac.crashed) {
    while (cooldown <= 0) {
      const late = Math.min(-cooldown, dt);
      cooldown += FIRE_INTERVAL;
      for (let k = 0; k < 2; k++) {
        const g = GUNS[gunIndex++ % GUNS.length]!;
        const p = qRotate(ac.q, g);
        const f = qRotate(ac.q, v3(0, 0.012, 1));
        const origin = { x: ac.pos.x + p.x, y: ac.pos.y + p.y, z: ac.pos.z + p.z };
        const vel = { x: ac.vel.x + f.x * MUZZLE_SPEED, y: ac.vel.y + f.y * MUZZLE_SPEED, z: ac.vel.z + f.z * MUZZLE_SPEED };
        const b: Bullet = {
          origin,
          pos: { x: origin.x + vel.x * late, y: origin.y + vel.y * late, z: origin.z + vel.z * late },
          vel,
          age: late,
          life: 1.8 - late,
        };
        if (bullets.length >= MAX_BULLETS) bullets.shift();
        bullets.push(b);
      }
    }
  } else if (cooldown < 0) cooldown = 0;
}
