import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo } from "react";
import * as THREE from "three";
import { runtime } from "../runtime";
import { useGameUi } from "../settings";
import { emptyPose, samplePose, sampleIndex, tapeTime } from "../sim/replay";

/** Half width of the path ribbon (m). Two crossed strips so it never vanishes edge-on. */
const HALF_WIDTH = 0.8;
const PAST_COLOR = "#ffc247";
const FUTURE_COLOR = "#fff3d6";

/** Replay only: the exact flown path in the world. Hidden while a video renders. */
export function FlightPath() {
  const replay = useGameUi((s) => s.replay);
  return replay ? <Ribbon /> : null;
}

function Ribbon() {
  const built = useMemo(() => {
    const tape = runtime.replay.tape;
    const n = tape.count;
    const pos = new Float32Array(n * 4 * 3);
    const segs = Math.max(0, n - 1);
    const index = new Uint32Array(segs * 12);
    const pose = emptyPose();
    const q = new THREE.Quaternion();
    const r = new THREE.Vector3();
    const u = new THREE.Vector3();
    for (let i = 0; i < n; i++) {
      samplePose(tape, tapeTime(tape, i), pose);
      q.set(pose.q.x, pose.q.y, pose.q.z, pose.q.w);
      r.set(HALF_WIDTH, 0, 0).applyQuaternion(q);
      u.set(0, HALF_WIDTH, 0).applyQuaternion(q);
      const o = i * 12;
      const { x, y, z } = pose.pos;
      pos.set([x - r.x, y - r.y, z - r.z, x + r.x, y + r.y, z + r.z, x - u.x, y - u.y, z - u.z, x + u.x, y + u.y, z + u.z], o);
    }
    for (let i = 0; i < segs; i++) {
      const a = i * 4;
      const b = a + 4;
      index.set([a, a + 1, b, a + 1, b + 1, b, a + 2, a + 3, b + 2, a + 3, b + 3, b + 2], i * 12);
    }
    const attr = new THREE.BufferAttribute(pos, 3);
    const idx = new THREE.BufferAttribute(index, 1);
    const past = new THREE.BufferGeometry();
    past.setAttribute("position", attr);
    past.setIndex(idx);
    const future = new THREE.BufferGeometry();
    future.setAttribute("position", attr);
    future.setIndex(idx);
    past.computeBoundingSphere();
    future.boundingSphere = past.boundingSphere;
    const pastMat = new THREE.MeshBasicMaterial({ color: PAST_COLOR, side: THREE.DoubleSide, fog: false, toneMapped: false });
    const futureMat = new THREE.MeshBasicMaterial({
      color: FUTURE_COLOR,
      side: THREE.DoubleSide,
      fog: false,
      transparent: true,
      opacity: 0.3,
      depthWrite: false,
      toneMapped: false,
    });
    const group = new THREE.Group();
    group.add(new THREE.Mesh(past, pastMat), new THREE.Mesh(future, futureMat));
    return { group, past, future, pastMat, futureMat };
  }, []);

  useEffect(
    () => () => {
      built.past.dispose();
      built.future.dispose();
      built.pastMat.dispose();
      built.futureMat.dispose();
    },
    [built],
  );

  useFrame(() => {
    const r = runtime.replay;
    built.group.visible = !r.rendering;
    const i = sampleIndex(r.tape, r.t);
    built.past.setDrawRange(0, i * 12);
    built.future.setDrawRange(i * 12, Infinity);
  });

  return <primitive object={built.group} />;
}
