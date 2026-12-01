import { startReplay } from "../scene/replayCamera";
import { Crosshair, Pause, Smartphone } from "lucide-react";
import { useEffect, useRef, type PointerEvent as RPointerEvent } from "react";
import { requestGyroPermission } from "../input/sensors";
import { respawn, runtime, toggleGear } from "../runtime";
import { useGameUi } from "../settings";
import { toKnots } from "../sim/aircraft";
import { CombatReadout } from "./CombatReadout";

/** Writes fast-changing numbers straight to the DOM (no React re-renders). */
function useLiveReadouts() {
  const speed = useRef<HTMLSpanElement>(null);
  const alt = useRef<HTMLSpanElement>(null);
  const stall = useRef<HTMLDivElement>(null);
  const gear = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    let raf = 0;
    let last = 0;
    const tick = (t: number) => {
      raf = requestAnimationFrame(tick);
      if (t - last < 66) return;
      last = t;
      const ac = runtime.aircraft;
      if (!ac) return;
      const kt = Math.round(toKnots(ac.airspeed));
      const m = Math.round(ac.pos.y);
      if (speed.current) speed.current.textContent = String(kt);
      if (alt.current) alt.current.textContent = String(m);
      if (stall.current) stall.current.hidden = !(ac.stall > 0.35 && !ac.crashed);
      const g = gear.current;
      if (g) {
        const state = ac.gear >= 1 ? "down" : ac.gear <= 0 ? "up" : "moving";
        if (g.dataset["state"] !== state || g.dataset["lever"] !== String(ac.gearDown)) {
          g.dataset["state"] = state;
          g.dataset["lever"] = String(ac.gearDown);
          g.setAttribute("aria-pressed", String(ac.gearDown));
          const label = g.querySelector("[data-gear-label]");
          if (label) label.textContent = state === "moving" ? "Gear…" : state === "down" ? "Gear down" : "Gear up";
        }
      }
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, []);
  return { speed, alt, stall, gear };
}

/** Landing gear lever: three lights like the real panel (green = down and locked). */
function GearButton({ buttonRef }: { buttonRef: React.RefObject<HTMLButtonElement | null> }) {
  return (
    <button
      ref={buttonRef}
      type="button"
      aria-label="Landing gear"
      aria-pressed="true"
      data-state="down"
      data-lever="true"
      className="hud-gear pointer-events-auto flex h-10 items-center gap-2 px-3"
      onClick={toggleGear}
    >
      <span className="flex gap-1" aria-hidden>
        <span className="hud-gear-light" />
        <span className="hud-gear-light" />
        <span className="hud-gear-light" />
      </span>
      <span data-gear-label className="hud-label text-hud-ink">
        Gear down
      </span>
    </button>
  );
}

function ThrottleLever() {
  const throttle = useGameUi((s) => s.throttle);
  const setThrottle = useGameUi((s) => s.setThrottle);
  const track = useRef<HTMLDivElement>(null);
  const fromPointer = (e: RPointerEvent) => {
    const r = track.current?.getBoundingClientRect();
    if (!r) return;
    setThrottle(1 - (e.clientY - r.top - 14) / (r.height - 28));
  };
  const pct = Math.round(throttle * 100);
  return (
    <div className="pointer-events-auto flex h-full w-[60px] flex-col items-center gap-1">
      <span className="hud-label">Thr</span>
      <div
        ref={track}
        role="slider"
        aria-label="Throttle"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={pct}
        className="hud-panel relative w-full flex-1 touch-none"
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          fromPointer(e);
        }}
        onPointerMove={(e) => {
          if (e.currentTarget.hasPointerCapture(e.pointerId)) fromPointer(e);
        }}
      >
        <div className="absolute inset-x-[22px] inset-y-[14px] rounded-full bg-hud-line">
          <div
            className="absolute inset-x-0 bottom-0 rounded-full bg-hud-amber"
            style={{ height: `${pct}%` }}
          />
        </div>
        <div
          className="absolute inset-x-[6px] h-[26px] -translate-y-1/2 rounded-md border border-hud-line bg-hud-glass-strong shadow-md"
          style={{ top: `calc(14px + ${(1 - throttle) * 100}% - ${(1 - throttle) * 28}px)` }}
        >
          <div className="mx-auto mt-[11px] h-[3px] w-6 rounded bg-hud-amber" />
        </div>
      </div>
      <span className="hud-readout text-xs">{pct}%</span>
    </div>
  );
}

function Readout({ label, unit, valueRef }: { label: string; unit: string; valueRef: React.RefObject<HTMLSpanElement | null> }) {
  return (
    <div className="hud-panel flex min-w-[86px] flex-col items-center px-3 py-2">
      <span className="hud-label">{label}</span>
      <span ref={valueRef} className="hud-readout mt-1 text-[26px] font-bold">
        0
      </span>
      <span className="hud-label mt-0.5">{unit}</span>
    </div>
  );
}

