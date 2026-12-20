// Three.js 3D renderer for Ember Wing: procedural valley terrain, blue lakes, instanced pine
// forest, airport with runway/hangar/tower/lights, yellow amphibious firefighting air tanker
// with lit cockpit instruments, animated orange wildfires with drifting smoke plumes, falling
// water drops, lake-skimming spray, golden guiding ring, and chase camera.
// Zero network requests: every texture is drawn onto an offscreen canvas at startup.

import * as THREE from '../vendor/three.module.min.js';
import { AIRPORT, PLANE, WATER, WORLD } from './config.js';
import { createRandom, clamp, mix, smooth } from './random.js';

/** Soft radial glow/puff sprite drawn on a local canvas. */
function makeRadialTexture(stops, size = 128) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d');
  const r = size / 2;
  const grad = g.createRadialGradient(r, r, 0, r, r, r);
  for (const [pos, col] of stops) grad.addColorStop(pos, col);
  g.fillStyle = grad;
  g.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(c);
  tex.needsUpdate = true;
  return tex;
}

/** Procedural asphalt runway texture with threshold piano keys, centerline and numbers. */
function makeRunwayTexture() {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 2048;
  const g = c.getContext('2d');

  // asphalt base with subtle longitudinal wear
  g.fillStyle = '#2d3138';
  g.fillRect(0, 0, 256, 2048);
  g.fillStyle = '#262a30';
  g.fillRect(18, 0, 220, 2048);
  g.fillStyle = 'rgba(20, 22, 26, 0.35)';
  g.fillRect(88, 220, 80, 1608);

  // white edge lines
  g.fillStyle = '#e7ecef';
  g.fillRect(14, 16, 6, 2016);
  g.fillRect(236, 16, 6, 2016);

  // threshold piano keys at both ends
  const drawThreshold = (yStart) => {
    for (let i = 0; i < 6; i += 1) {
      if (i === 3) continue;
      const x = 32 + i * 33;
      g.fillRect(x, yStart, 20, 76);
    }
    // aiming point blocks
    g.fillRect(46, yStart + (yStart < 1000 ? 220 : -280), 34, 62);
    g.fillRect(176, yStart + (yStart < 1000 ? 220 : -280), 34, 62);
  };
  drawThreshold(24);
  drawThreshold(2048 - 100);

  // dashed centerline
  for (let y = 260; y < 1790; y += 92) {
    g.fillRect(124, y, 8, 52);
  }

  // runway numbers 18 (north end) and 36 (south end)
  g.font = 'bold 64px monospace';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.save();
  g.translate(128, 170);
  g.rotate(Math.PI);
  g.fillText('18', 0, 0);
  g.restore();
  g.fillText('36', 128, 1878);

  const tex = new THREE.CanvasTexture(c);
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

/** Procedural lake water shimmer texture for crisp specular ripples. */
function makeWaterTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d');
  g.fillStyle = '#146fb2';
  g.fillRect(0, 0, 256, 256);
  const rand = createRandom(42);
  for (let i = 0; i < 420; i += 1) {
    const x = rand() * 256;
    const y = rand() * 256;
    const w = 10 + rand() * 26;
    const h = 2 + rand() * 3;
    g.fillStyle = rand() > 0.45 ? 'rgba(135, 215, 255, 0.14)' : 'rgba(8, 52, 92, 0.18)';
    g.fillRect(x, y, w, h);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(90, 90);
  tex.needsUpdate = true;
  return tex;
}

/** Procedural flame tongue texture for animated wildfire billboards. */
function makeFlameTexture() {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(64, 88, 6, 64, 68, 58);
  grad.addColorStop(0, 'rgba(255, 255, 210, 1)');
  grad.addColorStop(0.32, 'rgba(255, 195, 45, 0.95)');
  grad.addColorStop(0.68, 'rgba(242, 86, 15, 0.72)');
  grad.addColorStop(1, 'rgba(180, 20, 0, 0)');
  g.fillStyle = grad;
  g.beginPath();
  g.moveTo(64, 6);
  g.bezierCurveTo(104, 42, 114, 96, 64, 122);
  g.bezierCurveTo(14, 96, 24, 42, 64, 6);
  g.fill();
  const tex = new THREE.CanvasTexture(c);
  tex.needsUpdate = true;
  return tex;
}

/** Sky dome shader gradient (zenith -> horizon -> ground) with zero external assets. */
function makeSkyDome() {
  const geo = new THREE.SphereGeometry(6200, 28, 18);
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: {
      topColor: { value: new THREE.Color(0x286bc4) },
      midColor: { value: new THREE.Color(0x74b5eb) },
      botColor: { value: new THREE.Color(0xdceaf5) },
      sunDir: { value: new THREE.Vector3(0.45, 0.55, -0.7).normalize() },
      sunColor: { value: new THREE.Color(0xfff4cf) },
      sunGlow: { value: 0.45 },
    },
    vertexShader: `
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform vec3 topColor;
      uniform vec3 midColor;
      uniform vec3 botColor;
      uniform vec3 sunDir;
      uniform vec3 sunColor;
      uniform float sunGlow;
      varying vec3 vDir;
      void main() {
        float h = clamp(vDir.y, 0.0, 1.0);
        vec3 col = mix(botColor, midColor, smoothstep(0.0, 0.28, h));
        col = mix(col, topColor, smoothstep(0.22, 0.85, h));
        float sd = max(dot(normalize(vDir), sunDir), 0.0);
        col += sunColor * (pow(sd, 10.0) * sunGlow + smoothstep(0.9965, 0.9992, sd) * 1.1);
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
  return new THREE.Mesh(geo, mat);
}

/** Build the hero aircraft: bright yellow amphibious firefighting air tanker with lit cockpit. */
function buildAirTanker() {
  const root = new THREE.Group();
  root.rotation.order = 'YXZ';

  const yellow = new THREE.MeshStandardMaterial({ color: 0xf7b900, roughness: 0.36, metalness: 0.12 });
  const red = new THREE.MeshStandardMaterial({ color: 0xd62828, roughness: 0.4, metalness: 0.1 });
  const white = new THREE.MeshStandardMaterial({ color: 0xf0f4f8, roughness: 0.45, metalness: 0.08 });
  const dark = new THREE.MeshStandardMaterial({ color: 0x252a32, roughness: 0.6, metalness: 0.3 });
  const glass = new THREE.MeshPhongMaterial({
    color: 0x162b3d, specular: 0xbde4ff, shininess: 120, transparent: true, opacity: 0.72,
  });

  // Fuselage main body (local forward is -Z)
  const hull = new THREE.Mesh(new THREE.BoxGeometry(2.1, 1.95, 11.4), yellow);
  hull.position.set(0, 0.15, 0.2);
  root.add(hull);

  // Boat-hull belly keel (amphibious skimmer shape)
  const keel = new THREE.Mesh(new THREE.BoxGeometry(1.75, 0.55, 10.6), red);
  keel.position.set(0, -0.95, 0.0);
  root.add(keel);

  // Tapered nose cone & red cowling stripe
  const nose = new THREE.Mesh(new THREE.ConeGeometry(1.38, 3.2, 4), yellow);
  nose.rotation.x = -Math.PI / 2;
  nose.rotation.y = Math.PI / 4;
  nose.position.set(0, -0.05, -7.05);
  root.add(nose);

  const noseTip = new THREE.Mesh(new THREE.SphereGeometry(0.42, 10, 8), red);
  noseTip.position.set(0, -0.1, -8.55);
  root.add(noseTip);

  // Bold red racing/firefighter side stripes along fuselage
  for (const sx of [-1.07, 1.07]) {
    const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.36, 10.8), red);
    stripe.position.set(sx, 0.15, 0.2);
    root.add(stripe);
    const whiteTrim = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.14, 10.6), white);
    whiteTrim.position.set(sx, 0.42, 0.2);
    root.add(whiteTrim);
  }

  // Tapered tail boom
  const tailBoom = new THREE.Mesh(new THREE.BoxGeometry(1.35, 1.35, 5.4), yellow);
  tailBoom.position.set(0, 0.42, 7.6);
  root.add(tailBoom);

  // Cockpit canopy + LIT INTERIOR INSTRUMENTS visible through the glass
  const canopy = new THREE.Mesh(new THREE.BoxGeometry(1.78, 0.85, 2.7), glass);
  canopy.position.set(0, 1.28, -3.45);
  root.add(canopy);

  const frame = new THREE.Mesh(new THREE.BoxGeometry(1.86, 0.16, 2.76), red);
  frame.position.set(0, 1.72, -3.45);
  root.add(frame);

  // Glowing cockpit instrument panel + avionics screens (always lit!)
  const panelBase = new THREE.Mesh(new THREE.BoxGeometry(1.48, 0.45, 0.38), dark);
  panelBase.position.set(0, 1.15, -4.35);
  root.add(panelBase);

  const instCyan = new THREE.MeshBasicMaterial({ color: 0x3ef2ff });
  const instAmber = new THREE.MeshBasicMaterial({ color: 0xffc83d });
  const instGreen = new THREE.MeshBasicMaterial({ color: 0x52ff88 });
  const pfdLeft = new THREE.Mesh(new THREE.PlaneGeometry(0.46, 0.3), instCyan);
  pfdLeft.position.set(-0.38, 1.2, -4.14);
  root.add(pfdLeft);
  const pfdRight = new THREE.Mesh(new THREE.PlaneGeometry(0.46, 0.3), instGreen);
  pfdRight.position.set(0.38, 1.2, -4.14);
  root.add(pfdRight);
  const centerMfd = new THREE.Mesh(new THREE.PlaneGeometry(0.24, 0.26), instAmber);
  centerMfd.position.set(0, 1.2, -4.14);
  root.add(centerMfd);

  // Subtle cockpit interior glow light
  const cockpitGlow = new THREE.PointLight(0x55e8ff, 1.6, 8);
  cockpitGlow.position.set(0, 1.45, -3.6);
  root.add(cockpitGlow);

  // High-mounted main wing (spanning 22 m)
  const wing = new THREE.Mesh(new THREE.BoxGeometry(21.6, 0.36, 3.0), yellow);
  wing.position.set(0, 1.32, -0.7);
  root.add(wing);

  // Red high-visibility wingtip caps & winglet upturns
  for (const side of [-1, 1]) {
    const tip = new THREE.Mesh(new THREE.BoxGeometry(2.0, 0.38, 3.04), red);
    tip.position.set(side * 10.6, 1.33, -0.7);
    root.add(tip);

    const winglet = new THREE.Mesh(new THREE.BoxGeometry(0.22, 1.25, 2.2), red);
    winglet.position.set(side * 11.6, 1.85, -0.5);
    winglet.rotation.z = -side * 0.22;
    root.add(winglet);

    // Under-wing amphibious floats + struts
    const strut = new THREE.Mesh(new THREE.BoxGeometry(0.16, 1.5, 0.45), dark);
    strut.position.set(side * 7.6, 0.55, -0.7);
    root.add(strut);
    const pontoon = new THREE.Mesh(new THREE.BoxGeometry(0.72, 0.58, 3.1), white);
    pontoon.position.set(side * 7.6, -0.25, -0.8);
    root.add(pontoon);
    const pontoonTip = new THREE.Mesh(new THREE.BoxGeometry(0.74, 0.22, 3.14), red);
    pontoonTip.position.set(side * 7.6, -0.2, -0.8);
    root.add(pontoonTip);
  }

  // Animated ailerons
  const aileronL = new THREE.Mesh(new THREE.BoxGeometry(4.4, 0.14, 0.65), red);
  aileronL.position.set(-7.6, 1.28, 0.95);
  root.add(aileronL);
  const aileronR = new THREE.Mesh(new THREE.BoxGeometry(4.4, 0.14, 0.65), red);
  aileronR.position.set(7.6, 1.28, 0.95);
  root.add(aileronR);

  // Twin wing-mounted turboprop nacelles & spinning propellers
  const props = [];
  const discMat = new THREE.MeshBasicMaterial({
    color: 0xdce7f2, transparent: true, opacity: 0.28, side: THREE.DoubleSide, depthWrite: false,
  });
  for (const side of [-1, 1]) {
    const nac = new THREE.Mesh(new THREE.BoxGeometry(1.15, 1.15, 3.4), red);
    nac.position.set(side * 3.8, 1.12, -2.05);
    root.add(nac);

    const spinner = new THREE.Mesh(new THREE.ConeGeometry(0.38, 0.8, 10), white);
    spinner.rotation.x = -Math.PI / 2;
    spinner.position.set(side * 3.8, 1.12, -4.1);
    root.add(spinner);

    const propGroup = new THREE.Group();
    propGroup.position.set(side * 3.8, 1.12, -3.95);
    for (let b = 0; b < 3; b += 1) {
      const blade = new THREE.Mesh(new THREE.BoxGeometry(0.18, 2.85, 0.06), dark);
      blade.rotation.z = (b * Math.PI) / 3;
      propGroup.add(blade);
    }
    const disc = new THREE.Mesh(new THREE.CircleGeometry(1.45, 20), discMat);
    propGroup.add(disc);
    root.add(propGroup);
    props.push(propGroup);
  }

  // Cruciform tail fin & horizontal stabilizer
  const fin = new THREE.Mesh(new THREE.BoxGeometry(0.34, 4.1, 3.1), red);
  fin.position.set(0, 2.75, 9.2);
  root.add(fin);

  const finStripe = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.65, 2.9), yellow);
  finStripe.position.set(0, 3.4, 9.2);
  root.add(finStripe);

  const hStab = new THREE.Mesh(new THREE.BoxGeometry(7.6, 0.24, 1.85), yellow);
  hStab.position.set(0, 3.5, 9.45);
  root.add(hStab);

  const elevator = new THREE.Mesh(new THREE.BoxGeometry(7.2, 0.14, 0.55), red);
  elevator.position.set(0, 3.5, 10.5);
  root.add(elevator);

  // Belly water-drop bay doors
  const bayL = new THREE.Mesh(new THREE.BoxGeometry(0.72, 0.12, 3.4), dark);
  bayL.position.set(-0.45, -1.22, -0.5);
  root.add(bayL);
  const bayR = new THREE.Mesh(new THREE.BoxGeometry(0.72, 0.12, 3.4), dark);
  bayR.position.set(0.45, -1.22, -0.5);
  root.add(bayR);

  // Landing gear (visible on runway & low approach)
  const gear = new THREE.Group();
  const wheelMat = new THREE.MeshStandardMaterial({ color: 0x16181c, roughness: 0.9 });
  const addWheel = (x, y, z, r) => {
    const strut = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 0.9, 6), dark);
    strut.position.set(x, y + 0.45, z);
    gear.add(strut);
    const tire = new THREE.Mesh(new THREE.CylinderGeometry(r, r, 0.34, 12), wheelMat);
    tire.rotation.z = Math.PI / 2;
    tire.position.set(x, y, z);
    gear.add(tire);
  };
  addWheel(0, -1.55, -5.0, 0.35);
  addWheel(-1.45, -1.52, -0.3, 0.44);
  addWheel(1.45, -1.52, -0.3, 0.44);
  root.add(gear);

  // Lit navigation lights, anti-collision beacon, and landing light
  const makeBulb = (col, x, y, z, radius = 0.22) => {
    const m = new THREE.Mesh(new THREE.SphereGeometry(radius, 8, 6), new THREE.MeshBasicMaterial({ color: col }));
    m.position.set(x, y, z);
    root.add(m);
    return m;
  };
  makeBulb(0xff2a2a, -11.6, 1.6, -1.1, 0.24);     // port red
  makeBulb(0x28ff66, 11.6, 1.6, -1.1, 0.24);      // starboard green
  makeBulb(0xffffff, 0, 3.55, 10.8, 0.18);        // tail white
  const beacon = makeBulb(0xff3a1f, 0, 4.9, 9.2, 0.26);
  const headlight = new THREE.SpotLight(0xfff6dd, 0, 260, 0.45, 0.6, 1.4);
  headlight.position.set(0, -0.4, -8.2);
  headlight.target.position.set(0, -18, -90);
  root.add(headlight);
  root.add(headlight.target);

  return { root, props, aileronL, aileronR, elevator, bayL, bayR, gear, beacon, headlight };
}

/** Build the airport runway, taxi apron, hangar, control tower, fuel depot, windsock, and lights. */
function buildAirport() {
  const group = new THREE.Group();
  const y0 = AIRPORT.y;

  // Runway surface
  const rwyTex = makeRunwayTexture();
  const rwy = new THREE.Mesh(
    new THREE.PlaneGeometry(AIRPORT.width, AIRPORT.length),
    new THREE.MeshLambertMaterial({ map: rwyTex }),
  );
  rwy.rotation.x = -Math.PI / 2;
  rwy.position.set(AIRPORT.x, y0 + 0.14, AIRPORT.z);
  group.add(rwy);

  // Apron & taxiways on the east side
  const asphalt = new THREE.MeshLambertMaterial({ color: 0x353b44 });
  const apron = new THREE.Mesh(new THREE.PlaneGeometry(76, 260), asphalt);
  apron.rotation.x = -Math.PI / 2;
  apron.position.set(AIRPORT.x + 76, y0 + 0.11, AIRPORT.z + 80);
  group.add(apron);

  for (const tz of [-350, 80, 380]) {
    const taxi = new THREE.Mesh(new THREE.PlaneGeometry(54, 18), asphalt);
    taxi.rotation.x = -Math.PI / 2;
    taxi.position.set(AIRPORT.x + 42, y0 + 0.12, AIRPORT.z + tz);
    group.add(taxi);
  }

  // Firefighting tanker hangar (red roof, cream walls, open blue-steel bay)
  const wallMat = new THREE.MeshLambertMaterial({ color: 0xe6e2d5 });
  const roofMat = new THREE.MeshLambertMaterial({ color: 0xc22b26 });
  const darkMat = new THREE.MeshLambertMaterial({ color: 0x2a313a });
  const hangar = new THREE.Mesh(new THREE.BoxGeometry(36, 13, 48), wallMat);
  hangar.position.set(AIRPORT.x + 92, y0 + 6.5, AIRPORT.z + 65);
  group.add(hangar);
  const roof = new THREE.Mesh(new THREE.CylinderGeometry(18.5, 18.5, 49, 10, 1, false, 0, Math.PI), roofMat);
  roof.rotation.x = Math.PI / 2;
  roof.rotation.z = Math.PI / 2;
  roof.scale.set(1, 0.35, 1);
  roof.position.set(AIRPORT.x + 92, y0 + 13, AIRPORT.z + 65);
  group.add(roof);
  const door = new THREE.Mesh(new THREE.BoxGeometry(1, 10, 32), darkMat);
  door.position.set(AIRPORT.x + 73.8, y0 + 5, AIRPORT.z + 65);
  group.add(door);

  // Control tower
  const towerShaft = new THREE.Mesh(new THREE.BoxGeometry(9, 24, 9), wallMat);
  towerShaft.position.set(AIRPORT.x + 86, y0 + 12, AIRPORT.z + 135);
  group.add(towerShaft);
  const towerCab = new THREE.Mesh(
    new THREE.CylinderGeometry(7.2, 5.8, 5.2, 8),
    new THREE.MeshBasicMaterial({ color: 0x8ef2ff }),
  );
  towerCab.position.set(AIRPORT.x + 86, y0 + 26.2, AIRPORT.z + 135);
  group.add(towerCab);
  const towerRoof = new THREE.Mesh(new THREE.CylinderGeometry(8.2, 7.6, 1.4, 8), roofMat);
  towerRoof.position.set(AIRPORT.x + 86, y0 + 29.4, AIRPORT.z + 135);
  group.add(towerRoof);
  const beaconMat = new THREE.MeshBasicMaterial({ color: 0xffd24d });
  const towerBeacon = new THREE.Mesh(new THREE.SphereGeometry(1.1, 8, 8), beaconMat);
  towerBeacon.position.set(AIRPORT.x + 86, y0 + 31.2, AIRPORT.z + 135);
  group.add(towerBeacon);

  // Fuel & water tanks
  const tankMat = new THREE.MeshLambertMaterial({ color: 0xf4f7fa });
  const blueTankMat = new THREE.MeshLambertMaterial({ color: 0x1e88c8 });
  for (let i = 0; i < 2; i += 1) {
    const t = new THREE.Mesh(new THREE.CylinderGeometry(5, 5, 11, 12), i === 0 ? tankMat : blueTankMat);
    t.position.set(AIRPORT.x + 92, y0 + 5.5, AIRPORT.z + 170 + i * 16);
    group.add(t);
    const band = new THREE.Mesh(new THREE.CylinderGeometry(5.1, 5.1, 2.2, 12), roofMat);
    band.position.set(AIRPORT.x + 92, y0 + 6.5, AIRPORT.z + 170 + i * 16);
    group.add(band);
  }

  // Windsock that rotates to match the mission wind
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.26, 12, 6), tankMat);
  pole.position.set(AIRPORT.x - 42, y0 + 6, AIRPORT.z + 150);
  group.add(pole);
  const windsock = new THREE.Group();
  windsock.position.set(AIRPORT.x - 42, y0 + 11.6, AIRPORT.z + 150);
  const sock = new THREE.Mesh(
    new THREE.ConeGeometry(1.15, 6.5, 8, 1, true),
    new THREE.MeshLambertMaterial({ color: 0xff6200, side: THREE.DoubleSide }),
  );
  sock.rotation.x = Math.PI / 2;
  sock.position.z = 3.25;
  windsock.add(sock);
  group.add(windsock);

  // Runway edge & threshold lights (instanced glowing orbs)
  const edgeGeo = new THREE.SphereGeometry(0.75, 6, 6);
  const edgeMat = new THREE.MeshBasicMaterial({ color: 0xffe9a8 });
  const edgePos = [];
  for (let z = -AIRPORT.length / 2; z <= AIRPORT.length / 2; z += 50) {
    edgePos.push([AIRPORT.x - AIRPORT.width / 2 - 2.5, y0 + 0.9, AIRPORT.z + z]);
    edgePos.push([AIRPORT.x + AIRPORT.width / 2 + 2.5, y0 + 0.9, AIRPORT.z + z]);
  }
  const edgeLights = new THREE.InstancedMesh(edgeGeo, edgeMat, edgePos.length);
  const dummy = new THREE.Object3D();
  edgePos.forEach((p, i) => {
    dummy.position.set(p[0], p[1], p[2]);
    dummy.updateMatrix();
    edgeLights.setMatrixAt(i, dummy.matrix);
  });
  group.add(edgeLights);

  // Green threshold bar lights at both runway ends
  const thrMat = new THREE.MeshBasicMaterial({ color: 0x38ff7a });
  const thrPos = [];
  for (const endZ of [AIRPORT.z - AIRPORT.length / 2, AIRPORT.z + AIRPORT.length / 2]) {
    for (let x = -20; x <= 20; x += 8) thrPos.push([AIRPORT.x + x, y0 + 1.0, endZ]);
  }
  const thrLights = new THREE.InstancedMesh(edgeGeo, thrMat, thrPos.length);
  thrPos.forEach((p, i) => {
    dummy.position.set(p[0], p[1], p[2]);
    dummy.updateMatrix();
    thrLights.setMatrixAt(i, dummy.matrix);
  });
  group.add(thrLights);

  return { group, windsock, towerBeacon };
}

/** Build terrain mesh with rich elevation/slope/forest vertex colors. */
function buildTerrainMesh(terrain) {
  const seg = 210;
  const size = WORLD.half * 2;
  const geo = new THREE.PlaneGeometry(size, size, seg, seg);
  geo.rotateX(-Math.PI / 2);

  const pos = geo.attributes.position;
  const col = new Float32Array(pos.count * 3);
  const c = new THREE.Color();
  const cDeep = new THREE.Color(0x1f4048);
  const cSand = new THREE.Color(0xb6a27b);
  const cGrass = new THREE.Color(0x4a7b36);
  const cForest = new THREE.Color(0x28542a);
  const cMeadow = new THREE.Color(0x697c3a);
  const cBrown = new THREE.Color(0x7d6145);
  const cRock = new THREE.Color(0x66564a);
  const cSnow = new THREE.Color(0xdce3eb);
  const cAirfield = new THREE.Color(0x52823d);

  for (let i = 0; i < pos.count; i += 1) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    const h = terrain.heightAt(x, z);
    pos.setY(i, h);

    const s = terrain.slopeAt(x, z);
    const f = terrain.forestAt(x, z);
    const pd = terrain.plateauDistance(x, z);
    const tint = terrain.noise.noise2(x * 0.004, z * 0.004) * 0.07;

    if (h < 0.2) {
      c.copy(cDeep).lerp(cSand, smooth(-8, 0.2, h));
    } else if (pd < 80) {
      c.copy(cAirfield);
    } else if (h < 4.5) {
      c.copy(cSand).lerp(cGrass, smooth(0.5, 4.5, h));
    } else {
      c.copy(cMeadow).lerp(cForest, clamp(f * 1.15, 0, 1));
      c.lerp(cBrown, smooth(125, 340, h) * 0.85);
      c.lerp(cRock, smooth(0.42, 0.92, s) * 0.88);
      c.lerp(cSnow, smooth(540, 740, h) * (1 - smooth(0.6, 1.0, s)));
    }
    col[i * 3] = clamp(c.r + tint, 0, 1);
    col[i * 3 + 1] = clamp(c.g + tint * 0.9, 0, 1);
    col[i * 3 + 2] = clamp(c.b + tint * 0.7, 0, 1);
  }

  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  geo.computeVertexNormals();

  const mat = new THREE.MeshLambertMaterial({ vertexColors: true });
  return new THREE.Mesh(geo, mat);
}

/** Scatter instanced pine trees across all forested slopes. */
function buildForest(terrain) {
  const rand = createRandom(terrain.seed * 73 + 19);
  const maxTrees = 6200;
  const spots = [];
  for (let i = 0; i < 42000 && spots.length < maxTrees; i += 1) {
    const x = (rand() * 2 - 1) * (WORLD.wallStart + 180);
    const z = (rand() * 2 - 1) * (WORLD.wallStart + 180);
    if (terrain.forestAt(x, z) < 0.42) continue;
    const h = terrain.heightAt(x, z);
    if (h < 3.5 || h > 510) continue;
    spots.push({ x, y: h, z, sc: 0.78 + rand() * 0.75, rot: rand() * Math.PI * 2, shade: rand() });
  }

  const group = new THREE.Group();
  const trunkGeo = new THREE.CylinderGeometry(0.45, 0.72, 4.8, 5);
  trunkGeo.translate(0, 2.4, 0);
  const trunkMat = new THREE.MeshLambertMaterial({ color: 0x5c3e26 });
  const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, spots.length);

  // Two stacked pine cones per tree for a richer silhouette
  const lowGeo = new THREE.ConeGeometry(4.4, 9.6, 6);
  lowGeo.translate(0, 7.6, 0);
  const topGeo = new THREE.ConeGeometry(3.1, 7.8, 6);
  topGeo.translate(0, 13.0, 0);
  const leafMat = new THREE.MeshLambertMaterial({ color: 0xffffff });
  const lowMesh = new THREE.InstancedMesh(lowGeo, leafMat, spots.length);
  const topMesh = new THREE.InstancedMesh(topGeo, leafMat, spots.length);

  const dummy = new THREE.Object3D();
  const color = new THREE.Color();
  const darkPine = new THREE.Color(0x1f4d28);
  const lightPine = new THREE.Color(0x3a7034);
  spots.forEach((p, i) => {
    dummy.position.set(p.x, p.y - 0.5, p.z);
    dummy.rotation.set(0, p.rot, 0);
    dummy.scale.set(p.sc, p.sc * (0.9 + p.shade * 0.25), p.sc);
    dummy.updateMatrix();
    trunks.setMatrixAt(i, dummy.matrix);
    lowMesh.setMatrixAt(i, dummy.matrix);
    topMesh.setMatrixAt(i, dummy.matrix);
    color.copy(darkPine).lerp(lightPine, p.shade);
    lowMesh.setColorAt(i, color);
    color.offsetHSL(0.01, 0.04, 0.04);
    topMesh.setColorAt(i, color);
  });
  lowMesh.instanceColor.needsUpdate = true;
  topMesh.instanceColor.needsUpdate = true;

  group.add(trunks, lowMesh, topMesh);
  return group;
}

/** Procedural cumulus clouds floating across the valley sky. */
function buildClouds(seed) {
  const rand = createRandom(seed * 19 + 77);
  const group = new THREE.Group();
  const puffGeo = new THREE.IcosahedronGeometry(1, 1);
  const mat = new THREE.MeshLambertMaterial({ color: 0xf7fbff, transparent: true, opacity: 0.88 });
  const cloudCount = 34;
  const puffs = [];
  for (let c = 0; c < cloudCount; c += 1) {
    const cx = (rand() * 2 - 1) * 3800;
    const cz = (rand() * 2 - 1) * 3800;
    const cy = 620 + rand() * 340;
    const n = 4 + Math.floor(rand() * 4);
    for (let k = 0; k < n; k += 1) {
      const r = 55 + rand() * 80;
      puffs.push({
        x: cx + (rand() - 0.5) * 190,
        y: cy + (rand() - 0.5) * 32,
        z: cz + (rand() - 0.5) * 150,
        sx: r * (1.2 + rand() * 0.5),
        sy: r * (0.42 + rand() * 0.22),
        sz: r * (0.9 + rand() * 0.4),
      });
    }
  }
  const mesh = new THREE.InstancedMesh(puffGeo, mat, puffs.length);
  const d = new THREE.Object3D();
  puffs.forEach((p, i) => {
    d.position.set(p.x, p.y, p.z);
    d.scale.set(p.sx, p.sy, p.sz);
    d.updateMatrix();
    mesh.setMatrixAt(i, d.matrix);
  });
  group.add(mesh);
  return { group, mat };
}

/** Starfield shown during Night Blaze (Mission 3). */
function buildStars(seed) {
  const rand = createRandom(seed + 555);
  const count = 700;
  const pos = new Float32Array(count * 3);
  for (let i = 0; i < count; i += 1) {
    const theta = rand() * Math.PI * 2;
    const phi = Math.acos(0.08 + rand() * 0.92);
    const r = 5500;
    pos[i * 3] = r * Math.sin(phi) * Math.cos(theta);
    pos[i * 3 + 1] = r * Math.cos(phi);
    pos[i * 3 + 2] = r * Math.sin(phi) * Math.sin(theta);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const mat = new THREE.PointsMaterial({ color: 0xe6f0ff, size: 18, sizeAttenuation: true, fog: false });
  const pts = new THREE.Points(geo, mat);
  pts.visible = false;
  return pts;
}

/** Golden floating objective ring with subtle beacon pillar. */
function buildTargetRing() {
  const group = new THREE.Group();
  const goldMat = new THREE.MeshStandardMaterial({
    color: 0xffd23f, emissive: 0xd98a00, emissiveIntensity: 0.72, roughness: 0.25, metalness: 0.65,
  });
  const outer = new THREE.Mesh(new THREE.TorusGeometry(26, 2.2, 12, 40), goldMat);
  group.add(outer);

  const innerMat = new THREE.MeshBasicMaterial({
    color: 0xfff3a1, transparent: true, opacity: 0.55, side: THREE.DoubleSide,
  });
  const inner = new THREE.Mesh(new THREE.TorusGeometry(21.5, 0.7, 8, 36), innerMat);
  group.add(inner);

  // Four glowing golden chevrons around the rim
  const chevGeo = new THREE.ConeGeometry(3.4, 7, 4);
  for (let i = 0; i < 4; i += 1) {
    const a = (i * Math.PI) / 2;
    const m = new THREE.Mesh(chevGeo, goldMat);
    m.position.set(Math.cos(a) * 32, Math.sin(a) * 32, 0);
    m.rotation.z = a + Math.PI / 2;
    group.add(m);
  }
  return { group, outer, inner, goldMat };
}

export function createRenderer(canvas, terrain) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.08;

  const scene = new THREE.Scene();
  const fog = new THREE.FogExp2(0xc4dff2, 0.00018);
  scene.fog = fog;

  const camera = new THREE.PerspectiveCamera(60, 16 / 9, 0.8, 9000);

  // Lighting
  const hemi = new THREE.HemisphereLight(0xaad5ff, 0x566444, 0.85);
  scene.add(hemi);
  const sun = new THREE.DirectionalLight(0xfff5dc, 1.35);
  sun.position.set(1600, 2100, -2400);
  scene.add(sun);

  // Sky, stars, clouds
  const sky = makeSkyDome();
  scene.add(sky);
  const stars = buildStars(terrain.seed);
  scene.add(stars);
  const clouds = buildClouds(terrain.seed);
  scene.add(clouds.group);

  // Terrain, water lakes, forest, airport
  const terrainMesh = buildTerrainMesh(terrain);
  scene.add(terrainMesh);

  const waterTex = makeWaterTexture();
  const waterMat = new THREE.MeshPhongMaterial({
    map: waterTex,
    color: 0xffffff,
    emissive: 0x05223c,
    specular: 0xaee4ff,
    shininess: 110,
    transparent: true,
    opacity: 0.92,
  });
  const waterMesh = new THREE.Mesh(new THREE.PlaneGeometry(WORLD.half * 2, WORLD.half * 2), waterMat);
  waterMesh.rotation.x = -Math.PI / 2;
  waterMesh.position.y = WORLD.waterY;
  scene.add(waterMesh);

  const forestGroup = buildForest(terrain);
  scene.add(forestGroup);

  const airport = buildAirport();
  scene.add(airport.group);

  // Hero aircraft + soft ground shadow
  const tanker = buildAirTanker();
  scene.add(tanker.root);

  const shadowTex = makeRadialTexture([
    [0, 'rgba(0,0,0,0.45)'],
    [0.55, 'rgba(0,0,0,0.22)'],
    [1, 'rgba(0,0,0,0)'],
  ]);
  const shadow = new THREE.Mesh(
    new THREE.PlaneGeometry(24, 24),
    new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, depthWrite: false }),
  );
  shadow.rotation.x = -Math.PI / 2;
  scene.add(shadow);

  // Golden objective ring + ground impact reticle
  const ring = buildTargetRing();
  scene.add(ring.group);

  const reticleMat = new THREE.MeshBasicMaterial({
    color: 0x58e6ff, transparent: true, opacity: 0.72, side: THREE.DoubleSide, depthWrite: false,
  });
  const reticle = new THREE.Mesh(new THREE.RingGeometry(14, 18.5, 28), reticleMat);
  reticle.rotation.x = -Math.PI / 2;
  reticle.visible = false;
  scene.add(reticle);

  // Fire & smoke sprites pool
  const flameTex = makeFlameTexture();
  const smokeTex = makeRadialTexture([
    [0, 'rgba(52, 50, 48, 0.78)'],
    [0.5, 'rgba(72, 68, 64, 0.45)'],
    [1, 'rgba(90, 88, 86, 0)'],
  ]);
  const steamTex = makeRadialTexture([
    [0, 'rgba(235, 248, 255, 0.72)'],
    [0.55, 'rgba(220, 240, 255, 0.32)'],
    [1, 'rgba(220, 240, 255, 0)'],
  ]);

  const fireGroup = new THREE.Group();
  scene.add(fireGroup);
  let fireNodes = [];

  // Falling water packets (instanced spheres/streaks)
  const MAX_DROPS = 320;
  const dropGeo = new THREE.SphereGeometry(2.6, 6, 5);
  const dropMat = new THREE.MeshBasicMaterial({ color: 0xc8f0ff, transparent: true, opacity: 0.86 });
  const dropMesh = new THREE.InstancedMesh(dropGeo, dropMat, MAX_DROPS);
  dropMesh.count = 0;
  dropMesh.frustumCulled = false;
  scene.add(dropMesh);

  // Lake-scooping spray wake & impact steam puffs
  const MAX_PUFFS = 120;
  const puffSprites = [];
  const puffState = [];
  for (let i = 0; i < MAX_PUFFS; i += 1) {
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({
      map: steamTex, transparent: true, opacity: 0, depthWrite: false,
    }));
    sp.visible = false;
    scene.add(sp);
    puffSprites.push(sp);
    puffState.push({ life: 0, maxLife: 1, vx: 0, vy: 0, vz: 0, s0: 4, s1: 18 });
  }
  let puffCursor = 0;
  function spawnPuff(x, y, z, vx, vy, vz, s0, s1, maxLife) {
    const sp = puffSprites[puffCursor];
    const st = puffState[puffCursor];
    puffCursor = (puffCursor + 1) % MAX_PUFFS;
    sp.position.set(x, y, z);
    sp.visible = true;
    st.life = maxLife;
    st.maxLife = maxLife;
    st.vx = vx; st.vy = vy; st.vz = vz;
    st.s0 = s0; st.s1 = s1;
  }

  let isNight = false;
  let camPos = new THREE.Vector3();
  let camLook = new THREE.Vector3();
  let camInit = false;
  let simTime = 0;
  const dummy = new THREE.Object3D();

  /** Build visual clusters for a mission's fire sites. */
  function setFires(fires) {
    while (fireGroup.children.length > 0) fireGroup.remove(fireGroup.children[0]);
    fireNodes = fires.map((f, idx) => {
      const g = new THREE.Group();
      g.position.set(f.x, f.y, f.z);

      // Scorched forest patch on ground
      const scorch = new THREE.Mesh(
        new THREE.CircleGeometry(WATER.fireRadius * 0.9, 20),
        new THREE.MeshLambertMaterial({ color: 0x1d1a18 }),
      );
      scorch.rotation.x = -Math.PI / 2;
      scorch.position.y = 0.6;
      g.add(scorch);

      // Cluster of animated glowing flame sprites
      const flames = [];
      const rand = createRandom(idx * 101 + 7);
      for (let k = 0; k < 18; k += 1) {
        const ang = rand() * Math.PI * 2;
        const rad = k === 0 ? 0 : (0.14 + rand() * 0.72) * WATER.fireRadius * 0.7;
        const sm = new THREE.SpriteMaterial({
          map: flameTex,
          blending: THREE.AdditiveBlending,
          transparent: true,
          depthWrite: false,
          color: k % 3 === 0 ? 0xffeb99 : 0xff7718,
        });
        const sp = new THREE.Sprite(sm);
        const baseScale = 24 + rand() * 24;
        sp.position.set(Math.cos(ang) * rad, baseScale * 0.48, Math.sin(ang) * rad);
        g.add(sp);
        flames.push({ sp, baseScale, phase: rand() * Math.PI * 2, x: sp.position.x, z: sp.position.z });
      }

      // Tall rising smoke column visible across the valley
      const smokes = [];
      for (let k = 0; k < 9; k += 1) {
        const sm = new THREE.SpriteMaterial({
          map: smokeTex, transparent: true, opacity: 0.65, depthWrite: false,
        });
        const sp = new THREE.Sprite(sm);
        g.add(sp);
        smokes.push({ sp, phase: k / 9, driftSeed: (rand() - 0.5) * 16 });
      }

      // Orange firelight glow
      const light = new THREE.PointLight(0xff7418, isNight ? 18 : 6, 260, 1.5);
      light.position.set(0, 18, 0);
      g.add(light);

      fireGroup.add(g);
      return { fire: f, group: g, flames, smokes, light };
    });
  }

  /** Switch atmosphere between bright daytime mountain forest and Night Blaze. */
  function setNight(night) {
    isNight = !!night;
    const u = sky.material.uniforms;
    if (isNight) {
      u.topColor.value.setHex(0x050b1a);
      u.midColor.value.setHex(0x101c36);
      u.botColor.value.setHex(0x1f2b46);
      u.sunDir.value.set(-0.35, 0.48, -0.8).normalize();
      u.sunColor.value.setHex(0xbfd8ff);
      u.sunGlow.value = 0.2;
      fog.color.setHex(0x162238);
      fog.density = 0.00024;
      hemi.color.setHex(0x3a5480);
      hemi.groundColor.setHex(0x161a1e);
      hemi.intensity = 0.68;
      sun.color.setHex(0x90b4e8);
      sun.intensity = 0.62;
      sun.position.set(-1400, 1900, -2400);
      waterMat.color.setHex(0x3a648a);
      clouds.mat.color.setHex(0x2d3b54);
      clouds.mat.opacity = 0.65;
      stars.visible = true;
      renderer.toneMappingExposure = 1.12;
    } else {
      u.topColor.value.setHex(0x286bc4);
      u.midColor.value.setHex(0x74b5eb);
      u.botColor.value.setHex(0xdceaf5);
      u.sunDir.value.set(0.45, 0.52, -0.72).normalize();
      u.sunColor.value.setHex(0xfff4cf);
      u.sunGlow.value = 0.48;
      fog.color.setHex(0xc8e1f4);
      fog.density = 0.00021;
      hemi.color.setHex(0xb2d8ff);
      hemi.groundColor.setHex(0x5c6848);
      hemi.intensity = 0.92;
      sun.color.setHex(0xfff5dc);
      sun.intensity = 1.42;
      sun.position.set(1600, 2100, -2400);
      waterMat.color.setHex(0xffffff);
      clouds.mat.color.setHex(0xf8fcff);
      clouds.mat.opacity = 0.9;
      stars.visible = false;
      renderer.toneMappingExposure = 1.08;
    }
    for (const node of fireNodes) node.light.intensity = isNight ? 20 : 6;
  }

  function resize(w, h) {
    const width = Math.max(1, w);
    const height = Math.max(1, h);
    renderer.setSize(width, height, false);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
  }

  function snapCamera() {
    camInit = false;
  }

  /** Render one frame from live game state. */
  function render(dt, plane, mission, firefight, wind, { titleMode = false } = {}) {
    const s = plane.state;
    simTime += dt;

    // ---- aircraft transform & control surfaces
    tanker.root.position.set(s.x, s.y, s.z);
    tanker.root.rotation.set(s.pitch, -s.heading, -s.roll);

    const propSpin = (s.flameout ? 2 : 12 + s.throttle * 34) * dt;
    tanker.props[0].rotation.z += propSpin;
    tanker.props[1].rotation.z -= propSpin;
    tanker.aileronL.rotation.x = clamp(s.roll * 0.55, -0.4, 0.4);
    tanker.aileronR.rotation.x = -clamp(s.roll * 0.55, -0.4, 0.4);
    tanker.elevator.rotation.x = clamp(-s.pitch * 0.45, -0.35, 0.35);
    const bayOpen = s.dropping ? 0.95 : 0;
    tanker.bayL.rotation.z = -bayOpen;
    tanker.bayR.rotation.z = bayOpen;
    tanker.gear.visible = s.onGround || s.agl < 45;
    tanker.beacon.visible = Math.sin(simTime * 7.5) > 0.1;
    tanker.headlight.intensity = (isNight || s.onGround) ? 14 : 0;

    // Ground shadow directly under aircraft
    const gH = Math.max(terrain.heightAt(s.x, s.z), 0);
    shadow.position.set(s.x, gH + 0.35, s.z);
    shadow.rotation.z = s.heading;
    const shScale = clamp(1.0 + s.agl * 0.015, 0.9, 2.8);
    shadow.scale.set(shScale, shScale, 1);
    shadow.material.opacity = clamp(0.65 - s.agl * 0.004, 0.05, 0.65);

    // Airport windsock & beacon
    airport.towerBeacon.material.color.setHex(Math.sin(simTime * 3.5) > 0 ? 0xffd24d : 0x664d14);
    if (wind && wind.speed > 0.4) {
      airport.windsock.rotation.y = Math.atan2(wind.x, wind.z);
    }

    // ---- golden objective ring
    const obj = mission && mission.objective;
    if (obj) {
      ring.group.visible = true;
      if (obj.type === 'land') {
        // Place the golden ring on final approach ahead of the runway
        const southApproach = s.z >= AIRPORT.z;
        const rz = AIRPORT.z + (southApproach ? AIRPORT.length / 2 + 120 : -AIRPORT.length / 2 - 120);
        ring.group.position.set(AIRPORT.x, AIRPORT.y + 34, rz);
        ring.group.rotation.set(0, 0, simTime * 0.6);
      } else {
        const bob = Math.sin(simTime * 2.2) * 3.5;
        ring.group.position.set(obj.x, obj.y + bob, obj.z);
        // Face the aircraft so the golden ring is always crisp and circular ahead
        const face = Math.atan2(s.x - obj.x, s.z - obj.z);
        ring.group.rotation.set(0, face, simTime * 0.55);
      }
      const distObj = Math.hypot(ring.group.position.x - s.x, ring.group.position.z - s.z);
      const rScale = clamp(0.95 + distObj / 2200, 0.95, 2.2);
      ring.group.scale.setScalar(rScale);
    } else {
      ring.group.visible = false;
    }

    // ---- water impact reticle when carrying water over land
    if (!s.onGround && s.water > 1 && obj && obj.type === 'fire' && s.agl < 260) {
      const imp = firefight.predictImpact(plane, wind);
      reticle.visible = imp.hit;
      reticle.position.set(imp.x, imp.y + 1.5, imp.z);
      const onFire = Math.hypot(imp.x - obj.fire.x, imp.z - obj.fire.z) < WATER.fireRadius;
      reticleMat.color.setHex(onFire ? 0x4bff7a : 0x58e6ff);
    } else {
      reticle.visible = false;
    }

    // ---- wildfires & drifting smoke
    const wx = wind ? wind.x : 0;
    const wz = wind ? wind.z : 0;
    for (const node of fireNodes) {
      const f = node.fire;
      const frac = f.out ? 0 : clamp(f.hp / f.maxHp, 0.18, 1);
      node.light.visible = !f.out;
      if (!f.out) {
        node.light.intensity = (isNight ? 20 : 7) * frac * (0.85 + 0.25 * Math.sin(simTime * 11 + f.seed));
      }
      for (const fl of node.flames) {
        fl.sp.visible = !f.out;
        if (f.out) continue;
        const flick = 0.8 + 0.32 * Math.sin(simTime * 9.5 + fl.phase) + 0.14 * Math.sin(simTime * 17 + fl.phase * 2);
        const sc = fl.baseScale * (0.45 + 0.65 * frac) * flick;
        fl.sp.scale.set(sc * 0.78, sc * 1.35, 1);
        fl.sp.position.set(
          fl.x + Math.sin(simTime * 5 + fl.phase) * 1.8 + wx * 0.22,
          sc * 0.52,
          fl.z + Math.cos(simTime * 4.5 + fl.phase) * 1.8 + wz * 0.22,
        );
      }
      for (const sm of node.smokes) {
        if (f.out) {
          sm.sp.visible = f.wet > 0;
          if (!sm.sp.visible) continue;
        } else {
          sm.sp.visible = true;
        }
        const age = (simTime * 0.16 + sm.phase) % 1;
        const h = 14 + age * (f.out ? 70 : 210 * (0.55 + 0.5 * frac));
        const sc = (18 + age * 68) * (f.out ? 0.55 : 0.6 + 0.5 * frac);
        sm.sp.scale.set(sc, sc, 1);
        sm.sp.position.set(
          wx * age * 11 + sm.driftSeed * age,
          h,
          wz * age * 11 - sm.driftSeed * 0.6 * age,
        );
        sm.sp.material.opacity = (f.out ? 0.25 : 0.68) * Math.sin(age * Math.PI);
      }
    }

    // ---- falling water droplets
    const drops = firefight.drops;
    const count = Math.min(drops.length, MAX_DROPS);
    dropMesh.count = count;
    for (let i = 0; i < count; i += 1) {
      const d = drops[i];
      dummy.position.set(d.x, d.y, d.z);
      dummy.scale.set(1.1, 1.8, 1.1);
      dummy.rotation.set(0, 0, 0);
      dummy.updateMatrix();
      dropMesh.setMatrixAt(i, dummy.matrix);
    }
    if (count > 0) dropMesh.instanceMatrix.needsUpdate = true;

    // ---- lake scooping spray & belly drop mist
    if (s.scooping) {
      spawnPuff(s.x - Math.sin(s.heading) * 6, 1.5, s.z + Math.cos(s.heading) * 6, -s.vx * 0.25, 4.5, -s.vz * 0.25, 4, 14, 0.8);
    }
    if (s.dropping) {
      spawnPuff(s.x - Math.sin(s.heading) * 2, s.y - 3.6, s.z + Math.cos(s.heading) * 2, s.vx * 0.45, -14, s.vz * 0.45, 3, 10, 0.65);
    }
    for (let i = 0; i < MAX_PUFFS; i += 1) {
      const st = puffState[i];
      if (st.life <= 0) continue;
      st.life -= dt;
      const sp = puffSprites[i];
      if (st.life <= 0) { sp.visible = false; continue; }
      const u = 1 - st.life / st.maxLife;
      sp.position.x += st.vx * dt;
      sp.position.y += st.vy * dt;
      sp.position.z += st.vz * dt;
      const sc = mix(st.s0, st.s1, u);
      sp.scale.set(sc, sc, 1);
      sp.material.opacity = (1 - u) * 0.65;
    }

    // ---- chase camera
    const fwdX = Math.sin(s.heading);
    const fwdZ = -Math.cos(s.heading);
    let wantPos;
    let wantLook;
    if (titleMode) {
      // Hero 3/4 rear-quarter framing on the runway with the full yellow tanker, hangar & valley ahead
      wantPos = new THREE.Vector3(s.x - 14.5, s.y + 8.6, s.z + 29.5);
      wantLook = new THREE.Vector3(s.x - 1.5, s.y + 3.2, s.z - 65);
    } else {
      const distBack = s.onGround ? 24 : 25 + clamp((s.speed - 45) * 0.08, 0, 5);
      const lift = s.onGround ? 7.4 : 8.2 - Math.sin(s.pitch) * 4.0;
      wantPos = new THREE.Vector3(
        s.x - fwdX * distBack,
        Math.max(s.y + lift, terrain.heightAt(s.x - fwdX * distBack, s.z - fwdZ * distBack) + 3.2),
        s.z - fwdZ * distBack,
      );
      wantLook = new THREE.Vector3(
        s.x + fwdX * 42,
        s.y + Math.sin(s.pitch) * 26 + 2.2,
        s.z + fwdZ * 42,
      );
    }

    if (!camInit) {
      camPos.copy(wantPos);
      camLook.copy(wantLook);
      camInit = true;
    } else {
      const k = 1 - Math.exp(-8 * dt);
      camPos.lerp(wantPos, k);
      camLook.lerp(wantLook, k);
    }
    camera.position.copy(camPos);
    camera.lookAt(camLook);
    // Gentle camera horizon tilt when banking
    if (!titleMode) {
      camera.rotation.z -= s.roll * 0.14;
    }
    const wantFov = titleMode ? 52 : 58 + clamp((s.speed - 40) * 0.12, 0, 10);
    if (Math.abs(camera.fov - wantFov) > 0.05) {
      camera.fov += (wantFov - camera.fov) * Math.min(1, 5 * dt);
      camera.updateProjectionMatrix();
    }

    sky.position.copy(camera.position);
    stars.position.copy(camera.position);

    renderer.render(scene, camera);
  }

  return { render, resize, setFires, setNight, snapCamera, spawnPuff };
}
