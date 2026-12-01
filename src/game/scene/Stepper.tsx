import { useFrame, useThree } from "@react-three/fiber";
import { useRef, type RefObject } from "react";
import * as THREE from "three";
import { updateSound } from "../audio/sound";
import { gyroRamp } from "../input/sensors";
import { getAircraft, runtime } from "../runtime";
import { useGameUi, useSettings } from "../settings";
import { stepAircraft } from "../sim/aircraft";
import { playerDown, stepCombat } from "../sim/combat";
import { DEFAULT_CALIBRATION, tiltToStick } from "../sim/gyro";
import { clamp, moveTowards } from "../sim/math";
import { menuFollow, orbitFollow, type MenuCam } from "../sim/orbit";
import { recordSample } from "../sim/replay";
import { RUNWAY, surfaceHeight } from "../sim/terrain";
import { HANGAR, WORLD } from "../sim/world";
import { SKY } from "./Atmosphere";
import { replayFrame } from "./replayCamera";

/** Fixed physics step. */
const H = 1 / 240;
/** Chase camera: offset behind/above the aircraft (body axes), rotation lag. */
const CAM_OFFSET = new THREE.Vector3(0, 2.7, -13.2);
const CAM_LOOK = new THREE.Vector3(0, 1.6, 12);
const CAM_LOOK_ORBIT = new THREE.Vector3(0, 1.2, 0);
const AXIS_X = new THREE.Vector3(1, 0, 0);
const AXIS_Y = new THREE.Vector3(0, 1, 0);
const CAM_ROT_LAG = 4.2; // 1/s
const CAM_MOMENTUM = 0.012; // s of velocity the camera trails by

/** Gentle expo so small tilts are precise and full tilt still reaches the stops. */
const expo = (x: number) => Math.sign(x) * (0.45 * Math.abs(x) + 0.55 * x * x);

const keyAxis = (keys: Set<string>, pos: string[], neg: string[]) =>
  (pos.some((k) => keys.has(k)) ? 1 : 0) - (neg.some((k) => keys.has(k)) ? 1 : 0);

