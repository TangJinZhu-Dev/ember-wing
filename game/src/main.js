// Entry point and fixed-timestep game loop for Ember Wing.
// Connects terrain, flight physics, firefighting, missions, keyboard/mouse input, WebAudio,
// Three.js 3D renderer, 2D aviation HUD, and deterministic ?shot=... screenshot staging.

import { BEST_KEY, DEFAULT_SEED, MISSIONS, STEP } from './config.js';
import { createTerrain } from './terrain.js';
import { createPlane } from './plane.js';
import { createFirefight } from './firefight.js';
import { createMission } from './missions.js';
import { ACTION_CONFIRM, ACTION_MUTE, ACTION_PAUSE, createInput } from './input.js';
import { createAudio } from './audio.js';
import { createRenderer } from './render.js';
import { createHud } from './hud.js';
import { stageShot } from './shots.js';

const MAX_FRAME = 0.25;

const params = new URLSearchParams(window.location.search);
const shot = params.get('shot');
const seedParam = Number.parseInt(params.get('seed') ?? '', 10);
const seed = Number.isInteger(seedParam) ? seedParam : DEFAULT_SEED;

const gameCanvas = document.getElementById('game');
const hudCanvas = document.getElementById('hud');
const statusEl = document.getElementById('status');

const terrain = createTerrain(seed);
const plane = createPlane(terrain);
const firefight = createFirefight(terrain, seed);
const input = createInput(window, gameCanvas);
const audio = createAudio();
const renderer = createRenderer(gameCanvas, terrain);
const hud = createHud(hudCanvas);

let screen = 'title';       // title | play | paused | complete | failed | victory
let missionIndex = 0;
let mission = null;
let campaignScore = 0;
let bestScore = readBest();
let wasScooping = false;

function readBest() {
  try {
    return Number.parseInt(window.localStorage.getItem(BEST_KEY) ?? '0', 10) || 0;
  } catch {
    return 0;
  }
}

function saveBest(val) {
  bestScore = Math.max(bestScore, Math.round(val));
  try {
    window.localStorage.setItem(BEST_KEY, String(bestScore));
  } catch {
    // ignore storage limits in restricted browsers
  }
}

function announce(text) {
  if (statusEl) statusEl.textContent = text;
}

function startMission(index) {
  missionIndex = Math.max(0, Math.min(MISSIONS.length - 1, index));
  plane.reset();
  mission = createMission(terrain, firefight, plane, missionIndex);
  renderer.setFires(mission.fires);
  renderer.setNight(mission.def.night);
  renderer.snapCamera();
  wasScooping = false;
  announce(`Mission ${missionIndex + 1}: ${mission.def.name}`);
  return mission;
}

function handleResize() {
  const w = window.innerWidth;
  const h = window.innerHeight;
  renderer.resize(w, h);
  hud.resize(w, h);
}
window.addEventListener('resize', handleResize);
handleResize();

// Mission selector keys (1/2/3) on the title screen
window.addEventListener('keydown', (e) => {
  audio.unlock();
  if (screen !== 'title') return;
  if (e.code === 'Digit1') startMission(0);
  else if (e.code === 'Digit2') startMission(1);
  else if (e.code === 'Digit3') startMission(2);
});
gameCanvas.addEventListener('mousedown', () => audio.unlock());

function stepGame(dt) {
  const ctl = input.read();
  const wind = mission.windFor(plane.state);
  const events = plane.step(dt, ctl, wind);
  events.push(...firefight.update(dt, plane, ctl.drop, wind));

  // Trigger audio cues and splash puffs
  for (const e of events) {
    if (e.type === 'liftoff') audio.play('liftoff');
    else if (e.type === 'touchdown') audio.play('touchdown');
    else if (e.type === 'tankEmpty') audio.play('empty');
    else if (e.type === 'flameout') audio.play('flameout');
    else if (e.type === 'crash') audio.play('crash');
    else if (e.type === 'splash') {
      renderer.spawnPuff(e.x, e.y + 1, e.z, 0, 5, 0, 5, 16, 0.7);
    }
  }
  if (plane.state.scooping && !wasScooping) audio.play('scoopStart');
  wasScooping = plane.state.scooping;

  const out = mission.update(dt, events);
  for (const o of out) {
    if (o.type === 'fireOut') audio.play('fireOut');
    else if (o.type === 'ring') audio.play('ring');
    else if (o.type === 'failed') {
      mission.failReason = o.reason;
      screen = 'failed';
      announce(`Aircraft lost: ${o.reason}`);
    } else if (o.type === 'complete') {
      campaignScore += mission.score;
      saveBest(campaignScore);
      audio.play('complete');
      screen = missionIndex + 1 >= MISSIONS.length ? 'victory' : 'complete';
      announce(`Mission ${missionIndex + 1} complete. Score ${Math.round(campaignScore)}.`);
    }
  }
}

