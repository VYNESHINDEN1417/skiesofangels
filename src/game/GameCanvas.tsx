import { Environment, Lightformer } from "@react-three/drei";
import { Canvas, useThree } from "@react-three/fiber";
import { Suspense, useEffect, useLayoutEffect, useRef, useState } from "react";
import * as THREE from "three";
import { SafeBoundary } from "./SafeBoundary";
import { Airfield } from "./scene/Airfield";
import { AiAircraft } from "./scene/AiAircraft";
import { resetAircraft } from "./runtime";
import { AircraftModel } from "./scene/Aircraft";
import { SankaModel } from "./scene/Sanka";
import { ShindenModel } from "./scene/Shinden";
import { Clouds, SKY, Sky, Water } from "./scene/Atmosphere";
import { Scatter } from "./scene/Scatter";
import { Stepper } from "./scene/Stepper";
import { Terrain } from "./scene/Terrain";
import { Tracers } from "./scene/Tracers";
import { FlightPath } from "./scene/FlightPath";
import { threeBridge } from "./scene/videoRender";
import { TERRAIN_DETAIL, useGameUi, useSettings } from "./settings";
import { applyAirframe } from "./sim/airframes";
import { parkInHangar } from "./sim/world";
import { CHUNK_SIZE } from "./sim/terrain";

function CameraRange({ far }: { far: number }) {
  const camera = useThree((s) => s.camera) as THREE.PerspectiveCamera;
  useEffect(() => {
    camera.far = far;
    camera.updateProjectionMatrix();
  }, [camera, far]);
  return null;
}

/** Lets the replay video renderer drive the canvas from outside React. */
function ThreeBridge() {
  const get = useThree((s) => s.get);
  useEffect(() => {
    threeBridge.get = get;
    return () => {
      threeBridge.get = null;
    };
  }, [get]);
  return null;
}

/** The selected aircraft: swaps the sim airframe and the model together. */
function ActiveAircraft() {
  const type = useSettings((s) => s.aircraft);
  useLayoutEffect(() => {
    applyAirframe(type);
    if (useGameUi.getState().inMenu) resetAircraft(parkInHangar());
  }, [type]);
  if (type === "j7w") return <ShindenModel />;
  if (type === "sanka")
    return (
      <Suspense fallback={null}>
        <SankaModel />
      </Suspense>
    );
  return (
    <Suspense fallback={null}>
      <AircraftModel />
    </Suspense>
  );
}

export function GameCanvas() {
  const g = useSettings((s) => s.graphics);
  const view = (TERRAIN_DETAIL[g.terrain].radius + 0.5) * CHUNK_SIZE;
  const far = view * 1.05;
  const shadowSize = g.preset === "high" || (g.preset === "custom" && g.resolutionScale > 0.9) ? 2048 : 1024;
  const [dpr, setDpr] = useState(1);
  useEffect(() => {
    setDpr(Math.max(0.5, Math.min(window.devicePixelRatio || 1, 2) * g.resolutionScale));
  }, [g.resolutionScale]);

  const aircraft = useRef<THREE.Group>(null);
  const sun = useRef<THREE.DirectionalLight>(null);

  return (
    <Canvas
      dpr={dpr}
      shadows
      gl={{ antialias: g.resolutionScale >= 0.75, powerPreference: "high-performance" }}
      camera={{ fov: 52, near: 0.5, far, position: [0, 80, -900] }}
    >
      <CameraRange far={far} />
      <color attach="background" args={[SKY.fog]} />
      <fog attach="fog" args={[SKY.fog, view * 0.38, view * 0.98]} />
      <hemisphereLight args={["#dcefff", "#5f7d45", 1.15]} />
      <directionalLight
        key={shadowSize}
        ref={sun}
        intensity={2.6}
        color="#fff1d9"
        castShadow={g.shadows}
        shadow-mapSize={[shadowSize, shadowSize]}
        shadow-camera-left={-45}
        shadow-camera-right={45}
        shadow-camera-top={45}
        shadow-camera-bottom={-45}
        shadow-camera-near={50}
        shadow-camera-far={900}
        shadow-bias={-0.0004}
        shadow-normalBias={0.06}
      />
      <Environment resolution={64} frames={1}>
        <Lightformer intensity={2.2} position={[0, 6, 0]} rotation-x={Math.PI / 2} scale={[12, 12, 1]} />
        <Lightformer intensity={1} color="#bfe0ff" position={[-6, 1, -2]} rotation-y={Math.PI / 2} scale={[20, 2, 1]} />
        <Lightformer intensity={0.6} color="#9fbf7a" position={[0, -5, 0]} rotation-x={-Math.PI / 2} scale={[20, 20, 1]} />
      </Environment>

      <Sky radius={far * 0.9} />
      <SafeBoundary name="terrain">
        <Terrain />
      </SafeBoundary>
      <Water size={view} />
      <SafeBoundary name="forests">
        <Scatter />
      </SafeBoundary>
      <SafeBoundary name="clouds">
        <Clouds />
      </SafeBoundary>
      <SafeBoundary name="airfield">
        <Airfield />
      </SafeBoundary>
      <group ref={aircraft}>
        <SafeBoundary name="aircraft">
          <ActiveAircraft />
        </SafeBoundary>
      </group>
      <AiAircraft />
      <SafeBoundary name="tracers">
        <Tracers />
      </SafeBoundary>
      <SafeBoundary name="flight path">
        <FlightPath />
      </SafeBoundary>
      <ThreeBridge />
      <Stepper aircraft={aircraft} sun={sun} />
    </Canvas>
  );
}
