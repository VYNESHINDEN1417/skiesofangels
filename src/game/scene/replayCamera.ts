// Replay playback: poses the aircraft from the flight recorder and drives the
// camera for the selected replay view. Called from the single stepper.
import * as THREE from "three";
import { runtime } from "../runtime";
import type { ReplayCam } from "../settings";
import { emptyPose, samplePose, tapeDuration } from "../sim/replay";
import { surfaceHeight } from "../sim/terrain";

export const REPLAY_CAM = {
  wing: new THREE.Vector3(4.8, 0.9, -1.6), // body axes, out on the wing looking forward
  wingLook: new THREE.Vector3(0, 0.4, 4),
  tail: new THREE.Vector3(0, 2.4, -10.5),
  tailLook: new THREE.Vector3(0, 1.1, 20),
  shotLen: 5, // s per cinematic shot
  freeSpeed: 40, // m/s
  freeVert: 22, // m/s
  orbitMin: 7,
  orbitMax: 160,
  groundClear: 2,
};

const pose = emptyPose();
const pA = emptyPose();
const pB = emptyPose();
const v = {
  q: new THREE.Quaternion(),
  p: new THREE.Vector3(),
  a: new THREE.Vector3(),
  dir: new THREE.Vector3(),
  lat: new THREE.Vector3(),
  look: new THREE.Vector3(),
  up: new THREE.Vector3(0, 1, 0),
  fwd: new THREE.Vector3(),
  right: new THREE.Vector3(),
};
let propAngle = 0;

const hash = (i: number) => {
  const x = Math.sin(i * 12.9898 + 78.233) * 43758.5453;
  return x - Math.floor(x);
};

/** Enter the replay at the start of the flight with the orbit camera behind the aircraft. */
export function startReplay() {
  const r = runtime.replay;
  r.t = 0;
  r.playing = true;
  r.speed = 1;
  r.free.ready = false;
  samplePose(r.tape, 0, pose);
  v.q.set(pose.q.x, pose.q.y, pose.q.z, pose.q.w);
  v.fwd.set(0, 0, 1).applyQuaternion(v.q);
  r.orbit.yaw = Math.atan2(-v.fwd.x, -v.fwd.z);
  r.orbit.pitch = 0.22;
  r.orbit.dist = 24;
}

function clampAboveGround(camera: THREE.Camera) {
  const floor = surfaceHeight(camera.position.x, camera.position.z) + REPLAY_CAM.groundClear;
  if (camera.position.y < floor) camera.position.y = floor;
}

function cinematic(camera: THREE.PerspectiveCamera, t: number, dur: number) {
  const tape = runtime.replay.tape;
  const len = REPLAY_CAM.shotLen;
  const idx = Math.floor(t / len);
  const start = idx * len;
  const finalShot = dur > 3 && dur - start < len + 1.5;
  const kinds = ["chase", "flyby", "side", "low"] as const;
  let kind: (typeof kinds)[number] = finalShot ? "flyby" : kinds[Math.floor(hash(idx) * 4)]!;

  samplePose(tape, start, pA);
  samplePose(tape, Math.min(dur, start + 0.6), pB);
  v.dir.set(pB.pos.x - pA.pos.x, 0, pB.pos.z - pA.pos.z);
  if (v.dir.lengthSq() < 0.01) v.dir.set(0, 0, 1).applyQuaternion(v.q.set(pA.q.x, pA.q.y, pA.q.z, pA.q.w)).setY(0);
  v.dir.normalize();
  const side = hash(idx + 101) < 0.5 ? -1 : 1;
  v.lat.set(v.dir.z * side, 0, -v.dir.x * side);
  const agl = pA.pos.y - surfaceHeight(pA.pos.x, pA.pos.z);
  if (kind === "low" && agl > 250) kind = "side";

  switch (kind) {
    case "chase": {
      samplePose(tape, Math.max(0, t - 0.9), pB);
      camera.position.set(pB.pos.x, pB.pos.y + 4, pB.pos.z);
      v.a.copy(camera.position).sub(v.p);
      if (v.a.length() < 16) camera.position.copy(v.p).addScaledVector(v.dir, -16).setY(v.p.y + 4);
      break;
    }
    case "flyby": {
      const at = finalShot ? Math.max(start, dur - 1.2) : Math.min(dur, start + len * 0.55);
      samplePose(tape, at, pB);
      camera.position.set(pB.pos.x, pB.pos.y + 5, pB.pos.z).addScaledVector(v.lat, finalShot ? 34 : 24);
      break;
    }
    case "side":
      camera.position.copy(v.p).addScaledVector(v.lat, 32).setY(v.p.y + 3);
      break;
    case "low": {
      samplePose(tape, Math.min(dur, start + len * 0.5), pB);
      const x = pB.pos.x + v.lat.x * 45;
      const z = pB.pos.z + v.lat.z * 45;
      camera.position.set(x, surfaceHeight(x, z) + 2, z);
      break;
    }
  }
  clampAboveGround(camera);
  camera.up.set(0, 1, 0);
  camera.lookAt(v.p);
}

