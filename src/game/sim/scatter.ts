// Deterministic placement of trees and houses per terrain chunk (pure TS).
import { hash01 } from "./noise";
import {
  CHUNK_SIZE,
  farmMask,
  forestDensity,
  groundHeight,
  groundNormal,
  RUNWAY,
  WATER_LEVEL,
} from "./terrain";
import { noise2 } from "./noise";

export const TREE_CONIFER = 0;
export const TREE_PINE = 1;
export const TREE_BROADLEAF = 2;

export interface ChunkScatter {
  /** Packed [x, y, z, scale, rotation, type, tint] per tree. */
  trees: Float32Array;
  treeCount: number;
  /** Packed [x, y, z, sx, sy, sz, rotation, variant] per house. */
  houses: Float32Array;
  houseCount: number;
}

const TREE_SPACING = 28;
const TREE_STRIDE = 7;
const HOUSE_STRIDE = 8;
export const FORESTED_PEAK_FRACTION = 0.7;

/** Deterministic broad mountain bands: most ranges keep trees up to their crests. */
export function isForestedMountain(x: number, z: number) {
  return hash01(Math.floor(x / 6000), Math.floor(z / 6000), 33) < FORESTED_PEAK_FRACTION;
}

const nearAirfield = (x: number, z: number, margin: number) =>
  Math.abs(x - RUNWAY.x) < 260 + margin && Math.abs(z - RUNWAY.z) < RUNWAY.halfLength + 300 + margin;

export function settlementCenter(cx: number, cz: number): { x: number; z: number } | null {
  if (hash01(cx, cz, 9) > 0.42) return null;
  const x = (cx + 0.2 + 0.6 * hash01(cx, cz, 10)) * CHUNK_SIZE;
  const z = (cz + 0.2 + 0.6 * hash01(cx, cz, 11)) * CHUNK_SIZE;
  const h = groundHeight(x, z);
  if (h < WATER_LEVEL + 4 || h > 520) return null;
  if (groundNormal(x, z).y < 0.93) return null;
  if (nearAirfield(x, z, 200)) return null;
  if (farmMask(x, z) < 0.15 && hash01(cx, cz, 12) > 0.4) return null;
  return { x, z };
}

export function scatterChunk(cx: number, cz: number, treeDensity: number): ChunkScatter {
  const village = settlementCenter(cx, cz);

  // Houses
  const houses: number[] = [];
  if (village) {
    const n = 6 + Math.floor(hash01(cx, cz, 13) * 12);
    for (let k = 0; k < n; k++) {
      const a = hash01(cx * 31 + k, cz, 14) * Math.PI * 2;
      const r = 25 + hash01(cx, cz * 31 + k, 15) * 170;
      const x = village.x + Math.cos(a) * r;
      const z = village.z + Math.sin(a) * r;
      const h = groundHeight(x, z);
      if (h < WATER_LEVEL + 2 || groundNormal(x, z).y < 0.9) continue;
      const variant = hash01(k, cx + cz, 16) < 0.15 ? 1 : 0; // 1 = barn
      const s = variant ? 1.6 : 1;
      houses.push(
        x, h - 0.3, z,
        (9 + hash01(k, cx, 17) * 6) * s,
        (6 + hash01(k, cz, 18) * 3) * s,
        (7 + hash01(cx, k, 19) * 4) * s,
        // align roughly to the village centre, like a street
        a + (hash01(k, k, 20) < 0.5 ? 0 : Math.PI / 2),
        variant,
      );
    }
  }

  // Trees
  const trees: number[] = [];
  const cells = CHUNK_SIZE / TREE_SPACING;
  if (treeDensity > 0) {
    for (let i = 0; i < cells; i++) {
      for (let j = 0; j < cells; j++) {
        const gi = cx * cells + i;
        const gj = cz * cells + j;
        const x = (gi + 0.1 + 0.8 * hash01(gi, gj, 1)) * TREE_SPACING;
        const z = (gj + 0.1 + 0.8 * hash01(gi, gj, 2)) * TREE_SPACING;
        const dens = forestDensity(x, z);
        const forestedMountain = isForestedMountain(x, z);
        const mountainDensity = forestedMountain && groundHeight(x, z) > 420 ? Math.max(dens, 0.55) : dens;
        const grove = noise2(x * 0.0021 + 13, z * 0.0021 - 8);
        const cluster = Math.max(0, Math.min(1, (grove + 0.24) / 0.48));
        let p = Math.min(1, (0.025 + mountainDensity * 0.85) * treeDensity * cluster * 2.1);
        if (hash01(gi, gj, 3) > p) continue;
        if (nearAirfield(x, z, 0)) continue;
        if (village && Math.hypot(x - village.x, z - village.z) < 230) continue;
        const h = groundHeight(x, z);
        if (h < WATER_LEVEL + 3 || h > 1150) continue;
        const timberline = forestedMountain ? 1750 : 850;
        const timberChance = h > timberline - 140 ? Math.max(0, (timberline - h) / 140) : 1;
        if (hash01(gi, gj, 4) > timberChance) continue;
        if (groundNormal(x, z).y < (forestedMountain ? 0.68 : 0.78)) continue;
        const r = hash01(gi, gj, 5);
        let type: number;
        if (h > 420) type = r < 0.6 ? TREE_CONIFER : TREE_PINE;
        else type = r < 0.45 ? TREE_BROADLEAF : r < 0.78 ? TREE_CONIFER : TREE_PINE;
        trees.push(
          x, h - 0.6, z,
          1.9 + hash01(gi, gj, 6) * 1.5,
          hash01(gi, gj, 7) * Math.PI * 2,
          type,
          hash01(gi, gj, 8),
        );
      }
    }
  }

  return {
    trees: new Float32Array(trees),
    treeCount: trees.length / TREE_STRIDE,
    houses: new Float32Array(houses),
    houseCount: houses.length / HOUSE_STRIDE,
  };
}

export { TREE_STRIDE, HOUSE_STRIDE };
