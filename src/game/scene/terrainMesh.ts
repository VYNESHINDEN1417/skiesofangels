// Builds one flat-shaded low-poly terrain chunk. Near LOD uses the exact grid
// the physics ground uses, so wheels sit on the drawn surface.
import * as THREE from "three";
import { hash01 } from "../sim/noise";
import {
  CHUNK_SIZE,
  farmMask,
  forestDensity,
  gridNodeHeight,
  NEAR_SEGMENTS,
  RUNWAY,
  WATER_LEVEL,
} from "../sim/terrain";

const C = (hex: string) => new THREE.Color(hex);
const PAL = {
  bed: C("#7d7a5c"),
  sand: C("#d9c78f"),
  grassLight: C("#9cc45e"),
  grass: C("#7db04d"),
  forestFloor: C("#4f8a3d"),
  meadow: C("#a9c968"),
  fieldA: C("#d4c36a"),
  fieldB: C("#b99a5c"),
  fieldC: C("#8fb85a"),
  earth: C("#9b7b53"),
  rock: C("#8f877b"),
  rockDark: C("#6f6a62"),
  snow: C("#f3f5f8"),
  airfield: C("#93bf62"),
};
const tmp = new THREE.Color();

function faceColor(h: number, ny: number, x: number, z: number, out: THREE.Color) {
  // coarse variation picks palette patches; fine variation only nudges brightness
  const v = hash01(Math.floor(x / 160), Math.floor(z / 160), 3);
  const fine = hash01(Math.floor(x / 9), Math.floor(z / 9), 4);
  const noiseH = (v - 0.5) * 140;
  if (h < WATER_LEVEL + 0.5) out.copy(PAL.bed);
  else if (h < WATER_LEVEL + 4) out.copy(PAL.sand);
  else if (h > 1120 + noiseH && ny > 0.5) out.copy(PAL.snow);
  else if (ny < 0.55 || h > 900 + noiseH) out.copy(v > 0.5 ? PAL.rock : PAL.rockDark);
  else if (ny < 0.7) out.copy(v > 0.6 ? PAL.rock : PAL.earth).lerp(PAL.forestFloor, h < 600 ? v * 0.6 : 0);
  else if (ny < 0.82) out.copy(PAL.grass).lerp(PAL.forestFloor, 0.35 + v * 0.4);
  else if (Math.abs(x - RUNWAY.x) < 420 && Math.abs(z - RUNWAY.z) < RUNWAY.halfLength + 400) {
    out.copy(PAL.airfield);
  } else {
    const forest = forestDensity(x, z);
    const farm = farmMask(x, z) * (h < 400 ? 1 : 0) * (1 - forest);
    if (farm > 0.35) {
      const f = hash01(Math.floor(x / 140), Math.floor(z / 110), 21);
      out.copy(f < 0.33 ? PAL.fieldA : f < 0.6 ? PAL.fieldB : f < 0.85 ? PAL.fieldC : PAL.meadow);
    } else {
      out.copy(h > 500 ? PAL.grass : PAL.grassLight).lerp(PAL.forestFloor, forest * 0.9);
    }
  }
  const k = 0.96 + fine * 0.08;
  out.r *= k;
  out.g *= k;
  out.b *= k;
}

