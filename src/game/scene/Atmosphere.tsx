import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { runtime } from "../runtime";
import { CLOUD_DETAIL, useSettings } from "../settings";
import { hash01 } from "../sim/noise";
import { WATER_LEVEL } from "../sim/terrain";
import { cloudGeometry } from "./geometries";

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

/** Low-poly cloud puffs that wrap around the aircraft at several altitudes. */
export function Clouds() {
  const level = useSettings((s) => s.graphics.clouds);
  const cfg = CLOUD_DETAIL[level];
  const mesh = useMemo(() => {
    const geo = cloudGeometry(cfg.puffs);
    const mat = new THREE.MeshLambertMaterial({
      vertexColors: true,
      flatShading: true,
      emissive: new THREE.Color("#ffffff"),
      emissiveIntensity: 0.28,
    });
    const m = new THREE.InstancedMesh(geo, mat, cfg.count);
    m.frustumCulled = false;
    return m;
  }, [cfg.count, cfg.puffs]);
  useEffect(
    () => () => {
      mesh.geometry.dispose();
      (mesh.material as THREE.Material).dispose();
      mesh.dispose();
    },
    [mesh],
  );
  const seeds = useMemo(
    () =>
      Array.from({ length: cfg.count }, (_, i) => ({
        x: hash01(i, 1, 41) * 2 - 1,
        z: hash01(i, 2, 42) * 2 - 1,
        y: 650 + hash01(i, 3, 43) * 1300,
        s: 70 + hash01(i, 4, 44) * 170,
        r: hash01(i, 5, 45) * Math.PI,
      })),
    [cfg.count],
  );
  const m4 = useMemo(() => new THREE.Matrix4(), []);
  const q = useMemo(() => new THREE.Quaternion(), []);
  const p = useMemo(() => new THREE.Vector3(), []);
  const sc = useMemo(() => new THREE.Vector3(), []);
  const up = useMemo(() => new THREE.Vector3(0, 1, 0), []);

  useFrame(() => {
    const R = cfg.radius;
    const span = R * 2;
    for (let i = 0; i < seeds.length; i++) {
      const s = seeds[i]!;
      const wx = s.x * R;
      const wz = s.z * R;
      const x = runtime.focus.x + ((((wx - runtime.focus.x + R) % span) + span) % span) - R;
      const z = runtime.focus.z + ((((wz - runtime.focus.z + R) % span) + span) % span) - R;
      p.set(x, s.y, z);
      q.setFromAxisAngle(up, s.r);
      sc.set(s.s, s.s * 0.8, s.s);
      m4.compose(p, q, sc);
      mesh.setMatrixAt(i, m4);
    }
    mesh.instanceMatrix.needsUpdate = true;
  });

  return <primitive object={mesh} />;
}
