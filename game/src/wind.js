// The weather: a steady wind (blowing *from* a compass bearing) plus slow gusts, weaker near the
// ground, with the mission's turbulence level. Pure maths.

import { smooth } from './random.js';

/** Wind vector (m/s, the way the air moves) for a mission's weather at time t and height agl. */
export function windAt(weather, t, agl) {
  if (!weather || weather.speed <= 0) return { x: 0, z: 0, turb: 0, speed: 0 };
  const gust = weather.gust * (0.6 * Math.sin(t * 0.37) + 0.4 * Math.sin(t * 0.91 + 2));
  const speed = Math.max(0, weather.speed + gust) * (0.3 + 0.7 * smooth(8, 140, agl));
  const from = (weather.from * Math.PI) / 180;
  return {
    x: -speed * Math.sin(from),
    z: speed * Math.cos(from),
    turb: Math.min(1, weather.gust / 5) * smooth(10, 80, agl),
    speed,
  };
}
