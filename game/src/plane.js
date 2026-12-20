// The Ember Wing air tanker's flight model: an arcade-leaning but honest little simulation.
// Throttle sets a target airspeed, climbing trades speed for height, banking turns the
// aircraft at a coordinated-turn rate, a stall drops the nose, wind carries the whole machine,
// and fuel and water have weight and limits. Pure maths, no DOM: also used by the headless
// simulator and the screenshot scenes.

import { AIRPORT, PLANE, WATER, WORLD } from './config.js';
import { clamp, wrapAngle } from './random.js';

const G = 9.81;

export function createPlane(terrain) {
  const state = {
    x: 0, y: 0, z: 0,
    heading: 0, pitch: 0, roll: 0, pitchRate: 0,
    speed: 0, throttle: 0,
    vx: 0, vy: 0, vz: 0,
    fuel: WATER.fuelCapacity, water: WATER.capacity,
    onGround: true, stopped: true, crashed: false, crashReason: '',
    stalled: false, flameout: false, scooping: false, dropping: false,
    warnTerrain: false, agl: 0, sink: 0, time: 0, warnTimer: 0,
    refueling: false, refilling: false,
  };

  function reset() {
    Object.assign(state, {
      x: AIRPORT.x, z: AIRPORT.startZ, heading: 0, pitch: 0, roll: 0, pitchRate: 0,
      speed: 0, throttle: 0, vx: 0, vy: 0, vz: 0,
      fuel: WATER.fuelCapacity, water: WATER.capacity,
      onGround: true, stopped: true, crashed: false, crashReason: '',
      stalled: false, flameout: false, scooping: false, dropping: false,
      warnTerrain: false, sink: 0, time: 0, warnTimer: 0,
      refueling: false, refilling: false,
    });
    state.y = terrain.heightAt(state.x, state.z) + PLANE.gearHeight;
    state.agl = PLANE.gearHeight;
  }

  function crash(reason, events) {
    if (state.crashed) return;
    state.crashed = true;
    state.crashReason = reason;
    state.speed = 0;
    state.onGround = false;
    state.dropping = false;
    state.scooping = false;
    events.push({ type: 'crash', reason });
  }

  function step(dt, ctl, wind) {
    const s = state;
    const events = [];
    if (s.crashed) return events;
    s.time += dt;

    // ---- throttle and fuel
    if (ctl.throttleSet !== undefined) {
      s.throttle += clamp(ctl.throttleSet - s.throttle, -0.7 * dt, 0.7 * dt);
    } else {
      s.throttle += (ctl.throttle || 0) * PLANE.throttleRate * dt;
    }
    s.throttle = clamp(s.throttle, 0, 1);
    const engineOn = s.fuel > 0;
    if (!engineOn && !s.flameout) {
      s.flameout = true;
      events.push({ type: 'flameout' });
    }
    if (engineOn) {
      s.fuel = Math.max(0, s.fuel - (PLANE.fuelIdle + PLANE.fuelThrottle * s.throttle) * dt);
    }
    const thr = engineOn ? s.throttle : 0;
    const waterFrac = s.water / WATER.capacity;
    const pitchIn = clamp(ctl.pitch || 0, -1, 1);
    const bankIn = clamp(ctl.bank || 0, -1, 1);

    if (s.onGround) {
      groundStep(dt, thr, pitchIn, bankIn, ctl, events);
    } else {
      airStep(dt, thr, waterFrac, engineOn, pitchIn, bankIn, wind, events);
    }
    if (s.crashed) return events;

    // ---- servicing on the airport grounds
    s.refueling = false;
    s.refilling = false;
    if (s.onGround && s.speed < 3 && terrain.onAirport(s.x, s.z, 0)) {
      if (s.fuel < WATER.fuelCapacity) {
        s.fuel = Math.min(WATER.fuelCapacity, s.fuel + WATER.refuelRate * dt);
        s.refueling = true;
      }
      if (s.water < WATER.capacity) {
        s.water = Math.min(WATER.capacity, s.water + WATER.refillRate * dt);
        s.refilling = true;
      }
    }
    return events;
  }

  function groundStep(dt, thr, pitchIn, bankIn, ctl, events) {
    const s = state;
    const braking = ctl.brake && thr < 0.05;
    let a = PLANE.groundThrust * thr - PLANE.groundDrag - (thr < 0.05 ? 1.5 : 0);
    if (braking) a -= PLANE.brake;
    s.speed = Math.max(0, s.speed + a * dt);
    s.stopped = s.speed < 0.4;
    // nose-wheel steering fades in with speed
    s.heading = wrapAngle(s.heading + bankIn * 0.55 * Math.min(1, s.speed / 18) * dt);
    s.roll += (0 - s.roll) * Math.min(1, 6 * dt);
    const rotate = pitchIn > 0.2 && s.speed > PLANE.liftoffSpeed - 12 ? pitchIn * 0.2 : 0;
    s.pitch += (rotate - s.pitch) * Math.min(1, 3 * dt);
    s.x += Math.sin(s.heading) * s.speed * dt;
    s.z -= Math.cos(s.heading) * s.speed * dt;
    s.vx = Math.sin(s.heading) * s.speed;
    s.vz = -Math.cos(s.heading) * s.speed;
    s.vy = 0;
    if (!terrain.onAirport(s.x, s.z, 14)) {
      crash('You left the airport grounds at speed', events);
      return;
    }
    const ground = terrain.heightAt(s.x, s.z);
    s.y = ground + PLANE.gearHeight;
    s.agl = PLANE.gearHeight;
    if ((pitchIn > 0.2 && s.speed >= PLANE.liftoffSpeed) || s.speed >= PLANE.liftoffSpeed + 22) {
      s.onGround = false;
      s.pitch = Math.max(s.pitch, 0.1);
      s.y += 0.4;
      events.push({ type: 'liftoff' });
    }
  }

  function airStep(dt, thr, waterFrac, engineOn, pitchIn, bankIn, wind, events) {
    const s = state;
    const vTarget = engineOn ? (PLANE.vIdle + PLANE.vSpan * thr) * (1 - 0.09 * waterFrac) : 20;
    s.speed += ((vTarget - s.speed) * PLANE.speedLag - PLANE.gravityPitch * Math.sin(s.pitch)) * dt;
    s.speed = clamp(s.speed, 5, 140);

    const stalled = s.speed < PLANE.stallSpeed;
    if (stalled && !s.stalled) events.push({ type: 'stall' });
    s.stalled = stalled;

    // pitch
    const level = clamp(-s.pitch * 0.8, -PLANE.autoLevel, PLANE.autoLevel) * Math.max(0, 1 - Math.abs(pitchIn) * 6);
    let rateCmd = pitchIn * PLANE.pitchRate + level;
    if (stalled) rateCmd = Math.min(rateCmd, 0) - 0.55 * (1 - s.speed / PLANE.stallSpeed) - 0.12;
    s.pitchRate += (rateCmd - s.pitchRate) * Math.min(1, 5 * dt);
    s.pitch = clamp(s.pitch + s.pitchRate * dt, -PLANE.pitchMax, PLANE.pitchMax);

    // roll and turbulence
    const turb = wind ? wind.turb || 0 : 0;
    const bump = turb * 0.3 * (0.45 * Math.sin(s.time * 1.9) + 0.35 * Math.sin(s.time * 3.7 + 1.3));
    const rollTarget = bankIn * PLANE.rollMax;
    s.roll += clamp((rollTarget - s.roll) * 3.2, -PLANE.rollRate, PLANE.rollRate) * dt + bump * dt;
    s.roll = clamp(s.roll, -1.35, 1.35);
    const hdot = clamp(PLANE.turnGain * G * Math.tan(s.roll) / Math.max(s.speed, 40), -0.6, 0.6);
    s.heading = wrapAngle(s.heading + hdot * dt);
    if (turb) s.pitch = clamp(s.pitch + turb * 0.05 * Math.sin(s.time * 2.6 + 0.4) * dt, -PLANE.pitchMax, PLANE.pitchMax);

    // motion: air-relative velocity plus the wind
    const wx = wind ? wind.x : 0;
    const wz = wind ? wind.z : 0;
    const vh = s.speed * Math.cos(s.pitch);
    s.vy = s.speed * Math.sin(s.pitch);
    s.vx = vh * Math.sin(s.heading) + wx;
    s.vz = -vh * Math.cos(s.heading) + wz;
    s.x += s.vx * dt;
    s.y += s.vy * dt;
    s.z += s.vz * dt;

    if (Math.abs(s.x) > WORLD.half - 60 || Math.abs(s.z) > WORLD.half - 60) {
      crash('You flew out of the map', events);
      return;
    }

    // ground contact
    const surface = terrain.surfaceAt(s.x, s.z, PLANE.canopy);
    const ground = terrain.heightAt(s.x, s.z);
    s.agl = s.y - Math.max(ground, 0);
    if (terrain.onAirport(s.x, s.z, 0) && s.y <= ground + PLANE.gearHeight) {
      touchdown(ground, events);
    } else if (s.y <= surface + 1.2) {
      crash(ground <= 0 ? 'You ditched in the lake' : 'You flew into the terrain', events);
    }

    // terrain warning: where will we be in ~3.5 seconds?
    s.warnTimer -= dt;
    if (s.warnTimer <= 0) {
      s.warnTimer = 0.2;
      const px = s.x + s.vx * 3.5;
      const pz = s.z + s.vz * 3.5;
      const py = s.y + s.vy * 3.5;
      const ahead = terrain.surfaceAt(px, pz, PLANE.canopy);
      const near = terrain.surfaceAt(s.x + s.vx * 1.5, s.z + s.vz * 1.5, PLANE.canopy);
      const onApproach = Math.abs(s.x - AIRPORT.x) < 140 && Math.abs(s.z - AIRPORT.z) < AIRPORT.length / 2 + 1200 && s.y > AIRPORT.y + 4;
      s.warnTerrain = !onApproach && ((ahead > 1 && py < ahead + 28) || (near > 1 && s.y < near + 22));
    }
  }

  function touchdown(ground, events) {
    const s = state;
    const sink = -s.vy;
    const bad = sink > 8 || s.pitch < -0.16 || s.pitch > 0.5 || Math.abs(s.roll) > 0.45 || s.speed > 90;
    if (bad) {
      crash(sink > 8 ? 'Hard impact on landing' : s.pitch < -0.16 ? 'Nose-first landing' : 'Unstable landing', events);
      return;
    }
    s.onGround = true;
    s.y = ground + PLANE.gearHeight;
    s.agl = PLANE.gearHeight;
    s.sink = sink;
    s.roll = 0;
    s.pitch = Math.max(0, s.pitch * 0.5);
    s.speed = Math.hypot(s.vx, s.vz);
    s.speed = Math.min(s.speed, 90);
    s.stopped = false;
    s.scooping = false;
    s.dropping = false;
    events.push({ type: 'touchdown', sink, speed: s.speed, soft: sink < 2.6, hard: sink > 5.2, runway: terrain.onRunway(s.x, s.z, 8) });
  }

  reset();
  return { state, step, reset };
}

/** Heading in whole degrees, 0..359. */
export function headingDegrees(heading) {
  return Math.round(((heading * 180) / Math.PI % 360 + 360) % 360) % 360;
}
