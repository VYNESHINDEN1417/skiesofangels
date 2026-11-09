import * as THREE from "three";

// The Sanka's main gear legs came out of the OBJ as one mesh each, including the
// two-link drag brace and an inboard hinge pin. Swinging them rigidly with the leg
// pushed those parts up through the thin wing. Here they are split off at load:
// the pin stays fixed, the upper brace link pivots at its wing mount and folds flat
// under the wing skin, and the lower link pivots on the leg and follows the knee.
// Coordinates are in the LEFT leg's hinge frame; the right leg is mirrored in x.

const A = new THREE.Vector2(-0.493, 0.11); // upper link wing mount
const K0 = new THREE.Vector2(-0.306, -0.214); // knee, gear down
const B = new THREE.Vector2(-0.165, -0.39); // lower link on the leg
const UPPER_LEN = A.distanceTo(K0);
const UPPER_A0 = Math.atan2(K0.y - A.y, K0.x - A.x);
const LOWER_A0 = Math.atan2(K0.y - B.y, K0.x - B.x);
/** Upper link swing when fully retracted: from pointing down-outboard to flat. */
const UPPER_FOLD = -UPPER_A0;

type Part = "leg" | "pin" | "upper" | "lower";

function classify(cx: number, cy: number): Part {
  if (cx < -1.0) return "pin";
  if (cx >= -0.26 && cx <= -0.2 && cy > -0.35 && cy < -0.25) return "lower";
  if (cx < -0.26 && cy > -0.35) return "upper";
  return "leg";
}

/**
 * Splits one main-gear leg mesh. `mirror` is 1 for the left leg, -1 for the right.
 * Returns an updater taking the leg's signed fold angle (radians, as applied to the
 * leg node) and the fold fraction 0..1.
 */
export function splitSankaGear(leg: THREE.Mesh, mirror: 1 | -1) {
  const cached = leg.userData["braceUpdate"] as ((angle: number, f: number) => void) | undefined;
  if (cached) return cached;

  const geo = leg.geometry;
  const pos = geo.getAttribute("position");
  const index = geo.getIndex();
  const parent = leg.parent;
  if (!index || !parent || pos.count < 1000) return () => {};

  // Connected parts, welding vertices that share a position.
  const n = pos.count;
  const weld = new Map<string, number>();
  const root = new Int32Array(n);
  for (let i = 0; i < n; i++) {
    const k = `${Math.round(pos.getX(i) * 1e4)},${Math.round(pos.getY(i) * 1e4)},${Math.round(pos.getZ(i) * 1e4)}`;
    let w = weld.get(k);
    if (w === undefined) weld.set(k, (w = i));
    root[i] = w;
  }
  const find = (x: number): number => {
    while (root[x] !== x) {
      root[x] = root[root[x]!]!;
      x = root[x]!;
    }
    return x;
  };
  const idx = index.array;
  for (let t = 0; t < idx.length; t += 3) {
    const a = find(idx[t]!);
    const b = find(idx[t + 1]!);
    const c = find(idx[t + 2]!);
    root[b] = a;
    root[find(c)] = a;
  }
  const sums = new Map<number, [number, number, number]>();
  for (let i = 0; i < n; i++) {
    const r = find(i);
    const s = sums.get(r) ?? [0, 0, 0];
    s[0] += pos.getX(i) * mirror;
    s[1] += pos.getY(i);
    s[2]++;
    sums.set(r, s);
  }
  const partOf = new Map<number, Part>();
  for (const [r, s] of sums) partOf.set(r, classify(s[0] / s[2], s[1] / s[2]));

  const lists: Record<Part, number[]> = { leg: [], pin: [], upper: [], lower: [] };
  for (let t = 0; t < idx.length; t += 3) {
    const list = lists[partOf.get(find(idx[t]!))!];
    list.push(idx[t]!, idx[t + 1]!, idx[t + 2]!);
  }
  if (!lists.upper.length || !lists.lower.length) return () => {};

  const sub = (list: number[]) => {
    const g = new THREE.BufferGeometry();
    for (const name of Object.keys(geo.attributes)) g.setAttribute(name, geo.getAttribute(name));
    g.setIndex(list);
    return g;
  };
  const mesh = (list: number[], at: THREE.Vector2) => {
    const m = new THREE.Mesh(sub(list), leg.material);
    m.castShadow = true;
    m.frustumCulled = false;
    m.position.set(-at.x * mirror, -at.y, 0);
    return m;
  };

  // Fixed parts live in a group at the hinge, outside the swinging leg.
  const fixed = new THREE.Group();
  fixed.position.copy(leg.position);
  parent.add(fixed);
  if (lists.pin.length) fixed.add(mesh(lists.pin, new THREE.Vector2()));
  const upper = new THREE.Group();
  upper.position.set(A.x * mirror, A.y, 0);
  upper.add(mesh(lists.upper, A));
  fixed.add(upper);

  const lower = new THREE.Group();
  lower.position.set(B.x * mirror, B.y, 0);
  lower.add(mesh(lists.lower, B));
  leg.add(lower);

  leg.geometry = sub(lists.leg);

  const k = new THREE.Vector2();
  const update = (angle: number, f: number) => {
    const t = Math.min(1, Math.max(0, f));
    const a1 = UPPER_A0 + UPPER_FOLD * t; // left-frame angle of the upper link
    upper.rotation.z = (a1 - UPPER_A0) * mirror;
    // Knee in the hinge frame, then in the leg's own (rotated) frame.
    k.set(A.x + Math.cos(a1) * UPPER_LEN, A.y + Math.sin(a1) * UPPER_LEN);
    const la = angle * mirror; // leg angle in the left frame
    const c = Math.cos(-la);
    const s = Math.sin(-la);
    const kx = k.x * c - k.y * s;
    const ky = k.x * s + k.y * c;
    lower.rotation.z = (Math.atan2(ky - B.y, kx - B.x) - LOWER_A0) * mirror;
  };
  leg.userData["braceUpdate"] = update;
  return update;
}
