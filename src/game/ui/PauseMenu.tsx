import { ArrowLeft, Play, RotateCcw, Settings2 } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { requestGyroPermission, restartGyroRamp } from "../input/sensors";
import { resetAircraft, runtime } from "../runtime";
import { useGameUi, useSettings, type Level } from "../settings";
import { DEFAULT_CALIBRATION } from "../sim/gyro";

const LEVELS: Level[] = ["low", "medium", "high"];
const label = (l: string) => l.charAt(0).toUpperCase() + l.slice(1);

function MenuButton({ children, onClick, primary }: { children: ReactNode; onClick: () => void; primary?: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={
        primary
          ? "flex h-12 w-full items-center justify-center gap-2 rounded-lg bg-primary font-bold text-primary-foreground"
          : "flex h-12 w-full items-center justify-center gap-2 rounded-lg border border-hud-line bg-secondary text-secondary-foreground"
      }
    >
      {children}
    </button>
  );
}

function Toggle({ on, onChange, label: text }: { on: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      onClick={() => onChange(!on)}
      className="flex w-full items-center justify-between gap-3 py-1.5 text-left text-sm"
    >
      <span>{text}</span>
      <span className={`relative h-7 w-12 shrink-0 rounded-full transition-colors ${on ? "bg-accent" : "bg-muted"}`}>
        <span
          className={`absolute top-1 h-5 w-5 rounded-full bg-hud-ink transition-transform ${on ? "translate-x-6" : "translate-x-1"}`}
        />
      </span>
    </button>
  );
}

function Segmented<T extends string>({ value, options, onChange }: { value: T | "custom"; options: T[]; onChange: (v: T) => void }) {
  return (
    <div className="grid grid-flow-col gap-1 rounded-lg bg-muted p-1">
      {options.map((o) => (
        <button
          key={o}
          type="button"
          onClick={() => onChange(o)}
          className={`h-8 rounded-md px-2 text-xs ${value === o ? "bg-primary font-bold text-primary-foreground" : "text-muted-foreground"}`}
        >
          {label(o)}
        </button>
      ))}
    </div>
  );
}

function Row({ title, value, children }: { title: string; value?: string | undefined; children: ReactNode }) {
  return (
    <div className="py-1.5">
      <div className="mb-1 flex items-baseline justify-between text-sm">
        <span>{title}</span>
        {value && <span className="font-mono text-xs text-hud-amber">{value}</span>}
      </div>
      {children}
    </div>
  );
}

/** Live view of what the tilt sensor is sending to the stick. */
function TiltMeter() {
  const dot = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let raf = 0;
    const tick = () => {
      raf = requestAnimationFrame(tick);
      const { pitch, roll } = runtime.gyro;
      if (dot.current) dot.current.style.transform = `translate(${roll * 26}px, ${-pitch * 26}px)`;
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, []);
  return (
    <div className="relative h-[64px] w-[64px] shrink-0 rounded-md border border-hud-line bg-muted" aria-label="Tilt input">
      <div className="absolute left-1/2 top-0 h-full w-px bg-hud-line" />
      <div className="absolute left-0 top-1/2 h-px w-full bg-hud-line" />
      <div ref={dot} className="absolute left-[27px] top-[27px] h-[10px] w-[10px] rounded-full bg-hud-amber" />
    </div>
  );
}

function ControlsColumn() {
  const s = useSettings();
  const sensor = useGameUi((u) => u.sensor);
  const [note, setNote] = useState<string | null>(null);
  useEffect(() => {
    if (!note) return;
    const t = window.setTimeout(() => setNote(null), 2500);
    return () => window.clearTimeout(t);
  }, [note]);

  const status =
    sensor === "active"
      ? "Active"
      : sensor === "needs-permission"
        ? "Permission needed"
        : sensor === "denied"
          ? "Blocked by browser"
          : sensor === "disabled"
            ? "Off"
            : sensor === "checking"
              ? "Checking…"
              : "Not available on this device";

  return (
    <section className="min-h-0 overflow-y-auto pr-1">
      <h3 className="hud-label mb-1">Tilt controls</h3>
      <div className="mb-1 flex items-center justify-between text-xs">
        <span className="text-muted-foreground">Sensor</span>
        <span className={sensor === "active" ? "text-hud-green" : "text-hud-amber"}>{status}</span>
      </div>
      {sensor === "needs-permission" && (
        <button type="button" onClick={() => void requestGyroPermission()} className="mb-2 h-9 w-full rounded-md bg-primary text-sm font-bold text-primary-foreground">
          Allow motion access
        </button>
      )}
      <Toggle on={s.gyroEnabled} onChange={(v) => s.set({ gyroEnabled: v })} label="Use tilt for pitch & roll" />
      <div className="my-2 flex items-center gap-3">
        <TiltMeter />
        <div className="flex flex-1 flex-col gap-1.5">
          <button
            type="button"
            className="h-9 rounded-md bg-primary text-sm font-bold text-primary-foreground disabled:opacity-40"
            disabled={sensor !== "active"}
            onClick={() => {
              const a = runtime.gyro.angles;
              if (!a) return setNote("No sensor reading yet");
              s.set({ calibration: { ...a } });
              restartGyroRamp();
              setNote("Neutral position saved ✓");
            }}
          >
            Calibrate (hold neutral)
          </button>
          <button
            type="button"
            className="h-8 rounded-md border border-hud-line text-xs"
            onClick={() => {
              s.set({ calibration: { ...DEFAULT_CALIBRATION } });
              restartGyroRamp();
              setNote("Calibration reset to default");
            }}
          >
            Reset calibration
          </button>
        </div>
      </div>
      <div className="h-4 text-xs text-hud-green" role="status">
        {note}
      </div>
      <Row title="Sensitivity" value={`${s.sensitivity.toFixed(1)}×`}>
        <input className="hud-range" type="range" min={0.4} max={2} step={0.1} value={s.sensitivity} onChange={(e) => s.set({ sensitivity: Number(e.target.value) })} />
      </Row>
      <Row title="Dead zone" value={`${s.deadzone.toFixed(1)}°`}>
        <input className="hud-range" type="range" min={0} max={10} step={0.5} value={s.deadzone} onChange={(e) => s.set({ deadzone: Number(e.target.value) })} />
      </Row>
      <Toggle on={s.assist} onChange={(v) => s.set({ assist: v })} label="Flight assist (damps wobble, coordinates rudder)" />
    </section>
  );
}

