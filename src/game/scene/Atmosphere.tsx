import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { runtime } from "../runtime";
import { CLOUD_DETAIL, useGameUi, useSettings } from "../settings";
import {
  cloudFragmentOpacity,
  cloudTerminationOpacity,
  shouldDissolveCloud,
} from "../sim/clouds";
import { hash01 } from "../sim/noise";
import { WATER_LEVEL } from "../sim/terrain";

export const SKY = {
  horizon: "#cfe4ee",
  zenith: "#3f86cf",
  fog: "#c6dde8",
  sunDir: new THREE.Vector3(0.45, 0.62, -0.64).normalize(),
};

/** Gradient sky dome with a soft sun, always centred on the camera. */
export function Sky({ radius }: { radius: number }) {
  const ref = useRef<THREE.Mesh>(null);
  const material = useMemo(
    () =>
      new THREE.ShaderMaterial({
        side: THREE.BackSide,
        depthWrite: false,
        fog: false,
        uniforms: {
          horizon: { value: new THREE.Color(SKY.horizon) },
          zenith: { value: new THREE.Color(SKY.zenith) },
          sunDir: { value: SKY.sunDir },
        },
        vertexShader: /* glsl */ `
          varying vec3 vDir;
          void main() {
            vDir = normalize(position);
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          }`,
        fragmentShader: /* glsl */ `
          uniform vec3 horizon; uniform vec3 zenith; uniform vec3 sunDir;
          varying vec3 vDir;
          void main() {
            float h = clamp(vDir.y, -1.0, 1.0);
            float t = clamp(h * 1.6, 0.0, 1.0);
            t = t * (2.0 - t);
            vec3 col = mix(horizon, zenith, t);
            col = mix(col, horizon * 0.92, clamp(-h * 3.0, 0.0, 1.0));
            float s = max(dot(normalize(vDir), sunDir), 0.0);
            col += vec3(1.0, 0.92, 0.75) * (pow(s, 600.0) * 1.2 + pow(s, 12.0) * 0.18);
            gl_FragColor = vec4(col, 1.0);
            #include <colorspace_fragment>
          }`,
      }),
    [],
  );
  useEffect(() => () => material.dispose(), [material]);
  useFrame(({ camera }) => ref.current?.position.copy(camera.position));
  return (
    <mesh ref={ref} material={material} renderOrder={-1} frustumCulled={false}>
      <sphereGeometry args={[radius, 24, 12]} />
    </mesh>
  );
}

/** Single water sheet at the water line; rivers and lakes are terrain dips below it. */
export function Water({ size }: { size: number }) {
  const ref = useRef<THREE.Mesh>(null);
  useFrame(() => {
    const m = ref.current;
    if (!m) return;
    m.position.set(Math.round(runtime.focus.x / 200) * 200, WATER_LEVEL, Math.round(runtime.focus.z / 200) * 200);
  });
  return (
    <mesh ref={ref} rotation-x={-Math.PI / 2} receiveShadow>
      <planeGeometry args={[size * 2, size * 2]} />
      <meshLambertMaterial color="#3d93b8" emissive="#0e3a52" emissiveIntensity={0.35} />
    </mesh>
  );
}

interface CloudPuff {
  localX: number;
  localY: number;
  localZ: number;
  radius: number;
  removed: boolean;
}

interface CloudSeed {
  x: number;
  z: number;
  y: number;
  size: number;
  rotation: number;
  puffs: CloudPuff[];
  totalVolume: number;
  worldX: number;
  worldZ: number;
  lastX: number | null;
  lastZ: number | null;
  lastCarvedAt: number;
  terminatedAt: number | null;
}

interface CloudFragment {
  position: THREE.Vector3;
  rotation: THREE.Quaternion;
  scale: THREE.Vector3;
  color: THREE.Color;
  bornAt: number;
}

const MAX_CLOUD_FRAGMENTS = 1024;
const FRAGMENT_EMIT_INTERVAL = 0.12;

function cloudPuffGeometry() {
  const geometry = new THREE.IcosahedronGeometry(1, 0).toNonIndexed();
  const positions = geometry.getAttribute("position");
  const colors = new Float32Array(positions.count * 3);
  for (let i = 0; i < positions.count; i++) {
    const shade = 0.78 + 0.22 * ((positions.getY(i) + 1) * 0.5);
    colors[i * 3] = shade;
    colors[i * 3 + 1] = shade;
    colors[i * 3 + 2] = shade;
  }
  geometry.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  return geometry;
}

