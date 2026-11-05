// Low-poly geometry built in code (flat shaded, vertex coloured).
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";

function paint(geo: THREE.BufferGeometry, hex: string, shadeBottom = 1) {
  const g = geo.index ? geo.toNonIndexed() : geo;
  const c = new THREE.Color(hex);
  const pos = g.getAttribute("position");
  const colors = new Float32Array(pos.count * 3);
  let minY = Infinity;
  let maxY = -Infinity;
  for (let i = 0; i < pos.count; i++) {
    minY = Math.min(minY, pos.getY(i));
    maxY = Math.max(maxY, pos.getY(i));
  }
  for (let i = 0; i < pos.count; i++) {
    const t = maxY > minY ? (pos.getY(i) - minY) / (maxY - minY) : 1;
    const k = shadeBottom + (1 - shadeBottom) * t;
    colors[i * 3] = c.r * k;
    colors[i * 3 + 1] = c.g * k;
    colors[i * 3 + 2] = c.b * k;
  }
  g.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  g.deleteAttribute("uv");
  return g;
}

function finish(parts: THREE.BufferGeometry[]) {
  const merged = mergeGeometries(parts, false)!;
  merged.computeVertexNormals();
  merged.computeBoundingSphere();
  return merged;
}

const at = (g: THREE.BufferGeometry, x: number, y: number, z: number) => g.translate(x, y, z);

export function coniferGeometry() {
  return finish([
    paint(at(new THREE.CylinderGeometry(0.22, 0.35, 2.2, 5, 1, true), 0, 1.1, 0), "#6b4a2f"),
    paint(at(new THREE.ConeGeometry(2.3, 4.2, 7, 1, true), 0, 3.6, 0), "#2f6b3a", 0.7),
    paint(at(new THREE.ConeGeometry(1.75, 3.6, 7, 1, true), 0, 5.6, 0), "#357a40", 0.75),
    paint(at(new THREE.ConeGeometry(1.1, 3, 6, 1, true), 0, 7.6, 0), "#3e8a47", 0.8),
  ]);
}

export function pineGeometry() {
  return finish([
    paint(at(new THREE.CylinderGeometry(0.18, 0.28, 4, 5, 1, true), 0, 2, 0), "#7a5636"),
    paint(at(new THREE.ConeGeometry(1.5, 5, 6, 1, true), 0, 5.6, 0), "#24573a", 0.7),
    paint(at(new THREE.ConeGeometry(1.05, 4, 6, 1, true), 0, 8, 0), "#2c6644", 0.75),
  ]);
}

export function broadleafGeometry() {
  const crown = new THREE.IcosahedronGeometry(2.6, 0);
  crown.scale(1, 0.85, 1);
  const crown2 = new THREE.IcosahedronGeometry(1.7, 0);
  return finish([
    paint(at(new THREE.CylinderGeometry(0.25, 0.4, 3, 5, 1, true), 0, 1.5, 0), "#6e4b2e"),
    paint(at(crown, 0, 4.6, 0), "#5b9a3c", 0.7),
    paint(at(crown2, 1.0, 5.9, 0.5), "#6aab45", 0.75),
  ]);
}

/** Far LOD: one cone (6 tris) for needle trees. */
export function farConiferGeometry() {
  return finish([paint(at(new THREE.ConeGeometry(2.1, 8.5, 5, 1, true), 0, 4.6, 0), "#2f6b3a", 0.65)]);
}

export function farBroadleafGeometry() {
  const o = new THREE.OctahedronGeometry(2.6, 0);
  o.scale(1, 1.1, 1);
  return finish([paint(at(o, 0, 4.5, 0), "#5b9a3c", 0.7)]);
}

/** Unit house: walls 1x1x1 with a gable roof, origin at ground centre. */
export function houseGeometry() {
  const walls = at(new THREE.BoxGeometry(1, 1, 1), 0, 0.5, 0);
  type P3 = [number, number, number];
  const A: P3 = [-0.58, 1, -0.6], B: P3 = [0.58, 1, -0.6], Cc: P3 = [-0.58, 1, 0.6], D: P3 = [0.58, 1, 0.6];
  const R1: P3 = [-0.58, 1.55, 0], R2: P3 = [0.58, 1.55, 0];
  const faces: [P3, P3, P3][] = [
    [A, B, R2], [A, R2, R1], [Cc, R1, R2], [Cc, R2, D], [A, R1, Cc], [B, D, R2], [A, Cc, D], [A, D, B],
  ];
  const center = new THREE.Vector3(0, 1.2, 0);
  const p: number[] = [];
  const va = new THREE.Vector3(), vb = new THREE.Vector3(), vc = new THREE.Vector3();
  for (const [a, b, c] of faces) {
    va.fromArray(a); vb.fromArray(b); vc.fromArray(c);
    const nrm = new THREE.Vector3().subVectors(vb, va).cross(new THREE.Vector3().subVectors(vc, va));
    const out = new THREE.Vector3().addVectors(va, vb).add(vc).divideScalar(3).sub(center);
    if (nrm.dot(out) < 0) p.push(...a, ...c, ...b);
    else p.push(...a, ...b, ...c);
  }
  const roof = new THREE.BufferGeometry();
  roof.setAttribute("position", new THREE.Float32BufferAttribute(p, 3));
  roof.setAttribute("normal", new THREE.Float32BufferAttribute(new Array(p.length).fill(0), 3));
  const w = paint(walls, "#efe6d2");
  w.deleteAttribute("uv");
  return finish([w, paint(roof, "#b5523b", 0.85)]);
}

export function cloudGeometry(puffs: number) {
  const parts: THREE.BufferGeometry[] = [];
  for (let i = 0; i < puffs; i++) {
    const t = puffs === 1 ? 0 : i / (puffs - 1) - 0.5;
    const r = 0.55 + 0.45 * Math.cos(t * Math.PI);
    const g = new THREE.IcosahedronGeometry(r, 0);
    g.scale(1, 0.62, 0.85);
    at(g, t * 2.2, (i % 2) * 0.12, ((i * 37) % 5) * 0.08 - 0.15);
    parts.push(paint(g, "#ffffff", 0.78));
  }
  return finish(parts);
}
