import { useEffect, useRef } from "react";
import { combat, ENEMY_COUNT, HP } from "../sim/combat";

export function CombatReadout() {
  const health = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const tick = () => {
      if (health.current) health.current.textContent = `${combat.playerHp}/${HP.player}`;
    };
    tick();
    const timer = window.setInterval(tick, 100);
    return () => window.clearInterval(timer);
  }, []);
  return (
    <div className="pointer-events-none absolute inset-0">
      {/* Distant hostile aircraft only: no names, health bars or friendly markers. */}
      {Array.from({ length: ENEMY_COUNT }, (_, id) => (
        <div key={id} data-ai-marker={id} hidden className="absolute left-0 top-0" aria-hidden>
          <svg viewBox="0 0 16 14" className="h-3 w-3.5 -translate-x-1/2 -translate-y-1/2 text-hud-warn">
            <path d="M8 1 15 13H1Z" fill="currentColor" />
          </svg>
        </div>
      ))}
      {/* The scene projects this simple black crosshair onto the real gun line. */}
      <div data-gunsight hidden className="absolute left-0 top-0 text-hud-gunsight" aria-hidden>
        <svg viewBox="0 0 24 24" className="h-6 w-6 -translate-x-1/2 -translate-y-1/2">
          <path d="M1 12h8m6 0h8M12 1v8m0 6v8" fill="none" stroke="currentColor" strokeWidth="1.5" />
        </svg>
      </div>
      <div className="absolute bottom-2 left-1/2 -translate-x-1/2 whitespace-nowrap font-mono text-[10px] text-hud-ink">
        <span className="bg-hud-glass-strong px-2 py-1">AIRFRAME <span ref={health} /></span>
      </div>
    </div>
  );
}