function Pedal({ side }: { side: "left" | "right" }) {
  const ref = useRef<HTMLButtonElement>(null);
  const set = (on: boolean) => {
    if (side === "left") runtime.input.pedalLeft = on;
    else runtime.input.pedalRight = on;
    if (ref.current) ref.current.dataset["active"] = String(on);
  };
  useEffect(() => () => set(false), []); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <button
      ref={ref}
      type="button"
      aria-label={side === "left" ? "Left rudder" : "Right rudder"}
      className="hud-pedal pointer-events-auto flex h-[78px] w-[108px] touch-none flex-col items-center justify-center"
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture(e.pointerId);
        set(true);
      }}
      onPointerUp={() => set(false)}
      onPointerCancel={() => set(false)}
      onLostPointerCapture={() => set(false)}
      onContextMenu={(e) => e.preventDefault()}
    >
      <svg viewBox="0 0 40 20" className="h-5 w-10" aria-hidden>
        {side === "left" ? (
          <path d="M36 10H8m0 0 7-7m-7 7 7 7" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
        ) : (
          <path d="M4 10h28m0 0-7-7m7 7-7 7" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
        )}
      </svg>
      <span className="hud-label mt-1 text-hud-ink">Rudder {side === "left" ? "L" : "R"}</span>
    </button>
  );
}

function GunButton() {
  const ref = useRef<HTMLButtonElement>(null);
  const set = (on: boolean) => {
    runtime.input.fire = on;
    if (ref.current) ref.current.dataset["active"] = String(on);
  };
  useEffect(() => () => set(false), []); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <button
      ref={ref}
      type="button"
      aria-label="Fire guns"
      className="hud-gun pointer-events-auto flex h-[88px] w-[88px] touch-none flex-col items-center justify-center"
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture(e.pointerId);
        set(true);
      }}
      onPointerUp={() => set(false)}
      onPointerCancel={() => set(false)}
      onLostPointerCapture={() => set(false)}
      onContextMenu={(e) => e.preventDefault()}
    >
      <Crosshair className="h-8 w-8" strokeWidth={2.2} />
      <span className="hud-label mt-0.5 text-hud-ink">Guns</span>
    </button>
  );
}

function SensorChip() {
  const sensor = useGameUi((s) => s.sensor);
  if (sensor === "active" || sensor === "checking") return null;
  if (sensor === "needs-permission")
    return (
      <button
        type="button"
        className="hud-panel pointer-events-auto flex items-center gap-2 px-3 py-1.5 text-xs text-hud-amber"
        onClick={() => void requestGyroPermission()}
      >
        <Smartphone className="h-4 w-4" /> Tap to enable tilt controls
      </button>
    );
  const text =
    sensor === "denied"
      ? "Tilt access blocked — allow Motion & Orientation in browser settings"
      : sensor === "disabled"
        ? "Tilt controls off"
        : "Tilt sensor unavailable on this device";
  return (
    <div className="hud-panel flex items-center gap-2 px-3 py-1 text-[11px] text-hud-dim">
      <Smartphone className="h-3.5 w-3.5" /> {text}
    </div>
  );
}

export function HUD() {
  const { speed, alt, stall, gear } = useLiveReadouts();
  const setPaused = useGameUi((s) => s.setPaused);
  const crashed = useGameUi((s) => s.crashed);

  return (
    <>
    <CombatReadout />
    <div className="hud-safe select-none">
      <div className="relative h-full w-full">
        {/* Top centre: pause + status */}
        <div className="absolute left-1/2 top-0 flex -translate-x-1/2 flex-col items-center gap-1.5">
          <button
            type="button"
            aria-label="Pause"
            className="hud-panel pointer-events-auto flex h-10 w-12 items-center justify-center"
            onClick={() => setPaused(true)}
          >
            <Pause className="h-5 w-5" fill="currentColor" />
          </button>
          <SensorChip />
          <div ref={stall} hidden className="animate-hud-blink rounded-md bg-hud-warn px-3 py-1 font-mono text-sm font-bold tracking-[0.3em] text-hud-ink">
            STALL
          </div>
        </div>

        {/* Left: throttle + airspeed */}
        <div className="absolute bottom-[96px] left-0 top-6 flex items-center gap-3">
          <ThrottleLever />
          <Readout label="Airspeed" unit="kt" valueRef={speed} />
        </div>

        {/* Right: altitude + guns */}
        <div className="absolute bottom-[96px] right-0 top-6 flex items-center gap-3">
          <Readout label="Altitude" unit="m" valueRef={alt} />
          <GunButton />
        </div>

        {/* Top right: landing gear lever */}
        <div className="absolute right-0 top-0">
          <GearButton buttonRef={gear} />
        </div>

        {/* Bottom corners: rudder pedals */}
        <div className="absolute bottom-0 left-0">
          <Pedal side="left" />
        </div>
        <div className="absolute bottom-0 right-0">
          <Pedal side="right" />
        </div>

        {crashed && (
          <div className="absolute left-1/2 top-[38%] -translate-x-1/2 text-center">
            <div className="hud-panel px-5 py-3">
              <div className="font-mono text-lg font-bold tracking-widest text-hud-warn">{crashed.toUpperCase()}</div>
              <div className="pointer-events-auto mt-3 flex gap-2">
                <button
                  type="button"
                  className="rounded-md bg-hud-amber px-4 py-2 font-mono text-sm font-bold tracking-widest text-hud-glass-strong"
                  onClick={() => {
                    startReplay();
                    useGameUi.getState().setReplay(true);
                  }}
                >
                  REPLAY
                </button>
                <button
                  type="button"
                  className="rounded-md border border-hud-line px-4 py-2 font-mono text-sm font-bold tracking-widest text-hud-ink"
                  onClick={respawn}
                >
                  FLY AGAIN
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
    </>
  );
}
