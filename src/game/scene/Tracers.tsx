import { useFrame, useThree } from "@react-three/fiber";
import { useEffect, useMemo } from "react";
import * as THREE from "three";
import { useGameUi } from "../settings";
import { bullets, MAX_BULLETS, type Bullet } from "../sim/bullets";

// WWII tracer look: a tiny bright round followed by a thin white smoke trail.
// Smoke is deposited in world space (it stays where it was laid down while the
// aircraft flies on), wavers with small turbulent ripples, widens as it
// diffuses, and fades by age — the oldest smoke, nearest the guns, goes first.

/** Seconds a piece of smoke lives. */
const SMOKE_LIFE = 0.6;
/** Peak smoke opacity (fresh smoke). */
const SMOKE_OPACITY = 0.42;
/** A trail piece is closed and a new one started every this many seconds. */
const SEG_TIME = 1 / 30;
/** Cross-sections per piece (resolution of the ripples). */
const SUBDIV = 10;
/** Ring of trail pieces; old ones are reused. */
const MAX_SEGS = 8192;
/** Smoke width (m) just behind the round and at the end of its life. */
const WIDTH_START = 0.04;
const WIDTH_END = 0.32;
/** Ripple amplitude (m) fresh and fully diffused. */
const WAVE_START = 0.04;
const WAVE_END = 0.55;

const Z = new THREE.Vector3(0, 0, 1);

const vertexShader = /* glsl */ `
attribute float aU;
attribute float aSide;
attribute vec3 iStart;
attribute vec3 iEnd;
attribute vec4 iData; // birthStart, birthEnd, distStart, distEnd
attribute float iSeed;
uniform float uTime;
uniform float uLife;
uniform float uPx;
varying float vAlpha;
varying float vSide;
void main() {
  float age = uTime - mix(iData.x, iData.y, aU);
  vec3 seg = iEnd - iStart;
  float len = length(seg);
  if (age < 0.0 || age > uLife || len < 1e-4) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    vAlpha = 0.0;
    vSide = 0.0;
    return;
  }
  vec3 dir = seg / len;
  vec3 p = iStart + seg * aU;
  vec3 ref = abs(dir.y) < 0.95 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0);
  vec3 s1 = normalize(cross(dir, ref));
  vec3 s2 = cross(s1, dir);
  float d = mix(iData.z, iData.w, aU);
  float k = age / uLife;
  float amp = ${WAVE_START.toFixed(3)} + ${(WAVE_END - WAVE_START).toFixed(3)} * k;
  float w1 = sin(d * 0.55 + iSeed) * 0.6 + sin(d * 1.37 + iSeed * 1.7 + age * 3.0) * 0.4;
  float w2 = sin(d * 0.71 + iSeed * 2.3) * 0.6 + sin(d * 1.91 + iSeed * 0.6 - age * 2.5) * 0.4;
  p += (s1 * w1 + s2 * w2) * amp;
  p.y += age * age * 0.5; // warm smoke drifts up a touch
  vec3 toCam = cameraPosition - p;
  float dist = length(toCam);
  vec3 side = normalize(cross(dir, toCam / max(dist, 1e-3)));
  float worldW = ${WIDTH_START.toFixed(3)} + ${(WIDTH_END - WIDTH_START).toFixed(3)} * k;
  float w = max(worldW, 0.9 * uPx * dist); // never thinner than ~0.9 px
  p += side * aSide * w * 0.5;
  gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
  vAlpha = pow(1.0 - k, 1.5) * clamp(worldW / w, 0.35, 1.0) * ${SMOKE_OPACITY.toFixed(3)};
  vSide = aSide;
}
`;

const fragmentShader = /* glsl */ `
varying float vAlpha;
varying float vSide;
void main() {
  float edge = 1.0 - smoothstep(0.35, 1.0, abs(vSide));
  float a = vAlpha * edge;
  if (a < 0.004) discard;
  gl_FragColor = vec4(vec3(0.96, 0.96, 0.94), a);
}
`;

interface Trail {
  seg: number;
  segStartTime: number;
  segStartDist: number;
  sx: number;
  sy: number;
  sz: number;
  seed: number;
}

