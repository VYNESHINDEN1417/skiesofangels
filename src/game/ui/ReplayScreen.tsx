import { ChevronDown, ChevronUp, Download, Pause, Play, X } from "lucide-react";
import { useEffect, useRef, useState, type PointerEvent as RPointerEvent, type ReactNode } from "react";
import { runtime } from "../runtime";
import { REPLAY_CAM } from "../scene/replayCamera";
import { renderReplayVideo, VIDEO } from "../scene/videoRender";
import { useGameUi, type ReplayCam } from "../settings";
import { tapeDuration } from "../sim/replay";

const CAMS: { id: ReplayCam; label: string }[] = [
  { id: "orbit", label: "Orbit" },
  { id: "wing", label: "Wing" },
  { id: "tail", label: "Tail" },
  { id: "cinematic", label: "Cinematic" },
  { id: "free", label: "Free" },
];
const SPEEDS = [0.25, 0.5, 1, 2];
const LOOK_RAD_PER_PX = 0.006;

const fmt = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;

/** Drag on empty screen: orbit (Orbit view) or look around (Free view); pinch/scroll zooms the orbit. */
function ReplayPad({ cam }: { cam: ReplayCam }) {
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const pinch = useRef(0);
  const spread = () => {
    const [a, b] = [...pointers.current.values()];
    return a && b ? Math.hypot(a.x - b.x, a.y - b.y) : 0;
  };
  const zoom = (f: number) => {
    const o = runtime.replay.orbit;
    o.dist = Math.min(REPLAY_CAM.orbitMax, Math.max(REPLAY_CAM.orbitMin, o.dist * f));
  };
  return (
    <div
      aria-hidden
      className="absolute inset-0 touch-none"
      onWheel={(e) => zoom(e.deltaY > 0 ? 1.1 : 0.9)}
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture(e.pointerId);
        pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
        pinch.current = spread();
      }}
      onPointerMove={(e) => {
        const p = pointers.current.get(e.pointerId);
        if (!p) return;
        const dx = e.clientX - p.x;
        const dy = e.clientY - p.y;
        p.x = e.clientX;
        p.y = e.clientY;
        if (pointers.current.size >= 2) {
          const d = spread();
          if (pinch.current > 0 && d > 0 && cam === "orbit") zoom(pinch.current / d);
          pinch.current = d;
          return;
        }
        const r = runtime.replay;
        if (cam === "orbit") {
          r.orbit.yaw -= dx * LOOK_RAD_PER_PX * 1.3;
          r.orbit.pitch = Math.min(1.45, Math.max(-0.35, r.orbit.pitch + dy * LOOK_RAD_PER_PX * 1.3));
        } else if (cam === "free") {
          r.free.yaw -= dx * LOOK_RAD_PER_PX;
          r.free.pitch = Math.min(1.45, Math.max(-1.45, r.free.pitch - dy * LOOK_RAD_PER_PX));
        }
      }}
      onPointerUp={(e) => {
        pointers.current.delete(e.pointerId);
        pinch.current = spread();
      }}
      onPointerCancel={(e) => {
        pointers.current.delete(e.pointerId);
      }}
    />
  );
}

/** Free view: left joypad moves forward/back/left/right. */
function Joypad() {
  const base = useRef<HTMLDivElement>(null);
  const knob = useRef<HTMLDivElement>(null);
  const id = useRef<number | null>(null);
  const R = 44;
  const move = (e: RPointerEvent) => {
    const el = base.current;
    if (!el) return;
    const b = el.getBoundingClientRect();
    let x = e.clientX - (b.left + b.width / 2);
    let y = e.clientY - (b.top + b.height / 2);
    const l = Math.hypot(x, y);
    if (l > R) {
      x = (x / l) * R;
      y = (y / l) * R;
    }
    if (knob.current) knob.current.style.transform = `translate(${x}px, ${y}px)`;
    runtime.replay.free.moveX = x / R;
    runtime.replay.free.moveY = -y / R;
  };
  const end = () => {
    id.current = null;
    runtime.replay.free.moveX = 0;
    runtime.replay.free.moveY = 0;
    if (knob.current) knob.current.style.transform = "";
  };
  useEffect(() => end, []);
  return (
    <div
      ref={base}
      aria-label="Move camera"
      className="hud-panel pointer-events-auto relative flex h-[120px] w-[120px] touch-none items-center justify-center rounded-full"
      onPointerDown={(e) => {
        if (id.current !== null) return;
        id.current = e.pointerId;
        e.currentTarget.setPointerCapture(e.pointerId);
        move(e);
      }}
      onPointerMove={(e) => {
        if (id.current === e.pointerId) move(e);
      }}
      onPointerUp={(e) => {
        if (id.current === e.pointerId) end();
      }}
      onPointerCancel={end}
    >
      <div ref={knob} className="h-12 w-12 rounded-full border border-hud-line bg-hud-glass-strong" />
    </div>
  );
}

