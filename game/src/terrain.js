// The valley as pure maths: a height function made of rolling lowland, noisy brown mountains,
// six carved lakes, a flat airport plateau and a mountain wall around the border. Physics, the
// fire placer, the autopilot and the 3D mesh builder all ask this one object, so what you see
// is exactly what you can hit. No DOM, no three.js: it also runs headless under node.

import { AIRPORT, LAKES, WORLD, DEFAULT_SEED } from './config.js';
import { createNoise } from './noise.js';
import { mix, smooth, clamp } from './random.js';

export function createTerrain(seed = DEFAULT_SEED) {
  const n = createNoise(seed);
  const lakes = LAKES.map((l, i) => ({ ...l, id: i, phase: i * 13.7 + seed }));

  /** Distance outside the airport plateau rectangle (0 inside it). */
  function plateauDistance(x, z) {
    const dx = Math.max(Math.abs(x - AIRPORT.x) - AIRPORT.apronHalfX, 0);
    const dz = Math.max(Math.abs(z - AIRPORT.z) - AIRPORT.apronHalfZ, 0);
    return Math.hypot(dx, dz);
  }

  /** Normalised distance to a lake's shore: below 1 is water. */
  function lakeShape(l, x, z) {
    const dx = x - l.x;
    const dz = z - l.z;
    const wob = n.noise2(x * 0.0042 + l.phase, z * 0.0042 - l.phase);
    return Math.hypot(dx, dz) / (l.r * (1 + 0.28 * wob));
  }

  function heightAt(x, z) {
    // lowland, rolling 10..80 m
    let h = 42 + 38 * n.fbm(x * 0.00052 + 3.1, z * 0.00052 - 1.7, 4);
    // brown mountains where the mask is high
    const mask = smooth(-0.1, 0.45, n.fbm(x * 0.00027 + 10, z * 0.00027 - 4, 3));
    const ridge = n.ridged(x * 0.00085 + 20, z * 0.00085 + 7, 5);
    h += mask * (80 + 760 * Math.max(0, ridge - 0.2));
    // small scale roughness
    h += 5.5 * n.noise2(x * 0.011, z * 0.011) + 2 * n.noise2(x * 0.04, z * 0.04);
    // the border wall keeps the player inside the map
    const edge = Math.max(Math.abs(x), Math.abs(z));
    h += smooth(WORLD.wallStart, WORLD.half - 100, edge) * 900;
    // airport plateau
    const pd = plateauDistance(x, z);
    if (pd < 520) h = mix(AIRPORT.y, h, smooth(0, 520, pd));
    // keep the approach corridors north and south of the runway clear of hills (a 2.5 degree ramp)
    const beyond = Math.max(Math.abs(z - AIRPORT.z) - AIRPORT.length / 2, 0);
    const lateral = Math.abs(x - AIRPORT.x);
    const cap = AIRPORT.y + 3 + beyond * 0.035;
    h = mix(h, Math.min(h, cap), smooth(560, 220, lateral) * smooth(2100, 1500, beyond));
    // lakes: a gentle shore basin, then the carved water bowl
    for (let i = 0; i < lakes.length; i += 1) {
      const l = lakes[i];
      if (Math.abs(x - l.x) > l.r * 3.4 || Math.abs(z - l.z) > l.r * 3.4) continue;
      const d = lakeShape(l, x, z);
      if (d > 2.6) continue;
      h = mix(h, Math.min(h, 7), smooth(2.6, 1.15, d) * 0.92);
      h = mix(h, -10, smooth(1.28, 0.78, d));
    }
    return h;
  }

  function slopeAt(x, z) {
    const e = 14;
    const dx = heightAt(x + e, z) - heightAt(x - e, z);
    const dz = heightAt(x, z + e) - heightAt(x, z - e);
    return Math.hypot(dx, dz) / (2 * e);
  }

  /** Is the point inside the runway strip (plus `margin` metres)? */
  function onRunway(x, z, margin = 0) {
    return Math.abs(x - AIRPORT.x) <= AIRPORT.width / 2 + margin
      && Math.abs(z - AIRPORT.z) <= AIRPORT.length / 2 + margin;
  }

  /** Is the point on the flat airport grounds (runway, apron, taxi area)? */
  function onAirport(x, z, margin = 0) {
    return plateauDistance(x, z) <= margin;
  }

  /** Tree cover 0..1: none on the airport, in water, on cliffs or above the treeline. */
  function forestAt(x, z) {
    const h = heightAt(x, z);
    if (h < 2.5 || h > 560) return 0;
    if (plateauDistance(x, z) < 160) return 0;
    const s = slopeAt(x, z);
    if (s > 0.95) return 0;
    const clump = n.fbm(x * 0.0019 + 40, z * 0.0019 + 12, 3);   // meadows and clearings
    let d = smooth(-0.32, 0.12, clump);
    d *= 1 - smooth(380, 560, h);
    d *= 1 - smooth(0.55, 0.95, s);
    return d;
  }

  /** Height a plane would hit: ground, lake surface or treetops. */
  function surfaceAt(x, z, canopy = 7) {
    const h = heightAt(x, z);
    if (h <= 0) return 0;
    if (canopy > 0 && forestAt(x, z) > 0.4) return h + canopy;
    return h;
  }

  function lakeAt(x, z) {
    for (let i = 0; i < lakes.length; i += 1) {
      if (lakeShape(lakes[i], x, z) < 0.9 && heightAt(x, z) < -0.5) return lakes[i];
    }
    return null;
  }

  function nearestLake(x, z) {
    let best = null;
    let bd = Infinity;
    for (const l of lakes) {
      const d = Math.hypot(l.x - x, l.z - z) - l.r;
      if (d < bd) { bd = d; best = l; }
    }
    return best;
  }

  return {
    seed, lakes, heightAt, slopeAt, onRunway, onAirport, forestAt, surfaceAt, lakeAt, nearestLake, plateauDistance,
    isWater: (x, z) => heightAt(x, z) < 0,
    noise: n,
  };
}

/** Largest terrain height along a ray from (x,z) heading `heading` for `dist` metres. */
export function maxHeightAhead(terrain, x, z, heading, dist, step = 120, width = 0) {
  let best = -Infinity;
  const sx = Math.sin(heading);
  const sz = -Math.cos(heading);
  for (let d = 0; d <= dist; d += step) {
    for (let w = -width; w <= width; w += Math.max(width, 1)) {
      const px = x + sx * d - sz * w;
      const pz = z + sz * d + sx * w;
      best = Math.max(best, terrain.surfaceAt(px, pz, 10));
    }
  }
  return clamp(best, -Infinity, Infinity);
}