export function Stepper({
  aircraft,
  sun,
}: {
  aircraft: RefObject<THREE.Group | null>;
  sun: RefObject<THREE.DirectionalLight | null>;
}) {
  const camera = useThree((s) => s.camera);
  const gl = useThree((s) => s.gl);
  const useThreeScene = useRef<THREE.Scene | null>(null);
  useThreeScene.current = useThree((s) => s.scene);
  if (import.meta.env.DEV && typeof window !== "undefined") {
    (window as unknown as { __renderInfo: () => unknown }).__renderInfo = () => {
      const scene = useThreeScene.current;
      const parts: Record<string, number> = {};
      scene?.traverseVisible((o) => {
        const m = o as THREE.Mesh & { count?: number; isInstancedMesh?: boolean };
        if (!m.isMesh) return;
        const g = m.geometry;
        const tris = (g.index ? g.index.count : g.getAttribute("position").count) / 3;
        const n = m.isInstancedMesh ? (m.count ?? 0) : 1;
        const key = m.isInstancedMesh ? `inst:${tris}` : m.name || g.type;
        parts[key] = (parts[key] ?? 0) + Math.round(tris * n);
      });
      return { ...gl.info.render, parts };
    };
  }
  const acc = useRef(0);
  const camQ = useRef(new THREE.Quaternion());
  const camReady = useRef(false);
  const tmp = useRef({
    acQ: new THREE.Quaternion(),
    acP: new THREE.Vector3(),
    off: new THREE.Vector3(),
    look: new THREE.Vector3(),
    up: new THREE.Vector3(),
    orbitQ: new THREE.Quaternion(),
    pitchQ: new THREE.Quaternion(),
    viewQ: new THREE.Quaternion(),
  });
  const orbitShown = useRef({ yaw: 0, pitch: 0 });
  const menuShown = useRef<MenuCam>({ ...runtime.menuCam });
  const lastAc = useRef<unknown>(null);

  useFrame((_, delta) => {
    const dt = Math.min(delta, 0.1);
    const ui = useGameUi.getState();
    const settings = useSettings.getState();
    const inp = runtime.input;
    const keys = inp.keys;
    const ac = getAircraft();
    if (lastAc.current !== ac) {
      lastAc.current = ac;
      camReady.current = false;
      acc.current = 0;
    }

    // ---- Sound: engine follows the spooled throttle, guns follow the trigger ----
    const flying = !ui.inMenu && !ui.replay && !ui.paused && !ac.crashed;
    updateSound(
      {
        active: flying,
        engine: ac.engine,
        speed: Math.hypot(ac.vel.x, ac.vel.y, ac.vel.z),
        firing: flying && (inp.fire || keys.has("Space")),
      },
      dt,
    );

    // ---- Hangar menu: parked aircraft, free orbit/zoom camera, no sim ------
    if (ui.inMenu) {
      const t = tmp.current;
      t.acP.set(ac.pos.x, ac.pos.y, ac.pos.z);
      t.acQ.set(ac.q.x, ac.q.y, ac.q.z, ac.q.w);
      const grp = aircraft.current;
      if (grp) {
        grp.position.copy(t.acP);
        grp.quaternion.copy(t.acQ);
      }
      runtime.rig.surfaces?.(0, 0, 0);
      runtime.rig.spinner?.(ac.propAngle);
      runtime.rig.gear?.(1);
      runtime.focus.x = ac.pos.x;
      runtime.focus.y = ac.pos.y;
      runtime.focus.z = ac.pos.z;

      const m = (menuShown.current = menuFollow(menuShown.current, runtime.menuCam, dt));
      const cp = Math.cos(m.pitch);
      t.look.set(ac.pos.x, ac.pos.y + 0.3, ac.pos.z);
      camera.position.set(
        clamp(t.look.x + Math.sin(m.yaw) * cp * m.dist, HANGAR.x - HANGAR.halfX + 0.8, HANGAR.x + HANGAR.halfX - 0.8),
        clamp(t.look.y + Math.sin(m.pitch) * m.dist, RUNWAY.height + 0.5, RUNWAY.height + HANGAR.height - 1.2),
        clamp(t.look.z + Math.cos(m.yaw) * cp * m.dist, HANGAR.z - HANGAR.halfZ + 0.8, HANGAR.z + HANGAR.halfZ - 0.8),
      );
      camera.up.set(0, 1, 0);
      camera.lookAt(t.look);

      const light = sun.current;
      if (light) {
        light.position.copy(t.acP).addScaledVector(SKY.sunDir, 500);
        light.target.position.copy(t.acP);
        light.target.updateMatrixWorld();
      }
      camReady.current = false;
      acc.current = 0;
      return;
    }

    // ---- Post-crash replay: recorded flight, replay cameras, no sim -------
    if (ui.replay) {
      const p = replayFrame(camera as THREE.PerspectiveCamera, aircraft.current, dt, ui.replayCam);
      const light = sun.current;
      if (light) {
        light.position.copy(p).addScaledVector(SKY.sunDir, 500);
        light.target.position.copy(p);
        light.target.updateMatrixWorld();
      }
      camReady.current = false;
      return;
    }

    // ---- Inputs ---------------------------------------------------------
    const kp = keyAxis(keys, ["ArrowDown", "KeyS"], ["ArrowUp", "KeyW"]);
    const kr = keyAxis(keys, ["ArrowRight", "KeyD"], ["ArrowLeft", "KeyA"]);
    inp.kbPitch = moveTowards(inp.kbPitch, kp, (kp ? 2.5 : 4) * dt);
    inp.kbRoll = moveTowards(inp.kbRoll, kr, (kr ? 3 : 5) * dt);
    const kt = keyAxis(keys, ["ShiftLeft", "KeyR"], ["ControlLeft", "KeyF"]);
    if (kt && !ui.paused) ui.setThrottle(ui.throttle + kt * 0.5 * dt);
    const yawTarget =
      (inp.pedalRight || keys.has("KeyE") ? 1 : 0) - (inp.pedalLeft || keys.has("KeyQ") ? 1 : 0);
    inp.yaw = moveTowards(inp.yaw, yawTarget, (yawTarget === 0 ? 3.5 : 4) * dt);

    let gp = 0;
    let gr = 0;
    const g = runtime.gyro;
    if (settings.gyroEnabled && g.angles && performance.now() - g.lastEventAt < 1000) {
      const stick = tiltToStick(
        g.angles,
        settings.calibration ?? DEFAULT_CALIBRATION,
        settings.sensitivity,
        settings.deadzone,
      );
      const ramp = clamp((performance.now() - gyroRamp.start) / 700, 0, 1);
      gp = expo(stick.pitch) * ramp;
      gr = expo(stick.roll) * ramp;
    }
    g.pitch = gp;
    g.roll = gr;

    const controls = {
      pitch: clamp(gp + inp.kbPitch, -1, 1),
      roll: clamp(gr + inp.kbRoll, -1, 1),
      yaw: inp.yaw,
      throttle: ui.throttle,
      assist: settings.assist,
    };

    // ---- Simulation (frozen while paused) ---------------------------------
    if (!ui.paused) {
      if (!ac.crashed) {
        acc.current += dt;
        while (acc.current >= H) {
          stepAircraft(ac, controls, WORLD, H);
          acc.current -= H;
          if (ac.crashed) break;
        }
      } else {
        runtime.crashTimer += dt;
      }
      stepCombat(dt, ac, settings.aircraft, inp.fire || keys.has("Space"), WORLD, surfaceHeight);
      if (playerDown() && !ac.crashed) ac.crashed = "Shot down";
      recordSample(runtime.replay.tape, ac, ac.crashed !== null);
      if (ac.crashed && !ui.crashed) ui.setCrashed(ac.crashed);
    }

    // ---- Draw state ---------------------------------------------------------
    const t = tmp.current;
    t.acP.set(ac.pos.x, ac.pos.y, ac.pos.z);
    t.acQ.set(ac.q.x, ac.q.y, ac.q.z, ac.q.w);
    const grp = aircraft.current;
    if (grp) {
      grp.position.copy(t.acP);
      grp.quaternion.copy(t.acQ);
    }
    runtime.rig.surfaces?.(ac.elevator, ac.aileron, ac.rudder);
    runtime.rig.spinner?.(ac.propAngle);
    runtime.rig.gear?.(ac.gear);
    runtime.focus.x = ac.pos.x;
    runtime.focus.y = ac.pos.y;
    runtime.focus.z = ac.pos.z;

    // ---- Third-person chase camera (the only camera) ---------------------
    if (!camReady.current) {
      camQ.current.copy(t.acQ);
      camReady.current = true;
    } else if (!ui.paused) {
      camQ.current.slerp(t.acQ, 1 - Math.exp(-CAM_ROT_LAG * dt));
    }
    // Swipe orbit: rotate the chase offset around the aircraft's own up/right axes.
    orbitShown.current = orbitFollow(orbitShown.current, runtime.orbit, dt);
    const o = orbitShown.current;
    t.orbitQ.setFromAxisAngle(AXIS_Y, o.yaw).multiply(t.pitchQ.setFromAxisAngle(AXIS_X, o.pitch));
    t.viewQ.copy(camQ.current).multiply(t.orbitQ);
    t.off.copy(CAM_OFFSET).applyQuaternion(t.viewQ);
    camera.position.copy(t.acP).add(t.off);
    if (!ui.paused && !ac.crashed) {
      camera.position.x -= ac.vel.x * CAM_MOMENTUM;
      camera.position.y -= ac.vel.y * CAM_MOMENTUM;
      camera.position.z -= ac.vel.z * CAM_MOMENTUM;
    }
    const floor = surfaceHeight(camera.position.x, camera.position.z) + 2.5;
    if (camera.position.y < floor) camera.position.y = floor;
    t.up.set(0, 1, 0).applyQuaternion(t.viewQ);
    camera.up.copy(t.up);
    // Default view looks a little ahead of the nose; once orbited, aim at the aircraft.
    const orbitAmt = Math.min(1, Math.hypot(o.yaw, o.pitch) / 0.5);
    t.look.copy(CAM_LOOK).lerp(CAM_LOOK_ORBIT, orbitAmt).applyQuaternion(camQ.current).add(t.acP);
    camera.lookAt(t.look);

    // ---- Sun follows the aircraft so its shadow stays sharp --------------
    const light = sun.current;
    if (light) {
      light.position.copy(t.acP).addScaledVector(SKY.sunDir, 500);
      light.target.position.copy(t.acP);
      light.target.updateMatrixWorld();
    }
  }, -1);

  return null;
}
