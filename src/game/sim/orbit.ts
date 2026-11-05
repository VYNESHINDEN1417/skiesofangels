// Swipe-to-orbit maths for the chase camera. Pure TypeScript.

export const ORBIT = {
  radPerPx: 0.0085, // swipe sensitivity
  pitchMin: -0.9, // rad, camera below the aircraft
  pitchMax: 1.25, // rad, camera above the aircraft
  follow: 9, // 1/s — how quickly the camera glides to the swiped angle
  tapSlopPx: 12, // a touch moving less than this is a tap, not a swipe
  doubleTapMs: 320,
};

const TAU = Math.PI * 2;
const wrap = (a: number) => ((((a + Math.PI) % TAU) + TAU) % TAU) - Math.PI;

/**
 * Swipes feel like grabbing the aircraft: swiping right turns its nose to the
 * right on screen (camera swings to its left wing, yaw < 0); swiping down
 * raises the camera above it (pitch > 0).
 */
export function orbitDrag(o: { yaw: number; pitch: number }, dxPx: number, dyPx: number) {
  return {
    yaw: wrap(o.yaw - dxPx * ORBIT.radPerPx),
    pitch: Math.min(ORBIT.pitchMax, Math.max(ORBIT.pitchMin, o.pitch + dyPx * ORBIT.radPerPx)),
  };
}

/** Frame-rate independent glide of the shown angle towards the target (shortest way round). */
export function orbitFollow(shown: { yaw: number; pitch: number }, target: { yaw: number; pitch: number }, dt: number) {
  const k = 1 - Math.exp(-ORBIT.follow * dt);
  return {
    yaw: wrap(shown.yaw + wrap(target.yaw - shown.yaw) * k),
    pitch: shown.pitch + (target.pitch - shown.pitch) * k,
  };
}
