/** Hostiles get a small direction marker only once they are this far away (m). */
export const ENEMY_MARKER_DISTANCE = 500;

export function enemyMarkerVisible(distance: number, inView: boolean, alive: boolean) {
  return alive && inView && distance >= ENEMY_MARKER_DISTANCE;
}