function HoldButton({ dir, children, label }: { dir: 1 | -1; children: ReactNode; label: string }) {
  const set = (v: number) => {
    runtime.replay.free.vert = v;
  };
  useEffect(() => () => set(0), []);
  return (
    <button
      type="button"
      aria-label={label}
      className="hud-panel pointer-events-auto flex h-14 w-14 touch-none items-center justify-center active:bg-hud-glass-strong"
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture(e.pointerId);
        set(dir);
      }}
      onPointerUp={() => set(0)}
      onPointerCancel={() => set(0)}
    >
      {children}
    </button>
  );
}

function Timeline() {
  const slider = useRef<HTMLInputElement>(null);
  const label = useRef<HTMLSpanElement>(null);
  const dragging = useRef(false);
  const [playing, setPlaying] = useState(runtime.replay.playing);
  const [speed, setSpeed] = useState(runtime.replay.speed);
  const dur = tapeDuration(runtime.replay.tape);

  useEffect(() => {
    let raf = 0;
    const tick = () => {
      const r = runtime.replay;
      if (slider.current && !dragging.current) slider.current.value = String(r.t);
      if (label.current) label.current.textContent = `${fmt(r.t)} / ${fmt(dur)}`;
      setPlaying((p) => (p === r.playing ? p : r.playing));
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [dur]);

  const togglePlay = () => {
    const r = runtime.replay;
    if (!r.playing && r.t >= dur - 0.01) r.t = 0;
    r.playing = !r.playing;
    setPlaying(r.playing);
  };

  return (
    <div className="hud-panel pointer-events-auto flex items-center gap-3 px-3 py-2">
      <button type="button" aria-label={playing ? "Pause replay" : "Play replay"} className="flex h-9 w-9 items-center justify-center" onClick={togglePlay}>
        {playing ? <Pause className="h-5 w-5" fill="currentColor" /> : <Play className="h-5 w-5" fill="currentColor" />}
      </button>
      <input
        ref={slider}
        type="range"
        aria-label="Replay timeline"
        min={0}
        max={dur}
        step={0.01}
        defaultValue={0}
        className="h-2 flex-1 cursor-pointer accent-hud-amber"
        onPointerDown={() => (dragging.current = true)}
        onPointerUp={() => (dragging.current = false)}
        onInput={(e) => {
          runtime.replay.t = Number(e.currentTarget.value);
        }}
      />
      <span ref={label} className="w-[86px] text-right font-mono text-xs tabular-nums text-hud-dim" />
      <button
        type="button"
        aria-label="Playback speed"
        className="w-12 rounded-md border border-hud-line py-1 font-mono text-xs font-bold text-hud-ink"
        onClick={() => {
          const next = SPEEDS[(SPEEDS.indexOf(speed) + 1) % SPEEDS.length]!;
          runtime.replay.speed = next;
          setSpeed(next);
        }}
      >
        {speed}×
      </button>
    </div>
  );
}

type RenderState = { phase: "idle" } | { phase: "rendering"; p: number } | { phase: "done"; url: string } | { phase: "error"; msg: string };

function useVideoRender() {
  const [state, setState] = useState<RenderState>({ phase: "idle" });
  const cancel = useRef({ current: false });
  const url = useRef<string | null>(null);
  useEffect(
    () => () => {
      cancel.current.current = true;
      if (url.current) URL.revokeObjectURL(url.current);
    },
    [],
  );
  const start = async () => {
    cancel.current = { current: false };
    setState({ phase: "rendering", p: 0 });
    let last = -1;
    try {
      const blob = await renderReplayVideo((p) => {
        const pct = Math.floor(p * 100);
        if (pct !== last) {
          last = pct;
          setState({ phase: "rendering", p });
        }
      }, cancel.current);
      if (!blob) return setState({ phase: "idle" });
      if (url.current) URL.revokeObjectURL(url.current);
      url.current = URL.createObjectURL(blob);
      setState({ phase: "done", url: url.current });
    } catch (e) {
      setState({ phase: "error", msg: e instanceof Error ? e.message : "Recording failed." });
    }
  };
  return { state, start, cancel: () => (cancel.current.current = true), close: () => setState({ phase: "idle" }) };
}

export function ReplayScreen() {
  const cam = useGameUi((s) => s.replayCam);
  const setCam = useGameUi((s) => s.setReplayCam);
  const video = useVideoRender();

  return (
    <div className="absolute inset-0 select-none">
      <ReplayPad cam={cam} />
      <div className="hud-safe">
        <div className="relative flex h-full w-full flex-col justify-between">
          {/* Top: exit, camera views, record */}
          <div className="flex items-start justify-between gap-2">
            <button
              type="button"
              aria-label="Exit replay"
              className="hud-panel pointer-events-auto flex h-10 w-10 items-center justify-center"
              onClick={() => useGameUi.getState().setReplay(false)}
            >
              <X className="h-5 w-5" />
            </button>
            <div className="hud-panel pointer-events-auto flex gap-1 p-1">
              {CAMS.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  aria-pressed={cam === c.id}
                  className={`rounded-md px-2.5 py-1.5 font-mono text-xs font-bold tracking-wider ${
                    cam === c.id ? "bg-hud-amber text-hud-glass-strong" : "text-hud-ink"
                  }`}
                  onClick={() => {
                    if (c.id === "free") runtime.replay.free.ready = false;
                    setCam(c.id);
                  }}
                >
                  {c.label}
                </button>
              ))}
            </div>
            <button
              type="button"
              aria-label="Record video from here"
              className="hud-panel pointer-events-auto flex h-10 items-center gap-2 px-3 font-mono text-xs font-bold tracking-widest"
              onClick={video.start}
            >
              <span className="h-3 w-3 rounded-full bg-hud-warn" />
              REC
            </button>
          </div>

          {/* Free view controls */}
          {cam === "free" && (
            <div className="flex items-end justify-between">
              <Joypad />
              <div className="flex flex-col gap-2">
                <HoldButton dir={1} label="Camera up">
                  <ChevronUp className="h-6 w-6" />
                </HoldButton>
                <HoldButton dir={-1} label="Camera down">
                  <ChevronDown className="h-6 w-6" />
                </HoldButton>
              </div>
            </div>
          )}

          <Timeline />
        </div>
      </div>

      {video.state.phase !== "idle" && (
        <div className="pointer-events-auto absolute inset-0 z-20 flex items-center justify-center bg-hud-scrim p-6">
          <div className="hud-panel w-full max-w-sm p-5 text-center">
            {video.state.phase === "rendering" && (
              <>
                <div className="font-mono text-sm font-bold tracking-widest text-hud-amber">RENDERING VIDEO</div>
                <div className="mt-1 text-xs text-hud-dim">
                  {VIDEO.height}p · {VIDEO.fps} fps · from the timeline position to the end
                </div>
                <div className="mt-4 h-2 overflow-hidden rounded-full bg-hud-line">
                  <div className="h-full bg-hud-amber" style={{ width: `${Math.round(video.state.p * 100)}%` }} />
                </div>
                <div className="mt-2 font-mono text-sm tabular-nums">{Math.round(video.state.p * 100)}%</div>
                <button type="button" className="mt-4 rounded-md border border-hud-line px-4 py-2 font-mono text-xs font-bold tracking-widest" onClick={video.cancel}>
                  CANCEL
                </button>
              </>
            )}
            {video.state.phase === "done" && (
              <>
                <div className="font-mono text-sm font-bold tracking-widest text-hud-green">VIDEO READY</div>
                <div className="mt-4 flex justify-center gap-2">
                  <a
                    href={video.state.url}
                    download="mustang-skies-replay.mp4"
                    className="flex items-center gap-2 rounded-md bg-hud-amber px-4 py-2 font-mono text-xs font-bold tracking-widest text-hud-glass-strong"
                  >
                    <Download className="h-4 w-4" /> SAVE VIDEO
                  </a>
                  <button type="button" className="rounded-md border border-hud-line px-4 py-2 font-mono text-xs font-bold tracking-widest" onClick={video.close}>
                    CLOSE
                  </button>
                </div>
              </>
            )}
            {video.state.phase === "error" && (
              <>
                <div className="font-mono text-sm font-bold tracking-widest text-hud-warn">COULDN'T RECORD</div>
                <div className="mt-2 text-xs text-hud-dim">{video.state.msg}</div>
                <button type="button" className="mt-4 rounded-md border border-hud-line px-4 py-2 font-mono text-xs font-bold tracking-widest" onClick={video.close}>
                  CLOSE
                </button>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
