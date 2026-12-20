// 2D aviation HUD & overlay screens drawn on a crisp transparent canvas over the 3D scene.
// Displays heading tape, airspeed, altitude/AGL, lit artificial horizon, water & fuel gauges,
// throttle, tactical mini-radar, mission score/fires, warnings, toasts, and title/pause/end cards.

import { AIRPORT, MISSIONS, WATER } from './config.js';
import { headingDegrees } from './plane.js';
import { remainingFires } from './missions.js';
import { clamp, wrapAngle } from './random.js';

const CARDINALS = { 0: 'N', 45: 'NE', 90: 'E', 135: 'SE', 180: 'S', 225: 'SW', 270: 'W', 315: 'NW' };

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

export function createHud(canvas) {
  const ctx = canvas.getContext('2d');
  let width = 1280;
  let height = 720;

  function resize(w, h) {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    width = Math.max(1, w);
    height = Math.max(1, h);
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  function drawPanel(x, y, w, h, alpha = 0.58, border = 'rgba(130, 215, 255, 0.35)') {
    ctx.save();
    roundRect(ctx, x, y, w, h, 8);
    ctx.fillStyle = `rgba(10, 18, 28, ${alpha})`;
    ctx.fill();
    ctx.strokeStyle = border;
    ctx.lineWidth = 1.2;
    ctx.stroke();
    ctx.restore();
  }

  /** Top-center compass heading tape with golden bearing bug toward the objective. */
  function drawHeadingTape(s, obj) {
    const w = 360;
    const h = 42;
    const x0 = (width - w) / 2;
    const y0 = 14;
    drawPanel(x0, y0, w, h, 0.62);

    const hdgDeg = ((s.heading * 180) / Math.PI % 360 + 360) % 360;
    const pxPerDeg = 3.2;

    ctx.save();
    ctx.beginPath();
    ctx.rect(x0 + 8, y0, w - 16, h);
    ctx.clip();

    const startDeg = Math.floor((hdgDeg - 60) / 5) * 5;
    ctx.font = 'bold 11px monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    for (let d = startDeg; d <= hdgDeg + 60; d += 5) {
      const dx = (d - hdgDeg) * pxPerDeg;
      const sx = width / 2 + dx;
      const norm = ((d % 360) + 360) % 360;
      const major = norm % 15 === 0;
      ctx.strokeStyle = major ? 'rgba(220, 245, 255, 0.85)' : 'rgba(160, 210, 235, 0.4)';
      ctx.lineWidth = major ? 1.5 : 1;
      ctx.beginPath();
      ctx.moveTo(sx, y0 + h - (major ? 12 : 7));
      ctx.lineTo(sx, y0 + h - 2);
      ctx.stroke();
      if (norm % 45 === 0) {
        ctx.fillStyle = '#ffd24c';
        ctx.fillText(CARDINALS[norm], sx, y0 + 6);
      } else if (norm % 30 === 0) {
        ctx.fillStyle = '#cbe7f8';
        ctx.fillText(String(norm).padStart(3, '0'), sx, y0 + 6);
      }
    }

    // Golden objective bearing bug on tape
    if (obj) {
      const brg = Math.atan2(obj.x - s.x, -(obj.z - s.z));
      const diffDeg = (wrapAngle(brg - s.heading) * 180) / Math.PI;
      const bx = clamp(width / 2 + diffDeg * pxPerDeg, x0 + 16, x0 + w - 16);
      ctx.fillStyle = '#ffd23f';
      ctx.beginPath();
      ctx.moveTo(bx, y0 + h - 2);
      ctx.lineTo(bx - 6, y0 + h - 12);
      ctx.lineTo(bx + 6, y0 + h - 12);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();

    // Digital heading box at center
    const boxW = 68;
    drawPanel(width / 2 - boxW / 2, y0 + h - 4, boxW, 22, 0.85, '#59e1ff');
    ctx.fillStyle = '#8ef5ff';
    ctx.font = 'bold 13px monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(`${String(headingDegrees(s.heading)).padStart(3, '0')}°`, width / 2, y0 + h + 7);
  }

  /** Left airspeed tape & right altitude tape. */
  function drawTapes(s) {
    const cy = height * 0.5;
    const h = 190;
    const w = 78;
    const lx = 26;
    const rx = width - w - 26;

    // ---- Airspeed tape (knots & m/s)
    drawPanel(lx, cy - h / 2, w, h, 0.56);
    const knots = s.speed * 1.94384;
    ctx.save();
    ctx.beginPath();
    ctx.rect(lx + 2, cy - h / 2 + 20, w - 4, h - 40);
    ctx.clip();
    const minK = Math.floor((knots - 50) / 10) * 10;
    ctx.font = '11px monospace';
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    for (let k = Math.max(0, minK); k <= knots + 50; k += 10) {
      const y = cy - (k - knots) * 1.8;
      ctx.strokeStyle = k < 62 ? '#ff595e' : 'rgba(180,230,255,0.55)';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(lx + w - 14, y);
      ctx.lineTo(lx + w - 4, y);
      ctx.stroke();
      if (k % 20 === 0) {
        ctx.fillStyle = k < 62 ? '#ff8b8e' : '#cdeaff';
        ctx.fillText(String(k), lx + w - 18, y);
      }
    }
    ctx.restore();
    // Speed readout header & center box
    ctx.fillStyle = '#88c5e8';
    ctx.font = 'bold 10px monospace';
    ctx.textAlign = 'center';
    ctx.fillText('SPD KT', lx + w / 2, cy - h / 2 + 12);
    drawPanel(lx - 4, cy - 13, w + 8, 26, 0.88, s.stalled ? '#ff4d4f' : '#58e2ff');
    ctx.fillStyle = s.stalled ? '#ff6b6b' : '#ffffff';
    ctx.font = 'bold 15px monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(Math.round(knots)).padStart(3, '0'), lx + w / 2, cy);
    ctx.fillStyle = '#9fd3f0';
    ctx.font = '10px monospace';
    ctx.fillText(`${Math.round(s.speed)} m/s`, lx + w / 2, cy + h / 2 - 11);

    // ---- Altitude tape (metres MSL + AGL)
    drawPanel(rx, cy - h / 2, w, h, 0.56);
    const alt = Math.max(0, s.y);
    ctx.save();
    ctx.beginPath();
    ctx.rect(rx + 2, cy - h / 2 + 20, w - 4, h - 40);
    ctx.clip();
    const minA = Math.floor((alt - 120) / 20) * 20;
    ctx.font = '11px monospace';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    for (let a = Math.max(0, minA); a <= alt + 120; a += 20) {
      const y = cy - (a - alt) * 0.72;
      ctx.strokeStyle = 'rgba(180,230,255,0.55)';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(rx + 4, y);
      ctx.lineTo(rx + 14, y);
      ctx.stroke();
      if (a % 40 === 0) {
        ctx.fillStyle = '#cdeaff';
        ctx.fillText(String(a), rx + 18, y);
      }
    }
    ctx.restore();
    ctx.fillStyle = '#88c5e8';
    ctx.font = 'bold 10px monospace';
    ctx.textAlign = 'center';
    ctx.fillText('ALT M', rx + w / 2, cy - h / 2 + 12);
    drawPanel(rx - 4, cy - 13, w + 8, 26, 0.88, s.warnTerrain ? '#ff595e' : '#58e2ff');
    ctx.fillStyle = s.warnTerrain ? '#ff6b6b' : '#ffffff';
    ctx.font = 'bold 15px monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(Math.round(alt)).padStart(3, '0'), rx + w / 2, cy);
    ctx.fillStyle = s.agl < 25 && !s.onGround ? '#ffd24c' : '#9fd3f0';
    ctx.font = '10px monospace';
    ctx.fillText(`AGL ${Math.max(0, Math.round(s.agl))}m`, rx + w / 2, cy + h / 2 - 11);
  }

  /** Bottom-center lit avionics console: artificial horizon + water, fuel & throttle bars. */
  function drawInstrumentDock(s) {
    const w = 460;
    const h = 84;
    const x0 = (width - w) / 2;
    const y0 = height - h - 16;
    drawPanel(x0, y0, w, h, 0.68, 'rgba(95, 220, 255, 0.42)');

    // Lit circular Artificial Horizon in the middle of the dock
    const cx = width / 2;
    const cy = y0 + h / 2;
    const r = 33;
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.clip();
    ctx.translate(cx, cy);
    ctx.rotate(-s.roll);
    const pitchPx = clamp(s.pitch * 48, -r, r);
    ctx.fillStyle = '#1b6eb8';
    ctx.fillRect(-r * 2, -r * 2 + pitchPx, r * 4, r * 2);
    ctx.fillStyle = '#6c4928';
    ctx.fillRect(-r * 2, pitchPx, r * 4, r * 2);
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(-r, pitchPx);
    ctx.lineTo(r, pitchPx);
    ctx.stroke();
    // pitch bars
    ctx.strokeStyle = 'rgba(255,255,255,0.65)';
    ctx.lineWidth = 1;
    for (const off of [-14, 14]) {
      ctx.beginPath();
      ctx.moveTo(-10, pitchPx + off);
      ctx.lineTo(10, pitchPx + off);
      ctx.stroke();
    }
    ctx.restore();

    // Rim & fixed yellow aircraft chevron
    ctx.strokeStyle = '#5ee8ff';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.stroke();
    ctx.strokeStyle = '#ffd23f';
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.moveTo(cx - 15, cy);
    ctx.lineTo(cx - 5, cy);
    ctx.lineTo(cx, cy + 4);
    ctx.lineTo(cx + 5, cy);
    ctx.lineTo(cx + 15, cy);
    ctx.stroke();

    // Helper for crisp labelled horizontal bar gauges
    const drawBar = (bx, by, bw, label, pct, color, note) => {
      ctx.fillStyle = '#a7d6f2';
      ctx.font = 'bold 11px monospace';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
      ctx.fillText(label, bx, by);
      ctx.textAlign = 'right';
      ctx.fillStyle = '#ffffff';
      ctx.fillText(note, bx + bw, by);

      const barY = by + 15;
      const barH = 11;
      roundRect(ctx, bx, barY, bw, barH, 4);
      ctx.fillStyle = 'rgba(255,255,255,0.12)';
      ctx.fill();
      if (pct > 0.005) {
        roundRect(ctx, bx, barY, Math.max(6, bw * clamp(pct, 0, 1)), barH, 4);
        ctx.fillStyle = color;
        ctx.fill();
      }
    };

    const leftX = x0 + 16;
    const rightX = cx + r + 18;
    const barW = 162;

    // Water tank gauge (cyan, pulses bright when scooping or dropping)
    const waterPct = s.water / WATER.capacity;
    const waterCol = s.scooping ? '#52ff9a' : waterPct < 0.2 ? '#ff6b6b' : '#35d2ff';
    const waterNote = s.scooping ? 'SCOOPING' : s.dropping ? 'DROPPING' : `${Math.round(s.water)}%`;
    drawBar(leftX, y0 + 12, barW, 'WATER', waterPct, waterCol, waterNote);

    // Throttle gauge
    drawBar(leftX, y0 + 48, barW, 'THROTTLE', s.throttle, '#ffd24c', `${Math.round(s.throttle * 100)}%`);

    // Fuel gauge
    const fuelPct = s.fuel / WATER.fuelCapacity;
    const fuelCol = s.refueling ? '#52ff9a' : fuelPct < 0.24 ? '#ff5252' : '#4ee68a';
    const fuelNote = s.refueling ? 'REFUELING' : `${Math.round(s.fuel)}%`;
    drawBar(rightX, y0 + 12, barW, 'FUEL', fuelPct, fuelCol, fuelNote);

    // Vertical speed / status
    const vs = Math.round(s.vy);
    const statusText = s.onGround ? (s.stopped ? 'PARKED' : 'RUNWAY') : (s.stalled ? 'STALL' : `VS ${vs >= 0 ? '+' : ''}${vs} m/s`);
    const vNorm = clamp((s.vy + 15) / 30, 0, 1);
    drawBar(rightX, y0 + 48, barW, 'CLIMB', vNorm, s.stalled ? '#ff5252' : '#94d6ff', statusText);
  }

  /** Top-left mission info, fires remaining, score & wind readout. */
  function drawMissionBox(mission, bestScore) {
    const x = 18;
    const y = 14;
    const w = 248;
    const h = 98;
    drawPanel(x, y, w, h, 0.62);

    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillStyle = '#ffd23f';
    ctx.font = 'bold 13px monospace';
    ctx.fillText(`M${mission.index + 1}/3 · ${mission.def.name.toUpperCase()}`, x + 12, y + 10);

    const left = remainingFires(mission);
    const total = mission.fires.length;
    ctx.fillStyle = left === 0 ? '#52ff9a' : '#ff9248';
    ctx.font = 'bold 13px monospace';
    ctx.fillText(`FIRES: ${total - left} / ${total} OUT`, x + 12, y + 32);

    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 14px monospace';
    ctx.fillText(`SCORE ${Math.round(mission.score).toLocaleString('en-US')}`, x + 12, y + 54);
    ctx.fillStyle = '#8ec5e8';
    ctx.font = '11px monospace';
    ctx.fillText(`BEST ${Math.round(Math.max(bestScore, mission.score)).toLocaleString('en-US')}`, x + 148, y + 56);

    const wd = mission.def.wind;
    const windStr = wd.speed <= 0 ? 'WIND: CALM' : `WIND: ${wd.speed} m/s · ${wd.from}°`;
    ctx.fillStyle = mission.def.night ? '#a4bfff' : '#b7e3ff';
    ctx.font = '11px monospace';
    ctx.fillText(`${windStr}${mission.def.night ? ' · NIGHT' : ''}`, x + 12, y + 76);
  }

  /** Top-right tactical mini-radar showing lakes, runway, active fires & aircraft. */
  function drawRadar(s, terrain, mission) {
    const r = 64;
    const cx = width - r - 20;
    const cy = r + 18;
    const range = 3400;

    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, r + 3, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(10, 18, 28, 0.68)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(105, 220, 255, 0.48)';
    ctx.lineWidth = 1.6;
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.clip();

    // Subtle range circles
    ctx.strokeStyle = 'rgba(120, 200, 240, 0.16)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(cx, cy, r * 0.5, 0, Math.PI * 2);
    ctx.stroke();

    const toRadar = (wx, wz) => {
      const dx = (wx - s.x) / range;
      const dz = (wz - s.z) / range;
      // Rotate into heading-up radar coordinates
      const c = Math.cos(s.heading);
      const sn = Math.sin(s.heading);
      const rx = dx * c + dz * sn;
      const ry = -dx * sn + dz * c;
      const len = Math.hypot(rx, ry);
      const clampLen = len > 0.92 ? 0.92 / len : 1;
      return [cx + rx * clampLen * r, cy + ry * clampLen * r];
    };

    // Lakes
    ctx.fillStyle = 'rgba(42, 162, 238, 0.55)';
    for (const l of terrain.lakes) {
      const [lx, ly] = toRadar(l.x, l.z);
      ctx.beginPath();
      ctx.arc(lx, ly, Math.max(4, (l.r / range) * r), 0, Math.PI * 2);
      ctx.fill();
    }

    // Runway bar
    const [r1x, r1y] = toRadar(AIRPORT.x, AIRPORT.z - AIRPORT.length / 2);
    const [r2x, r2y] = toRadar(AIRPORT.x, AIRPORT.z + AIRPORT.length / 2);
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(r1x, r1y);
    ctx.lineTo(r2x, r2y);
    ctx.stroke();

    // Fires
    for (const f of mission.fires) {
      const [fx, fy] = toRadar(f.x, f.z);
      if (f.out) {
        ctx.fillStyle = 'rgba(150, 180, 165, 0.45)';
        ctx.beginPath();
        ctx.arc(fx, fy, 2.5, 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.fillStyle = '#ff6a1a';
        ctx.beginPath();
        ctx.arc(fx, fy, 4.2, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // Active objective highlight ring
    if (mission.objective) {
      const [ox, oy] = toRadar(mission.objective.x, mission.objective.z);
      ctx.strokeStyle = '#ffd23f';
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.arc(ox, oy, 7.5, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Player chevron in center
    ctx.fillStyle = '#ffe14d';
    ctx.beginPath();
    ctx.moveTo(cx, cy - 6);
    ctx.lineTo(cx - 4.5, cy + 5);
    ctx.lineTo(cx, cy + 2.5);
    ctx.lineTo(cx + 4.5, cy + 5);
    ctx.closePath();
    ctx.fill();
    ctx.restore();

    ctx.fillStyle = '#8fd8ff';
    ctx.font = 'bold 10px monospace';
    ctx.textAlign = 'center';
    ctx.fillText('RADAR · HDG UP', cx, cy + r + 14);
  }

  /** Center objective pill, warnings & floating score toasts. */
  function drawBanners(s, mission) {
    const o = mission.objective;
    if (o) {
      const dist = Math.round(Math.hypot(o.x - s.x, o.z - s.z));
      const text = `${o.label}  ·  ${dist}m`;
      ctx.font = 'bold 12px monospace';
      const tw = ctx.measureText(text).width + 28;
      drawPanel((width - tw) / 2, 82, tw, 24, 0.62, 'rgba(255, 210, 63, 0.65)');
      ctx.fillStyle = '#ffe585';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(text, width / 2, 94);
    }

    // Critical warnings
    const warns = [];
    if (s.warnTerrain && !s.onGround) warns.push('PULL UP · TERRAIN');
    if (s.stalled) warns.push('STALL · LOWER NOSE / ADD THROTTLE');
    if (s.flameout) warns.push('FUEL EXHAUSTED · GLIDE TO RUNWAY');
    else if (s.fuel < 22) warns.push('LOW FUEL · RETURN TO AIRPORT');

    warns.forEach((msg, i) => {
      const y = 118 + i * 28;
      ctx.font = 'bold 13px monospace';
      const tw = ctx.measureText(msg).width + 26;
      drawPanel((width - tw) / 2, y, tw, 24, 0.82, '#ff4d4f');
      ctx.fillStyle = '#ff8787';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(msg, width / 2, y + 12);
    });

    // Toasts
    mission.toasts.slice(-3).forEach((t, i) => {
      const alpha = clamp(t.t, 0, 1);
      const y = height - 132 - i * 28;
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.font = 'bold 13px monospace';
      const tw = ctx.measureText(t.text).width + 26;
      drawPanel((width - tw) / 2, y, tw, 24, 0.72, t.kind === 'warn' ? '#ff9838' : '#52ff9a');
      ctx.fillStyle = t.kind === 'warn' ? '#ffd08a' : '#8affbe';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(t.text, width / 2, y + 12);
      ctx.restore();
    });
  }

  /** Title card positioned cleanly between HUD panels so the aircraft & runway shine unobstructed. */
  function drawTitleOverlay(missionIndex, bestScore) {
    const cw = 490;
    const ch = 188;
    const cx = 122;
    const cy = 112;
    drawPanel(cx, cy, cw, ch, 0.78, 'rgba(255, 206, 68, 0.82)');

    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillStyle = '#ffd23f';
    ctx.font = 'bold 34px system-ui, -apple-system, sans-serif';
    ctx.fillText('EMBER WING', cx + 22, cy + 14);

    ctx.fillStyle = '#cdeaff';
    ctx.font = 'bold 12px monospace';
    ctx.fillText('AERIAL FIREFIGHTING · AIR TANKER SIM', cx + 24, cy + 54);

    const def = MISSIONS[missionIndex];
    ctx.fillStyle = '#ffffff';
    ctx.font = '12.5px system-ui, -apple-system, sans-serif';
    ctx.fillText(`M${missionIndex + 1}: ${def.name} — ${def.brief}`, cx + 24, cy + 78, cw - 44);

    ctx.fillStyle = '#9dd5f5';
    ctx.font = '11px monospace';
    ctx.fillText('W/S Throttle · ↑↓ Pitch · ←→ / A D / Mouse Bank · SPACE Drop', cx + 24, cy + 104);
    ctx.fillText('Skim lakes low to refill · Land on runway to refuel · P Pause', cx + 24, cy + 122);

    // Highlighted Start pill
    roundRect(ctx, cx + 24, cy + 144, 232, 30, 6);
    ctx.fillStyle = '#f5b700';
    ctx.fill();
    ctx.fillStyle = '#121820';
    ctx.font = 'bold 13px monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('PRESS ENTER TO LAUNCH', cx + 24 + 116, cy + 159);

    ctx.textAlign = 'left';
    ctx.fillStyle = '#a8d5ee';
    ctx.font = '11px monospace';
    ctx.fillText(`[1/2/3] Mission · Best ${Math.round(bestScore)}`, cx + 268, cy + 159);
  }

  /** Center modal for paused, mission complete, crash/failed, or campaign victory. */
  function drawModal(screen, mission, totalScore, bestScore) {
    ctx.fillStyle = 'rgba(6, 12, 20, 0.56)';
    ctx.fillRect(0, 0, width, height);

    const mw = 460;
    const mh = screen === 'paused' ? 180 : 250;
    const mx = (width - mw) / 2;
    const my = (height - mh) / 2;
    const accent = screen === 'failed' ? '#ff5a5f' : '#ffd23f';
    drawPanel(mx, my, mw, mh, 0.9, accent);

    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.fillStyle = accent;
    ctx.font = 'bold 28px system-ui, -apple-system, sans-serif';

    if (screen === 'paused') {
      ctx.fillText('PAUSED', width / 2, my + 24);
      ctx.fillStyle = '#d7eefc';
      ctx.font = '13px monospace';
      ctx.fillText('P / ESC — Resume Flight', width / 2, my + 78);
      ctx.fillText('ENTER — Restart Mission   ·   M — Mute Audio', width / 2, my + 104);
      ctx.fillText('W/S Throttle · ↑↓ Pitch · ←→/AD/Mouse Bank · SPACE Drop', width / 2, my + 136);
      return;
    }

    if (screen === 'failed') {
      ctx.fillText('AIRCRAFT LOST', width / 2, my + 24);
      ctx.fillStyle = '#ffd5d5';
      ctx.font = '15px system-ui, -apple-system, sans-serif';
      ctx.fillText(mission.failReason || 'Crashed during sortie', width / 2, my + 68);
      ctx.fillStyle = '#a7d6f2';
      ctx.font = '13px monospace';
      ctx.fillText(`Fires Extinguished: ${mission.stats.fires} / ${mission.fires.length}`, width / 2, my + 114);
      ctx.fillText(`Score: ${Math.round(mission.score)}`, width / 2, my + 140);
      roundRect(ctx, width / 2 - 120, my + 184, 240, 36, 6);
      ctx.fillStyle = '#ff5a5f';
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 14px monospace';
      ctx.textBaseline = 'middle';
      ctx.fillText('PRESS ENTER TO RETRY', width / 2, my + 202);
      return;
    }

    const victory = screen === 'victory';
    ctx.fillText(victory ? 'ALL MISSIONS COMPLETE!' : `MISSION ${mission.index + 1} COMPLETE`, width / 2, my + 20);
    ctx.fillStyle = '#d9f4ff';
    ctx.font = '14px monospace';
    const b = mission.bonus || { mission: 0, time: 0, fuel: 0, landing: 0 };
    ctx.fillText(`Mission Bonus +${b.mission}  ·  Time +${b.time}`, width / 2, my + 68);
    ctx.fillText(`Fuel Bonus +${b.fuel}  ·  Landing +${b.landing}`, width / 2, my + 94);
    ctx.fillStyle = '#ffd23f';
    ctx.font = 'bold 18px monospace';
    ctx.fillText(`TOTAL SCORE: ${Math.round(totalScore).toLocaleString('en-US')}`, width / 2, my + 128);
    ctx.fillStyle = '#8fd8ff';
    ctx.font = '12px monospace';
    ctx.fillText(`BEST: ${Math.round(Math.max(bestScore, totalScore)).toLocaleString('en-US')}`, width / 2, my + 158);

    roundRect(ctx, width / 2 - 135, my + 190, 270, 36, 6);
    ctx.fillStyle = '#f5b700';
    ctx.fill();
    ctx.fillStyle = '#121820';
    ctx.font = 'bold 14px monospace';
    ctx.textBaseline = 'middle';
    ctx.fillText(victory ? 'PRESS ENTER TO PLAY AGAIN' : 'PRESS ENTER FOR NEXT MISSION', width / 2, my + 208);
  }

  /** Draw the full HUD & active screen overlay. */
  function draw({ screen, plane, terrain, mission, totalScore, bestScore, missionIndex, muted }) {
    ctx.clearRect(0, 0, width, height);
    const s = plane.state;

    // Always draw core flight instruments so every frame shows lit avionics, ALT/SPD/HDG & gauges
    drawHeadingTape(s, mission.objective);
    drawTapes(s);
    drawInstrumentDock(s);
    drawMissionBox(mission, bestScore);
    drawRadar(s, terrain, mission);

    if (screen === 'play') {
      drawBanners(s, mission);
      // Small subtle controls hint in bottom-left
      ctx.fillStyle = 'rgba(210, 238, 255, 0.75)';
      ctx.font = '10px monospace';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'bottom';
      ctx.fillText(`[W/S] THR · [↑↓←→/AD/MOUSE] STEER · [SPACE] DROP · [P] PAUSE`, 18, height - 10);
      ctx.textAlign = 'right';
      ctx.fillText(`[M] AUDIO: ${muted ? 'OFF' : 'ON'} · [I] INVERT`, width - 18, height - 10);
    } else if (screen === 'title') {
      drawTitleOverlay(missionIndex, bestScore);
    } else {
      drawModal(screen, mission, totalScore, bestScore);
    }
  }

  return { resize, draw };
}
