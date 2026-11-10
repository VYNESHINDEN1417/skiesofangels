// Procedural low-poly Kyushu J7W1 Shinden, built from the 5-view blueprint.
// Metres, body axes centred on the CG: +Z nose, +Y up, +X left wing (same as the sim).
import { useLayoutEffect, useMemo } from "react";
import * as THREE from "three";
import { runtime, type Rig } from "../runtime";

const C = {
  green: new THREE.Color("#3f4a2e"),
  grey: new THREE.Color("#b4b8ad"),
  red: "#b3262c",
  yellow: "#d9a531",
  glass: "#5d7684",
  prop: "#3b2c20",
  metal: "#6b6e70",
  tyre: "#1e1e1e",
};

const DEG = Math.PI / 180;
const MAX = { canard: 22 * DEG, aileron: 18 * DEG, rudder: 25 * DEG };
const ease = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** Flat-shaded faces: green on top, grey underneath (IJN scheme), per face normal. */
function twoTone(g: THREE.BufferGeometry) {
  const geo = g.index ? g.toNonIndexed() : g;
  geo.computeVertexNormals();
  const n = geo.getAttribute("normal");
  const col = new Float32Array(n.count * 3);
  for (let i = 0; i < n.count; i += 3) {
    const ny = (n.getY(i) + n.getY(i + 1) + n.getY(i + 2)) / 3;
    const c = ny < -0.25 ? C.grey : C.green;
    for (let k = 0; k < 3; k++) c.toArray(col, (i + k) * 3);
  }
  geo.setAttribute("color", new THREE.BufferAttribute(col, 3));
  return geo;
}