function cloudMaterial() {
  const material = new THREE.MeshLambertMaterial({
    vertexColors: true,
    flatShading: true,
    transparent: true,
    depthWrite: false,
  });
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace(
        "#include <common>",
        "#include <common>\nattribute float instanceOpacity;\nvarying float vCloudOpacity;",
      )
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvCloudOpacity = instanceOpacity;");
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", "#include <common>\nvarying float vCloudOpacity;")
      .replace("#include <color_fragment>", "#include <color_fragment>\ndiffuseColor.a *= vCloudOpacity;");
  };
  material.customProgramCacheKey = () => "faceted-cloud-instance-opacity-v1";
  return material;
}

function cloudPuffPosition(seed: CloudSeed, puff: CloudPuff, out: THREE.Vector3) {
  const c = Math.cos(seed.rotation);
  const s = Math.sin(seed.rotation);
  const x = puff.localX * seed.size;
  const z = puff.localZ * seed.size;
  out.set(seed.worldX + x * c - z * s, seed.y + puff.localY * seed.size, seed.worldZ + x * s + z * c);
}

function resetCloud(seed: CloudSeed) {
  for (const puff of seed.puffs) puff.removed = false;
  seed.lastCarvedAt = -Infinity;
  seed.terminatedAt = null;
}

