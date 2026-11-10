import { useGLTF } from "@react-three/drei";
import { useLayoutEffect, useMemo } from "react";
import * as THREE from "three";
import sankaModel from "@/assets/models/sanka-mk-b.glb.asset.json";
import { runtime, type Rig } from "../runtime";
import { copyModel, rememberPristine } from "./modelCopy";
import { splitSankaGear } from "./sankaGear";

// The user's Rostock Sanka Mk. B, converted from their OBJ export: palette colours
// baked to vertex colours, static parts merged, moving parts on their own hinge nodes.
// The file is already in sim body axes (metres, origin at the CG), so no offset here.

const DEG = Math.PI / 180;
const MAX = { canard: 20 * DEG, aileron: 18 * DEG };
const GEAR_SWING = { main: 88 * DEG, nose: 90 * DEG };
const ease = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** "Fabulous FAYE" canopy-rail marking (left side), from the model's label position. */
const NOSE_ART = { text: "FABULOUS FAYE", pos: [0.264, 0.625, 1.68] as const, size: [0.37, 0.04] as const };

function useNoseArt() {
  return useMemo(() => {
    const c = document.createElement("canvas");
    c.width = 1024;
    c.height = 112;
    const g = c.getContext("2d")!;
    g.fillStyle = "#ececec";
    g.font = "900 92px 'Arial Narrow', 'Roboto Condensed', Impact, sans-serif";
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.fillText(NOSE_ART.text, 512, 60, 1000);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
    const mat = new THREE.MeshBasicMaterial({
      map: tex,
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -4,
    });
    const geo = new THREE.PlaneGeometry(NOSE_ART.size[0], NOSE_ART.size[1]);
    return { mat, geo };
  }, []);
}

export function SankaModel({ rig }: { rig?: Rig } = {}) {
  const { scene: loaded } = useGLTF(sankaModel.url);
  rememberPristine(loaded);
  const scene = useMemo(() => (rig ? copyModel(loaded) : loaded), [loaded, rig]);
  const art = useNoseArt();

  useLayoutEffect(() => {
    const nodes: Record<string, THREE.Object3D> = {};
    scene.traverse((o) => {
      nodes[o.name] = o;
      const mesh = o as THREE.Mesh;
      if (mesh.isMesh) {
        mesh.castShadow = true;
        mesh.receiveShadow = false;
        mesh.frustumCulled = false;
      }
    });
    const q = new THREE.Quaternion();
    const turn = (name: string, fallback: [number, number, number]) => {
      const node = nodes[name];
      if (!node) return () => {};
      const a = (node.userData["axis"] as number[] | undefined) ?? fallback;
      const axis = new THREE.Vector3(a[0], a[1], a[2]).normalize();
      return (angle: number) => {
        node.quaternion.copy(q.setFromAxisAngle(axis, angle));
      };
    };
    const propF = turn("PropFront", [0, 0, 1]);
    const propR = turn("PropRear", [0, 0, 1]);
    const canard = turn("Canard", [1, 0, 0]);
    const ailL = turn("AileronL", [1, 0, 0]);
    const ailR = turn("AileronR", [1, 0, 0]);
    const gearL = turn("GearMainL", [0, 0, 1]);
    const gearR = turn("GearMainR", [0, 0, 1]);
    const nose = turn("GearNose", [1, 0, 0]);
    const legL = nodes["GearMainL"] as THREE.Mesh | undefined;
    const legR = nodes["GearMainR"] as THREE.Mesh | undefined;
    const braceL = legL?.isMesh ? splitSankaGear(legL, 1) : () => {};
    const braceR = legR?.isMesh ? splitSankaGear(legR, -1) : () => {};

    const R = rig ?? runtime.rig;
    R.surfaces = (e, a) => {
      // Canard: nose-up stick lowers its trailing edge (more lift up front).
      canard(-e * MAX.canard);
      // Hinge axes point outboard-left, so + raises the trailing edge.
      ailR(a * MAX.aileron); // right aileron up when rolling right
      ailL(-a * MAX.aileron);
    };
    // Contra-rotating: front three blades one way, rear three the other.
    R.spinner = (angle) => {
      propF(angle);
      propR(-angle);
    };
    R.gear = (position) => {
      const up = 1 - position;
      const leg = ease(0, 1, up) * GEAR_SWING.main;
      gearL(-leg); // mains fold inward towards the belly
      gearR(leg);
      // Drag braces fold flat into the wing instead of swinging up through it.
      const f = leg / GEAR_SWING.main;
      braceL(-leg, f);
      braceR(leg, f);
      nose(-ease(0, 0.9, up) * GEAR_SWING.nose); // nose leg folds forward; its door closes the bay
    };
    if (rig) return () => void Object.assign(rig, { surfaces: undefined, spinner: undefined, gear: undefined });
    const raf = requestAnimationFrame(() =>
      document.querySelector("[data-game-root]")?.setAttribute("data-scene-ready", "1"),
    );
    return () => {
      cancelAnimationFrame(raf);
      runtime.rig = {};
    };
  }, [scene, rig]);

  return (
    <group>
      <primitive object={scene} />
      <mesh
        geometry={art.geo}
        material={art.mat}
        position={[NOSE_ART.pos[0], NOSE_ART.pos[1], NOSE_ART.pos[2]]}
        rotation-y={Math.PI / 2}
      />
    </group>
  );
}
