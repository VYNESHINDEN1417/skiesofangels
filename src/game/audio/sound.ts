// Engine and gun sound (Web Audio). Browser-only; driven once per frame by the stepper.
import engineHigh from "@/assets/audio/engine-high.mp3.asset.json";
import engineLow from "@/assets/audio/engine-low.mp3.asset.json";
import guns from "@/assets/audio/guns.mp3.asset.json";

/** Feel constants. */
const MASTER = 0.8;
const ENGINE_VOL = 0.75;
const GUN_VOL = 2.2;
/** Engine level while the trigger is held, so the guns cut through at full throttle. */
const ENGINE_DUCK = 0.6;
/** Throttle band where the idle loop hands over to the flight loop. */
const XFADE_FROM = 0.1;
const XFADE_TO = 0.45;
/** Flight loop pitch at idle and full throttle, plus extra from airspeed (dives). */
const HIGH_RATE_MIN = 0.8;
const HIGH_RATE_MAX = 1.4;
const SPEED_BOOST = 0.12; // added at 220 m/s
const LOW_RATE_MIN = 0.85;
const LOW_RATE_MAX = 1.25;
/** Sound RPM lag behind the engine (1/s). */
const RPM_LAG = 3;

export interface SoundFrame {
  /** Engine running and audible (flying, not paused/crashed/menu). */
  active: boolean;
  /** Spooled throttle 0..1. */
  engine: number;
  /** Airspeed m/s. */
  speed: number;
  /** Trigger held and guns able to fire. */
  firing: boolean;
}

let ctx: AudioContext | null = null;
let master: GainNode | null = null;
let low: { src: AudioBufferSourceNode; gain: GainNode } | null = null;
let high: { src: AudioBufferSourceNode; gain: GainNode } | null = null;
let gunBuf: AudioBuffer | null = null;
let gunGain: GainNode | null = null;
let gunSrc: AudioBufferSourceNode | null = null;
let rpm = 0;
let listening = false;

async function load(url: string) {
  const res = await fetch(url);
  return ctx!.decodeAudioData(await res.arrayBuffer());
}

function loop(buf: AudioBuffer) {
  const src = ctx!.createBufferSource();
  src.buffer = buf;
  src.loop = true;
  const gain = ctx!.createGain();
  gain.gain.value = 0;
  src.connect(gain).connect(master!);
  src.start();
  return { src, gain };
}

function unlock() {
  if (ctx) {
    if (ctx.state === "suspended" && document.visibilityState === "visible") void ctx.resume();
    return;
  }
  const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AC) return;
  ctx = new AC();
  master = ctx.createGain();
  master.gain.value = MASTER;
  // Limiter: lets the boosted guns stay loud without crackling.
  const limiter = ctx.createDynamicsCompressor();
  limiter.threshold.value = -6;
  limiter.knee.value = 4;
  limiter.ratio.value = 12;
  limiter.attack.value = 0.003;
  limiter.release.value = 0.12;
  master.connect(limiter).connect(ctx.destination);
  gunGain = ctx.createGain();
  gunGain.gain.value = 0;
  gunGain.connect(master);
  void ctx.resume();
  load(engineLow.url).then((b) => (low = loop(b))).catch(() => {});
  load(engineHigh.url).then((b) => (high = loop(b))).catch(() => {});
  load(guns.url).then((b) => (gunBuf = b)).catch(() => {});
}

function listen() {
  listening = true;
  for (const ev of ["pointerdown", "touchend", "keydown"]) window.addEventListener(ev, unlock, { passive: true });
  document.addEventListener("visibilitychange", () => {
    if (!ctx) return;
    if (document.visibilityState === "hidden") void ctx.suspend();
    else void ctx.resume();
  });
}

const smooth = (p: AudioParam, v: number, tc: number) => p.setTargetAtTime(v, ctx!.currentTime, tc);
const smoothstep = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

export function updateSound(f: SoundFrame, dt: number) {
  if (!listening) listen();
  if (!ctx || ctx.state !== "running") return;

  rpm += (f.engine - rpm) * (1 - Math.exp(-RPM_LAG * dt));
  const x = smoothstep(XFADE_FROM, XFADE_TO, rpm);
  const on = f.active ? ENGINE_VOL * (f.firing ? ENGINE_DUCK : 1) : 0;
  const boost = SPEED_BOOST * Math.min(1, f.speed / 220);
  if (low) {
    smooth(low.gain.gain, Math.cos((x * Math.PI) / 2) * on, 0.08);
    smooth(low.src.playbackRate, LOW_RATE_MIN + (LOW_RATE_MAX - LOW_RATE_MIN) * rpm, 0.05);
  }
  if (high) {
    smooth(high.gain.gain, Math.sin((x * Math.PI) / 2) * on, 0.08);
    smooth(high.src.playbackRate, HIGH_RATE_MIN + (HIGH_RATE_MAX - HIGH_RATE_MIN) * rpm + boost, 0.05);
  }

  // Guns: loop while the trigger is held, cut with a short ramp on release.
  if (f.firing && gunBuf && gunGain && !gunSrc) {
    gunSrc = ctx.createBufferSource();
    gunSrc.buffer = gunBuf;
    gunSrc.loop = true;
    gunSrc.connect(gunGain);
    gunGain.gain.cancelScheduledValues(ctx.currentTime);
    gunGain.gain.setValueAtTime(GUN_VOL, ctx.currentTime);
    gunSrc.start();
  } else if (!f.firing && gunSrc && gunGain) {
    const t = ctx.currentTime;
    gunGain.gain.cancelScheduledValues(t);
    gunGain.gain.setValueAtTime(gunGain.gain.value, t);
    gunGain.gain.linearRampToValueAtTime(0, t + 0.04);
    gunSrc.stop(t + 0.05);
    gunSrc = null;
  }
}
