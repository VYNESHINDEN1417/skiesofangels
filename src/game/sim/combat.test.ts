import { beforeEach, describe, expect, it } from "vitest";
import { AI_G_LIMIT, limitPilotPitch, recoverFromLoad, steer } from "./ai";
import { stepAircraft } from "./aircraft";
import { applyAirframe, type AircraftType } from "./airframes";
import { combat, DAMAGE, ENEMY_GUNNERY, ENEMY_HANDLING, ENEMY_RANGE, HP, resetCombat, spawnEnemies, spawnWingman, stepCombat, WINGMAN_FORMATION, WINGMAN_SPAWN_DISTANCE } from "./combat";
import { len, sub, v3 } from "./math";
import { RUNWAY, surfaceHeight } from "./terrain";
import { spawnInAir, spawnOnRunway, WORLD } from "./world";

const DT = 1 / 60;

/** Player flown by the autopilot in a gentle orbit over the airfield. */
function run(type: AircraftType, seconds: number, onTick?: (t: number) => void) {
  applyAirframe(type);
  resetCombat();
  const player = spawnInAir(500, 120);
  for (let t = 0; t < seconds; t += DT) {
    const c = steer(player, { x: Math.sin(t * 0.05), y: 0, z: Math.cos(t * 0.05) }, 0.8, WORLD);
    for (let k = 0; k < 4; k++) stepAircraft(player, c, WORLD, DT / 4);
    stepCombat(DT, player, type, false, WORLD, surfaceHeight);
    onTick?.(t);
  }
  return player;
}

describe("combat rules", () => {
  beforeEach(() => {
    applyAirframe("p51");
    resetCombat();
  });

  it("player starts with 400 health", () => {
    expect(combat.playerHp).toBe(400);
    expect(HP.player).toBe(400);
  });

  it("keeps the escort 16 metres off the wing and delays breaking formation until 1.2 km", () => {
    expect(WINGMAN_FORMATION).toEqual({ side: 16, back: 8, above: 1.5, engageRange: 1200 });
    expect(Math.hypot(WINGMAN_FORMATION.side, WINGMAN_FORMATION.back, WINGMAN_FORMATION.above)).toBeLessThan(19);
  });

  it("further reduces enemy damage without weakening the player's or wingman's guns", () => {
    expect(DAMAGE).toEqual({ player: 10, ai: 3, enemy: 0.75 });
  });

  it("uses less accurate enemies with slower reflexes, wider turns and longer firing pauses", () => {
    spawnEnemies(v3(0, 600, 0), WORLD, 0);
    for (const e of combat.enemies) {
      expect(e.spread).toBeGreaterThanOrEqual(0.06);
      expect(e.spread).toBeLessThan(0.08);
      expect(e.response).toBeGreaterThanOrEqual(1);
      expect(e.response).toBeLessThan(1.36);
    }
    expect(ENEMY_GUNNERY.range).toBe(380);
    expect(ENEMY_GUNNERY.burst + ENEMY_GUNNERY.burstVariation).toBeCloseTo(0.24);
    expect(ENEMY_GUNNERY.rest).toBe(3.8);
    expect(ENEMY_HANDLING).toEqual({ pitch: 0.5, roll: 0.55, yaw: 0.55, pitchRate: 1, rollRate: 1.2, yawRate: 1.4 });
  });

  it("wingman spawns on the runway as the player's type with 200 health once the player is airborne", () => {
    const player = spawnInAir(300, 100);
    stepCombat(DT, player, "j7w", false, WORLD, surfaceHeight);
    expect(combat.wingman?.type).toBe("j7w");
    expect(combat.wingman?.hp).toBe(200);
    const wm = combat.wingman;
    if (!wm) throw new Error("Wingman was not spawned");
    expect(Math.abs(wm.ac.pos.y - RUNWAY.height)).toBeLessThan(3);
  });

  it("four Sanka enemies with 100 health spawn 7 km from the friendly pair", () => {
    const centre = v3(0, 600, 0);
    spawnEnemies(centre, WORLD, 1.0);
    expect(combat.enemies).toHaveLength(4);
    for (const e of combat.enemies) {
      expect(e.type).toBe("sanka");
      expect(e.hp).toBe(100);
    }
    const first = combat.enemies[0];
    if (!first) throw new Error("Enemy flight was not spawned");
    const lead = first.ac.pos;
    expect(Math.hypot(lead.x - centre.x, lead.z - centre.z)).toBeCloseTo(ENEMY_RANGE, 0);
  });
});

