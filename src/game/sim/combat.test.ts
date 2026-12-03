import { beforeEach, describe, expect, it } from "vitest";
import { steer } from "./ai";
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

  it("uses much less accurate enemies with shorter bursts, longer pauses and shorter firing range", () => {
    spawnEnemies(v3(0, 600, 0), WORLD, 0);
    for (const e of combat.enemies) {
      expect(e.spread).toBeGreaterThanOrEqual(0.04);
      expect(e.spread).toBeLessThan(0.058);
    }
    expect(ENEMY_GUNNERY.range).toBe(380);
    expect(ENEMY_GUNNERY.burst + ENEMY_GUNNERY.burstVariation).toBeCloseTo(0.24);
    expect(ENEMY_GUNNERY.rest).toBe(2.6);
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
