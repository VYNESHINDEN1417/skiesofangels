import { it } from "vitest";
import { steer, forwardOf } from "./ai";
import { stepAircraft } from "./aircraft";
import { applyAirframe } from "./airframes";
import { combat, resetCombat, stepCombat } from "./combat";
import { len, sub, dot, norm } from "./math";
import { surfaceHeight } from "./terrain";
import { spawnInAir, WORLD } from "./world";
it("probe", () => {
  const DT = 1/60; applyAirframe("p51"); resetCombat();
  const player = spawnInAir(500, 120);
  let shots = 0;
  for (let t = 0; t < 120; t += DT) {
    const c = steer(player, { x: Math.sin(t * 0.05), y: 0, z: Math.cos(t * 0.05) }, 0.8, WORLD);
    for (let k = 0; k < 4; k++) stepAircraft(player, c, WORLD, DT / 4);
    stepCombat(DT, player, "p51", false, WORLD, surfaceHeight);
    const wm = combat.wingman;
    for (const e of combat.enemies) if (e.ac.crashed && !(e as any).logged) { (e as any).logged=1; console.log("CRASH", Math.round(t), e.id, e.ac.crashed, e.hp, Math.round(e.ac.pos.y), Math.round(e.ac.airspeed)); }
    if (wm?.firing) shots++;
    if (Math.abs(t % 4) < DT && combat.enemies.length) {
      const e = combat.enemies.map(e => { const tg = e.target===0?player:wm!.ac; const d=len(sub(tg.pos,e.ac.pos)); const ang=Math.acos(dot(forwardOf(e.ac), norm(sub(tg.pos,e.ac.pos)))); return `${Math.round(d)}/${Math.round(ang*57)}°/${Math.round(e.ac.pos.y)}${e.firing?"F":""}`});
      const tgt = combat.enemies.find(x=>x.id===wm?.target);
      const wd = tgt? Math.round(len(sub(tgt.ac.pos, wm!.ac.pos))):-1;
      const wa = tgt? Math.round(Math.acos(dot(forwardOf(wm!.ac), norm(sub(tgt.ac.pos,wm!.ac.pos))))*57):-1;
      console.log(combat.enemies.map(e=>e.ac.crashed).join("|"), Math.round(t), "P", combat.playerHp, Math.round(player.pos.y), "W", wm?.hp, Math.round(wm!.ac.pos.y), Math.round(wm!.ac.airspeed), "wt", wd, wa, "shots", shots, e.join(" "));
    }
  }
});
