import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { runtime } from "../runtime";
import { TERRAIN_DETAIL, useSettings } from "../settings";
import { CHUNK_SIZE } from "../sim/terrain";
import { buildChunkGeometry } from "./terrainMesh";

interface Chunk {
  mesh: THREE.Mesh;
  segs: number;
}

/** Streams terrain chunks around the aircraft with three LOD rings. */
export function Terrain() {
  const level = useSettings((s) => s.graphics.terrain);
  const detail = TERRAIN_DETAIL[level];
  const group = useRef<THREE.Group>(null);
  const material = useMemo(
    () => new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true }),
    [],
  );
  const state = useRef({
    chunks: new Map<string, Chunk>(),
    want: new Map<string, number>(),
    queue: [] as { key: string; cx: number; cz: number; segs: number; d: number }[],
    lastKey: "",
  });

  useEffect(() => {
    const st = state.current;
    return () => {
      st.chunks.forEach((c) => c.mesh.geometry.dispose());
      st.chunks.clear();
      material.dispose();
    };
  }, [material]);

  useFrame(() => {
    const st = state.current;
    const g = group.current;
    if (!g) return;
    const ccx = Math.floor(runtime.focus.x / CHUNK_SIZE);
    const ccz = Math.floor(runtime.focus.z / CHUNK_SIZE);
    const key = `${ccx},${ccz},${level}`;
    if (key !== st.lastKey) {
      st.lastKey = key;
      st.want.clear();
      st.queue = [];
      const R = detail.radius;
      for (let dz = -R; dz <= R; dz++) {
        for (let dx = -R; dx <= R; dx++) {
          const dist = Math.hypot(dx, dz);
          if (dist > R + 0.5) continue;
          const ring = Math.max(Math.abs(dx), Math.abs(dz));
          const segs = ring <= detail.nearRing ? 40 : ring <= detail.midRing ? 20 : 10;
          const k = `${ccx + dx},${ccz + dz}`;
          st.want.set(k, segs);
          const have = st.chunks.get(k);
          if (!have || have.segs !== segs) st.queue.push({ key: k, cx: ccx + dx, cz: ccz + dz, segs, d: dist });
        }
      }
      st.queue.sort((a, b) => a.d - b.d);
      // drop chunks that left the view radius
      st.chunks.forEach((c, k) => {
        if (!st.want.has(k)) {
          g.remove(c.mesh);
          c.mesh.geometry.dispose();
          st.chunks.delete(k);
        }
      });
    }
    // Build a few chunks per frame, nearest first.
    const budget = st.chunks.size < 9 ? 6 : 2;
    for (let n = 0; n < budget && st.queue.length; n++) {
      const job = st.queue.shift()!;
      if (st.want.get(job.key) !== job.segs) continue;
      const geo = buildChunkGeometry(job.cx, job.cz, job.segs);
      const old = st.chunks.get(job.key);
      if (old) {
        old.mesh.geometry.dispose();
        old.mesh.geometry = geo;
        old.segs = job.segs;
      } else {
        const mesh = new THREE.Mesh(geo, material);
        mesh.position.set(job.cx * CHUNK_SIZE, 0, job.cz * CHUNK_SIZE);
        mesh.receiveShadow = true;
        mesh.matrixAutoUpdate = false;
        mesh.updateMatrix();
        g.add(mesh);
        st.chunks.set(job.key, { mesh, segs: job.segs });
      }
    }
  });

  return <group ref={group} />;
}