/**
 * Advance the playhead (unless the video renderer owns it), pose the aircraft
 * and place the camera. Returns the aircraft position for the sun/streaming.
 */
export function replayFrame(
  camera: THREE.PerspectiveCamera,
  group: THREE.Object3D | null,
  dt: number,
  cam: ReplayCam,
): THREE.Vector3 {
  const r = runtime.replay;
  const dur = tapeDuration(r.tape);
  let playDt = 0;
  if (r.rendering) playDt = dt;
  else if (r.playing) {
    playDt = dt * r.speed;
    r.t += playDt;
    if (r.t >= dur) {
      r.t = dur;
      r.playing = false;
    }
  }

  samplePose(r.tape, r.t, pose);
  v.p.set(pose.pos.x, pose.pos.y, pose.pos.z);
  v.q.set(pose.q.x, pose.q.y, pose.q.z, pose.q.w);
  if (group) {
    group.position.copy(v.p);
    group.quaternion.copy(v.q);
  }
  propAngle = (propAngle + (8 + pose.engine * 140) * playDt) % (Math.PI * 2);
  runtime.rig.surfaces?.(pose.elevator, pose.aileron, pose.rudder);
  runtime.rig.spinner?.(propAngle);
  runtime.rig.gear?.(pose.gear);
  runtime.focus.x = v.p.x;
  runtime.focus.y = v.p.y;
  runtime.focus.z = v.p.z;

  switch (cam) {
    case "orbit": {
      const o = r.orbit;
      const cp = Math.cos(o.pitch);
      camera.position.set(
        v.p.x + Math.sin(o.yaw) * cp * o.dist,
        v.p.y + Math.sin(o.pitch) * o.dist,
        v.p.z + Math.cos(o.yaw) * cp * o.dist,
      );
      clampAboveGround(camera);
      camera.up.set(0, 1, 0);
      camera.lookAt(v.p);
      break;
    }
    case "wing":
    case "tail": {
      const off = cam === "wing" ? REPLAY_CAM.wing : REPLAY_CAM.tail;
      const look = cam === "wing" ? REPLAY_CAM.wingLook : REPLAY_CAM.tailLook;
      camera.position.copy(off).applyQuaternion(v.q).add(v.p);
      camera.up.set(0, 1, 0).applyQuaternion(v.q);
      camera.lookAt(v.look.copy(look).applyQuaternion(v.q).add(v.p));
      break;
    }
    case "cinematic":
      cinematic(camera, r.t, dur);
      break;
    case "free": {
      const f = r.free;
      if (!f.ready) {
        camera.getWorldDirection(v.fwd);
        f.x = camera.position.x;
        f.y = camera.position.y;
        f.z = camera.position.z;
        f.yaw = Math.atan2(v.fwd.x, v.fwd.z);
        f.pitch = Math.asin(Math.max(-1, Math.min(1, v.fwd.y)));
        f.ready = true;
      }
      const cp = Math.cos(f.pitch);
      v.fwd.set(Math.sin(f.yaw) * cp, Math.sin(f.pitch), Math.cos(f.yaw) * cp);
      v.right.crossVectors(v.fwd, v.up).normalize();
      const realDt = r.rendering ? 0 : dt;
      f.x += (v.fwd.x * f.moveY + v.right.x * f.moveX) * REPLAY_CAM.freeSpeed * realDt;
      f.y += (v.fwd.y * f.moveY + f.vert * (REPLAY_CAM.freeVert / REPLAY_CAM.freeSpeed)) * REPLAY_CAM.freeSpeed * realDt;
      f.z += (v.fwd.z * f.moveY + v.right.z * f.moveX) * REPLAY_CAM.freeSpeed * realDt;
      const floor = surfaceHeight(f.x, f.z) + REPLAY_CAM.groundClear;
      if (f.y < floor) f.y = floor;
      camera.position.set(f.x, f.y, f.z);
      camera.up.set(0, 1, 0);
      camera.lookAt(v.look.copy(camera.position).add(v.fwd));
      break;
    }
  }
  return v.p;
}
