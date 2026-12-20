// All sound is synthesised with the Web Audio API at run time: a two-oscillator propeller drone
// that follows the throttle, filtered-noise wind, skimming and water-drop hiss, plus small
// synthesised cues (ring chime, fire-out jingle, warning beeps, touchdown thump, crash).
// There are no audio files anywhere in the game.

export function createAudio() {
  let ctx = null;
  let master = null;
  let muted = false;
  let nodes = null;
  let noiseBuffer = null;
  let beepAt = 0;

  function makeNoise() {
    const len = ctx.sampleRate * 2;
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    let last = 0;
    for (let i = 0; i < len; i += 1) {
      const white = Math.random() * 2 - 1;
      last = (last + 0.04 * white) / 1.04;      // slightly brown noise: softer than white
      data[i] = (white * 0.5 + last * 6);
    }
    return buf;
  }

  function loopNoise(freq, q, type = 'bandpass') {
    const src = ctx.createBufferSource();
    src.buffer = noiseBuffer;
    src.loop = true;
    const filter = ctx.createBiquadFilter();
    filter.type = type;
    filter.frequency.value = freq;
    filter.Q.value = q;
    const gain = ctx.createGain();
    gain.gain.value = 0;
    src.connect(filter).connect(gain).connect(master);
    src.start();
    return { src, filter, gain };
  }

  /** Browsers only allow sound after a user gesture: call this from a key press or click. */
  function unlock() {
    if (ctx) {
      if (ctx.state === 'suspended') ctx.resume();
      return;
    }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    try {
      ctx = new AC();
    } catch {
      return;
    }
    master = ctx.createGain();
    master.gain.value = muted ? 0 : 0.8;
    const comp = ctx.createDynamicsCompressor();
    master.connect(comp).connect(ctx.destination);
    noiseBuffer = makeNoise();

    // propeller drone
    const engGain = ctx.createGain();
    engGain.gain.value = 0;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 500;
    const o1 = ctx.createOscillator();
    o1.type = 'sawtooth';
    const o2 = ctx.createOscillator();
    o2.type = 'square';
    const o3 = ctx.createOscillator();
    o3.type = 'sawtooth';
    const g2 = ctx.createGain(); g2.gain.value = 0.35;
    const g3 = ctx.createGain(); g3.gain.value = 0.5;
    o1.connect(lp); o2.connect(g2).connect(lp); o3.connect(g3).connect(lp);
    const trem = ctx.createGain();
    trem.gain.value = 1;
    const lfo = ctx.createOscillator();
    lfo.type = 'sine';
    const lfoDepth = ctx.createGain();
    lfoDepth.gain.value = 0.22;
    lfo.connect(lfoDepth).connect(trem.gain);
    lp.connect(trem).connect(engGain).connect(master);
    [o1, o2, o3, lfo].forEach((o) => o.start());

    nodes = {
      engGain, lp, o1, o2, o3, lfo,
      wind: loopNoise(900, 0.5),
      scoop: loopNoise(1700, 0.8),
      drop: loopNoise(520, 0.6),
      fire: loopNoise(2500, 0.4, 'highpass'),
    };
  }

  function tone(freq, start, dur, { type = 'triangle', gain = 0.2, slideTo = null } = {}) {
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, ctx.currentTime + start);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, ctx.currentTime + start + dur);
    g.gain.setValueAtTime(0.0001, ctx.currentTime + start);
    g.gain.exponentialRampToValueAtTime(gain, ctx.currentTime + start + 0.015);
    g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + start + dur);
    o.connect(g).connect(master);
    o.start(ctx.currentTime + start);
    o.stop(ctx.currentTime + start + dur + 0.05);
  }

  function burst(dur, freq, gain, type = 'lowpass') {
    const src = ctx.createBufferSource();
    src.buffer = noiseBuffer;
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.frequency.setValueAtTime(freq, ctx.currentTime);
    f.frequency.exponentialRampToValueAtTime(Math.max(60, freq * 0.1), ctx.currentTime + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(gain, ctx.currentTime);
    g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + dur);
    src.connect(f).connect(g).connect(master);
    src.start();
    src.stop(ctx.currentTime + dur + 0.05);
  }

  const cues = {
    ring: () => { tone(880, 0, 0.18, { gain: 0.14 }); tone(1320, 0.07, 0.25, { gain: 0.12 }); },
    fireOut: () => {
      [523, 659, 784, 1047].forEach((f, i) => tone(f, i * 0.09, 0.4, { gain: 0.17 }));
      burst(0.6, 5000, 0.12, 'highpass');
    },
    scoopStart: () => burst(0.35, 2400, 0.18, 'bandpass'),
    touchdown: () => { tone(90, 0, 0.3, { type: 'sine', gain: 0.5, slideTo: 40 }); burst(0.25, 900, 0.25); },
    liftoff: () => tone(300, 0, 0.5, { type: 'sine', gain: 0.07, slideTo: 520 }),
    crash: () => { burst(1.4, 2200, 0.7); tone(120, 0, 1.2, { type: 'sawtooth', gain: 0.3, slideTo: 30 }); },
    complete: () => [523, 659, 784, 1047, 1319].forEach((f, i) => tone(f, i * 0.12, 0.6, { gain: 0.16 })),
    click: () => tone(660, 0, 0.08, { type: 'square', gain: 0.07 }),
    empty: () => { tone(300, 0, 0.25, { type: 'square', gain: 0.1, slideTo: 150 }); },
    flameout: () => tone(200, 0, 1.0, { type: 'sawtooth', gain: 0.2, slideTo: 40 }),
  };

  function play(name) {
    if (!ctx || muted || !cues[name]) return;
    cues[name]();
  }

  /** Per-frame: `v` has throttle, speed, scooping, dropping, warn, fires (count burning near), playing. */
  function update(v) {
    if (!ctx || !nodes) return;
    const t = ctx.currentTime;
    const set = (param, value, tc = 0.08) => param.setTargetAtTime(value, t, tc);
    const thr = v.playing ? v.throttle : 0.1;
    const base = 46 + thr * 52 + (v.fuelOut ? -30 : 0);
    set(nodes.o1.frequency, base);
    set(nodes.o2.frequency, base * 1.504);
    set(nodes.o3.frequency, base * 0.997 * 2);
    set(nodes.lfo.frequency, 14 + thr * 22);
    set(nodes.lp.frequency, 380 + thr * 900);
    set(nodes.engGain.gain, v.silent ? 0 : (v.fuelOut ? 0.03 : 0.07 + thr * 0.09));
    set(nodes.wind.gain.gain, v.silent ? 0 : Math.min(0.22, (v.speed / 120) ** 2 * 0.26));
    set(nodes.wind.filter.frequency, 400 + v.speed * 9);
    set(nodes.scoop.gain.gain, v.scooping ? 0.28 : 0);
    set(nodes.drop.gain.gain, v.dropping ? 0.34 : 0, 0.05);
    set(nodes.fire.gain.gain, v.silent ? 0 : Math.min(0.06, v.nearFire * 0.06), 0.3);
    if (v.warn && t > beepAt && !muted) {
      beepAt = t + (v.warn === 2 ? 0.28 : 0.55);
      tone(v.warn === 2 ? 1180 : 820, 0, 0.12, { type: 'square', gain: 0.08 });
    }
  }

  function setMuted(m) {
    muted = m;
    if (master) master.gain.value = muted ? 0 : 0.8;
  }

  return { unlock, play, update, setMuted, toggleMute: () => { setMuted(!muted); return muted; }, isMuted: () => muted };
}