function buildSmoke() {
  const base = new THREE.InstancedBufferGeometry();
  const n = SUBDIV + 1;
  const u = new Float32Array(n * 2);
  const side = new Float32Array(n * 2);
  const pos = new Float32Array(n * 2 * 3);
  for (let i = 0; i < n; i++) {
    u[i * 2] = u[i * 2 + 1] = i / SUBDIV;
    side[i * 2] = -1;
    side[i * 2 + 1] = 1;
  }
  const index: number[] = [];
  for (let i = 0; i < SUBDIV; i++) {
    const a = i * 2;
    index.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
  }
  base.setIndex(index);
  base.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  base.setAttribute("aU", new THREE.BufferAttribute(u, 1));
  base.setAttribute("aSide", new THREE.BufferAttribute(side, 1));
  const start = new THREE.InstancedBufferAttribute(new Float32Array(MAX_SEGS * 3), 3);
  const end = new THREE.InstancedBufferAttribute(new Float32Array(MAX_SEGS * 3), 3);
  // Birth times start far in the past so unused pieces are invisible.
  const dataArr = new Float32Array(MAX_SEGS * 4).fill(-1e6);
  const data = new THREE.InstancedBufferAttribute(dataArr, 4);
  const seed = new THREE.InstancedBufferAttribute(new Float32Array(MAX_SEGS), 1);
  for (const a of [start, end, data, seed]) a.setUsage(THREE.DynamicDrawUsage);
  base.setAttribute("iStart", start);
  base.setAttribute("iEnd", end);
  base.setAttribute("iData", data);
  base.setAttribute("iSeed", seed);
  base.instanceCount = MAX_SEGS;

  const material = new THREE.ShaderMaterial({
    vertexShader,
    fragmentShader,
    uniforms: { uTime: { value: 0 }, uLife: { value: SMOKE_LIFE }, uPx: { value: 0.001 } },
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const mesh = new THREE.Mesh(base, material);
  mesh.frustumCulled = false;
  mesh.renderOrder = 2;
  return { mesh, start, end, data, seed, material };
}

export function Tracers() {
  const size = useThree((s) => s.size);
  const camera = useThree((s) => s.camera) as THREE.PerspectiveCamera;

  const heads = useMemo(() => {
    const geo = new THREE.BoxGeometry(0.09, 0.09, 1.4);
    const mat = new THREE.MeshBasicMaterial({ color: "#fff6e2", toneMapped: false, fog: false });
    const m = new THREE.InstancedMesh(geo, mat, MAX_BULLETS);
    m.count = 0;
    m.frustumCulled = false;
    return m;
  }, []);
  const smoke = useMemo(buildSmoke, []);
  useEffect(
    () => () => {
      heads.geometry.dispose();
      (heads.material as THREE.Material).dispose();
      heads.dispose();
      smoke.mesh.geometry.dispose();
      smoke.material.dispose();
    },
    [heads, smoke],
  );

  const st = useMemo(
    () => ({
      time: 0,
      cursor: 0,
      trails: new WeakMap<Bullet, Trail>(),
      m: new THREE.Matrix4(),
      q: new THREE.Quaternion(),
      p: new THREE.Vector3(),
      d: new THREE.Vector3(),
      s: new THREE.Vector3(1, 1, 1),
    }),
    [],
  );

  useFrame((_, delta) => {
    const ui = useGameUi.getState();
    if (!ui.paused) st.time += Math.min(delta, 0.1);
    const now = st.time;
    const u = smoke.material.uniforms;
    u["uTime"]!.value = now;
    u["uPx"]!.value = (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2)) / Math.max(1, size.height);

    const S = smoke.start.array as Float32Array;
    const E = smoke.end.array as Float32Array;
    const D = smoke.data.array as Float32Array;
    const R = smoke.seed.array as Float32Array;
    const open = (tr: Trail, birth: number) => {
      const i = (tr.seg = st.cursor++ % MAX_SEGS);
      S[i * 3] = E[i * 3] = tr.sx;
      S[i * 3 + 1] = E[i * 3 + 1] = tr.sy;
      S[i * 3 + 2] = E[i * 3 + 2] = tr.sz;
      D[i * 4] = D[i * 4 + 1] = birth;
      D[i * 4 + 2] = D[i * 4 + 3] = tr.segStartDist;
      R[i] = tr.seed;
      tr.segStartTime = birth;
    };

    const n = Math.min(bullets.length, MAX_BULLETS);
    for (let k = 0; k < n; k++) {
      const b = bullets[k]!;
      let tr = st.trails.get(b);
      if (!tr) {
        tr = { seg: 0, segStartTime: 0, segStartDist: 0, sx: b.origin.x, sy: b.origin.y, sz: b.origin.z, seed: Math.random() * 100 };
        st.trails.set(b, tr);
        open(tr, now - b.age);
      }
      // Stretch the open piece to the round, then close it once it is old enough.
      const i = tr.seg;
      E[i * 3] = b.pos.x;
      E[i * 3 + 1] = b.pos.y;
      E[i * 3 + 2] = b.pos.z;
      D[i * 4 + 1] = now;
      const dist = tr.segStartDist + Math.hypot(b.pos.x - tr.sx, b.pos.y - tr.sy, b.pos.z - tr.sz);
      D[i * 4 + 3] = dist;
      if (now - tr.segStartTime >= SEG_TIME) {
        tr.sx = b.pos.x;
        tr.sy = b.pos.y;
        tr.sz = b.pos.z;
        tr.segStartDist = dist;
        open(tr, now);
      }

      st.d.set(b.vel.x, b.vel.y, b.vel.z).normalize();
      st.q.setFromUnitVectors(Z, st.d);
      st.p.set(b.pos.x, b.pos.y, b.pos.z);
      st.m.compose(st.p, st.q, st.s);
      heads.setMatrixAt(k, st.m);
    }
    if (n > 0) {
      smoke.start.needsUpdate = true;
      smoke.end.needsUpdate = true;
      smoke.data.needsUpdate = true;
      smoke.seed.needsUpdate = true;
    }
    heads.count = n;
    heads.instanceMatrix.needsUpdate = true;
  });

  return (
    <>
      <primitive object={smoke.mesh} />
      <primitive object={heads} />
    </>
  );
}
