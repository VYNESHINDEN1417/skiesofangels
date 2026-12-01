import { RotateCw } from "lucide-react";
import { useEffect } from "react";
import { GameCanvas } from "./GameCanvas";
import { useFirstTap, useKeyboard, useTiltSensor } from "./input/sensors";
import { getAircraft, resetAircraft, runtime } from "./runtime";
import { SafeBoundary } from "./SafeBoundary";
import { useGameUi, useSettings } from "./settings";
import { combat, stepCombat } from "./sim/combat";
import { steer } from "./sim/ai";
import { surfaceHeight } from "./sim/terrain";
import { createAircraft, stepAircraft, type Controls } from "./sim/aircraft";
import { spawnInAir, WORLD } from "./sim/world";
import { HUD } from "./ui/HUD";
import { MenuScreen } from "./ui/MenuScreen";
import { OrbitPad } from "./ui/OrbitPad";
import { PauseMenu } from "./ui/PauseMenu";
import { ReplayScreen } from "./ui/ReplayScreen";

/** Phones held upright pause the game and ask to rotate (landscape only). */
function usePortraitPause() {
  useEffect(() => {
    const mq = window.matchMedia("(orientation: portrait) and (pointer: coarse)");
    const check = () => {
      if (mq.matches) useGameUi.getState().setPaused(true);
    };
    check();
    mq.addEventListener?.("change", check);
    return () => mq.removeEventListener?.("change", check);
  }, []);
}

function useDevHooks() {
  useEffect(() => {
    if (!import.meta.env.DEV) return;
    const params = new URLSearchParams(window.location.search);
    if (params.get("spawn") === "air") {
      resetAircraft(spawnInAir(Number(params.get("alt") ?? 600), 120));
      useGameUi.getState().setThrottle(0.7);
      useGameUi.getState().setInMenu(false);
    }
    (window as unknown as { __game: unknown }).__game = {
      runtime,
      combat,
      /** Accelerates the real combat flow with a cautious player pilot for browser checks. */
      combatSim(seconds: number) {
        const ac = getAircraft();
        const type = useSettings.getState().aircraft;
        for (let t = 0; t < seconds; t += 1 / 60) {
          const ctl = steer(ac, { x: Math.sin(t * 0.05), y: 0, z: Math.cos(t * 0.05) }, 0.8, WORLD);
          for (let k = 0; k < 4; k++) stepAircraft(ac, ctl, WORLD, 1 / 240);
          stepCombat(1 / 60, ac, type, false, WORLD, surfaceHeight);
          if (ac.crashed || combat.playerHp <= 0) break;
        }
        return { phase: combat.phase, wingmanAirborne: !combat.wingman?.ac.onGround, enemies: combat.enemies.length };
      },
      get state() {
        return getAircraft();
      },
      /** Advance the sim by `seconds` with fixed controls (for scripted checks). */
      sim(seconds: number, c: Partial<Controls> = {}) {
        const ac = getAircraft();
        const ctl: Controls = { pitch: 0, roll: 0, yaw: 0, throttle: useGameUi.getState().throttle, assist: false, ...c };
        for (let t = 0; t < seconds; t += 1 / 240) stepAircraft(ac, ctl, WORLD, 1 / 240);
        return { alt: ac.pos.y, speed: ac.airspeed, crashed: ac.crashed };
      },
      air(alt = 600) {
        resetAircraft(spawnInAir(alt, 120));
        useGameUi.getState().setThrottle(0.7);
        useGameUi.getState().setInMenu(false);
      },
      /** Place the aircraft anywhere: heading in degrees (0 = +Z). */
      place(x: number, z: number, alt: number, headingDeg = 0, speed = 120) {
        const s = createAircraft({ x, y: alt, z }, (headingDeg * Math.PI) / 180, 0.02, speed);
        s.engine = 0.7;
        resetAircraft(s);
        useGameUi.getState().setThrottle(0.7);
        useGameUi.getState().setInMenu(false);
      },
      renderInfo: () => (window as unknown as { __renderInfo?: () => unknown }).__renderInfo?.(),
    };
  }, []);
}

export function GameRoot() {
  useTiltSensor();
  useKeyboard();
  useFirstTap();
  usePortraitPause();
  useDevHooks();
  const inMenu = useGameUi((s) => s.inMenu);
  const replay = useGameUi((s) => s.replay);

  return (
    <main className="flex h-dvh w-screen items-center justify-center bg-background">
      <div className="game-frame" data-game-root>
        <SafeBoundary
          name="renderer"
          fallback={
            <div className="flex h-full items-center justify-center p-6 text-center text-sm text-muted-foreground">
              3D graphics could not start on this device (WebGL unavailable).
            </div>
          }
        >
          <GameCanvas />
        </SafeBoundary>
        {inMenu ? (
          <MenuScreen />
        ) : replay ? (
          <ReplayScreen />
        ) : (
          <>
            <OrbitPad />
            <HUD />
            <PauseMenu />
          </>
        )}
      </div>
      <div className="fixed inset-0 z-50 hidden flex-col items-center justify-center gap-4 bg-background p-8 text-center pointer-coarse:portrait:flex">
        <RotateCw className="h-12 w-12 text-hud-amber" />
        <p className="font-mono text-lg font-bold tracking-widest text-hud-amber">ROTATE TO LANDSCAPE</p>
        <p className="max-w-xs text-sm text-muted-foreground">This flight game is played with your phone held sideways, like a steering wheel.</p>
      </div>
    </main>
  );
}