describe("combat lifecycle", () => {
  beforeEach(() => { applyAirframe("p51"); resetCombat(); });
  it("spawns the wingman at 30 metres of runway travel, not before", () => {
    expect(WINGMAN_SPAWN_DISTANCE).toBe(30);
    const player = spawnOnRunway();
    player.pos.z += 29;
    stepCombat(DT, player, "p51", false, WORLD, surfaceHeight);
    expect(combat.wingman).toBeNull();
    player.pos.z += 1;
    stepCombat(DT, player, "p51", false, WORLD, surfaceHeight);
    expect(combat.wingman).not.toBeNull();
    expect(Math.abs((combat.wingman?.ac.pos.y ?? 0) - RUNWAY.height)).toBeLessThan(3);
    expect(Math.abs((combat.wingman?.ac.pos.z ?? 0) - (RUNWAY.z - RUNWAY.halfLength + 70))).toBeLessThan(1);
  });
  it("waits for the wingman to be airborne before spawning four enemies", () => {
    const player = spawnInAir(300, 100);
    stepCombat(DT, player, "p51", false, WORLD, surfaceHeight);
    stepCombat(DT, player, "p51", false, WORLD, surfaceHeight);
    expect(combat.enemies).toHaveLength(0);
    const wm = combat.wingman;
    if (!wm) throw new Error("Wingman was not spawned");
    wm.ac = spawnInAir(300, 100);
    stepCombat(DT, player, "p51", false, WORLD, surfaceHeight);
    expect(combat.enemies).toHaveLength(4);
  });
  it("clears the previous wingman and enemies and restores 400 player health on reset", () => {
    stepCombat(DT, spawnInAir(300, 100), "p51", false, WORLD, surfaceHeight);
    spawnEnemies(v3(0, 600, 0), WORLD, 0);
    combat.playerHp = 20;
    resetCombat();
    expect(combat.playerHp).toBe(400);
    expect(combat.wingman).toBeNull();
    expect(combat.enemies).toHaveLength(0);
    expect(combat.phase).toBe("idle");
  });
});