function GraphicsColumn() {
  const g = useSettings((s) => s.graphics);
  const setGraphics = useSettings((s) => s.setGraphics);
  const applyPreset = useSettings((s) => s.applyPreset);
  return (
    <section className="min-h-0 overflow-y-auto pr-1">
      <h3 className="hud-label mb-1">Graphics</h3>
      <Row title="Quality" value={g.preset === "custom" ? "Custom" : undefined}>
        <Segmented value={g.preset} options={LEVELS} onChange={applyPreset} />
      </Row>
      <Row title="Render resolution" value={`${Math.round(g.resolutionScale * 100)}%`}>
        <input className="hud-range" type="range" min={0.5} max={1} step={0.05} value={g.resolutionScale} onChange={(e) => setGraphics({ resolutionScale: Number(e.target.value) })} />
      </Row>
      <Toggle on={g.shadows} onChange={(v) => setGraphics({ shadows: v })} label="Shadows" />
      <Row title="Clouds">
        <Segmented value={g.clouds} options={LEVELS} onChange={(v) => setGraphics({ clouds: v })} />
      </Row>
      <Row title="Terrain & forests">
        <Segmented value={g.terrain} options={LEVELS} onChange={(v) => setGraphics({ terrain: v })} />
      </Row>
    </section>
  );
}

export function PauseMenu() {
  const paused = useGameUi((s) => s.paused);
  const screen = useGameUi((s) => s.screen);
  const setPaused = useGameUi((s) => s.setPaused);
  const setScreen = useGameUi((s) => s.setScreen);
  const setThrottle = useGameUi((s) => s.setThrottle);
  const setCrashed = useGameUi((s) => s.setCrashed);
  if (!paused) return null;

  return (
    <div className="absolute inset-0 z-20 flex items-center justify-center bg-hud-scrim p-3">
      {screen === "pause" ? (
        <div className="hud-panel w-[300px] max-w-full bg-hud-glass-strong p-4">
          <h2 className="mb-3 text-center font-mono text-lg font-bold tracking-[0.3em] text-hud-amber">PAUSED</h2>
          <div className="flex flex-col gap-2">
            <MenuButton primary onClick={() => setPaused(false)}>
              <Play className="h-4 w-4" fill="currentColor" /> Resume
            </MenuButton>
            <MenuButton onClick={() => setScreen("settings")}>
              <Settings2 className="h-4 w-4" /> Settings
            </MenuButton>
            <MenuButton
              onClick={() => {
                resetAircraft();
                setThrottle(0);
                setCrashed(null);
                setPaused(false);
              }}
            >
              <RotateCcw className="h-4 w-4" /> Back to runway
            </MenuButton>
          </div>
          <p className="mt-3 hidden text-center text-[10px] leading-relaxed text-muted-foreground pointer-fine:block">
            Keyboard: W/S pitch · A/D roll · Q/E rudder · Shift/Ctrl throttle · Space guns · G gear · P pause
          </p>
          <p className="mt-2 text-center text-[10px] text-muted-foreground">P-51 Mustang model by north.star (CC BY 3.0)</p>
        </div>
      ) : (
        <div className="hud-panel flex h-full max-h-[400px] w-[640px] max-w-full flex-col bg-hud-glass-strong p-3">
          <div className="mb-2 flex items-center gap-2">
            <button type="button" aria-label="Back" onClick={() => setScreen("pause")} className="flex h-9 w-9 items-center justify-center rounded-md border border-hud-line">
              <ArrowLeft className="h-4 w-4" />
            </button>
            <h2 className="font-mono text-sm font-bold tracking-[0.25em] text-hud-amber">SETTINGS</h2>
            <button type="button" onClick={() => setPaused(false)} className="ml-auto h-9 rounded-md bg-primary px-4 text-sm font-bold text-primary-foreground">
              Resume
            </button>
          </div>
          <div className="grid min-h-0 flex-1 grid-cols-2 gap-4">
            <ControlsColumn />
            <GraphicsColumn />
          </div>
        </div>
      )}
    </div>
  );
}
