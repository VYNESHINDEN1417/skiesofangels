import type * as THREE from "three";
import { clone } from "three/examples/jsm/utils/SkeletonUtils.js";

// AI aircraft reuse the player's loaded models. Rigging mutates a scene (hinges,
// split gear parts), so copies are taken from an untouched clone made before any rig ran.
const pristine = new WeakMap<THREE.Object3D, THREE.Object3D>();

/** Call during render, before the model is rigged. */
export function rememberPristine(scene: THREE.Object3D) {
  if (!pristine.has(scene)) pristine.set(scene, clone(scene));
}

/** A fresh, independently rigged copy of a loaded model. */
export function copyModel(scene: THREE.Object3D) {
  rememberPristine(scene);
  return clone(pristine.get(scene) ?? scene);
}
