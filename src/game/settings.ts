import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import type { AircraftType } from "./sim/airframes";
import type { Calibration } from "./sim/gyro";

export type Level = "low" | "medium" | "high";
export type Preset = Level | "custom";

export interface GraphicsSettings {
  preset: Preset;
  resolutionScale: number; // 0.5..1 of the capped device pixel ratio
  shadows: boolean;
  clouds: Level;
  terrain: Level;
}

export const GRAPHICS_PRESETS: Record<Level, Omit<GraphicsSettings, "preset">> = {
  low: { resolutionScale: 0.6, shadows: false, clouds: "low", terrain: "low" },
  medium: { resolutionScale: 0.8, shadows: true, clouds: "medium", terrain: "medium" },
  high: { resolutionScale: 1, shadows: true, clouds: "high", terrain: "high" },
};

/** How each terrain detail level changes the world that is drawn. */
export const TERRAIN_DETAIL: Record<
  Level,
  { radius: number; nearRing: number; midRing: number; treeRing: number; treeDensity: number; detailTreeRing: number }
> = {
  low: { radius: 3, nearRing: 1, midRing: 2, treeRing: 1, treeDensity: 0.55, detailTreeRing: 0 },
  medium: { radius: 4, nearRing: 1, midRing: 2, treeRing: 2, treeDensity: 0.8, detailTreeRing: 0 },
  high: { radius: 5, nearRing: 2, midRing: 3, treeRing: 2, treeDensity: 1, detailTreeRing: 1 },
};

export const CLOUD_DETAIL: Record<Level, { count: number; puffs: number; radius: number }> = {
  low: { count: 28, puffs: 3, radius: 3500 },
  medium: { count: 60, puffs: 4, radius: 4500 },
  high: { count: 110, puffs: 6, radius: 6000 },
};

export interface Settings {
  gyroEnabled: boolean;
  sensitivity: number; // 0.4..2
  deadzone: number; // degrees
  calibration: Calibration | null;
  assist: boolean;
  aircraft: AircraftType;
  graphics: GraphicsSettings;
  set: (patch: Partial<Omit<Settings, "set" | "setGraphics" | "applyPreset">>) => void;
  setGraphics: (patch: Partial<GraphicsSettings>) => void;
  applyPreset: (level: Level) => void;
}

const memoryStorage = () => {
  const m = new Map<string, string>();
  return {
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => void m.set(k, v),
    removeItem: (k: string) => void m.delete(k),
  };
};

export const useSettings = create<Settings>()(
  persist(
    (set) => ({
      gyroEnabled: true,
      sensitivity: 1,
      deadzone: 2,
      calibration: null,
      assist: true,
      aircraft: "p51",
      graphics: { preset: "medium", ...GRAPHICS_PRESETS.medium },
      set: (patch) => set(patch),
      setGraphics: (patch) =>
        set((s) => ({ graphics: { ...s.graphics, ...patch, preset: "custom" } })),
      applyPreset: (level) => set({ graphics: { preset: level, ...GRAPHICS_PRESETS[level] } }),
    }),
    {
      name: "p51-flight-settings",
      version: 1,
      storage: createJSONStorage(() =>
        typeof window !== "undefined" ? window.localStorage : memoryStorage(),
      ),
      partialize: (s) => ({
        gyroEnabled: s.gyroEnabled,
        sensitivity: s.sensitivity,
        deadzone: s.deadzone,
        calibration: s.calibration,
        assist: s.assist,
        aircraft: s.aircraft,
        graphics: s.graphics,
      }),
    },
  ),
);

export type SensorStatus =
  | "checking"
  | "needs-permission"
  | "denied"
  | "active"
  | "unavailable"
  | "disabled";

interface GameUi {
  /** Hangar menu screen (the game opens here; Play starts on the runway). */
  inMenu: boolean;
  setInMenu: (m: boolean) => void;
  paused: boolean;
  screen: "pause" | "settings";
  throttle: number;
  sensor: SensorStatus;
  crashed: string | null;
  setPaused: (p: boolean) => void;
  setScreen: (s: "pause" | "settings") => void;
  setThrottle: (t: number) => void;
  setSensor: (s: SensorStatus) => void;
  setCrashed: (c: string | null) => void;
  /** Post-crash replay screen and its camera. */
  replay: boolean;
  replayCam: ReplayCam;
  setReplay: (r: boolean) => void;
  setReplayCam: (c: ReplayCam) => void;
}

export type ReplayCam = "orbit" | "wing" | "tail" | "cinematic" | "free";

export const useGameUi = create<GameUi>()((set) => ({
  inMenu: true,
  setInMenu: (inMenu) => set({ inMenu }),
  paused: false,
  screen: "pause",
  throttle: 0,
  sensor: "checking",
  crashed: null,
  setPaused: (paused) => set({ paused, screen: "pause" }),
  setScreen: (screen) => set({ screen }),
  setThrottle: (t) => set({ throttle: Math.max(0, Math.min(1, t)) }),
  setSensor: (sensor) => set({ sensor }),
  setCrashed: (crashed) => set({ crashed }),
  replay: false,
  replayCam: "cinematic",
  setReplay: (replay) => set({ replay }),
  setReplayCam: (replayCam) => set({ replayCam }),
}));
