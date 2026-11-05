// Deterministic 2D gradient noise (no Math.random, safe at module scope).

function hash2(ix: number, iz: number): number {
  let h = (ix * 374761393 + iz * 668265263) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return h >>> 0;
}

/** Uniform 0..1 hash for integer lattice coordinates (+ optional salt). */
export function hash01(ix: number, iz: number, salt = 0): number {
  return hash2(ix + salt * 7919, iz - salt * 104729) / 4294967296;
}

const GRAD: [number, number][] = [];
for (let i = 0; i < 16; i++) {
  const a = (i / 16) * Math.PI * 2;
  GRAD.push([Math.cos(a), Math.sin(a)]);
}

const fade = (t: number) => t * t * t * (t * (t * 6 - 15) + 10);

/** Perlin-style gradient noise, roughly -0.7..0.7. */
export function noise2(x: number, z: number): number {
  const ix = Math.floor(x);
  const iz = Math.floor(z);
  const fx = x - ix;
  const fz = z - iz;
  const g00 = GRAD[hash2(ix, iz) & 15]!;
  const g10 = GRAD[hash2(ix + 1, iz) & 15]!;
  const g01 = GRAD[hash2(ix, iz + 1) & 15]!;
  const g11 = GRAD[hash2(ix + 1, iz + 1) & 15]!;
  const n00 = g00[0] * fx + g00[1] * fz;
  const n10 = g10[0] * (fx - 1) + g10[1] * fz;
  const n01 = g01[0] * fx + g01[1] * (fz - 1);
  const n11 = g11[0] * (fx - 1) + g11[1] * (fz - 1);
  const u = fade(fx);
  const v = fade(fz);
  return (n00 + (n10 - n00) * u + (n01 - n00) * v + (n00 - n10 - n01 + n11) * u * v) * 1.4;
}

export function fbm(x: number, z: number, octaves = 4): number {
  let sum = 0;
  let amp = 0.5;
  let f = 1;
  let norm = 0;
  for (let i = 0; i < octaves; i++) {
    sum += noise2(x * f + i * 17.3, z * f - i * 9.1) * amp;
    norm += amp;
    amp *= 0.5;
    f *= 2.03;
  }
  return sum / norm;
}

/** Ridged multifractal 0..1 — sharp crests for mountain ranges. */
export function ridged(x: number, z: number, octaves = 5): number {
  let sum = 0;
  let amp = 0.5;
  let f = 1;
  let norm = 0;
  let prev = 1;
  for (let i = 0; i < octaves; i++) {
    let n = 1 - Math.abs(noise2(x * f + i * 31.7, z * f + i * 12.9));
    n *= n;
    sum += n * amp * prev;
    prev = n;
    norm += amp;
    amp *= 0.5;
    f *= 2.1;
  }
  return sum / norm;
}
