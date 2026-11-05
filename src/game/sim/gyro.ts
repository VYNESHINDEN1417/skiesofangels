// Pure tilt-sensor maths: DeviceOrientation angles -> gravity in screen space
// -> relative pitch/roll stick inputs. No browser APIs here.

const DEG = Math.PI / 180;

export type Vec = { x: number; y: number; z: number };
export interface Calibration {
  pitch: number; // degrees
  roll: number; // degrees
}

/** Neutral used until the player calibrates: phone tilted ~35° back from flat. */
export const DEFAULT_CALIBRATION: Calibration = { pitch: 35, roll: 0 };
/** Tilt (degrees, beyond the dead zone) that gives full deflection at sensitivity 1. */
export const FULL_DEFLECTION_DEG = 28;

/**
 * Gravity ("down") expressed in screen coordinates (x right, y up, z out of
 * the screen) from W3C DeviceOrientation beta/gamma and the screen angle.
 * Uses the full Z-X'-Y'' rotation so it stays continuous where the raw Euler
 * angles wrap.
 */
export function gravityInScreen(betaDeg: number, gammaDeg: number, screenAngleDeg: number): Vec {
  const b = betaDeg * DEG;
  const g = gammaDeg * DEG;
  const dx = Math.sin(g) * Math.cos(b);
  const dy = -Math.sin(b);
  const dz = -Math.cos(g) * Math.cos(b);
  const t = screenAngleDeg * DEG;
  return {
    x: dx * Math.cos(t) - dy * Math.sin(t),
    y: dx * Math.sin(t) + dy * Math.cos(t),
    z: dz,
  };
}

/**
 * Device tilt as two angles in degrees:
 *  pitch: 0 = screen flat face-up, 90 = screen upright facing the player.
 *  roll:  + = rotated clockwise (like turning a steering wheel right).
 */
export function tiltAngles(g: Vec): Calibration {
  return {
    pitch: Math.atan2(-g.y, -g.z) / DEG,
    roll: Math.atan2(g.x, Math.hypot(g.y, g.z)) / DEG,
  };
}

const wrapDeg = (d: number) => ((((d + 180) % 360) + 360) % 360) - 180;

function shape(deltaDeg: number, deadzoneDeg: number, sensitivity: number) {
  const mag = Math.abs(deltaDeg) - deadzoneDeg;
  if (mag <= 0) return 0;
  const full = FULL_DEFLECTION_DEG / Math.max(0.05, sensitivity);
  return Math.sign(deltaDeg) * Math.min(1, mag / full);
}

/**
 * Relative stick input from current tilt and the calibrated neutral.
 * Tilting the top of the phone toward you (more upright) = nose up.
 * Turning the phone clockwise = roll right.
 */
export function tiltToStick(
  angles: Calibration,
  neutral: Calibration,
  sensitivity: number,
  deadzoneDeg: number,
): { pitch: number; roll: number } {
  return {
    pitch: shape(wrapDeg(angles.pitch - neutral.pitch), deadzoneDeg, sensitivity),
    roll: shape(wrapDeg(angles.roll - neutral.roll), deadzoneDeg, sensitivity),
  };
}

/** Exponential low-pass that is frame-rate independent. */
export function lowPass(prev: number, next: number, dt: number, tau: number) {
  return prev + (next - prev) * (1 - Math.exp(-dt / tau));
}
