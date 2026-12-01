import { useEffect, useRef } from "react";
import { combat, enemiesLeft, ENEMY_COUNT, HP } from "../sim/combat";

export function CombatReadout() {
  const health = useRef<HTMLSpanElement>(null);
  const status = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const tick = () => {
      if (health.current) health.current.textContent = `${combat.playerHp}/${HP.player}`;
      if (status.current) status.current.textContent = combat.phase === "idle" ? "" : combat.phase === "wingman" ? "WINGMAN TAKING OFF" : `WINGMAN ${combat.wingman?.ac.crashed ? 0 : combat.wingman?.hp ?? 0}/200 · HOSTILES ${enemiesLeft()}/4`;
    };
    tick();
    const timer = window.setInterval(tick, 100);
    return () => window.clearInterval(timer);
  }, []);
  return <div className="pointer-events-none absolute inset-0">
    {["wingman", ...Array.from({ length: ENEMY_COUNT }, (_, i) => i)].map((id) => <div key={id} data-ai-marker={id} hidden className="absolute left-0 top-0">
      <div className={`w-24 -translate-x-1/2 -translate-y-full text-center font-mono text-[10px] ${id === "wingman" ? "text-hud-green" : "text-hud-warn"}`}>
        <span className="whitespace-nowrap bg-hud-glass-strong px-1" />
        <div className="mt-1 h-1 bg-hud-line"><div data-health-fill className="h-full origin-left bg-current" /></div>
      </div>
    </div>)}
    <div className="absolute bottom-2 left-1/2 flex -translate-x-1/2 flex-col items-center gap-1 whitespace-nowrap font-mono text-[10px] text-hud-ink">
    <span ref={status} className="text-hud-amber" />
    <span className="bg-hud-glass-strong px-2 py-1">AIRFRAME <span ref={health} /></span>
    </div>
  </div>;
}