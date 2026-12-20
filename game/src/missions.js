// Mission rules: where the fires burn, which target the golden ring marks next, how score and
// the three missions progress. The state is plain data so the HUD, the audio, the renderer and
// the headless simulator can all read it.

import { AIRPORT, MISSIONS, SCORE, WATER } from './config.js';
import { createRandom, between, clamp } from './random.js';
import { windAt } from './wind.js';

/** Choose fire sites for a mission: forested slopes, away from the airport and lake shores. */
export function pickFireSites(terrain, index) {
  const def = MISSIONS[index];
  const rand = createRandom(terrain.seed * 977 + index * 131 + 11);
  const sites = [];
  const spacing = index === 0 ? 650 : 520;
  let guard = 0;
  while (sites.length < def.fires && guard < 40000) {
    guard += 1;
    const a = rand() * Math.PI * 2;
    const r = between(rand, def.minDist, def.maxDist);
    const x = AIRPORT.x + Math.cos(a) * r;
    const z = AIRPORT.z + Math.sin(a) * r;
    if (Math.abs(x) > 3000 || Math.abs(z) > 3000) continue;
    const h = terrain.heightAt(x, z);
    if (h < 14 || h > def.maxElev) continue;
    if (terrain.slopeAt(x, z) > 0.5) continue;
    if (terrain.forestAt(x, z) < 0.55) continue;
    const lake = terrain.nearestLake(x, z);
    if (Math.hypot(lake.x - x, lake.z - z) - lake.r < 150) continue;
    if (sites.some((p) => Math.hypot(p.x - x, p.z - z) < spacing)) continue;
    // must be in the open enough for an approach: no wall of mountain right beside it
    let ok = true;
    for (let k = 0; k < 8 && ok; k += 1) {
      const px = x + Math.cos(k * 0.785) * 260;
      const pz = z + Math.sin(k * 0.785) * 260;
      if (terrain.heightAt(px, pz) > h + 190) ok = false;
    }
    if (!ok) continue;
    sites.push({ x, z });
  }
  return sites;
}

