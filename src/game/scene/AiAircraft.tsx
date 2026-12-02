import { useFrame, useThree } from "@react-three/fiber";
import { Suspense, useRef, useState } from "react";
import * as THREE from "three";
import type { Rig } from "../runtime";
import { runtime } from "../runtime";
import { useGameUi, useSettings } from "../settings";
import { GUN_BORE } from "../sim/bullets";
import { combat, ENEMY_COUNT } from "../sim/combat";
import { enemyMarkerVisible } from "../sim/markers";
import { SafeBoundary } from "../SafeBoundary";
import { AircraftModel } from "./Aircraft";
import { SankaModel } from "./Sanka";
import { ShindenModel } from "./Shinden";

/** Stable scene slots read mutable combat state, never re-rendering for flight poses. */
function AiSlot({ enemy }: { enemy?: number }) {
  const selected = useSettings((s) => s.aircraft);
  const type = enemy === undefined ? selected : "sanka";
  const [rig] = useState<Rig>(() => ({}));
  const [projected] = useState(() => new THREE.Vector3());
  const camera = useThree((s) => s.camera);
  const size = useThree((s) => s.size);
  const group = useRef<THREE.Group>(null);
  const marker = useRef<HTMLDivElement>(null);
  useFrame(() => {
    const plane = enemy === undefined ? combat.wingman : combat.enemies[enemy];
    const g = group.current;
    if (!g) return;
    const ui = useGameUi.getState();
    g.visible = !!plane && !ui.inMenu && !ui.replay && !plane.ac.crashed;
    if (enemy !== undefined && !marker.current?.isConnected) {
      marker.current = document.querySelector(`[data-ai-marker="${enemy}"]`);
    }
    const el = enemy === undefined ? null : marker.current;
    if (el) el.hidden = true;
    if (!plane || !g.visible) return;
    const ac = plane.ac;
    g.position.set(ac.pos.x, ac.pos.y, ac.pos.z);
    g.quaternion.set(ac.q.x, ac.q.y, ac.q.z, ac.q.w);
    rig.surfaces?.(ac.elevator, ac.aileron, ac.rudder);
    rig.spinner?.(ac.propAngle);
    rig.gear?.(ac.gear);
    if (el) {
      projected.set(ac.pos.x, ac.pos.y + 5, ac.pos.z).project(camera);
      const inView = projected.z >= -1 && projected.z <= 1 && Math.abs(projected.x) <= 0.98 && Math.abs(projected.y) <= 0.94;
      const distance = camera.position.distanceTo(g.position);
      el.hidden = !enemyMarkerVisible(distance, inView, plane.hp > 0);
      if (!el.hidden) {
        el.style.transform = `translate(${(projected.x + 1) * size.width / 2}px, ${(1 - projected.y) * size.height / 2}px)`;
      }
    }
  });
  return (
    <group ref={group} visible={false} name={enemy === undefined ? "wingman" : `enemy-${enemy + 1}`}>
      <Suspense fallback={null}>
        {type === "sanka" ? <SankaModel rig={rig} /> : type === "j7w" ? <ShindenModel rig={rig} /> : <AircraftModel rig={rig} />}
      </Suspense>
    </group>
  );
}

/** Projects a plain black crosshair 350 m down the actual gun bore line. */
function Gunsight() {
  const camera = useThree((s) => s.camera);
  const size = useThree((s) => s.size);
  const sight = useRef<HTMLDivElement>(null);
  const [aim] = useState(() => new THREE.Vector3());
  const [position] = useState(() => new THREE.Vector3());
  const [orientation] = useState(() => new THREE.Quaternion());
  useFrame(() => {
    if (!sight.current?.isConnected) sight.current = document.querySelector("[data-gunsight]");
    const el = sight.current;
    if (!el) return;
    const ui = useGameUi.getState();
    const ac = runtime.aircraft;
    if (!ac || ui.inMenu || ui.replay || ac.crashed) {
      el.hidden = true;
      return;
    }
    orientation.set(ac.q.x, ac.q.y, ac.q.z, ac.q.w);
    aim.set(GUN_BORE.x, GUN_BORE.y, GUN_BORE.z).normalize().applyQuaternion(orientation);
    position.set(ac.pos.x, ac.pos.y, ac.pos.z);
    aim.multiplyScalar(350).add(position).project(camera);
    const visible = aim.z >= -1 && aim.z <= 1 && Math.abs(aim.x) <= 1 && Math.abs(aim.y) <= 1;
    el.hidden = !visible;
    if (visible) {
      el.style.transform = `translate(${(aim.x + 1) * size.width / 2}px, ${(1 - aim.y) * size.height / 2}px)`;
    }
  });
  return null;
}

export function AiAircraft() {
  return (
    <>
      <SafeBoundary name="wingman"><AiSlot /></SafeBoundary>
      {Array.from({ length: ENEMY_COUNT }, (_, enemy) => (
        <SafeBoundary key={enemy} name={`enemy ${enemy + 1}`}><AiSlot enemy={enemy} /></SafeBoundary>
      ))}
      <Gunsight />
    </>
  );
}
