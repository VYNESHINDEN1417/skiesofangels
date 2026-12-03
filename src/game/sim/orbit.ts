// Swipe-to-orbit maths for the chase camera. Pure TypeScript.

export const ORBIT = {
  radPerPx: 0.011, // a comfortable full 360° swipe across a phone
  pitchMin: -82 * Math.PI / 180, // peek from almost directly underneath
  pitchMax: 82 * Math.PI / 180, // peek from almost directly overhead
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

/** Hangar menu camera: orbit + zoom around the parked aircraft. */
export const MENU_CAM = {
  yaw: -0.9, // rad; 0 = camera on the aircraft's +Z side
  pitch: 0.18,
  dist: 13,
  minDist: 6,
  maxDist: 20,
  pitchMin: 0.02,
  pitchMax: 1.2,
  follow: 8, // 1/s
};

export type MenuCam = { yaw: number; pitch: number; dist: number };

export function menuOrbitDrag(m: MenuCam, dxPx: number, dyPx: number): MenuCam {
  return {
    yaw: wrap(m.yaw - dxPx * ORBIT.radPerPx),
    pitch: Math.min(MENU_CAM.pitchMax, Math.max(MENU_CAM.pitchMin, m.pitch + dyPx * ORBIT.radPerPx)),
    dist: m.dist,
  };
}

/** factor < 1 zooms in, > 1 zooms out. */
export function menuZoom(m: MenuCam, factor: number): MenuCam {
  return { ...m, dist: Math.min(MENU_CAM.maxDist, Math.max(MENU_CAM.minDist, m.dist * factor)) };
}

export function menuFollow(shown: MenuCam, target: MenuCam, dt: number): MenuCam {
  const k = 1 - Math.exp(-MENU_CAM.follow * dt);
  return {
    yaw: wrap(shown.yaw + wrap(target.yaw - shown.yaw) * k),
    pitch: shown.pitch + (target.pitch - shown.pitch) * k,
    dist: shown.dist + (target.dist - shown.dist) * k,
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