/** segs must divide NEAR_SEGMENTS (40, 20, 10, 8, 5...). */
export function buildChunkGeometry(cx: number, cz: number, segs: number) {
  const k = NEAR_SEGMENTS / segs;
  const step = CHUNK_SIZE / segs;
  const n = segs + 1;
  const hs = new Float32Array(n * n);
  for (let j = 0; j < n; j++)
    for (let i = 0; i < n; i++) hs[j * n + i] = gridNodeHeight(cx * NEAR_SEGMENTS + i * k, cz * NEAR_SEGMENTS + j * k);

  const tris = segs * segs * 2 + segs * 4 * 2;
  const pos = new Float32Array(tris * 9);
  const col = new Float32Array(tris * 9);
  let o = 0;
  const ox = cx * CHUNK_SIZE;
  const oz = cz * CHUNK_SIZE;

  const pushTri = (
    ax: number, ay: number, az: number,
    bx: number, by: number, bz: number,
    cxp: number, cy: number, czp: number,
    colorOverride?: THREE.Color,
  ) => {
    pos.set([ax, ay, az, bx, by, bz, cxp, cy, czp], o);
    if (colorOverride) tmp.copy(colorOverride);
    else {
      // face normal y
      const ux = bx - ax, uy = by - ay, uz = bz - az;
      const vx = cxp - ax, vy = cy - ay, vz = czp - az;
      const nx = uy * vz - uz * vy;
      const nyr = uz * vx - ux * vz;
      const nz = ux * vy - uy * vx;
      const ny = nyr / (Math.hypot(nx, nyr, nz) || 1);
      faceColor((ay + by + cy) / 3, ny, ox + (ax + bx + cxp) / 3, oz + (az + bz + czp) / 3, tmp);
    }
    for (let v = 0; v < 3; v++) col.set([tmp.r, tmp.g, tmp.b], o + v * 3);
    o += 9;
  };

  for (let j = 0; j < segs; j++) {
    for (let i = 0; i < segs; i++) {
      const x0 = i * step, x1 = x0 + step, z0 = j * step, z1 = z0 + step;
      const h00 = hs[j * n + i]!, h10 = hs[j * n + i + 1]!, h01 = hs[(j + 1) * n + i]!, h11 = hs[(j + 1) * n + i + 1]!;
      const gi = cx * segs + i, gj = cz * segs + j;
      if (((gi + gj) & 1) === 0) {
        pushTri(x0, h00, z0, x0, h01, z1, x1, h11, z1);
        pushTri(x0, h00, z0, x1, h11, z1, x1, h10, z0);
      } else {
        pushTri(x0, h00, z0, x0, h01, z1, x1, h10, z0);
        pushTri(x1, h10, z0, x0, h01, z1, x1, h11, z1);
      }
    }
  }

  // Skirts hide cracks where neighbouring chunks use a different LOD.
  const drop = 45;
  const skirtColor = PAL.rockDark;
  for (let s = 0; s < segs; s++) {
    const a = s * step, b = a + step;
    // north edge z=0 (faces -z)
    let ha = hs[s]!, hb = hs[s + 1]!;
    pushTri(a, ha, 0, b, hb, 0, a, ha - drop, 0, skirtColor);
    pushTri(b, hb, 0, b, hb - drop, 0, a, ha - drop, 0, skirtColor);
    // south edge z=size
    ha = hs[segs * n + s]!; hb = hs[segs * n + s + 1]!;
    pushTri(a, ha, CHUNK_SIZE, a, ha - drop, CHUNK_SIZE, b, hb, CHUNK_SIZE, skirtColor);
    pushTri(b, hb, CHUNK_SIZE, a, ha - drop, CHUNK_SIZE, b, hb - drop, CHUNK_SIZE, skirtColor);
    // west edge x=0
    ha = hs[s * n]!; hb = hs[(s + 1) * n]!;
    pushTri(0, ha, a, 0, ha - drop, a, 0, hb, b, skirtColor);
    pushTri(0, hb, b, 0, ha - drop, a, 0, hb - drop, b, skirtColor);
    // east edge x=size
    ha = hs[s * n + segs]!; hb = hs[(s + 1) * n + segs]!;
    pushTri(CHUNK_SIZE, ha, a, CHUNK_SIZE, hb, b, CHUNK_SIZE, ha - drop, a, skirtColor);
    pushTri(CHUNK_SIZE, hb, b, CHUNK_SIZE, hb - drop, b, CHUNK_SIZE, ha - drop, a, skirtColor);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  geo.setAttribute("color", new THREE.BufferAttribute(col, 3));
  geo.computeVertexNormals();
  geo.computeBoundingSphere();
  return geo;
}
