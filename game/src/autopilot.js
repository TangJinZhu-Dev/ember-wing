// A pilot written as code: it takes off, flies to the guiding ring, skims lakes, leads its drops
// into the wind, lands and refuels. The headless simulator uses it to prove each mission can be
// finished, and the screenshot scenes use it to stage honest gameplay frames. It only sees what
// the player sees (plane state, mission objective, wind) and only answers with the controls
// the player has (throttle, pitch, bank, brake, drop).

import { AIRPORT, PLANE, WATER } from './config.js';
import { clamp, wrapAngle } from './random.js';
import { maxHeightAhead } from './terrain.js';

const RWY_TOP = AIRPORT.y;
const NORTH_TD = AIRPORT.z + 360;     // aim point for a northbound landing
const SOUTH_TD = AIRPORT.z - 360;

export function createAutopilot(terrain, plane, firefight) {
  const s = plane.state;
  const ap = { stage: 'takeoff', landDir: 0, finalFix: null, note: '', holdOff: 0 };

  const bearingTo = (x, z) => Math.atan2(x - s.x, -(z - s.z));
  const track = () => Math.atan2(s.vx, -s.vz);

  /** Pitch stick to hold a target altitude with a bounded climb/descent rate. */
  function altitudeStick(targetAlt, maxClimb = 24, maxDescent = 9, gain = 0.22, feedForward = 0) {
    const err = targetAlt - s.y;
    const desVy = clamp(err * gain + feedForward, -maxDescent, maxClimb);
    const sp = Math.max(s.speed, 30);
    const desPitch = Math.asin(clamp(desVy / sp, -0.5, 0.5));
    return clamp((desPitch - s.pitch) * 3.2, -1, 1);
  }

  /** Throttle setting that holds a wanted airspeed, compensating for climb. */
  function speedThrottle(want) {
    const wf = s.water / WATER.capacity;
    const base = (want + 21 * Math.sin(s.pitch)) / (1 - 0.09 * wf);
    return clamp((base - PLANE.vIdle) / PLANE.vSpan + (want - s.speed) * 0.02, 0, 1);
  }

  /** Bank stick that turns the ground track toward a desired track. */
  function bankToTrack(desired, gain = 2.2) {
    const err = wrapAngle(desired - track());
    return clamp(err * gain, -1, 1);
  }

  /** A safe cruising height over the ground along the way to (tx, tz). */
  function safeAlt(tx, tz, clearance = 85) {
    const b = bearingTo(tx, tz);
    const dist = Math.min(1300, Math.hypot(tx - s.x, tz - s.z));
    const ahead = maxHeightAhead(terrain, s.x, s.z, b, dist, 100, 90);
    const here = terrain.surfaceAt(s.x, s.z, 10);
    return Math.max(ahead, here) + clearance;
  }

  /** Highest ground (treetops included) along the current track over `dist` metres. */
  function trackFloor(clearance = 45, maxDist = Math.max(700, s.speed * 10)) {
    const tr = track();
    return maxHeightAhead(terrain, s.x, s.z, tr, maxDist, 60, 60) + clearance;
  }

  function chooseLanding(wind) {
    // into the wind when there is one, otherwise the nearer end
    let dir = s.z > AIRPORT.z ? 0 : Math.PI;
    if (wind && Math.abs(wind.z) > 1.5) dir = wind.z > 0 ? 0 : Math.PI;
    ap.landDir = dir;
    const sign = dir === 0 ? 1 : -1;
    ap.finalFix = { x: 0, z: AIRPORT.z + sign * (AIRPORT.length / 2 + 1040) };
    ap.stage = 'approach';
  }

  function control(mission, wind, dt) {
    const ctl = { throttleSet: 0.5, pitch: 0, bank: 0, brake: false, drop: false };
    const o = mission.objective;
    const w = wind || { x: 0, z: 0 };

    // ---------- on the ground
    if (s.onGround) {
      const rwyHeading = ap.landDir;
      if (ap.stage === 'rollout') {
        ctl.throttleSet = 0;
        ctl.brake = true;
        const lateral = s.x - AIRPORT.x;
        const sign = Math.cos(s.heading) > 0 ? -1 : 1;     // facing north => +x is to the right
        const hErr = wrapAngle(s.heading - rwyHeading);
        ctl.bank = clamp(-hErr * 2 - lateral * 0.02 * (-sign), -1, 1);
        if (s.stopped) {
          // wait for fuel and water if either is needed, then take off again
          const needGas = s.fuel < 96 || s.water < 96;
          if (!needGas && mission.phase === 'fight') ap.stage = 'takeoff';
        }
        return ctl;
      }
      // takeoff roll along the runway
      ap.stage = 'takeoff';
      const dir = Math.cos(s.heading) >= 0 ? 0 : Math.PI;
      const lateral = s.x - AIRPORT.x;
      const hErr = wrapAngle(s.heading - dir);
      ctl.throttleSet = 1;
      ctl.bank = clamp(-hErr * 2.5 + (dir === 0 ? lateral : -lateral) * 0.03, -1, 1);
      ctl.pitch = s.speed > 52 ? 0.7 : 0;
      return ctl;
    }
    if (ap.stage === 'takeoff') {
      // climb straight ahead until clear of the airport
      ctl.throttleSet = 1;
      ctl.pitch = altitudeStick(AIRPORT.y + 95, 9);
      ctl.bank = clamp(-wrapAngle(s.heading - (Math.cos(s.heading) >= 0 ? 0 : Math.PI)) * 1.5, -0.4, 0.4);
      if (s.y > AIRPORT.y + 70) ap.stage = 'cruise';
      return ctl;
    }
    if (ap.stage === 'rollout') ap.stage = 'cruise';

    // ---------- landing
    if (o.type === 'land' && (ap.stage === 'cruise' || ap.stage === 'approach' || ap.stage === 'final')) {
      if (ap.stage === 'cruise') chooseLanding(w);
      return landing(ctl, w);
    }
    if (ap.stage === 'approach' || ap.stage === 'final') ap.stage = 'cruise';

    // ---------- scooping
    if (o.type === 'water') {
      const lake = o.lake;
      const dCenter = Math.hypot(lake.x - s.x, lake.z - s.z);
      const toShore = dCenter - lake.r * 0.95;
      const overWater = terrain.heightAt(s.x, s.z) < -0.5;
      // aim along the lake's long way across: toward the centre
      const desired = bearingTo(lake.x, lake.z);
      ctl.bank = bankToTrack(desired);
      let alt;
      if (overWater) alt = 9;
      else if (toShore < 320) alt = Math.max(18, terrain.surfaceAt(s.x, s.z, 10) + 16);
      else alt = Math.max(safeAlt(lake.x, lake.z, 60), 18 + toShore * 0.12);
      if (toShore > 320) alt = Math.max(alt, safeAlt(lake.x, lake.z, 55), trackFloor(40));
      ctl.pitch = altitudeStick(alt);
      if (s.warnTerrain && !overWater && toShore > 200) ctl.pitch = Math.max(ctl.pitch, 0.8);
      ctl.throttleSet = speedThrottle(overWater ? 56 : 66);
      return ctl;
    }

    // ---------- fighting a fire
    if (o.type === 'fire') {
      const f = o.fire;
      const dist = Math.hypot(f.x - s.x, f.z - s.z);
      const tr = track();
      const brg = bearingTo(f.x, f.z);
      const err = wrapAngle(brg - tr);
      const imp = firefight.predictImpact(plane, w);
      // lead the drop: shift the aim point upwind/sideways by the impact's lateral drift
      const offX = imp.x - s.x;
      const offZ = imp.z - s.z;
      const perp = clamp(offX * Math.cos(tr) + offZ * Math.sin(tr), -120, 120);
      const aimX = f.x - Math.cos(tr) * perp;
      const aimZ = f.z - Math.sin(tr) * perp;
      let aimTrack = bearingTo(aimX, aimZ);
      let passing = false;
      if (dist < 620 && Math.abs(err) > 1.1) {
        // overshot: pull away on a slight offset so the next pass comes from a fresh angle
        aimTrack = wrapAngle(tr + 0.35);
        passing = true;
      }
      ctl.bank = bankToTrack(aimTrack, 2.5);
      const dropAlt = f.y + (dist < 900 ? 64 : 90);
      const lookFloor = passing ? trackFloor(45) : trackFloor(32, Math.min(dist + 220, 460));
      const alt = Math.max(dropAlt, lookFloor, dist < 900 ? safeAlt(f.x, f.z, 34) : safeAlt(f.x, f.z, 75));
      ctl.pitch = altitudeStick(alt, 24, s.y > alt + 35 ? 16 : 11);
      ctl.throttleSet = speedThrottle(dist < 900 ? 58 : 82);
      if (s.warnTerrain) { ctl.pitch = Math.max(ctl.pitch, 0.85); ctl.throttleSet = 1; }
      // open the doors when the impact point is over the fire and we are lined up
      const impDist = Math.hypot(imp.x - f.x, imp.z - f.z);
      const ahead = (f.x - s.x) * Math.sin(tr) - (f.z - s.z) * Math.cos(tr);
      const lined = Math.abs(wrapAngle(aimTrack - tr)) < 0.28;
      if (!passing && lined && s.water > 0.5 && s.agl < 185) {
        if (impDist < WATER.fireRadius * 1.05) ap.dropping = true;
        else if (ap.dropping && impDist < WATER.fireRadius * 1.6 && ahead > -40) ap.dropping = true;
        else ap.dropping = false;
      } else ap.dropping = false;
      if (f.out) ap.dropping = false;
      ctl.drop = !!ap.dropping;
      return ctl;
    }

    // default cruise
    ctl.pitch = altitudeStick(Math.max(safeAlt(o.x, o.z), trackFloor(50)));
    if (s.warnTerrain) { ctl.pitch = Math.max(ctl.pitch, 0.8); ctl.throttleSet = 1; }
    ctl.bank = bankToTrack(bearingTo(o.x, o.z));
    ctl.throttleSet = speedThrottle(80);
    return ctl;
  }

  function landing(ctl, w) {
    const sign = ap.landDir === 0 ? 1 : -1;            // +1 northbound (coming from the south)
    const tdZ = ap.landDir === 0 ? NORTH_TD : SOUTH_TD;
    // distance back along the approach course, positive before the touchdown point
    const back = (s.z - tdZ) * sign;
    const lateral = (s.x - AIRPORT.x);
    const slope = Math.tan(0.066);
    if (ap.stage === 'approach') {
      const fix = ap.finalFix;
      const d = Math.hypot(fix.x - s.x, fix.z - s.z);
      const fixBack = (fix.z - tdZ) * sign;
      const fixAlt = RWY_TOP + PLANE.gearHeight + 5 + fixBack * slope + 4;
      ctl.bank = bankToTrack(bearingTo(fix.x, fix.z));
      ctl.pitch = altitudeStick(Math.max(fixAlt, trackFloor(45)), 24, 16);
      if (s.warnTerrain) { ctl.pitch = Math.max(ctl.pitch, 0.8); ctl.throttleSet = 1; }
      ctl.throttleSet = speedThrottle(d > 900 ? 78 : 62);
      const pathNow = RWY_TOP + PLANE.gearHeight + 5 + Math.max(0, back) * slope;
      const lined = Math.abs(lateral) < 260 && back > 500 && back < fixBack + 200 && s.y - pathNow < 24;
      if (d < 300 || lined) ap.stage = 'final';
      return ctl;
    }
    // final approach: follow the centreline to the aim point on a 3.8 degree path
    const pathAlt = RWY_TOP + PLANE.gearHeight + 5 + Math.max(0, back) * slope;
    const look = Math.max(back * 0.35, 220);
    const aimX = AIRPORT.x;
    const aimZ = s.z - sign * look;
    const crossCorrection = clamp(-lateral * 0.0011, -0.2, 0.2) * sign;
    const desired = Math.atan2(aimX - s.x, -(aimZ - s.z)) + 0 * crossCorrection;
    ctl.bank = bankToTrack(desired, 2.6);
    const agl = s.y - RWY_TOP;
    if (agl > 9.5) {
      const maxSink = s.y > pathAlt + 18 ? 14 : 8;
      ctl.pitch = altitudeStick(pathAlt, 8, maxSink, 0.32, -s.speed * slope);
      ctl.throttleSet = speedThrottle(s.y > pathAlt + 18 ? 44 : 51);
    } else {
      // flare: bleed the sink rate and the speed
      const desVy = -clamp((agl - PLANE.gearHeight) * 0.5, 1.3, 3.2);
      const desPitch = Math.asin(clamp(desVy / Math.max(s.speed, 30), -0.3, 0.3));
      ctl.pitch = clamp((desPitch - s.pitch) * 3.5, -1, 1);
      ctl.throttleSet = 0;
    }
    if (back < -420 && !s.onGround) {
      // we are long: go around and line up again
      ap.stage = 'approach';
      ap.landDir = s.z > AIRPORT.z ? 0 : Math.PI;
      ap.finalFix = { x: 0, z: AIRPORT.z + (ap.landDir === 0 ? 1 : -1) * (AIRPORT.length / 2 + 1000) };
      ctl.throttleSet = 1;
      ctl.pitch = 0.5;
    }
    return ctl;
  }

  /** Mark that we touched down, so the controller switches to the roll-out. */
  ap.onTouchdown = () => { ap.stage = 'rollout'; };
  ap.control = control;
  return ap;
}
