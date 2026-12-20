// Water and flames as game rules: skimming a lake to fill the tank, releasing droplet packets
// that fall with drag and wind, and fire sites whose hit points drop when packets land on them.
// Pure maths (the renderer reads `drops` and `fires` and draws them).

import { WATER, PLANE } from './config.js';
import { createRandom } from './random.js';
import { smooth } from './random.js';

const GRAVITY = 9.81;

export function createFirefight(terrain, seed = 1) {
  const rand = createRandom(seed + 991);
  const ff = {
    drops: [],        // falling water packets {x,y,z,vx,vy,vz,h0}
    fires: [],        // {id,x,y,z,hp,maxHp,out,wet,order}
    dropAcc: 0,
    scoopedTotal: 0,
    usedWater: 0,
  };

  function setFires(sites, hp) {
    ff.fires = sites.map((p, i) => ({
      id: i, x: p.x, z: p.z, y: terrain.heightAt(p.x, p.z), hp, maxHp: hp, out: false, wet: 0, burnT: 0, seed: i * 1.7 + 0.3,
    }));
    ff.drops.length = 0;
    ff.dropAcc = 0;
    ff.scoopedTotal = 0;
    ff.usedWater = 0;
  }

  /** Advance one step; returns events (fireOut, splash, scoop). */
  function update(dt, plane, wantDrop, wind) {
    const s = plane.state;
    const events = [];
    const wx = wind ? wind.x : 0;
    const wz = wind ? wind.z : 0;

    // ---- scooping from a lake
    s.scooping = false;
    if (!s.onGround && !s.crashed && s.water < WATER.capacity && s.speed >= WATER.scoopMinSpeed
      && s.agl >= WATER.scoopMinAgl && s.agl <= WATER.scoopMaxAgl && terrain.heightAt(s.x, s.z) < -0.5) {
      const add = Math.min(WATER.capacity - s.water, WATER.scoopRate * dt);
      s.water += add;
      ff.scoopedTotal += add;
      s.scooping = true;
      events.push({ type: 'scooping', amount: add });
    }

    // ---- opening the doors
    s.dropping = false;
    if (wantDrop && !s.onGround && !s.crashed && s.water > 0.01) {
      s.dropping = true;
      ff.dropAcc += WATER.dropRate * dt;
      while (ff.dropAcc >= WATER.packet && s.water > 0.01) {
        ff.dropAcc -= WATER.packet;
        s.water = Math.max(0, s.water - WATER.packet);
        ff.usedWater += WATER.packet;
        const spread = 1.0 + 0.025 * Math.max(0, s.agl);
        const jitter = () => (rand() + rand() + rand() - 1.5) * spread;
        ff.drops.push({
          x: s.x - Math.sin(s.heading) * 3 + jitter(),
          y: s.y - 1.6,
          z: s.z + Math.cos(s.heading) * 3 + jitter(),
          vx: s.vx * 0.94 + jitter() * 0.6,
          vy: Math.min(s.vy, 0) * 0.5 - 1 + jitter() * 0.3,
          vz: s.vz * 0.94 + jitter() * 0.6,
          h0: s.agl,
        });
      }
      if (s.water <= 0.01) events.push({ type: 'tankEmpty' });
    } else if (!wantDrop) {
      ff.dropAcc = 0;
    }

    // ---- falling packets
    const k = 1 - Math.exp(-WATER.drag * dt);
    for (let i = ff.drops.length - 1; i >= 0; i -= 1) {
      const d = ff.drops[i];
      d.vx += (wx - d.vx) * k;
      d.vz += (wz - d.vz) * k;
      d.vy -= GRAVITY * dt;
      d.vy *= Math.exp(-0.1 * dt);
      d.x += d.vx * dt;
      d.y += d.vy * dt;
      d.z += d.vz * dt;
      const ground = terrain.heightAt(d.x, d.z);
      const top = Math.max(ground, 0) + (ground > 0 && terrain.forestAt(d.x, d.z) > 0.4 ? 5 : 0);
      if (d.y <= top) {
        ff.drops.splice(i, 1);
        events.push({ type: 'splash', x: d.x, y: top, z: d.z, water: ground <= 0 });
        hitFires(d, events);
      } else if (d.y < -50) {
        ff.drops.splice(i, 1);
      }
    }

    // ---- the fires themselves
    for (const f of ff.fires) {
      f.burnT += dt;
      if (f.out) continue;
      if (f.wet > 0) f.wet -= dt;
      else f.hp = Math.min(f.maxHp, f.hp + WATER.regen * dt);
    }
    return events;
  }

  function hitFires(d, events) {
    const spreadLoss = 1 - 0.65 * smooth(110, 320, d.h0);   // from very high up the water just mists away
    for (const f of ff.fires) {
      if (f.out) continue;
      const dist = Math.hypot(d.x - f.x, d.z - f.z);
      if (dist >= WATER.fireRadius) continue;
      const q = 1 - (dist / WATER.fireRadius) ** 2;
      f.hp -= WATER.damage * q * spreadLoss;
      f.wet = 1.6;
      if (f.hp <= 0) {
        f.hp = 0;
        f.out = true;
        events.push({ type: 'fireOut', fire: f });
      }
    }
  }

  /** Where would a packet released right now come down? */
  function predictImpact(plane, wind) {
    const s = plane.state;
    const wx = wind ? wind.x : 0;
    const wz = wind ? wind.z : 0;
    let x = s.x;
    let y = s.y - 1.6;
    let z = s.z;
    let vx = s.vx * 0.94;
    let vz = s.vz * 0.94;
    let vy = Math.min(s.vy, 0) * 0.5 - 1;
    const dt = 0.08;
    const k = 1 - Math.exp(-WATER.drag * dt);
    let t = 0;
    for (let i = 0; i < 160; i += 1) {
      vx += (wx - vx) * k;
      vz += (wz - vz) * k;
      vy -= GRAVITY * dt;
      vy *= Math.exp(-0.1 * dt);
      x += vx * dt;
      y += vy * dt;
      z += vz * dt;
      t += dt;
      const g = Math.max(terrain.heightAt(x, z), 0);
      if (y <= g) return { x, z, y: g, t, hit: true };
    }
    return { x, z, y, t, hit: false };
  }

  ff.setFires = setFires;
  ff.update = update;
  ff.predictImpact = predictImpact;
  return ff;
}

export { PLANE };
