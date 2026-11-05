import type { WorldQuery } from "./aircraft";
import { createAircraft, WHEELS } from "./aircraft";
import { qRotate, v3 } from "./math";
import { groundHeight, groundNormal, isWaterAt, RUNWAY, WATER_LEVEL } from "./terrain";

export const WORLD: WorldQuery = {
  groundHeight,
  groundNormal,
  isWater: isWaterAt,
  waterLevel: WATER_LEVEL,
};

/** Tail-dragger resting attitude: both mains and the tail wheel on the ground. */
export const GROUND_ATTITUDE = Math.atan2(
  WHEELS[2]!.r.y - WHEELS[0]!.r.y,
  WHEELS[0]!.r.z - WHEELS[2]!.r.z,
);

/** Aircraft parked at the start of the runway, engine idling, facing +Z. */
export function spawnOnRunway() {
  const z = RUNWAY.z - RUNWAY.halfLength + 70;
  const s = createAircraft(v3(RUNWAY.x, 0, z), 0, GROUND_ATTITUDE, 0);
  const main = qRotate(s.q, WHEELS[0]!.r);
  s.pos.y = RUNWAY.height - main.y + 0.02;
  s.onGround = true;
  return s;
}

/** The middle hangar (menu screen): centre on the ground, half extents in metres. Door faces -X. */
export const HANGAR = { x: 185, z: -360, halfX: 18, halfZ: 24, height: 12 };

/** Aircraft parked inside the menu hangar, nose towards the door, engine off. */
export function parkInHangar() {
  const s = createAircraft(v3(HANGAR.x + 3, 0, HANGAR.z), -Math.PI / 2, GROUND_ATTITUDE, 0);
  const main = qRotate(s.q, WHEELS[0]!.r);
  s.pos.y = RUNWAY.height - main.y + 0.02;
  s.onGround = true;
  return s;
}

/** Aircraft in level cruise above the airfield (used for dev deep links). */
export function spawnInAir(alt = 600, speed = 120) {
  const s = createAircraft(v3(RUNWAY.x, alt, RUNWAY.z - 1500), 0, 0.02, speed);
  s.engine = 0.7;
  s.gearDown = false;
  s.gear = 0;
  return s;
}
