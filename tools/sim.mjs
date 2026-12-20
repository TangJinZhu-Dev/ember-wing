// Headless simulation: flies the three missions with the autopilot, no browser, 60 Hz.
// Usage: node tools/sim.mjs [missionIndex|all] [seed] [-v]
import { createTerrain } from '../game/src/terrain.js';
import { createPlane } from '../game/src/plane.js';
import { createFirefight } from '../game/src/firefight.js';
import { createMission } from '../game/src/missions.js';
import { createAutopilot } from '../game/src/autopilot.js';
import { STEP, MISSIONS } from '../game/src/config.js';

export function runMission(index, seed = 7, { verbose = false, maxTime = 1500 } = {}) {
  const terrain = createTerrain(seed);
  const plane = createPlane(terrain);
  const ff = createFirefight(terrain, seed);
  const mission = createMission(terrain, ff, plane, index);
  const ap = createAutopilot(terrain, plane, ff);
  const s = plane.state;
  const log = [];
  let landings = 0;
  let minFuel = 100;
  let t = 0;
  let lastNote = '';
  while (t < maxTime) {
    const wind = mission.windFor(s);
    const ctl = ap.control(mission, wind, STEP);
    const events = plane.step(STEP, ctl, wind);
    events.push(...ff.update(STEP, plane, ctl.drop, wind));
    for (const e of events) {
      if (e.type === 'touchdown') { landings += 1; ap.onTouchdown(); log.push(`${t.toFixed(0)}s touchdown sink=${e.sink.toFixed(1)} speed=${e.speed.toFixed(0)} z=${s.z.toFixed(0)}`); }
      if (e.type === 'fireOut') log.push(`${t.toFixed(0)}s fire out (water ${s.water.toFixed(0)}, fuel ${s.fuel.toFixed(0)})`);
      if (e.type === 'liftoff') log.push(`${t.toFixed(0)}s liftoff`);
      if (e.type === 'flameout') log.push(`${t.toFixed(0)}s FLAMEOUT`);
    }
    const out = mission.update(STEP, events);
    minFuel = Math.min(minFuel, s.fuel);
    t += STEP;
    if (verbose && Math.floor(t / STEP) % 600 === 0) {
      const o = mission.objective;
      log.push(`  t=${t.toFixed(0)} pos=(${s.x.toFixed(0)},${s.y.toFixed(0)},${s.z.toFixed(0)}) v=${s.speed.toFixed(0)} hdg=${(s.heading*57.3).toFixed(0)} thr=${s.throttle.toFixed(2)} fuel=${s.fuel.toFixed(0)} water=${s.water.toFixed(0)} obj=${o.type} stage=${ap.stage}`);
    }
    if (mission.phase === 'complete') break;
    if (mission.phase === 'failed') { log.push(`${t.toFixed(0)}s CRASH: ${s.crashReason} at (${s.x.toFixed(0)},${s.y.toFixed(0)},${s.z.toFixed(0)}) v=${s.speed.toFixed(0)} obj=${mission.objective.type} stage=${ap.stage}`); break; }
  }
  return { index, phase: mission.phase, time: t, score: mission.score, fuel: s.fuel, minFuel, landings, fires: mission.fires.filter((f) => f.out).length, total: mission.fires.length, bonus: mission.bonus, log, usedWater: ff.usedWater, scooped: ff.scoopedTotal };
}

const arg = process.argv[2] ?? 'all';
const seed = Number(process.argv[3] ?? 7);
const verbose = process.argv.includes('-v');
if (process.argv[1].endsWith('sim.mjs')) {
  const list = arg === 'all' ? MISSIONS.map((_, i) => i) : [Number(arg)];
  for (const i of list) {
    const t0 = Date.now();
    const r = runMission(i, seed, { verbose });
    console.log(`Mission ${i + 1} (${MISSIONS[i].name}): ${r.phase.toUpperCase()} in ${r.time.toFixed(0)}s, fires ${r.fires}/${r.total}, score ${r.score}, fuel left ${r.fuel.toFixed(0)} (min ${r.minFuel.toFixed(0)}), landings ${r.landings}, scooped ${r.scooped.toFixed(0)}, dropped ${r.usedWater.toFixed(0)}  [${Date.now() - t0} ms]`);
    for (const l of r.log) console.log('   ' + l);
  }
}