describe("AI flight", () => {
  it("eases elevator pull above 4.5 G and unloads at the 6 G pilot limit", () => {
    const ac = spawnInAir(900, 120);
    const controls = { pitch: 0.6, roll: 0.5, yaw: 0, throttle: 0.8, assist: true };
    ac.gLoad = 5.25;
    expect(limitPilotPitch(ac, controls).pitch).toBeCloseTo(0.5);
    ac.gLoad = 6;
    expect(limitPilotPitch(ac, controls).pitch).toBe(0);
    ac.gLoad = 7;
    expect(limitPilotPitch(ac, controls).pitch).toBe(-0.25);
    ac.gLoad = -3;
    expect(limitPilotPitch(ac, { ...controls, pitch: -0.5 }).pitch).toBe(0.25);
  });

  it("uses a brief level recovery then resumes normal steering", () => {
    const ac = spawnInAir(1500, 120);
    ac.vel.y = 0;
    const controls = { pitch: 0.6, roll: 0.5, yaw: 0.3, throttle: 1, assist: true };
    const state = { remaining: 0 };
    ac.gLoad = AI_G_LIMIT.max;
    recoverFromLoad(ac, controls, state, WORLD, DT);
    expect(state.remaining).toBe(1.2);
    ac.gLoad = 1;
    const recovery = recoverFromLoad(ac, controls, state, WORLD, 2);
    expect(state.remaining).toBe(0);
    expect(Math.abs(recovery.roll)).toBeLessThan(0.05);
    expect(recovery.throttle).toBe(0.85);
    expect(recoverFromLoad(ac, controls, state, WORLD, DT)).toEqual(controls);
  });

  it("applies recovery to both wingman and enemies and stops their firing", () => {
    resetCombat();
    const player = spawnInAir(1500, 120);
    spawnWingman("p51");
    const wm = combat.wingman;
    if (!wm) throw new Error("Missing wingman");
    wm.ac = spawnInAir(1500, 120);
    spawnEnemies(player.pos, WORLD, 0);
    for (const p of [wm, ...combat.enemies]) { p.ac.gLoad = AI_G_LIMIT.max + 0.5; p.burst = 1; }
    stepCombat(DT, player, "p51", false, WORLD, surfaceHeight);
    for (const p of [wm, ...combat.enemies]) {
      expect(p.loadRecovery.remaining).toBeGreaterThanOrEqual(AI_G_LIMIT.recovery);
      expect(p.firing).toBe(false);
      expect(p.controls.pitch).toBeLessThanOrEqual(0);
    }
  });

  it("does not block takeoff or emergency terrain avoidance", () => {
    const ac = spawnOnRunway();
    ac.gLoad = 4;
    const controls = { pitch: 0.55, roll: 0, yaw: 0, throttle: 1, assist: true };
    const state = { remaining: 2 };
    expect(recoverFromLoad(ac, controls, state, WORLD, DT)).toEqual(controls);
    expect(state.remaining).toBe(0);
    ac.onGround = false;
    expect(recoverFromLoad(ac, controls, state, WORLD, DT)).toEqual(controls);
  });

  it("enemies fly independent, gentle curves with bounded stick movement", () => {
    const player = spawnInAir(600, 120);
    spawnWingman("p51");
    if (combat.wingman) combat.wingman.ac = spawnInAir(600, 120);
    spawnEnemies(player.pos, WORLD, 0);
    stepCombat(DT, player, "p51", false, WORLD, surfaceHeight);
    const signatures = new Set(combat.enemies.map((e) => `${e.controls.roll.toFixed(4)}:${e.controls.pitch.toFixed(4)}`));
    expect(signatures.size).toBeGreaterThan(1);
    const previous = combat.enemies.map((e) => ({ ...e.controls }));
    stepCombat(DT, player, "p51", false, WORLD, surfaceHeight);
    combat.enemies.forEach((e, index) => {
      const before = previous[index];
      if (!before) throw new Error("Missing previous enemy controls");
      expect(Math.abs(e.controls.pitch)).toBeLessThanOrEqual(ENEMY_HANDLING.pitch);
      expect(Math.abs(e.controls.roll)).toBeLessThanOrEqual(ENEMY_HANDLING.roll);
      expect(Math.abs(e.controls.pitch - before.pitch)).toBeLessThanOrEqual(ENEMY_HANDLING.pitchRate * DT + 1e-6);
      expect(Math.abs(e.controls.roll - before.roll)).toBeLessThanOrEqual(ENEMY_HANDLING.rollRate * DT + 1e-6);
    });
  });

  for (const type of ["p51", "j7w", "sanka"] as AircraftType[]) {
    it(`${type} wingman takes off and the enemies spawn`, () => {
      run(type, 60);
      const wm = combat.wingman;
      if (!wm) throw new Error("Wingman was not spawned");
      expect(wm.ac.crashed).toBeNull();
      expect(wm.ac.onGround).toBe(false);
      expect(combat.phase).toBe("battle");
    });
  }

  it("enemies close in and engage within two minutes", () => {
    let closest = Infinity;
    const player = run("p51", 120, () => {
      for (const e of combat.enemies) {
        const wm = combat.wingman;
        if (!e.ac.crashed && wm) closest = Math.min(closest, len(sub(e.ac.pos, wm.ac.pos)));
      }
    });
    const crashedUnhurt = combat.enemies.filter((e) => e.ac.crashed && e.hp > 0).length;
    console.log("closest", Math.round(closest), "playerHp", combat.playerHp, "wingHp", combat.wingman?.hp,
      "enemyHp", combat.enemies.map((e) => `${e.hp}${e.ac.crashed ? "x" : ""}`), "player", player.crashed);
    expect(closest).toBeLessThan(800);
    expect(crashedUnhurt).toBe(0);
  });
});
