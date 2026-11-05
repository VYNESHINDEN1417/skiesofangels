import { useEffect, useMemo } from "react";
import * as THREE from "three";
import { useGameUi } from "../settings";
import { RUNWAY } from "../sim/terrain";
import { HANGAR } from "../sim/world";

function runwayTexture() {
  const c = document.createElement("canvas");
  c.width = 128;
  c.height = 2048;
  const g = c.getContext("2d")!;
  g.fillStyle = "#4a4d52";
  g.fillRect(0, 0, c.width, c.height);
  // subtle asphalt speckle
  for (let i = 0; i < 2500; i++) {
    g.fillStyle = i % 2 ? "rgba(255,255,255,0.05)" : "rgba(0,0,0,0.08)";
    g.fillRect((i * 37) % 128, (i * 97) % 2048, 2, 2);
  }
  g.fillStyle = "#f2f2ee";
  g.fillRect(4, 0, 3, 2048);
  g.fillRect(121, 0, 3, 2048);
  for (let y = 120; y < 1928; y += 46) g.fillRect(62, y, 4, 24);
  // threshold piano keys
  for (const y0 of [12, 2048 - 52]) for (let x = 14; x < 114; x += 12) g.fillRect(x, y0, 7, 40);
  // touchdown zone bars
  for (const y0 of [150, 2048 - 190]) {
    g.fillRect(26, y0, 10, 40);
    g.fillRect(92, y0, 10, 40);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

const CRATES: [number, number, number, number][] = [
  [15.6, 0.8, -19, 1.6],
  [15.6, 0.8, -17.2, 1.6],
  [15.6, 2.4, -18.1, 1.6],
  [13.8, 0.6, -19.4, 1.2],
  [-14, 0.7, 20.5, 1.4],
];
const DRUMS: [number, number][] = [
  [15.4, 18.6],
  [16.4, 19.6],
  [15.2, 20.4],
  [-15.6, -20.6],
];

/** The middle hangar, hollow with a simple workshop interior (menu screen). Door faces -X. */
function HangarInterior({ roof, y }: { roof: THREE.BufferGeometry; y: number }) {
  const inMenu = useGameUi((s) => s.inMenu);
  const { x, z, halfX: hx, halfZ: hz, height: h } = HANGAR;
  const t = 0.4;
  return (
    <group position={[x, y, z]}>
      {/* concrete floor + painted guide line to the door */}
      <mesh rotation-x={-Math.PI / 2} position={[0, 0.08, 0]} receiveShadow>
        <planeGeometry args={[hx * 2 - t, hz * 2 - t]} />
        <meshLambertMaterial color="#8e8f89" />
      </mesh>
      <mesh rotation-x={-Math.PI / 2} position={[-9, 0.1, 0]}>
        <planeGeometry args={[18, 0.35]} />
        <meshLambertMaterial color="#d6b03c" />
      </mesh>
      {/* walls (thick boxes so both faces render) */}
      <mesh position={[hx - t / 2, h / 2, 0]} castShadow receiveShadow>
        <boxGeometry args={[t, h, hz * 2]} />
        <meshLambertMaterial color="#9a9f93" />
      </mesh>
      {[-1, 1].map((s) => (
        <mesh key={s} position={[0, h / 2, s * (hz - t / 2)]} castShadow receiveShadow>
          <boxGeometry args={[hx * 2, h, t]} />
          <meshLambertMaterial color="#8b9077" />
        </mesh>
      ))}
      {/* front wall around the open door */}
      {[-1, 1].map((s) => (
        <mesh key={s} position={[-hx + t / 2, h / 2, s * 19.5]} castShadow receiveShadow>
          <boxGeometry args={[t, h, 9]} />
          <meshLambertMaterial color="#8b9077" />
        </mesh>
      ))}
      <mesh position={[-hx + t / 2, h - 1.25, 0]} castShadow>
        <boxGeometry args={[t, 2.5, 30]} />
        <meshLambertMaterial color="#8b9077" />
      </mesh>
      {/* arched roof, visible from inside */}
      <mesh geometry={roof} position={[0, h, 0]} scale={[hx, 9, hz * 2]} castShadow>
        <meshLambertMaterial color="#9aa2a6" side={THREE.DoubleSide} flatShading />
      </mesh>
      {/* roof trusses + hanging lamps */}
      {[-18, -6, 6, 18].map((tz) => (
        <group key={tz}>
          <mesh position={[0, h, tz]}>
            <boxGeometry args={[hx * 2, 0.35, 0.35]} />
            <meshLambertMaterial color="#45494c" />
          </mesh>
          <mesh position={[2, h - 1.4, tz]}>
            <boxGeometry args={[3, 0.18, 0.5]} />
            <meshLambertMaterial color="#fff2d0" emissive="#fff2d0" emissiveIntensity={1.4} />
          </mesh>
        </group>
      ))}
      {/* workbench, tool cabinet, crates and fuel drums */}
      <mesh position={[hx - 1.1, 0.5, 9]} castShadow receiveShadow>
        <boxGeometry args={[1.2, 1, 5]} />
        <meshLambertMaterial color="#7a5a3a" />
      </mesh>
      <mesh position={[hx - 0.9, 1, 3.6]} castShadow>
        <boxGeometry args={[0.8, 2, 1.6]} />
        <meshLambertMaterial color="#a8402f" />
      </mesh>
      {CRATES.map(([cx, cy, cz, s], i) => (
        <mesh key={i} position={[cx, cy, cz]} rotation-y={i * 0.35} castShadow receiveShadow>
          <boxGeometry args={[s, s, s]} />
          <meshLambertMaterial color="#9c7a4c" />
        </mesh>
      ))}
      {DRUMS.map(([dx, dz], i) => (
        <mesh key={i} position={[dx, 0.6, dz]} castShadow>
          <cylinderGeometry args={[0.45, 0.45, 1.2, 10]} />
          <meshLambertMaterial color={i % 2 ? "#3f5f3a" : "#2f4a63"} />
        </mesh>
      ))}
      <pointLight position={[2, h - 2.5, 0]} intensity={inMenu ? 12 : 0} distance={40} decay={1} color="#ffe9c4" />
    </group>
  );
}

/** Runway, taxiway, apron, hangars and a control tower. */
export function Airfield() {
  const tex = useMemo(runwayTexture, []);
  useEffect(() => () => tex.dispose(), [tex]);
  const y = RUNWAY.height;
  const hangarRoof = useMemo(() => {
    const g = new THREE.CylinderGeometry(1, 1, 1, 8, 1, false, 0, Math.PI);
    g.rotateZ(Math.PI / 2);
    g.rotateY(Math.PI / 2);
    return g;
  }, []);
  useEffect(() => () => hangarRoof.dispose(), [hangarRoof]);

  return (
    <group>
      <mesh rotation-x={-Math.PI / 2} position={[RUNWAY.x, y + 0.06, RUNWAY.z]} receiveShadow>
        <planeGeometry args={[RUNWAY.halfWidth * 2, RUNWAY.halfLength * 2]} />
        <meshLambertMaterial map={tex} />
      </mesh>
      {/* taxiway + apron */}
      <mesh rotation-x={-Math.PI / 2} position={[70, y + 0.04, -420]} receiveShadow>
        <planeGeometry args={[90, 18]} />
        <meshLambertMaterial color="#5a5d60" />
      </mesh>
      <mesh rotation-x={-Math.PI / 2} position={[150, y + 0.05, -420]} receiveShadow>
        <planeGeometry args={[110, 260]} />
        <meshLambertMaterial color="#77797b" />
      </mesh>
      <HangarInterior roof={hangarRoof} y={y} />
      {[-500, -300].map((z) => (
        <group key={z} position={[185, y, z + 40]}>
          <mesh position={[0, 6, 0]} castShadow receiveShadow>
            <boxGeometry args={[36, 12, 48]} />
            <meshLambertMaterial color="#7f8a8f" flatShading />
          </mesh>
          <mesh geometry={hangarRoof} position={[0, 12, 0]} scale={[18, 9, 48]} castShadow>
            <meshLambertMaterial color="#9aa2a6" flatShading />
          </mesh>
          <mesh position={[-18.1, 5, 0]}>
            <boxGeometry args={[0.3, 9, 30]} />
            <meshLambertMaterial color="#3b3f42" />
          </mesh>
        </group>
      ))}
      <group position={[120, y, -180]}>
        <mesh position={[0, 9, 0]} castShadow>
          <boxGeometry args={[7, 18, 7]} />
          <meshLambertMaterial color="#e9e4d8" flatShading />
        </mesh>
        <mesh position={[0, 20, 0]} castShadow>
          <cylinderGeometry args={[5.2, 4.6, 4, 8]} />
          <meshLambertMaterial color="#5f8fa8" emissive="#203a48" flatShading />
        </mesh>
        <mesh position={[0, 22.6, 0]}>
          <cylinderGeometry args={[5.8, 5.8, 1.2, 8]} />
          <meshLambertMaterial color="#d2c9b5" flatShading />
        </mesh>
      </group>
      {/* windsock */}
      <group position={[45, y, -760]}>
        <mesh position={[0, 4, 0]}>
          <cylinderGeometry args={[0.12, 0.15, 8, 5]} />
          <meshLambertMaterial color="#d9d9d9" />
        </mesh>
        <mesh position={[0, 7.6, 1.6]} rotation-x={Math.PI / 2}>
          <coneGeometry args={[0.6, 3.4, 6, 1, true]} />
          <meshLambertMaterial color="#ef6c2f" side={THREE.DoubleSide} />
        </mesh>
      </group>
    </group>
  );
}
