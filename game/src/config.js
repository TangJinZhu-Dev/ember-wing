// Every tunable number of Ember Wing in one place: the world, the aircraft, the firefighting
// rules and the three missions. Distances are metres, speeds m/s, angles radians.
// World axes: +x east, +z south, +y up. Heading 0 is north (-z) and grows clockwise.

export const STEP = 1 / 60;
export const BEST_KEY = 'ember-wing-best';
export const DEFAULT_SEED = 7;

export const WORLD = {
  half: 4000,        // the map spans [-half, half] on x and z
  wallStart: 3150,   // mountains start rising toward the border here
  segments: 300,     // terrain mesh cells per side
  waterY: 0,
};

export const AIRPORT = {
  x: 0,
  z: 1500,
  y: 14,
  length: 1000,      // along z, from z=1000 (north end) to z=2000 (south end)
  width: 46,
  apronHalfX: 120,   // flat plateau half-extent around the runway
  apronHalfZ: 620,
  startZ: 1930,      // spawn point, facing north
};

export const LAKES = [
  { x: -1150, z: 1250, r: 340 },
  { x: 1500, z: 450, r: 430 },
  { x: -950, z: -850, r: 390 },
  { x: 1050, z: -2050, r: 310 },
  { x: -2350, z: 500, r: 300 },
  { x: 2450, z: 2300, r: 360 },
];

export const PLANE = {
  gearHeight: 1.9,
  stallSpeed: 31,
  liftoffSpeed: 46,
  vIdle: 37,          // level-flight speed at zero throttle
  vSpan: 82,          // extra speed at full throttle
  speedLag: 0.4,      // how quickly speed follows the throttle (1/s)
  gravityPitch: 8.5,  // m/s^2 gained/lost when climbing/diving
  pitchRate: 0.8,     // rad/s at full stick
  pitchMax: 0.85,
  autoLevel: 0.12,    // rad/s pull toward level with the stick centred
  rollMax: 1.0,
  rollRate: 2.2,
  turnGain: 1.55,
  throttleRate: 0.45,
  groundThrust: 11,
  groundDrag: 2.2,
  brake: 9,
  canopy: 7,          // treetop height used for crash checks over forest
  fuelIdle: 0.09,     // fuel units per second at zero throttle...
  fuelThrottle: 0.34, // ...plus this much at full throttle
};

export const WATER = {
  capacity: 100,
  scoopRate: 36,      // units per second while skimming a lake
  scoopMinAgl: 1.4,
  scoopMaxAgl: 24,
  scoopMinSpeed: 42,
  dropRate: 20,       // units per second while the doors are open
  packet: 0.8,        // water carried by one simulated droplet packet
  drag: 0.42,         // horizontal slow-down of falling water (1/s)
  fireRadius: 40,
  damage: 8.5,        // fire hit points taken by a packet landing dead centre
  regen: 3.5,         // fire hit points regrown per second when left alone
  refillRate: 16,
  refuelRate: 11,
  fuelCapacity: 100,
  wasteBelow: 9,      // a drop made below this height above the fire is too tight to spread
};

export const SCORE = {
  fire: 300,
  ring: 25,
  scoop: 40,
  landing: 150,
  mission: 500,
  timeRate: 2.5,
  fuelRate: 3,
};

export const MISSIONS = [
  {
    name: 'Pine Ridge',
    brief: 'Three brush fires on the ridge. Skim the lake, douse them, land home.',
    fires: 3,
    fireHp: 125,
    wind: { from: 0, speed: 0, gust: 0 },
    night: false,
    par: 260,
    minDist: 900,
    maxDist: 2100,
    maxElev: 260,
  },
  {
    name: 'Gale Canyon',
    brief: 'Five fires and a steady crosswind. Water drifts downwind: lead your drops.',
    fires: 5,
    fireHp: 140,
    wind: { from: 305, speed: 9, gust: 2.5 },
    night: false,
    par: 420,
    minDist: 900,
    maxDist: 2800,
    maxElev: 340,
  },
  {
    name: 'Night Blaze',
    brief: 'Seven fires after dark in a roaring gale. Watch the fuel gauge.',
    fires: 7,
    fireHp: 155,
    wind: { from: 330, speed: 14, gust: 5 },
    night: true,
    par: 650,
    minDist: 900,
    maxDist: 3100,
    maxElev: 420,
  },
];