/** Faceted fuselage-like hull through elliptical stations along Z. */
function hull(st: [z: number, w: number, h: number, y: number][], seg = 10) {
  const pos: number[] = [];
  const idx: number[] = [];
  st.forEach(([z, w, h, y]) => {
    for (let i = 0; i < seg; i++) {
      const a = (i / seg) * Math.PI * 2;
      pos.push(Math.cos(a) * w, y + Math.sin(a) * h, z);
    }
  });
  for (let s = 0; s < st.length - 1; s++)
    for (let i = 0; i < seg; i++) {
      const a = s * seg + i;
      const b = s * seg + ((i + 1) % seg);
      idx.push(a, a + seg, b, b, a + seg, b + seg);
    }
  // end caps
  const capF = pos.length / 3;
  pos.push(0, st[0]![3], st[0]![0]);
  const capB = capF + 1;
  const L = st.length - 1;
  pos.push(0, st[L]![3], st[L]![0]);
  for (let i = 0; i < seg; i++) {
    idx.push(capF, i, (i + 1) % seg);
    idx.push(capB, L * seg + ((i + 1) % seg), L * seg + i);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  return g;
}

/** Flat panel from a planform polygon [x, z], centred on y. */
function panel(pts: [number, number][], thick: number, y = 0) {
  const shape = new THREE.Shape(pts.map(([x, z]) => new THREE.Vector2(x, z)));
  const g = new THREE.ExtrudeGeometry(shape, { depth: thick, bevelEnabled: false });
  g.rotateX(Math.PI / 2);
  g.translate(0, y + thick / 2, 0);
  return g;
}

/** Vertical panel from a side-view polygon [z, y], centred on x. */
function fin(pts: [number, number][], thick: number, x = 0) {
  const shape = new THREE.Shape(pts.map(([z, y]) => new THREE.Vector2(z, y)));
  const g = new THREE.ExtrudeGeometry(shape, { depth: thick, bevelEnabled: false });
  g.rotateY(-Math.PI / 2);
  g.translate(x + thick / 2, 0, 0);
  return g;
}

/** Mirror a non-indexed geometry across X, keeping faces pointing outward. */
const mirrorX = (g: THREE.BufferGeometry) => {
  const m = g.clone();
  m.scale(-1, 1, 1);
  for (const name of Object.keys(m.attributes)) {
    const at = m.getAttribute(name) as THREE.BufferAttribute;
    for (let i = 0; i + 2 < at.count; i += 3)
      for (let k = 0; k < at.itemSize; k++) {
        const t = at.getComponent(i + 1, k);
        at.setComponent(i + 1, k, at.getComponent(i + 2, k));
        at.setComponent(i + 2, k, t);
      }
  }
  m.computeVertexNormals();
  return m;
};

const WING_Y = -0.2;

function buildParts() {
  const camo = new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.75, metalness: 0.05 });
  const mat = (color: string, extra: Partial<THREE.MeshStandardMaterialParameters> = {}) =>
    new THREE.MeshStandardMaterial({ color, flatShading: true, roughness: 0.7, ...extra });
  const red = mat(C.red, { side: THREE.DoubleSide });

  const body = twoTone(
    hull([
      [4.75, 0.05, 0.05, -0.05],
      [4.3, 0.32, 0.3, -0.05],
      [3.4, 0.52, 0.5, 0],
      [2.0, 0.62, 0.62, 0.02],
      [0.5, 0.66, 0.66, 0.02],
      [-1.0, 0.62, 0.64, 0.02],
      [-2.5, 0.5, 0.55, 0.02],
      [-3.6, 0.38, 0.42, 0.05],
      [-4.3, 0.3, 0.32, 0.05],
    ]),
  );
  const canopy = hull(
    [
      [1.35, 0.05, 0.05, 0.55],
      [0.9, 0.32, 0.3, 0.66],
      [0.0, 0.36, 0.36, 0.7],
      [-0.8, 0.3, 0.28, 0.66],
      [-1.8, 0.1, 0.08, 0.6],
    ],
    8,
  ).toNonIndexed();
  canopy.computeVertexNormals();

  const wingL = twoTone(panel([[0.4, 0.6], [5.55, -1.3], [5.55, -2.4], [0.4, -2.6]], 0.16, WING_Y));
  const bandL = panel([[0.62, 0.62], [2.6, -0.16], [2.6, -0.4], [0.62, 0.38]], 0.18, WING_Y);
  const canL = twoTone(panel([[0.4, 3.55], [1.95, 3.2], [1.95, 2.88], [0.4, 2.78]], 0.08, 0.05));
  const finL = twoTone(fin([[-0.9, -1.0], [-1.75, 1.1], [-2.5, 1.1], [-2.5, -1.0]], 0.1, 2.0));
  const intakeL = twoTone(panel([[0.55, 0.2], [0.85, 0.0], [0.85, -1.2], [0.55, -1.2]], 0.34, -0.05));

  const geos = {
    body,
    canopy,
    wing: [wingL, mirrorX(wingL)] as const,
    band: [bandL, mirrorX(bandL)] as const,
    canard: [canL, mirrorX(canL)] as const,
    fin: [finL, mirrorX(finL)] as const,
    intake: [intakeL, mirrorX(intakeL)] as const,
    flap: twoTone(new THREE.BoxGeometry(1.45, 0.06, 0.26).translate(0, 0, -0.13)),
    aileron: twoTone(new THREE.BoxGeometry(2.1, 0.08, 0.35).translate(0, 0, -0.175)),
    rudder: twoTone(new THREE.BoxGeometry(0.08, 1.5, 0.34).translate(0, 0, -0.17)),
    roundel: new THREE.CircleGeometry(0.42, 12),
    blade: new THREE.BoxGeometry(0.17, 1.45, 0.04).translate(0, 0.875, 0),
    spinner: new THREE.ConeGeometry(0.32, 0.75, 8).rotateX(-Math.PI / 2).translate(0, 0, -0.37),
    mainLeg: new THREE.CylinderGeometry(0.06, 0.06, 1.96, 6).translate(0, -0.98, 0),
    noseLeg: new THREE.CylinderGeometry(0.055, 0.055, 1.87, 6).translate(0, -0.935, 0),
    mainWheel: new THREE.CylinderGeometry(0.36, 0.36, 0.18, 10).rotateZ(Math.PI / 2).translate(0, -1.96, 0),
    noseWheel: new THREE.CylinderGeometry(0.28, 0.28, 0.14, 10).rotateZ(Math.PI / 2).translate(0, -1.87, 0),
    bumper: new THREE.CylinderGeometry(0.12, 0.12, 0.06, 8).rotateZ(Math.PI / 2),
  };
  const mats = {
    camo,
    red,
    yellow: mat(C.yellow),
    glass: mat(C.glass, { metalness: 0.4, roughness: 0.25 }),
    prop: mat(C.prop),
    metal: mat(C.metal, { metalness: 0.5, roughness: 0.4 }),
    tyre: mat(C.tyre, { roughness: 0.9 }),
  };
  return { geos, mats };
}

