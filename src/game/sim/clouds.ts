export const CLOUD_FRAGMENT_LIFETIME = 16;
export const CLOUD_FRAGMENT_FADE_START = 7;
export const CLOUD_TERMINATION_DELAY = 1;
export const CLOUD_TERMINATION_FADE_DURATION = 8;
export const CLOUD_VOLUME_THRESHOLD = 0.4;

export function cloudFragmentOpacity(age: number) {
  if (age < 0 || age >= CLOUD_FRAGMENT_LIFETIME) return 0;
  if (age <= CLOUD_FRAGMENT_FADE_START) return 1;
  return 1 - (age - CLOUD_FRAGMENT_FADE_START) / (CLOUD_FRAGMENT_LIFETIME - CLOUD_FRAGMENT_FADE_START);
}

/** Wait one second, then fade the remaining cloud for eight seconds without scaling it. */
export function cloudTerminationOpacity(age: number) {
  if (age <= CLOUD_TERMINATION_DELAY) return 1;
  return Math.max(0, 1 - (age - CLOUD_TERMINATION_DELAY) / CLOUD_TERMINATION_FADE_DURATION);
}

export function shouldDissolveCloud(
  totalVolume: number,
  remainingVolume: number,
  remainingPuffs: number,
  totalPuffs: number,
) {
  if (totalVolume <= 0 || remainingVolume / totalVolume <= CLOUD_VOLUME_THRESHOLD) return true;
  return totalPuffs >= 5 && remainingPuffs <= 2;
}