function processActions() {
  for (const act of input.actions()) {
    if (act === ACTION_MUTE) {
      audio.toggleMute();
      continue;
    }
    if (act === ACTION_PAUSE) {
      if (screen === 'play') { screen = 'paused'; audio.play('click'); }
      else if (screen === 'paused') { screen = 'play'; audio.play('click'); }
      continue;
    }
    if (act === ACTION_CONFIRM || (act === 'click' && screen === 'title')) {
      audio.unlock();
      audio.play('click');
      if (screen === 'title') {
        campaignScore = 0;
        plane.state.throttle = 0.75;
        screen = 'play';
        announce('Takeoff cleared');
      } else if (screen === 'paused' || screen === 'failed') {
        startMission(missionIndex);
        plane.state.throttle = 0.75;
        screen = 'play';
      } else if (screen === 'complete') {
        startMission(missionIndex + 1);
        plane.state.throttle = 0.75;
        screen = 'play';
      } else if (screen === 'victory') {
        campaignScore = 0;
        startMission(0);
        plane.state.throttle = 0.75;
        screen = 'play';
      }
    }
  }
}

function updateAudio() {
  const s = plane.state;
  let nearFire = 0;
  for (const f of mission.fires) {
    if (f.out) continue;
    const d = Math.hypot(f.x - s.x, f.z - s.z);
    if (d < 350) nearFire = Math.max(nearFire, 1 - d / 350);
  }
  audio.update({
    playing: screen === 'play',
    silent: screen === 'paused' || screen === 'failed' || screen === 'complete' || screen === 'victory',
    throttle: s.throttle,
    speed: s.speed,
    scooping: s.scooping,
    dropping: s.dropping,
    fuelOut: s.flameout,
    nearFire,
    warn: screen === 'play' ? (s.stalled || s.warnTerrain ? 2 : s.fuel < 22 ? 1 : 0) : 0,
  });
}

function drawFrame(dt, titleMode) {
  const wind = mission.windFor(plane.state);
  renderer.render(dt, plane, mission, firefight, wind, { titleMode });
  hud.draw({
    screen,
    plane,
    terrain,
    mission,
    totalScore: campaignScore + (screen === 'play' || screen === 'paused' ? mission.score : 0),
    bestScore,
    missionIndex,
    muted: audio.isMuted(),
  });
}

// ---- Boot: either stage a deterministic screenshot scene or run the live game loop
if (shot) {
  const staged = stageShot(shot, { terrain, plane, firefight, startMission });
  screen = staged.screen;
  mission = staged.mission;
  renderer.snapCamera();
  // Paint twice so WebGL matrices, fog, and instanced buffers settle cleanly
  drawFrame(STEP, staged.titleMode);
  drawFrame(STEP, staged.titleMode);
  window.__shotReady = true;
} else {
  startMission(0);
  plane.state.throttle = 0.2;
  let acc = 0;
  let last = performance.now();
  const loop = (now) => {
    const dt = Math.min(MAX_FRAME, Math.max(0, (now - last) / 1000));
    last = now;
    processActions();
    if (screen === 'play') {
      acc += dt;
      while (acc >= STEP) {
        stepGame(STEP);
        acc -= STEP;
        if (screen !== 'play') { acc = 0; break; }
      }
    }
    updateAudio();
    drawFrame(dt, screen === 'title');
    requestAnimationFrame(loop);
  };
  requestAnimationFrame(loop);
}