/** The J7W1 Shinden, rigged through runtime.rig like the P-51. */
export function ShindenModel({ rig }: { rig?: Rig } = {}) {
  const { geos: g, mats: m } = useMemo(buildParts, []);
  const refs = useMemo(
    () => ({
      flapL: new THREE.Group(),
      flapR: new THREE.Group(),
      ailL: new THREE.Group(),
      ailR: new THREE.Group(),
      rudL: new THREE.Group(),
      rudR: new THREE.Group(),
      prop: new THREE.Group(),
      legL: new THREE.Group(),
      legR: new THREE.Group(),
      legN: new THREE.Group(),
    }),
    [],
  );

  useLayoutEffect(() => {
    const r = refs;
    const R = rig ?? runtime.rig;
    R.surfaces = (e, a, rud) => {
      // Canard: nose-up stick lowers the canard flaps (more lift up front).
      r.flapL.rotation.x = -e * MAX.canard;
      r.flapR.rotation.x = -e * MAX.canard;
      r.ailR.rotation.x = a * MAX.aileron; // right aileron up when rolling right
      r.ailL.rotation.x = -a * MAX.aileron;
      r.rudL.rotation.y = rud * MAX.rudder;
      r.rudR.rotation.y = rud * MAX.rudder;
    };
    R.spinner = (angle) => {
      r.prop.rotation.z = -angle;
    };
    R.gear = (position) => {
      const up = 1 - position;
      const swing = ease(0, 1, up) * (Math.PI / 2);
      r.legL.rotation.z = swing; // mains fold outboard under the wing
      r.legR.rotation.z = -swing;
      r.legN.rotation.x = swing; // nose leg folds aft
    };
    if (rig) return () => void Object.assign(rig, { surfaces: undefined, spinner: undefined, gear: undefined });
    const raf = requestAnimationFrame(() =>
      document.querySelector("[data-game-root]")?.setAttribute("data-scene-ready", "1"),
    );
    return () => {
      cancelAnimationFrame(raf);
      runtime.rig = {};
    };
  }, [refs, rig]);

  const shadow = { castShadow: true, receiveShadow: false };
  const top = WING_Y + 0.085;
  const bot = WING_Y - 0.085;

  return (
    <group>
      <mesh geometry={g.body} material={m.camo} {...shadow} />
      <mesh geometry={g.canopy} material={m.glass} {...shadow} />
      {([0, 1] as const).map((i) => (
        <group key={i}>
          <mesh geometry={g.wing[i]} material={m.camo} {...shadow} />
          <mesh geometry={g.band[i]} material={m.yellow} />
          <mesh geometry={g.canard[i]} material={m.camo} {...shadow} />
          <mesh geometry={g.fin[i]} material={m.camo} {...shadow} />
          <mesh geometry={g.intake[i]} material={m.camo} />
        </group>
      ))}

      {/* Hinomaru: wing tops, wing undersides, fuselage sides */}
      {[1, -1].map((sx) => (
        <group key={sx}>
          <mesh geometry={g.roundel} material={m.red} position={[sx * 3.9, top, -1.6]} rotation-x={-Math.PI / 2} />
          <mesh geometry={g.roundel} material={m.red} position={[sx * 3.9, bot, -1.6]} rotation-x={Math.PI / 2} />
          <mesh
            geometry={g.roundel}
            material={m.red}
            position={[sx * 0.55, 0.05, -2.2]}
            rotation-y={(sx * Math.PI) / 2}
            scale={0.75}
          />
          <mesh geometry={g.bumper} material={m.tyre} position={[sx * 2.0, -1.12, -2.3]} />
        </group>
      ))}

      {/* Control surfaces on hinges */}
      <primitive object={refs.flapL} position={[1.17, 0.05, 2.82]}>
        <mesh geometry={g.flap} material={m.camo} />
      </primitive>
      <primitive object={refs.flapR} position={[-1.17, 0.05, 2.82]}>
        <mesh geometry={g.flap} material={m.camo} />
      </primitive>
      <primitive object={refs.ailL} position={[4.25, WING_Y, -2.45]}>
        <mesh geometry={g.aileron} material={m.camo} {...shadow} />
      </primitive>
      <primitive object={refs.ailR} position={[-4.25, WING_Y, -2.45]}>
        <mesh geometry={g.aileron} material={m.camo} {...shadow} />
      </primitive>
      <primitive object={refs.rudL} position={[2.0, 0.3, -2.5]}>
        <mesh geometry={g.rudder} material={m.camo} {...shadow} />
      </primitive>
      <primitive object={refs.rudR} position={[-2.0, 0.3, -2.5]}>
        <mesh geometry={g.rudder} material={m.camo} {...shadow} />
      </primitive>

      {/* Six-blade pusher propeller */}
      <primitive object={refs.prop} position={[0, 0.05, -4.45]}>
        <mesh geometry={g.spinner} material={m.red} {...shadow} />
        {[0, 1, 2, 3, 4, 5].map((i) => (
          <group key={i} rotation-z={(i * Math.PI) / 3}>
            <mesh geometry={g.blade} material={m.prop} rotation-y={0.35} {...shadow} />
          </group>
        ))}
      </primitive>

      {/* Tricycle landing gear */}
      <primitive object={refs.legL} position={[1.5, WING_Y - 0.08, -0.9]}>
        <mesh geometry={g.mainLeg} material={m.metal} {...shadow} />
        <mesh geometry={g.mainWheel} material={m.tyre} {...shadow} />
      </primitive>
      <primitive object={refs.legR} position={[-1.5, WING_Y - 0.08, -0.9]}>
        <mesh geometry={g.mainLeg} material={m.metal} {...shadow} />
        <mesh geometry={g.mainWheel} material={m.tyre} {...shadow} />
      </primitive>
      <primitive object={refs.legN} position={[0, -0.45, 2.4]}>
        <mesh geometry={g.noseLeg} material={m.metal} {...shadow} />
        <mesh geometry={g.noseWheel} material={m.tyre} {...shadow} />
      </primitive>
    </group>
  );
}
