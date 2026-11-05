import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo } from "react";
import * as THREE from "three";
import { bullets, MAX_BULLETS } from "../sim/bullets";

const Z = new THREE.Vector3(0, 0, 1);

export function Tracers() {
  const mesh = useMemo(() => {
    const geo = new THREE.BoxGeometry(0.28, 0.28, 14);
    const mat = new THREE.MeshBasicMaterial({ color: "#ffd27a", toneMapped: false, fog: false });
    const m = new THREE.InstancedMesh(geo, mat, MAX_BULLETS);
    m.count = 0;
    m.frustumCulled = false;
    return m;
  }, []);
  useEffect(
    () => () => {
      mesh.geometry.dispose();
      (mesh.material as THREE.Material).dispose();
      mesh.dispose();
    },
    [mesh],
  );
  const tmp = useMemo(
    () => ({ m: new THREE.Matrix4(), q: new THREE.Quaternion(), p: new THREE.Vector3(), d: new THREE.Vector3(), s: new THREE.Vector3(1, 1, 1) }),
    [],
  );
  useFrame(() => {
    const n = Math.min(bullets.length, MAX_BULLETS);
    for (let i = 0; i < n; i++) {
      const b = bullets[i]!;
      tmp.d.set(b.vel.x, b.vel.y, b.vel.z).normalize();
      tmp.q.setFromUnitVectors(Z, tmp.d);
      tmp.p.set(b.pos.x, b.pos.y, b.pos.z);
      tmp.m.compose(tmp.p, tmp.q, tmp.s);
      mesh.setMatrixAt(i, tmp.m);
    }
    mesh.count = n;
    mesh.instanceMatrix.needsUpdate = true;
  });
  return <primitive object={mesh} />;
}
