import { useGLTF } from "@react-three/drei";
import { useLayoutEffect, useMemo } from "react";
import * as THREE from "three";
import p51Model from "@/assets/models/p51-mustang.glb.asset.json";
import { runtime, type Rig } from "../runtime";
import { copyModel, rememberPristine } from "./modelCopy";

/** Real P-51D wingspan / model wingspan in file units. */
export const MODEL_SCALE = 11.28 / 8.584;
/** Centre of gravity in model units (glTF axes: +Z nose, +Y up, +X left wing). */
const CG = new THREE.Vector3(0, 0.75, 0.9);

const DEG = Math.PI / 180;
const MAX = { elevator: 24 * DEG, aileron: 18 * DEG, rudder: 25 * DEG };
/** Gear travel (rad), from the rotation limits in the original .blend rig. */
const GEAR_SWING = { main: 1.522, door: 1.431, inner: 1.642, tail: 1.6 };
const ease = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

useGLTF.preload(p51Model.url);

function findBone(scene: THREE.Object3D, name: string) {
  const plain = name.replace(/\./g, "");
  let found: THREE.Object3D | undefined;
  scene.traverse((o) => {
    if (!found && (o.name === name || o.name === plain)) found = o;
  });
  return found;
}

/** The uploaded P-51 with its own textures, pivoted on the centre of gravity. */
export function AircraftModel({ rig }: { rig?: Rig } = {}) {
  const { scene: loaded } = useGLTF(p51Model.url);
  rememberPristine(loaded);
  const scene = useMemo(() => (rig ? copyModel(loaded) : loaded), [loaded, rig]);

  useLayoutEffect(() => {
    scene.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (mesh.isMesh) {
        mesh.castShadow = true;
        mesh.receiveShadow = false;
        mesh.frustumCulled = false;
        const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        mats.forEach((m) => {
          const sm = m as THREE.MeshStandardMaterial;
          if (sm.isMeshStandardMaterial) {
            sm.envMapIntensity = 0.8;
            sm.metalness = Math.min(sm.metalness, 0.18);
          }
        });
      }
    });
    scene.updateMatrixWorld(true);
    const rootInv = scene.getWorldQuaternion(new THREE.Quaternion()).invert();
    const tmp = new THREE.Quaternion();

    const hinge = (name: string, modelAxis: (qRel: THREE.Quaternion) => THREE.Vector3) => {
      const bone = findBone(scene, name);
      if (!bone) return () => {};
      const saved = bone.userData["rest"];
      const rest: THREE.Quaternion = saved instanceof THREE.Quaternion ? saved : bone.quaternion.clone();
      bone.userData["rest"] = rest;
      const qRel = rootInv.clone().multiply(bone.getWorldQuaternion(new THREE.Quaternion()));
      const axis = modelAxis(qRel).applyQuaternion(qRel.clone().invert()).normalize();
      return (angle: number) => {
        bone.quaternion.copy(rest).multiply(tmp.setFromAxisAngle(axis, angle));
      };
    };
    // Hinge along the bone's own lateral axis, oriented so + = trailing edge up.
    const lateral = (qRel: THREE.Quaternion) => {
      const v = new THREE.Vector3(1, 0, 0).applyQuaternion(qRel);
      return v.x < 0 ? v.negate() : v;
    };
    const vertical = () => new THREE.Vector3(0, 1, 0);
    const forward = () => new THREE.Vector3(0, 0, 1);

    const elevL = hinge("Elevator.L", lateral);
    const elevR = hinge("Elevator.R", lateral);
    const ailL = hinge("Aileron.L", lateral);
    const ailR = hinge("Aileron.R", lateral);
    const rudder = hinge("Rudder", vertical);
    const spinner = hinge("Spinner", forward);
    // Main legs fold inward about the fore-aft axis; the inner doors close after them.
    const gearL = hinge("GearMain.L", forward);
    const gearR = hinge("GearMain.R", forward);
    const doorL = hinge("GearDoor.L", forward);
    const doorR = hinge("GearDoor.R", forward);
    const innerL = hinge("GearSmall.L", forward);
    const innerR = hinge("GearSmall.R", forward);
    const tail = hinge("GearTail", lateral);
    const tailBone = findBone(scene, "GearTail");

    const R = rig ?? runtime.rig;
    R.surfaces = (e, a, r) => {
      elevL(e * MAX.elevator);
      elevR(e * MAX.elevator);
      ailR(a * MAX.aileron); // right aileron up when rolling right
      ailL(-a * MAX.aileron);
      rudder(r * MAX.rudder);
    };
    R.spinner = spinner;
    R.gear = (position) => {
      // Retracting: legs fold first, then the inner doors close behind them
      // (and open first when the gear comes down).
      const up = 1 - position;
      const leg = ease(0, 0.8, up) * GEAR_SWING.main;
      const inner = ease(0.7, 1, up) * GEAR_SWING.inner;
      gearL(-leg);
      gearR(leg);
      doorL(-Math.min(leg, GEAR_SWING.door));
      doorR(Math.min(leg, GEAR_SWING.door));
      innerL(inner);
      innerR(-inner);
      tail(-ease(0.1, 0.8, up) * GEAR_SWING.tail);
      // The tail wheel well is shallow in this model: tuck the wheel fully out of sight.
      tailBone?.scale.setScalar(1 - 0.999 * ease(0.6, 0.9, up));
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
    <group scale={MODEL_SCALE} position={[-CG.x * MODEL_SCALE, -CG.y * MODEL_SCALE, -CG.z * MODEL_SCALE]}>
      <primitive object={scene} />
    </group>
  );
}
