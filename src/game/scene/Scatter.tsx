import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { runtime } from "../runtime";
import { TERRAIN_DETAIL, useSettings } from "../settings";
import {
  HOUSE_STRIDE,
  scatterChunk,
  TREE_BROADLEAF,
  TREE_CONIFER,
  TREE_STRIDE,
  type ChunkScatter,
} from "../sim/scatter";
import { CHUNK_SIZE } from "../sim/terrain";
import {
  broadleafGeometry,
  coniferGeometry,
  farBroadleafGeometry,
  farConiferGeometry,
  houseGeometry,
  pineGeometry,
} from "./geometries";

const CAP_NEAR = 14000;
const CAP_FAR = 22000;
const CAP_HOUSES = 2500;

const m4 = new THREE.Matrix4();
const q = new THREE.Quaternion();
const pos = new THREE.Vector3();
const scl = new THREE.Vector3();
const up = new THREE.Vector3(0, 1, 0);
const color = new THREE.Color();
const WALL_TINTS = ["#ffffff", "#f6e3c4", "#e8eef2", "#f2d7c9", "#dfe6cf"].map((c) => new THREE.Color(c));

function makeInstanced(geo: THREE.BufferGeometry, mat: THREE.Material, cap: number) {
  const m = new THREE.InstancedMesh(geo, mat, cap);
  m.count = 0;
  m.frustumCulled = false;
  m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  m.setColorAt(0, color.set("#ffffff"));
  return m;
}

/** Instanced trees (two LODs) and village houses around the aircraft. */
export function Scatter() {
  const level = useSettings((s) => s.graphics.terrain);
  // Tree shadows are the most expensive shadow casters: high terrain detail only.
  const shadows = useSettings((s) => s.graphics.shadows && s.graphics.terrain === "high");
  const detail = TERRAIN_DETAIL[level];

  const meshes = useMemo(() => {
    const mat = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });
    return {
      mat,
      near: [
        makeInstanced(coniferGeometry(), mat, CAP_NEAR),
        makeInstanced(pineGeometry(), mat, CAP_NEAR),
        makeInstanced(broadleafGeometry(), mat, CAP_NEAR),
      ],
      far: [
        makeInstanced(farConiferGeometry(), mat, CAP_FAR),
        makeInstanced(farBroadleafGeometry(), mat, CAP_FAR),
      ],
      houses: makeInstanced(houseGeometry(), mat, CAP_HOUSES),
    };
  }, []);

  useEffect(
    () => () => {
      [...meshes.near, ...meshes.far, meshes.houses].forEach((m) => {
        m.geometry.dispose();
        m.dispose();
      });
      meshes.mat.dispose();
    },
    [meshes],
  );

  useEffect(() => {
    meshes.near.forEach((m) => (m.castShadow = shadows));
    meshes.houses.castShadow = shadows;
  }, [meshes, shadows]);

  const cache = useRef(new Map<string, ChunkScatter>());
  const last = useRef("");

  useEffect(() => {
    cache.current.clear();
    last.current = "";
  }, [detail.treeDensity]);

  useFrame(() => {
    const ccx = Math.floor(runtime.focus.x / CHUNK_SIZE);
    const ccz = Math.floor(runtime.focus.z / CHUNK_SIZE);
    const key = `${ccx},${ccz},${level}`;
    if (key === last.current) return;
    last.current = key;

    const counts = { near: [0, 0, 0], far: [0, 0], houses: 0 };
    const R = Math.max(detail.treeRing, 1);
    const used = new Set<string>();
    for (let dz = -R; dz <= R; dz++) {
      for (let dx = -R; dx <= R; dx++) {
        const cx = ccx + dx;
        const cz = ccz + dz;
        const k = `${cx},${cz}`;
        used.add(k);
        let sc = cache.current.get(k);
        if (!sc) {
          sc = scatterChunk(cx, cz, detail.treeDensity);
          cache.current.set(k, sc);
        }
        const ring = Math.max(Math.abs(dx), Math.abs(dz));
        const nearDetail = ring <= detail.detailTreeRing;

        for (let i = 0; i < sc.treeCount; i++) {
          const o = i * TREE_STRIDE;
          const type = sc.trees[o + 5]! as 0 | 1 | 2;
          let mesh: THREE.InstancedMesh;
          let idx: number;
          if (nearDetail) {
            if (counts.near[type]! >= CAP_NEAR) continue;
            mesh = meshes.near[type]!;
            idx = counts.near[type]!;
            counts.near[type] = idx + 1;
          } else {
            const f = type === TREE_BROADLEAF ? 1 : 0;
            if (counts.far[f]! >= CAP_FAR) continue;
            mesh = meshes.far[f]!;
            idx = counts.far[f]!;
            counts.far[f] = idx + 1;
          }
          const T = sc.trees;
          const s = T[o + 3]!;
          pos.set(T[o]!, T[o + 1]!, T[o + 2]!);
          q.setFromAxisAngle(up, T[o + 4]!);
          scl.set(s, s * (type === TREE_CONIFER ? 1 : 1.08), s);
          m4.compose(pos, q, scl);
          mesh.setMatrixAt(idx, m4);
          const t = T[o + 6]!;
          color.setRGB(0.82 + t * 0.3, 0.88 + t * 0.2, 0.8 + (1 - t) * 0.2);
          mesh.setColorAt(idx, color);
        }

        for (let i = 0; i < sc.houseCount && counts.houses < CAP_HOUSES; i++) {
          const o = i * HOUSE_STRIDE;
          const idx = counts.houses++;
          const Hs = sc.houses;
          pos.set(Hs[o]!, Hs[o + 1]!, Hs[o + 2]!);
          q.setFromAxisAngle(up, Hs[o + 6]!);
          scl.set(Hs[o + 3]!, Hs[o + 4]!, Hs[o + 5]!);
          m4.compose(pos, q, scl);
          meshes.houses.setMatrixAt(idx, m4);
          const variant = Hs[o + 7]!;
          meshes.houses.setColorAt(
            idx,
            variant ? color.set("#c98a6a") : WALL_TINTS[Math.abs(Math.floor(Hs[o]! * 7.13)) % WALL_TINTS.length]!,
          );
        }
      }
    }
    // forget far-away chunk scatter to bound memory
    if (cache.current.size > 120) cache.current.forEach((_, k) => !used.has(k) && cache.current.delete(k));

    const finish = (m: THREE.InstancedMesh, n: number) => {
      m.count = n;
      m.instanceMatrix.needsUpdate = true;
      if (m.instanceColor) m.instanceColor.needsUpdate = true;
    };
    meshes.near.forEach((m, i) => finish(m, counts.near[i]!));
    meshes.far.forEach((m, i) => finish(m, counts.far[i]!));
    finish(meshes.houses, counts.houses);
  });

  return (
    <group>
      {meshes.near.map((m, i) => (
        <primitive key={`n${i}`} object={m} />
      ))}
      {meshes.far.map((m, i) => (
        <primitive key={`f${i}`} object={m} />
      ))}
      <primitive object={meshes.houses} />
    </group>
  );
}
