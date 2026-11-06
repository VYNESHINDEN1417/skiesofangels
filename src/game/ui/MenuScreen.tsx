import { Play } from "lucide-react";
import { useRef } from "react";
import { restartGyroRamp } from "../input/sensors";
import { resetAircraft, runtime } from "../runtime";
import { useGameUi, useSettings } from "../settings";
import { AIRCRAFT_NAMES, type AircraftType } from "../sim/airframes";
import { menuOrbitDrag, menuZoom } from "../sim/orbit";

/**
 * Hangar menu: drag to orbit the parked P-51, pinch or scroll to zoom,
 * Play (right side) starts on the runway.
 */
export function MenuScreen() {
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const pinch = useRef(0);
  const aircraft = useSettings((s) => s.aircraft);
  const setSettings = useSettings((s) => s.set);

  const play = () => {
    resetAircraft();
    runtime.orbit.yaw = 0;
    runtime.orbit.pitch = 0;
    const ui = useGameUi.getState();
    ui.setThrottle(0);
    ui.setCrashed(null);
    ui.setPaused(false);
    restartGyroRamp();
    ui.setInMenu(false);
  };

  const spread = () => {
    const [a, b] = [...pointers.current.values()];
    return a && b ? Math.hypot(a.x - b.x, a.y - b.y) : 0;
  };

  return (
    <div className="absolute inset-0 select-none">
      <div
        aria-hidden
        className="absolute inset-0 touch-none"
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
            if (pinch.current > 0 && d > 0) Object.assign(runtime.menuCam, menuZoom(runtime.menuCam, pinch.current / d));
            pinch.current = d;
          } else {
            Object.assign(runtime.menuCam, menuOrbitDrag(runtime.menuCam, dx, dy));
          }
        }}
        onPointerUp={(e) => {
          pointers.current.delete(e.pointerId);
          pinch.current = spread();
        }}
        onPointerCancel={(e) => {
          pointers.current.delete(e.pointerId);
          pinch.current = spread();
        }}
        onWheel={(e) => {
          Object.assign(runtime.menuCam, menuZoom(runtime.menuCam, Math.exp(e.deltaY * 0.0012)));
        }}
      />
      <div className="hud-safe">
        <div className="relative h-full w-full">
          <div className="absolute left-0 top-0">
            <h1 className="font-mono text-2xl font-bold tracking-[0.25em] text-hud-amber">MUSTANG SKIES</h1>
            <p className="mt-1 text-xs text-hud-dim">Drag to look around · pinch or scroll to zoom</p>
            <div className="pointer-events-auto mt-3 flex gap-2">
              {(Object.keys(AIRCRAFT_NAMES) as AircraftType[]).map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => setSettings({ aircraft: t })}
                  className={`rounded-lg border px-3 py-2 font-mono text-xs font-bold tracking-wider ${
                    aircraft === t
                      ? "border-primary bg-primary text-primary-foreground"
                      : "border-border bg-background/60 text-foreground"
                  }`}
                >
                  {AIRCRAFT_NAMES[t]}
                </button>
              ))}
            </div>
          </div>
          <div className="absolute right-0 top-1/2 -translate-y-1/2">
            <button
              type="button"
              onClick={play}
              className="pointer-events-auto flex h-16 items-center gap-3 rounded-xl bg-primary px-8 font-mono text-xl font-bold tracking-[0.2em] text-primary-foreground shadow-lg"
            >
              <Play className="h-6 w-6" fill="currentColor" />
              PLAY
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
