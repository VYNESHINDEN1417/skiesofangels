import { beforeEach, describe, expect, it } from "vitest";
import { steer } from "./ai";
import { stepAircraft } from "./aircraft";
import { applyAirframe, type AircraftType } from "./airframes";
import { combat, DAMAGE, ENEMY_GUNNERY, ENEMY_RANGE, HP, resetCombat, spawnEnemies, stepCombat, WINGMAN_FORMATION } from "./combat";
import { len, sub, v3 } from "./math";
import { RUNWAY, surfaceHeight } from "./terrain";
import { spawnInAir, WORLD } from "./world";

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

  it("keeps the escort slot within 32 metres and delays breaking formation until 1.2 km", () => {
    expect(WINGMAN_FORMATION).toEqual({ side: 25, back: 18, above: 3, engageRange: 1200 });
    expect(Math.hypot(WINGMAN_FORMATION.side, WINGMAN_FORMATION.back, WINGMAN_FORMATION.above)).toBeLessThan(32);
  });

  it("reduces enemy damage without weakening the player's or wingman's guns", () => {
    expect(DAMAGE).toEqual({ player: 10, ai: 3, enemy: 2 });
  });

  it("uses less accurate enemies with shorter bursts, longer pauses and shorter firing range", () => {
    spawnEnemies(v3(0, 600, 0), WORLD, 0);
    for (const e of combat.enemies) {
      expect(e.spread).toBeGreaterThanOrEqual(0.028);
      expect(e.spread).toBeLessThan(0.04);
    }
    expect(ENEMY_GUNNERY.range).toBe(450);
    expect(ENEMY_GUNNERY.burst + ENEMY_GUNNERY.burstVariation).toBeCloseTo(0.45);
    expect(ENEMY_GUNNERY.rest).toBe(1.8);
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
  it("does not spawn a wingman while the player is still on the runway", () => {
    const player = spawnInAir(300, 100);
    player.onGround = true;
    stepCombat(DT, player, "p51", false, WORLD, surfaceHeight);
    expect(combat.wingman).toBeNull();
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
