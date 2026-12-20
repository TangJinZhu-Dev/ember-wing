// Deterministic screenshot scenes behind ?shot=start|play|land|hud (with &seed=N).
// Each scene runs the real physics and autopilot forward from a clean start so every screenshot
// is an authentic frame of the live game, and the same seed always yields the same image.

import { AIRPORT, STEP } from './config.js';
import { createAutopilot } from './autopilot.js';

/** Step the real simulation forward for `seconds` under autopilot. */
function runAutopilot(terrain, plane, firefight, mission, ap, seconds, stopWhen) {
  const steps = Math.floor(seconds / STEP);
  for (let i = 0; i < steps; i += 1) {
    const wind = mission.windFor(plane.state);
    const ctl = ap.control(mission, wind, STEP);
    const ev = plane.step(STEP, ctl, wind);
    ev.push(...firefight.update(STEP, plane, ctl.drop, wind));
    for (const e of ev) {
      if (e.type === 'touchdown') ap.onTouchdown();
    }
    mission.update(STEP, ev);
    if (plane.state.crashed || mission.phase === 'complete') break;
    if (stopWhen && stopWhen(i * STEP)) break;
  }
}

/**
 * Stage one of the four named showcase scenes (start, play, land, hud).
 * Returns `{ screen, missionIndex, titleMode }` for the main renderer.
 */
export function stageShot(name, { terrain, plane, firefight, startMission }) {
  if (name === 'play') {
    // Mid-sortie firefighting: run Mission 1 until the tanker is lined up ~250 m ahead of a
    // roaring wildfire with orange flames, rising smoke, golden target ring & water reticle in view!
    const mission = startMission(0);
    const ap = createAutopilot(terrain, plane, firefight);
    runAutopilot(terrain, plane, firefight, mission, ap, 48, (t) => {
      const s = plane.state;
      const o = mission.objective;
      if (t < 20 || !o || o.type !== 'fire') return false;
      const d = Math.hypot(o.x - s.x, o.z - s.z);
      const brg = Math.atan2(o.x - s.x, -(o.z - s.z));
      let err = brg - s.heading;
      while (err > Math.PI) err -= Math.PI * 2;
      while (err < -Math.PI) err += Math.PI * 2;
      return d > 210 && d < 320 && Math.abs(err) < 0.16 && Math.abs(s.roll) < 0.35;
    });
    return { screen: 'play', mission, titleMode: false };
  }

  if (name === 'land') {
    // Final approach into Runway 36 after putting out all fires in Mission 1!
    const mission = startMission(0);
    const ap = createAutopilot(terrain, plane, firefight);
    // Run Mission 1 forward until all fires are extinguished and the plane is on final approach!
    runAutopilot(terrain, plane, firefight, mission, ap, 185, () => {
      const s = plane.state;
      return mission.phase === 'land'
        && ap.stage === 'final'
        && !s.onGround
        && Math.abs(s.x - AIRPORT.x) < 30
        && s.agl > 18 && s.agl < 42
        && Math.abs(s.z - AIRPORT.z) > AIRPORT.length / 2 + 120
        && Math.abs(s.z - AIRPORT.z) < AIRPORT.length / 2 + 420;
    });
    return { screen: 'play', mission, titleMode: false };
  }

  if (name === 'hud') {
    // Low-altitude lake approach & scooping in Mission 2 (Gale Canyon) with mountains,
    // pine forest, sparkling blue lake, golden target ring ahead, crosswind & full lit HUD.
    const mission = startMission(1);
    const ap = createAutopilot(terrain, plane, firefight);
    runAutopilot(terrain, plane, firefight, mission, ap, 140, () => {
      const s = plane.state;
      const o = mission.objective;
      if (!o || o.type !== 'water') return false;
      const d = Math.hypot(o.x - s.x, o.z - s.z);
      return s.scooping && d > 110 && d < 260 && Math.abs(s.roll) < 0.32;
    });
    return { screen: 'play', mission, titleMode: false };
  }

  // Default: 'start' — title screen with the yellow air tanker parked on runway 36
  const mission = startMission(0);
  plane.state.throttle = 0.22;
  return { screen: 'title', mission, titleMode: true };
}