/** Faceted clouds permanently lose puffs as the aircraft cuts through them. */
export function Clouds() {
  const level = useSettings((s) => s.graphics.clouds);
  const cfg = CLOUD_DETAIL[level];
  const baseGeometry = useMemo(() => cloudPuffGeometry(), []);
  const cloudInstances = useMemo(() => {
    const count = cfg.count * cfg.puffs;
    const geometry = baseGeometry.clone();
    const opacity = new THREE.InstancedBufferAttribute(new Float32Array(count).fill(1), 1);
    geometry.setAttribute("instanceOpacity", opacity);
    const mesh = new THREE.InstancedMesh(geometry, cloudMaterial(), count);
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.frustumCulled = false;
    return { mesh, opacity };
  }, [baseGeometry, cfg.count, cfg.puffs]);
  const fragmentInstances = useMemo(() => {
    const geometry = baseGeometry.clone();
    const opacity = new THREE.InstancedBufferAttribute(new Float32Array(MAX_CLOUD_FRAGMENTS), 1);
    geometry.setAttribute("instanceOpacity", opacity);
    const mesh = new THREE.InstancedMesh(geometry, cloudMaterial(), MAX_CLOUD_FRAGMENTS);
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.count = 0;
    mesh.frustumCulled = false;
    return { mesh, opacity };
  }, [baseGeometry]);
  const seeds = useMemo<CloudSeed[]>(
    () =>
      Array.from({ length: cfg.count }, (_, i) => {
        const puffs = Array.from({ length: cfg.puffs }, (_, puffIndex) => {
          const t = cfg.puffs === 1 ? 0 : puffIndex / (cfg.puffs - 1) - 0.5;
          return {
            localX: t * 2.2,
            localY: (puffIndex % 2) * 0.12,
            localZ: ((puffIndex * 37) % 5) * 0.08 - 0.15,
            radius: 0.55 + 0.45 * Math.cos(t * Math.PI),
            removed: false,
          };
        });
        return {
          x: hash01(i, 1, 41) * 2 - 1,
          z: hash01(i, 2, 42) * 2 - 1,
          y: 650 + hash01(i, 3, 43) * 1300,
          size: 70 + hash01(i, 4, 44) * 170,
          rotation: hash01(i, 5, 45) * Math.PI,
          puffs,
          totalVolume: puffs.reduce((sum, puff) => sum + puff.radius ** 3, 0),
          worldX: 0,
          worldZ: 0,
          lastX: null,
          lastZ: null,
          lastCarvedAt: -Infinity,
          terminatedAt: null,
        };
      }),
    [cfg.count, cfg.puffs],
  );
  const elapsed = useRef(0);
  const fragmentClock = useRef(0);
  const lastHitCloud = useRef(-1);
  const fragmentSerial = useRef(0);
  const fragments = useRef<CloudFragment[]>([]);
  const matrix = useMemo(() => new THREE.Matrix4(), []);
  const position = useMemo(() => new THREE.Vector3(), []);
  const scale = useMemo(() => new THREE.Vector3(), []);
  const rotation = useMemo(() => new THREE.Quaternion(), []);
  const up = useMemo(() => new THREE.Vector3(0, 1, 0), []);
  const candidate = useMemo(() => new THREE.Vector3(), []);
  const direction = useMemo(() => new THREE.Vector3(), []);
  const right = useMemo(() => new THREE.Vector3(), []);

  useEffect(() => {
    let instance = 0;
    for (let cloudIndex = 0; cloudIndex < seeds.length; cloudIndex++) {
      const seed = seeds[cloudIndex];
      if (!seed) continue;
      for (let puffIndex = 0; puffIndex < seed.puffs.length; puffIndex++) {
        const color = 0.91 + hash01(cloudIndex, puffIndex, 63) * 0.09;
        cloudInstances.mesh.setColorAt(instance++, new THREE.Color(color, color, color));
      }
    }
    if (cloudInstances.mesh.instanceColor) cloudInstances.mesh.instanceColor.needsUpdate = true;
  }, [cloudInstances, seeds]);

  useEffect(
    () => () => {
      baseGeometry.dispose();
    },
    [baseGeometry],
  );
  useEffect(
    () => () => {
      cloudInstances.mesh.geometry.dispose();
      (cloudInstances.mesh.material as THREE.Material).dispose();
      cloudInstances.mesh.dispose();
    },
    [cloudInstances],
  );
  useEffect(
    () => () => {
      fragmentInstances.mesh.geometry.dispose();
      (fragmentInstances.mesh.material as THREE.Material).dispose();
      fragmentInstances.mesh.dispose();
    },
    [fragmentInstances],
  );

  useFrame((_, delta) => {
    const dt = Math.min(Math.max(delta, 0), 0.1);
    elapsed.current += dt;
    const R = cfg.radius;
    const span = R * 2;

    for (const seed of seeds) {
      const wx = seed.x * R;
      const wz = seed.z * R;
      seed.worldX = runtime.focus.x + ((((wx - runtime.focus.x + R) % span) + span) % span) - R;
      seed.worldZ = runtime.focus.z + ((((wz - runtime.focus.z + R) % span) + span) % span) - R;
      const wrapped =
        seed.lastX !== null && seed.lastZ !== null &&
        (Math.abs(seed.worldX - seed.lastX) > R || Math.abs(seed.worldZ - seed.lastZ) > R);
      if (wrapped) resetCloud(seed);
      seed.lastX = seed.worldX;
      seed.lastZ = seed.worldZ;
    }

    const ui = useGameUi.getState();
    const aircraft = runtime.aircraft;
    const active = Boolean(aircraft && !aircraft.crashed && !ui.inMenu && !ui.replay && !ui.paused);
    let hitCloud = -1;
    let hitPuff = -1;
    let closest = 1;

    if (active && aircraft) {
      for (let cloudIndex = 0; cloudIndex < seeds.length; cloudIndex++) {
        const seed = seeds[cloudIndex];
        if (!seed || seed.terminatedAt !== null) continue;
        for (let puffIndex = 0; puffIndex < seed.puffs.length; puffIndex++) {
          const puff = seed.puffs[puffIndex];
          if (!puff || puff.removed) continue;
          cloudPuffPosition(seed, puff, candidate);
          const dx = (aircraft.pos.x - candidate.x) / (seed.size * puff.radius + 12);
          const dy = (aircraft.pos.y - candidate.y) / (seed.size * puff.radius * 0.62 + 12);
          const dz = (aircraft.pos.z - candidate.z) / (seed.size * puff.radius * 0.85 + 12);
          const distance = dx * dx + dy * dy + dz * dz;
          if (distance < closest) {
            closest = distance;
            hitCloud = cloudIndex;
            hitPuff = puffIndex;
          }
        }
      }
    }

    if (!active || !aircraft) {
      lastHitCloud.current = -1;
      fragmentClock.current = 0;
    } else if (hitCloud !== lastHitCloud.current) {
      lastHitCloud.current = hitCloud;
      const seed = seeds[hitCloud];
      const puff = seed?.puffs[hitPuff];
      if (seed && puff && !puff.removed && elapsed.current - seed.lastCarvedAt >= 2.5) {
        puff.removed = true;
        seed.lastCarvedAt = elapsed.current;
        const remainingPuffs = seed.puffs.filter((item) => !item.removed);
        const remainingVolume = remainingPuffs.reduce((sum, item) => sum + item.radius ** 3, 0);
        if (shouldDissolveCloud(seed.totalVolume, remainingVolume, remainingPuffs.length, seed.puffs.length)) {
          seed.terminatedAt = elapsed.current;
        }
      }
    }

    if (active && aircraft && hitCloud >= 0) {
      fragmentClock.current += dt;
      direction.set(aircraft.vel.x, aircraft.vel.y, aircraft.vel.z);
      if (direction.lengthSq() > 0.01) direction.normalize();
      else direction.set(0, 0, 1);
      right.set(-direction.z, 0, direction.x).normalize();
      while (fragmentClock.current >= FRAGMENT_EMIT_INTERVAL) {
        fragmentClock.current -= FRAGMENT_EMIT_INTERVAL;
        fragmentSerial.current++;
        const serial = fragmentSerial.current;
        const side = hash01(serial, 1, 79) * 2 - 1;
        const vertical = hash01(serial, 2, 79) * 2 - 1;
        const shardSize = 2.5 + hash01(serial, 3, 79) * 3.5;
        const shardColor = 0.8 + hash01(serial, 4, 79) * 0.2;
        const fragment: CloudFragment = {
          position: new THREE.Vector3(
            aircraft.pos.x - direction.x * 3 + right.x * side * 3,
            aircraft.pos.y - direction.y * 3 + vertical * 2,
            aircraft.pos.z - direction.z * 3 + right.z * side * 3,
          ),
          rotation: new THREE.Quaternion().setFromEuler(
            new THREE.Euler(
              hash01(serial, 5, 79) * Math.PI,
              hash01(serial, 6, 79) * Math.PI,
              hash01(serial, 7, 79) * Math.PI,
            ),
          ),
          scale: new THREE.Vector3(
            shardSize,
            shardSize * (0.45 + hash01(serial, 8, 79) * 0.45),
            shardSize * (0.55 + hash01(serial, 9, 79) * 0.4),
          ),
          color: new THREE.Color(shardColor, shardColor, shardColor),
          bornAt: elapsed.current,
        };
        if (fragments.current.length >= MAX_CLOUD_FRAGMENTS) fragments.current.shift();
        fragments.current.push(fragment);
      }
    } else {
      fragmentClock.current = 0;
    }

    let instance = 0;
    for (const seed of seeds) {
      const cloudOpacity =
        seed.terminatedAt === null ? 1 : cloudTerminationOpacity(elapsed.current - seed.terminatedAt);
      for (const puff of seed.puffs) {
        cloudPuffPosition(seed, puff, position);
        rotation.setFromAxisAngle(up, seed.rotation);
        scale.set(seed.size * puff.radius, seed.size * puff.radius * 0.62, seed.size * puff.radius * 0.85);
        matrix.compose(position, rotation, scale);
        cloudInstances.mesh.setMatrixAt(instance, matrix);
        cloudInstances.opacity.setX(instance, puff.removed ? 0 : cloudOpacity);
        instance++;
      }
    }
    cloudInstances.mesh.instanceMatrix.needsUpdate = true;
    cloudInstances.opacity.needsUpdate = true;

    let write = 0;
    let rebuildFragments = false;
    for (let read = 0; read < fragments.current.length; read++) {
      const fragment = fragments.current[read];
      if (!fragment) continue;
      const opacity = cloudFragmentOpacity(elapsed.current - fragment.bornAt);
      if (opacity <= 0) {
        rebuildFragments = true;
        continue;
      }
      if (write !== read) {
        fragments.current[write] = fragment;
        rebuildFragments = true;
      }
      fragmentInstances.opacity.setX(write, opacity);
      write++;
    }
    if (write !== fragments.current.length) {
      fragments.current.length = write;
      rebuildFragments = true;
    }
    fragmentInstances.mesh.count = write;
    for (let i = 0; i < write; i++) {
      const fragment = fragments.current[i];
      if (!fragment) continue;
      if (rebuildFragments) {
        matrix.compose(fragment.position, fragment.rotation, fragment.scale);
        fragmentInstances.mesh.setMatrixAt(i, matrix);
        fragmentInstances.mesh.setColorAt(i, fragment.color);
      }
    }
    if (rebuildFragments) {
      fragmentInstances.mesh.instanceMatrix.needsUpdate = true;
      if (fragmentInstances.mesh.instanceColor) fragmentInstances.mesh.instanceColor.needsUpdate = true;
    }
    fragmentInstances.opacity.needsUpdate = true;
  });

  return (
    <>
      <primitive object={cloudInstances.mesh} />
      <primitive object={fragmentInstances.mesh} />
    </>
  );
}