export function createMission(terrain, firefight, plane, index) {
  const def = MISSIONS[index];
  const sites = pickFireSites(terrain, index);
  firefight.setFires(sites, def.fireHp);
  const m = {
    index,
    def,
    fires: firefight.fires,
    time: 0,
    score: 0,
    phase: 'fight',          // fight -> land -> complete | failed
    objective: null,
    toasts: [],
    wind: { x: 0, z: 0, turb: 0, speed: 0 },
    stats: { fires: 0, rings: 0, scooped: 0 },
    bonus: null,
    touched: false,
    ringDone: new Set(),
    scoopCredit: 0,
    waterVisit: 0,
    needWater: false,
    liftedOff: false,
    airTime: 0,
  };

  function windFor(planeState) {
    return windAt(def.wind, m.time, planeState.agl);
  }

  function pickObjective(s) {
    const alive = m.fires.filter((f) => !f.out);
    const lowFuel = s.fuel < 24 && !s.onGround;
    if (alive.length === 0) {
      return { type: 'land', x: AIRPORT.x, z: AIRPORT.z, y: AIRPORT.y + 40, label: 'ALL FIRES OUT: LAND AT THE AIRPORT' };
    }
    if (lowFuel) {
      return { type: 'land', x: AIRPORT.x, z: AIRPORT.z, y: AIRPORT.y + 40, label: 'LOW FUEL: RETURN TO RUNWAY' };
    }
    if (s.water < 18) m.needWater = true;
    else if (s.water >= 92 || s.onGround) m.needWater = false;
    if (m.needWater) {
      const lake = terrain.nearestLake(s.x, s.z);
      return { type: 'water', x: lake.x, z: lake.z, y: 16, label: 'TANK EMPTY: SKIM THE LAKE', lake };
    }
    let best = null;
    let bd = Infinity;
    for (const f of alive) {
      const d = Math.hypot(f.x - s.x, f.z - s.z);
      if (d < bd) { bd = d; best = f; }
    }
    return { type: 'fire', x: best.x, z: best.z, y: best.y + 75, label: 'FIRE: FLY OVER AND DROP WATER [SPACE]', fire: best };
  }

  function toast(text, kind = 'info') {
    m.toasts.push({ text, kind, t: 3.2 });
  }

  /** Per-step bookkeeping; `events` come from the plane and firefight steps this tick. */
  function update(dt, events) {
    const s = plane.state;
    if (m.phase === 'complete' || m.phase === 'failed') return [];
    m.time += dt;
    for (const t of m.toasts) t.t -= dt;
    m.toasts = m.toasts.filter((t) => t.t > 0);
    const out = [];

    for (const e of events) {
      if (e.type === 'fireOut') {
        m.score += SCORE.fire;
        m.stats.fires += 1;
        toast(`FIRE OUT  +${SCORE.fire}`, 'good');
        out.push({ type: 'fireOut' });
      } else if (e.type === 'crash') {
        m.phase = 'failed';
        out.push({ type: 'failed', reason: e.reason });
        return out;
      } else if (e.type === 'liftoff') {
        m.liftedOff = true;
      } else if (e.type === 'scooping') {
        m.scoopCredit += e.amount;
        m.stats.scooped += e.amount;
        m.score += e.amount * (SCORE.scoop / WATER.capacity);
      } else if (e.type === 'touchdown') {
        m.touched = true;
        if (e.soft) { toast('SMOOTH TOUCHDOWN', 'good'); }
        else if (e.hard) { toast('HARD LANDING', 'warn'); }
        m.softLanding = e.soft;
      }
    }
    if (!s.scooping && m.scoopCredit > 30) {
      toast(`TANK FILLED  +${Math.round(m.scoopCredit * SCORE.scoop / WATER.capacity)}`, 'good');
      m.scoopCredit = 0;
      m.waterVisit += 1;
    } else if (!s.scooping) {
      m.scoopCredit = 0;
    }
    if (!s.onGround) m.airTime += dt;

    m.objective = pickObjective(s);
    const o = m.objective;
    // flying through the guiding ring pays a small bonus (once per fire / lake visit)
    if (o && o.type !== 'land') {
      const key = o.fire ? `f${o.fire.id}` : `w${m.waterVisit}`;
      if (!m.ringDone.has(key) && Math.hypot(o.x - s.x, o.z - s.z, (o.y - s.y) * 0.6) < 70) {
        m.ringDone.add(key);
        m.stats.rings += 1;
        m.score += SCORE.ring;
        toast(`RING  +${SCORE.ring}`, 'good');
        out.push({ type: 'ring' });
      }
    }

    const remaining = m.fires.filter((f) => !f.out).length;
    if (remaining === 0 && m.phase === 'fight') {
      m.phase = 'land';
      toast('ALL FIRES OUT', 'good');
    }
    if (m.phase === 'land' && s.onGround && s.stopped && terrain.onAirport(s.x, s.z, 0)) {
      finish();
      out.push({ type: 'complete' });
    }
    return out;
  }

  function finish() {
    const s = plane.state;
    const time = Math.max(0, Math.round((m.def.par - m.time) * SCORE.timeRate));
    const fuel = Math.round(s.fuel * SCORE.fuelRate);
    const landing = SCORE.landing + (m.softLanding ? 60 : 0);
    m.bonus = { mission: SCORE.mission, time, fuel, landing };
    m.score += SCORE.mission + time + fuel + landing;
    m.score = Math.round(m.score);
    m.phase = 'complete';
  }

  m.update = update;
  m.windFor = windFor;
  m.pickObjective = pickObjective;
  m.objective = pickObjective(plane.state);
  return m;
}

export function remainingFires(m) {
  return m.fires.filter((f) => !f.out).length;
}

export { clamp };
