// Gradient noise for the procedural valley: classic 2D Perlin noise on a seeded permutation
// table, with fractal (fbm) and ridged helpers. No textures, no data files.

import { createRandom } from './random.js';

const GRAD = [
  [1, 0], [-1, 0], [0, 1], [0, -1],
  [0.7071, 0.7071], [-0.7071, 0.7071], [0.7071, -0.7071], [-0.7071, -0.7071],
];

export function createNoise(seed) {
  const rand = createRandom(seed * 31 + 5);
  const perm = new Uint8Array(512);
  const base = new Uint8Array(256);
  for (let i = 0; i < 256; i += 1) base[i] = i;
  for (let i = 255; i > 0; i -= 1) {
    const j = Math.floor(rand() * (i + 1));
    const t = base[i]; base[i] = base[j]; base[j] = t;
  }
  for (let i = 0; i < 512; i += 1) perm[i] = base[i & 255];

  const fade = (t) => t * t * t * (t * (t * 6 - 15) + 10);

  /** Perlin noise in roughly [-1, 1]. */
  function noise2(x, y) {
    const xi = Math.floor(x);
    const yi = Math.floor(y);
    const xf = x - xi;
    const yf = y - yi;
    const X = xi & 255;
    const Y = yi & 255;
    const g = (hx, hy, dx, dy) => {
      const v = GRAD[perm[perm[hx] + hy] & 7];
      return v[0] * dx + v[1] * dy;
    };
    const u = fade(xf);
    const v = fade(yf);
    const n00 = g(X, Y, xf, yf);
    const n10 = g(X + 1, Y, xf - 1, yf);
    const n01 = g(X, Y + 1, xf, yf - 1);
    const n11 = g(X + 1, Y + 1, xf - 1, yf - 1);
    const a = n00 + (n10 - n00) * u;
    const b = n01 + (n11 - n01) * u;
    return (a + (b - a) * v) * 1.4;
  }

  /** Fractal sum of `octaves` layers of noise2, normalised to about [-1, 1]. */
  function fbm(x, y, octaves = 4) {
    let sum = 0;
    let amp = 1;
    let norm = 0;
    let f = 1;
    for (let i = 0; i < octaves; i += 1) {
      sum += noise2(x * f + i * 17.3, y * f - i * 9.1) * amp;
      norm += amp;
      amp *= 0.5;
      f *= 2;
    }
    return sum / norm;
  }

  /** Ridged fractal in [0, 1]: sharp crests where noise crosses zero. */
  function ridged(x, y, octaves = 4) {
    let sum = 0;
    let amp = 1;
    let norm = 0;
    let f = 1;
    for (let i = 0; i < octaves; i += 1) {
      const n = 1 - Math.abs(noise2(x * f + i * 5.7, y * f + i * 3.3));
      sum += n * n * amp;
      norm += amp;
      amp *= 0.5;
      f *= 2;
    }
    return sum / norm;
  }

  return { noise2, fbm, ridged };
}
