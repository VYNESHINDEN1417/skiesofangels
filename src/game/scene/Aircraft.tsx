import { useGLTF } from "@react-three/drei";
import { useLayoutEffect } from "react";
import * as THREE from "three";
import p51Model from "@/assets/models/p51-mustang.glb.asset.json";
import { runtime } from "../runtime";

/** Real P-51D wingspan / model wingspan in file units. */
export const MODEL_SCALE = 11.28 / 8.584;
/** Centre of gravity in model units (glTF axes: +Z nose, +Y up, +X left wing). */
const CG = new THREE.Vector3(0, 0.75, 0.9);

const DEG = Math.PI / 180;
const MAX = { elevator: 24 * DEG, aileron: 18 * DEG, rudder: 25 * DEG };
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
export function AircraftModel() {
  const { scene } = useGLTF(p51Model.url);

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
      const rest: THREE.Quaternion = (bone.userData.rest ??= bone.quaternion.clone());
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
    // The file is posed with the gear stowed; its skin's bind pose has the gear
    // down. Each gear bone swings between those two poses of the original rig.
    let skinned: THREE.SkinnedMesh | undefined;
    scene.traverse((o) => {
      if (!skinned && (o as THREE.SkinnedMesh).isSkinnedMesh) skinned = o as THREE.SkinnedMesh;
    });
    const gearBone = (name: string) => {
      const bone = findBone(scene, name);
      const sk = skinned?.skeleton;
      if (!bone || !sk) return () => {};
      const i = sk.bones.indexOf(bone as THREE.Bone);
      const pi = sk.bones.indexOf(bone.parent as THREE.Bone);
      if (i < 0) return () => {};
      const bind = sk.boneInverses[i]!.clone().invert();
      const parentBind = pi >= 0 ? sk.boneInverses[pi]!.clone() : new THREE.Matrix4();
      const down = new THREE.Quaternion();
      parentBind.multiply(bind).decompose(new THREE.Vector3(), down, new THREE.Vector3());
      // Remember the file's pose once: effects can re-run after the rig has moved the bone.
      const up: THREE.Quaternion = (bone.userData.stowed ??= bone.quaternion.clone());
      return (t: number) => bone.quaternion.slerpQuaternions(up, down, t); // t: 1 = down
    };
    const legs = ["GearMain.L", "GearMain.R", "GearDoor.L", "GearDoor.R"].map(gearBone);
    const inner = ["GearSmall.L", "GearSmall.R"].map(gearBone);
    const tail = gearBone("GearTail");

    runtime.rig.surfaces = (e, a, r) => {
      elevL(e * MAX.elevator);
      elevR(e * MAX.elevator);
      ailR(a * MAX.aileron); // right aileron up when rolling right
      ailL(-a * MAX.aileron);
      rudder(r * MAX.rudder);
    };
    runtime.rig.spinner = spinner;
    runtime.rig.gear = (position) => {
      // Retracting: legs fold first, then the inner doors close behind them
      // (and open first when the gear comes down).
      const up = 1 - position;
      const legT = 1 - ease(0, 0.8, up);
      legs.forEach((f) => f(legT));
      inner.forEach((f) => f(1 - ease(0.7, 1, up)));
      tail(1 - ease(0.1, 0.8, up));
    };
    const raf = requestAnimationFrame(() =>
      document.querySelector("[data-game-root]")?.setAttribute("data-scene-ready", "1"),
    );
    return () => {
      cancelAnimationFrame(raf);
      runtime.rig = {};
    };
  }, [scene]);

  return (
    <group scale={MODEL_SCALE} position={[-CG.x * MODEL_SCALE, -CG.y * MODEL_SCALE, -CG.z * MODEL_SCALE]}>
      <primitive object={scene} />
    </group>
  );
}
