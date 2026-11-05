// The world's shape as pure functions. Rendering and physics share these so the
// wheels touch exactly the ground that is drawn.
import { fbm, noise2, ridged } from "./noise";
import { clamp, lerp, smoothstep, type V3 } from "./math";

export const WATER_LEVEL = 20;
export const CHUNK_SIZE = 1200;
/** Finest terrain grid spacing (m). Near chunks and physics both use it. */
export const GRID = 30;
export const NEAR_SEGMENTS = CHUNK_SIZE / GRID; // 40

export const RUNWAY = {
  x: 0,
  z: 0,
  halfWidth: 25,
  halfLength: 900,
  height: 62,
};

function runwayFlatten(x: number, z: number): number {
  const dx = Math.max(0, Math.abs(x - RUNWAY.x) - 220);
  const dz = Math.max(0, Math.abs(z - RUNWAY.z) - (RUNWAY.halfLength + 250));
  const d = Math.hypot(dx, dz);
  return smoothstep(0, 900, d); // 0 inside the airfield, 1 far away
}

/** 0 on a river centreline, grows away from it. */
export function riverField(x: number, z: number): number {
  const wx = x + fbm(x * 0.00025 + 3.1, z * 0.00025 - 7.7, 2) * 1400;
  const wz = z + fbm(x * 0.00025 - 5.2, z * 0.00025 + 1.3, 2) * 1400;
  return Math.abs(noise2(wx * 0.00016 + 0.37, wz * 0.00016 + 0.61));
}

export function lakeField(x: number, z: number): number {
  return fbm(x * 0.00022 + 77.7, z * 0.00022 + 11.1, 2);
}

/** Large-scale mask where mountain ranges rise (0..1). */
export function rangeMask(x: number, z: number): number {
  const r = smoothstep(-0.12, 0.32, fbm(x * 0.00013 + 5.3, z * 0.00013 - 2.1, 3));
  const nearHome = smoothstep(1300, 3200, Math.hypot(x, z));
  return r * nearHome;
}

/** Analytic terrain height (m above sea level) at any point. */
export function heightRaw(x: number, z: number): number {
  const hills =
    58 + fbm(x * 0.0004, z * 0.0004, 4) * 55 + fbm(x * 0.0016 + 31, z * 0.0016 - 17, 2) * 10;

  const range = rangeMask(x, z);
  const ridge = ridged(x * 0.00032, z * 0.00032, 3) * 0.85 + ridged(x * 0.0011 + 9, z * 0.0011 - 4, 2) * 0.15;
  let mountains = Math.pow(ridge, 2.1) * 1650 * range + range * 140;

  const rf = riverField(x, z);
  const valley = smoothstep(0.02, 0.16, rf);
  mountains *= 0.08 + 0.92 * valley;

  let h = hills + mountains;

  // River channel carved below the water line.
  const riverT = smoothstep(0.006, 0.03, rf);
  h = lerp(WATER_LEVEL - 7, h, riverT);

  // Lakes: basins that sit below the water line.
  const lf = lakeField(x, z);
  const lakeT = smoothstep(-0.3, -0.42, lf);
  h = lerp(h, WATER_LEVEL - 12, lakeT);

  // Flat airfield around the runway.
  const f = runwayFlatten(x, z);
  h = lerp(RUNWAY.height, h, f);
  return h;
}

// --- Grid-consistent ground (matches the near-LOD mesh exactly) ---

const cache = new Map<number, number>();
function nodeHeight(ix: number, iz: number): number {
  const key = ix * 1048576 + iz;
  let h = cache.get(key);
  if (h === undefined) {
    if (cache.size > 40000) cache.clear();
    h = heightRaw(ix * GRID, iz * GRID);
    cache.set(key, h);
  }
  return h;
}

/** Exposed so the mesh builder reuses cached node heights at the near LOD. */
export function gridNodeHeight(ix: number, iz: number) {
  return nodeHeight(ix, iz);
}

/** Ground height interpolated over the same triangles the near mesh draws. */
export function groundHeight(x: number, z: number): number {
  const gx = x / GRID;
  const gz = z / GRID;
  const ix = Math.floor(gx);
  const iz = Math.floor(gz);
  const fx = gx - ix;
  const fz = gz - iz;
  const h00 = nodeHeight(ix, iz);
  const h10 = nodeHeight(ix + 1, iz);
  const h01 = nodeHeight(ix, iz + 1);
  const h11 = nodeHeight(ix + 1, iz + 1);
  if (((ix + iz) & 1) === 0) {
    // diagonal (0,0)-(1,1)
    return fx > fz ? h00 + (h10 - h00) * fx + (h11 - h10) * fz : h00 + (h11 - h01) * fx + (h01 - h00) * fz;
  }
  // diagonal (1,0)-(0,1)
  return fx + fz < 1
    ? h00 + (h10 - h00) * fx + (h01 - h00) * fz
    : h11 + (h01 - h11) * (1 - fx) + (h10 - h11) * (1 - fz);
}

export function groundNormal(x: number, z: number): V3 {
  const e = 2;
  const hx = groundHeight(x + e, z) - groundHeight(x - e, z);
  const hz = groundHeight(x, z + e) - groundHeight(x, z - e);
  const nx = -hx / (2 * e);
  const nz = -hz / (2 * e);
  const l = Math.hypot(nx, 1, nz);
  return { x: nx / l, y: 1 / l, z: nz / l };
}

export const isWaterAt = (x: number, z: number) => groundHeight(x, z) < WATER_LEVEL;

/** Solid surface for collisions: water counts as a hard surface. */
export const surfaceHeight = (x: number, z: number) => Math.max(groundHeight(x, z), WATER_LEVEL);

/** Forest density 0..1 used for tree scattering and terrain tint. */
export function forestDensity(x: number, z: number): number {
  return clamp(smoothstep(-0.05, 0.3, fbm(x * 0.0007 + 40, z * 0.0007 - 40, 3)), 0, 1);
}

/** Farmland mask 0..1 (patchwork fields, settlements). */
export function farmMask(x: number, z: number): number {
  return smoothstep(0.05, 0.3, fbm(x * 0.00035 - 90, z * 0.00035 + 60, 2));
}
