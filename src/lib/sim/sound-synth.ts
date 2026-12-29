import type { SoundMix } from "./sound-mix.ts";

/** Deterministic PRNG (Mulberry32) so noise buffers are smooth and reproducible. */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Create a seamless loopable noise buffer (pink or brown) with crossfaded edges to prevent clicks.
 */
export function createNoiseBuffer(
  ctx: BaseAudioContext,
  kind: "pink" | "brown",
  seconds = 4,
  seed = 1337,
): AudioBuffer {
  const sr = ctx.sampleRate;
  const len = Math.max(1, Math.floor(sr * seconds));
  const extra = Math.floor(sr * 0.25);
  const total = len + extra;
  const raw = new Float32Array(total);
  const rand = mulberry32(seed);

  if (kind === "brown") {
    let last = 0;
    for (let i = 0; i < total; i += 1) {
      const white = rand() * 2 - 1;
      last = (last + 0.025 * white) / 1.025;
      raw[i] = last * 3.2;
    }
  } else {
    // Paul Kellet's refined pink noise filter
    let b0 = 0,
      b1 = 0,
      b2 = 0,
      b3 = 0,
      b4 = 0,
      b5 = 0,
      b6 = 0;
    for (let i = 0; i < total; i += 1) {
      const white = rand() * 2 - 1;
      b0 = 0.99886 * b0 + white * 0.0555179;
      b1 = 0.99332 * b1 + white * 0.0750759;
      b2 = 0.969 * b2 + white * 0.153852;
      b3 = 0.8665 * b3 + white * 0.3104856;
      b4 = 0.55 * b4 + white * 0.5329522;
      b5 = -0.7616 * b5 - white * 0.016898;
      raw[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.11;
      b6 = white * 0.115926;
    }
  }

  // Seamless loop crossfade over the first `extra` samples
  const buf = ctx.createBuffer(1, len, sr);
  const out = buf.getChannelData(0);
  for (let i = 0; i < len; i += 1) {
    if (i < extra) {
      const fade = i / extra;
      out[i] = raw[i]! * fade + raw[len + i]! * (1 - fade);
    } else {
      out[i] = raw[i]!;
    }
  }
  return buf;
}

export type AmbienceBeds = {
  applyMix: (mix: SoundMix, atTime: number, rampSec?: number, offline?: boolean) => void;
  stop: (atTime?: number) => void;
};

/**
 * Build all continuous ambient sound beds routed into `dest`.
 * Works identically on live AudioContext and OfflineAudioContext.
 */
export function createAmbienceBeds(
  ctx: BaseAudioContext,
  dest: AudioNode,
  startAt = 0,
): AmbienceBeds {
  const pink = createNoiseBuffer(ctx, "pink", 4, 101);
  const brown = createNoiseBuffer(ctx, "brown", 4, 202);
  const stoppables: AudioScheduledSourceNode[] = [];

  const loopNoise = (buf: AudioBuffer, offset = 0) => {
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.loop = true;
    src.start(startAt, offset % buf.duration);
    stoppables.push(src);
    return src;
  };

  // 1. Rooftop wind + distant city hum
  const windGain = ctx.createGain();
  windGain.gain.setValueAtTime(0.0001, startAt);
  const windFilter = ctx.createBiquadFilter();
  windFilter.type = "lowpass";
  windFilter.frequency.setValueAtTime(270, startAt);
  windFilter.Q.setValueAtTime(0.7, startAt);
  const windLfo = ctx.createOscillator();
  windLfo.type = "sine";
  windLfo.frequency.setValueAtTime(0.11, startAt);
  const windLfoGain = ctx.createGain();
  windLfoGain.gain.setValueAtTime(95, startAt);
  windLfo.connect(windLfoGain).connect(windFilter.frequency);
  windLfo.start(startAt);
  stoppables.push(windLfo);
  loopNoise(brown, 0.2).connect(windFilter).connect(windGain).connect(dest);

  const cityHumGain = ctx.createGain();
  cityHumGain.gain.setValueAtTime(0.0001, startAt);
  const cityHumFilter = ctx.createBiquadFilter();
  cityHumFilter.type = "lowpass";
  cityHumFilter.frequency.setValueAtTime(190, startAt);
  for (const [freq, amp] of [
    [62, 0.65],
    [124, 0.28],
  ] as const) {
    const o = ctx.createOscillator();
    o.type = "sine";
    o.frequency.setValueAtTime(freq, startAt);
    const g = ctx.createGain();
    g.gain.setValueAtTime(amp, startAt);
    o.connect(g).connect(cityHumFilter);
    o.start(startAt);
    stoppables.push(o);
  }
  cityHumFilter.connect(cityHumGain).connect(dest);

  // 2. Street traffic rumble
  const trafficGain = ctx.createGain();
  trafficGain.gain.setValueAtTime(0.0001, startAt);
  const trafficLow = ctx.createBiquadFilter();
  trafficLow.type = "bandpass";
  trafficLow.frequency.setValueAtTime(115, startAt);
  trafficLow.Q.setValueAtTime(0.85, startAt);
  loopNoise(brown, 1.3).connect(trafficLow).connect(trafficGain);
  const trafficHiss = ctx.createBiquadFilter();
  trafficHiss.type = "bandpass";
  trafficHiss.frequency.setValueAtTime(520, startAt);
  trafficHiss.Q.setValueAtTime(1.1, startAt);
  const trafficHissGain = ctx.createGain();
  trafficHissGain.gain.setValueAtTime(0.18, startAt);
  loopNoise(pink, 0.7).connect(trafficHiss).connect(trafficHissGain).connect(trafficGain);
  trafficGain.connect(dest);

  // 3. Street chatter / pedestrian presence
  const streetGain = ctx.createGain();
  streetGain.gain.setValueAtTime(0.0001, startAt);
  const streetFilter = ctx.createBiquadFilter();
  streetFilter.type = "bandpass";
  streetFilter.frequency.setValueAtTime(860, startAt);
  streetFilter.Q.setValueAtTime(1.0, startAt);
  const streetLfo = ctx.createOscillator();
  streetLfo.frequency.setValueAtTime(0.42, startAt);
  const streetLfoGain = ctx.createGain();
  streetLfoGain.gain.setValueAtTime(140, startAt);
  streetLfo.connect(streetLfoGain).connect(streetFilter.frequency);
  streetLfo.start(startAt);
  stoppables.push(streetLfo);
  loopNoise(pink, 2.1).connect(streetFilter).connect(streetGain).connect(dest);

  // 4. Harbor lapping water & breeze
  const harborGain = ctx.createGain();
  harborGain.gain.setValueAtTime(0.0001, startAt);
  const harborFilter = ctx.createBiquadFilter();
  harborFilter.type = "bandpass";
  harborFilter.frequency.setValueAtTime(420, startAt);
  harborFilter.Q.setValueAtTime(0.75, startAt);
  const waveLfo = ctx.createOscillator();
  waveLfo.frequency.setValueAtTime(0.17, startAt);
  const waveLfoGain = ctx.createGain();
  waveLfoGain.gain.setValueAtTime(150, startAt);
  waveLfo.connect(waveLfoGain).connect(harborFilter.frequency);
  waveLfo.start(startAt);
  stoppables.push(waveLfo);
  loopNoise(pink, 3.0).connect(harborFilter).connect(harborGain).connect(dest);

  // 5. Factory / automated district machine hum
  const industryGain = ctx.createGain();
  industryGain.gain.setValueAtTime(0.0001, startAt);
  const indFilter = ctx.createBiquadFilter();
  indFilter.type = "lowpass";
  indFilter.frequency.setValueAtTime(260, startAt);
  indFilter.Q.setValueAtTime(1.2, startAt);
  for (const [freq, type, amp] of [
    [55, "sawtooth", 0.35],
    [110, "triangle", 0.42],
    [165, "sine", 0.2],
  ] as const) {
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(freq, startAt);
    const g = ctx.createGain();
    g.gain.setValueAtTime(amp, startAt);
    o.connect(g).connect(indFilter);
    o.start(startAt);
    stoppables.push(o);
  }
  indFilter.connect(industryGain).connect(dest);

  // 6. Park fountain shimmer
  const fountainGain = ctx.createGain();
  fountainGain.gain.setValueAtTime(0.0001, startAt);
  const fountainFilter = ctx.createBiquadFilter();
  fountainFilter.type = "bandpass";
  fountainFilter.frequency.setValueAtTime(2100, startAt);
  fountainFilter.Q.setValueAtTime(1.3, startAt);
  loopNoise(pink, 1.8).connect(fountainFilter).connect(fountainGain).connect(dest);

  // 7. Protest crowd noise & rhythmic chant swell
  const protestGain = ctx.createGain();
  protestGain.gain.setValueAtTime(0.0001, startAt);
  const protestChantMod = ctx.createGain();
  protestChantMod.gain.setValueAtTime(0.75, startAt);
  const chantLfo = ctx.createOscillator();
  chantLfo.type = "sine";
  chantLfo.frequency.setValueAtTime(1.65, startAt);
  const chantDepth = ctx.createGain();
  chantDepth.gain.setValueAtTime(0.22, startAt);
  chantLfo.connect(chantDepth).connect(protestChantMod.gain);
  chantLfo.start(startAt);
  stoppables.push(chantLfo);

  // Crowd murmur: wider bands than before so the voices keep their energy instead of being
  // filtered down to a faint hiss, plus a low rumble of a big gathering.
  const protestNoise = loopNoise(pink, 0.5);
  for (const [freq, q, amp] of [
    [420, 1.1, 0.95],
    [900, 1.2, 0.8],
    [1700, 1.3, 0.42],
  ] as const) {
    const bp = ctx.createBiquadFilter();
    bp.type = "bandpass";
    bp.frequency.setValueAtTime(freq, startAt);
    bp.Q.setValueAtTime(q, startAt);
    const g = ctx.createGain();
    g.gain.setValueAtTime(amp, startAt);
    protestNoise.connect(bp).connect(g).connect(protestChantMod);
  }
  const protestRumble = ctx.createBiquadFilter();
  protestRumble.type = "bandpass";
  protestRumble.frequency.setValueAtTime(180, startAt);
  protestRumble.Q.setValueAtTime(0.9, startAt);
  const protestRumbleGain = ctx.createGain();
  protestRumbleGain.gain.setValueAtTime(0.5, startAt);
  loopNoise(brown, 2.6).connect(protestRumble).connect(protestRumbleGain).connect(protestChantMod);
  protestChantMod.connect(protestGain).connect(dest);

  function ramp(
    param: AudioParam,
    target: number,
    atTime: number,
    rampSec: number,
    offline: boolean,
  ) {
    const safe = Math.max(0.0001, target);
    if (offline) {
      param.linearRampToValueAtTime(safe, atTime + rampSec);
    } else {
      param.setTargetAtTime(safe, atTime, Math.max(0.04, rampSec * 0.35));
    }
  }

  function applyMix(mix: SoundMix, atTime: number, rampSec = 0.45, offline = false) {
    ramp(windGain.gain, mix.rooftop * 0.24, atTime, rampSec, offline);
    ramp(cityHumGain.gain, mix.rooftop * 0.055, atTime, rampSec, offline);
    ramp(trafficGain.gain, mix.traffic * 0.34, atTime, rampSec, offline);
    ramp(streetGain.gain, mix.street * 0.095, atTime, rampSec, offline);
    ramp(harborGain.gain, mix.harbor * 0.16, atTime, rampSec, offline);
    ramp(industryGain.gain, mix.industry * 0.075, atTime, rampSec, offline);
    ramp(fountainGain.gain, mix.waterShort ? 0 : mix.park * 0.06, atTime, rampSec, offline);
    ramp(protestGain.gain, mix.protest * PROTEST_BED_GAIN, atTime, rampSec, offline);
    const chantRate = mix.protestTier >= 3 ? 2.05 : mix.protestTier === 2 ? 1.75 : 1.45;
    if (offline) {
      chantLfo.frequency.setValueAtTime(chantRate, atTime);
    } else {
      chantLfo.frequency.setTargetAtTime(chantRate, atTime, 0.3);
    }
  }

  function stop(atTime = ctx.currentTime) {
    for (const s of stoppables) {
      try {
        s.stop(atTime);
      } catch {
        // already stopped
      }
    }
  }

  return { applyMix, stop };
}

// ---------- One-shot ambient sounds ----------

/** Warm dual-tone car honk ("beep" or "beep-beep"). */
export function triggerHonk(
  ctx: BaseAudioContext,
  dest: AudioNode,
  t: number,
  intensity = 0.6,
  variant = 0,
) {
  const pairs: readonly [number, number][] = [
    [392, 493.88],
    [349.23, 440],
    [415.3, 523.25],
  ];
  const [f1, f2] = pairs[Math.abs(variant) % pairs.length]!;
  const isDouble = variant % 3 !== 2;
  const pulses = isDouble ? [0, 0.19] : [0];
  const lp = ctx.createBiquadFilter();
  lp.type = "lowpass";
  lp.frequency.setValueAtTime(1250, t);
  lp.connect(dest);

  const vol = 0.055 * Math.min(1, Math.max(0.2, intensity));
  for (const offset of pulses) {
    const start = t + offset;
    const dur = isDouble ? 0.13 : 0.24;
    for (const freq of [f1, f2]) {
      const o = ctx.createOscillator();
      o.type = "sawtooth";
      o.frequency.setValueAtTime(freq, start);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, start);
      g.gain.linearRampToValueAtTime(vol, start + 0.015);
      g.gain.setValueAtTime(vol * 0.9, start + dur - 0.03);
      g.gain.exponentialRampToValueAtTime(0.0001, start + dur);
      o.connect(g).connect(lp);
      o.start(start);
      o.stop(start + dur + 0.02);
    }
  }
}

/** Deep harbor ship foghorn. */
export function triggerShipHorn(
  ctx: BaseAudioContext,
  dest: AudioNode,
  t: number,
  intensity = 0.7,
) {
  const lp = ctx.createBiquadFilter();
  lp.type = "lowpass";
  lp.frequency.setValueAtTime(420, t);
  lp.connect(dest);

  const vol = 0.08 * Math.min(1, Math.max(0.25, intensity));
  const dur = 1.95;
  for (const [freq, mult, type] of [
    [110, 1, "sawtooth"],
    [164.81, 0.55, "triangle"],
    [220, 0.25, "sine"],
  ] as const) {
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    o.frequency.linearRampToValueAtTime(freq * 0.985, t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(vol * mult, t + 0.35);
    g.gain.setValueAtTime(vol * mult * 0.9, t + dur - 0.55);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(lp);
    o.start(t);
    o.stop(t + dur + 0.05);
  }
}

/** Expressive coastal seagull call (2-3 soft gliding cries). */
export function triggerGull(
  ctx: BaseAudioContext,
  dest: AudioNode,
  t: number,
  intensity = 0.65,
  variant = 0,
) {
  const bp = ctx.createBiquadFilter();
  bp.type = "bandpass";
  bp.frequency.setValueAtTime(1900, t);
  bp.Q.setValueAtTime(1.4, t);
  bp.connect(dest);

  const calls = variant % 2 === 0 ? [0, 0.42] : [0, 0.36, 0.74];
  const baseVol = 0.042 * Math.min(1, Math.max(0.25, intensity));

  calls.forEach((off, idx) => {
    const start = t + off;
    const dur = 0.28 + (idx === 0 ? 0.05 : 0);
    const o = ctx.createOscillator();
    o.type = "triangle";
    const peak = 2150 + ((variant * 137 + idx * 90) % 360);
    o.frequency.setValueAtTime(peak * 0.78, start);
    o.frequency.exponentialRampToValueAtTime(peak, start + dur * 0.32);
    o.frequency.exponentialRampToValueAtTime(peak * 0.62, start + dur);

    // Subtle vibrato for organic gull tone
    const vib = ctx.createOscillator();
    vib.frequency.setValueAtTime(18, start);
    const vibG = ctx.createGain();
    vibG.gain.setValueAtTime(42, start);
    vib.connect(vibG).connect(o.frequency);
    vib.start(start);
    vib.stop(start + dur + 0.02);

    const g = ctx.createGain();
    const v = baseVol * (1 - idx * 0.18);
    g.gain.setValueAtTime(0.0001, start);
    g.gain.linearRampToValueAtTime(v, start + 0.045);
    g.gain.exponentialRampToValueAtTime(0.0001, start + dur);
    o.connect(g).connect(bp);
    o.start(start);
    o.stop(start + dur + 0.03);
  });
}

/** Gentle park songbird chirp (2-3 airy melodic notes). */
export function triggerBird(
  ctx: BaseAudioContext,
  dest: AudioNode,
  t: number,
  intensity = 0.65,
  variant = 0,
  daylight = 1,
) {
  if (daylight <= 0) return;
  const motifs: readonly [number, number, number][][] = [
    [
      [0, 2650, 3250],
      [0.12, 3100, 2780],
      [0.25, 2900, 3550],
    ],
    [
      [0, 2400, 2950],
      [0.15, 2950, 2550],
    ],
    [
      [0, 3100, 3650],
      [0.1, 3500, 3200],
      [0.22, 3300, 3800],
    ],
  ];
  const notes = motifs[Math.abs(variant) % motifs.length]!;
  const vol = 0.032 * Math.min(1, Math.max(0.25, intensity)) * Math.min(1, daylight);

  for (const [off, f0, f1] of notes) {
    const start = t + off;
    const dur = 0.095;
    const o = ctx.createOscillator();
    o.type = "sine";
    o.frequency.setValueAtTime(f0, start);
    o.frequency.exponentialRampToValueAtTime(f1, start + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, start);
    g.gain.linearRampToValueAtTime(vol, start + 0.014);
    g.gain.exponentialRampToValueAtTime(0.0001, start + dur);
    o.connect(g).connect(dest);
    o.start(start);
    o.stop(start + dur + 0.02);
  }
}

/** Construction metallic clanking (2-3 rhythmic strikes). */
export function triggerClank(
  ctx: BaseAudioContext,
  dest: AudioNode,
  t: number,
  intensity = 0.6,
  variant = 0,
) {
  const hits = variant % 2 === 0 ? [0, 0.24] : [0, 0.21, 0.43];
  const vol = 0.038 * Math.min(1, Math.max(0.25, intensity));
  const partials = [440, 825, 1310, 1980];

  hits.forEach((off, idx) => {
    const start = t + off;
    const shift = 1 + ((variant + idx) % 3) * 0.04;
    for (let i = 0; i < partials.length; i += 1) {
      const o = ctx.createOscillator();
      o.type = "triangle";
      o.frequency.setValueAtTime(partials[i]! * shift, start);
      const g = ctx.createGain();
      const amp = vol / (i + 1);
      const decay = 0.095 / (1 + i * 0.35);
      g.gain.setValueAtTime(0.0001, start);
      g.gain.linearRampToValueAtTime(amp, start + 0.004);
      g.gain.exponentialRampToValueAtTime(0.0001, start + decay);
      o.connect(g).connect(dest);
      o.start(start);
      o.stop(start + decay + 0.02);
    }
  });
}

/** Subtle pavement footsteps when zoomed in close to walkers. */
export function triggerFootsteps(
  ctx: BaseAudioContext,
  dest: AudioNode,
  t: number,
  noiseBuf: AudioBuffer,
  intensity = 0.5,
) {
  const vol = 0.035 * Math.min(1, Math.max(0.2, intensity));
  for (let i = 0; i < 4; i += 1) {
    const start = t + i * 0.32;
    const src = ctx.createBufferSource();
    src.buffer = noiseBuf;
    const bp = ctx.createBiquadFilter();
    bp.type = "bandpass";
    bp.frequency.setValueAtTime(620 + (i % 2) * 90, start);
    bp.Q.setValueAtTime(1.8, start);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, start);
    g.gain.linearRampToValueAtTime(vol, start + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, start + 0.045);
    src.connect(bp).connect(g).connect(dest);
    src.start(start, (i * 0.37) % noiseBuf.duration, 0.06);
  }
}

/** Level of the continuous protest crowd bed at mix.protest = 1. */
export const PROTEST_BED_GAIN = 0.62;

/**
 * One shouted syllable of a crowd chant: a buzzy voice tone shaped by vowel formants,
 * doubled slightly off-pitch so it sounds like many people shouting together.
 */
function chantSyllable(
  ctx: BaseAudioContext,
  dest: AudioNode,
  start: number,
  dur: number,
  f0: number,
  vol: number,
  formants: readonly [number, number],
) {
  const env = ctx.createGain();
  env.gain.setValueAtTime(0.0001, start);
  env.gain.linearRampToValueAtTime(vol, start + 0.035);
  env.gain.setValueAtTime(vol, start + dur * 0.55);
  env.gain.exponentialRampToValueAtTime(0.0001, start + dur);
  env.connect(dest);
  for (const [formant, amp] of [
    [formants[0], 1.0],
    [formants[1], 0.55],
  ] as const) {
    const bp = ctx.createBiquadFilter();
    bp.type = "bandpass";
    bp.frequency.setValueAtTime(formant, start);
    bp.Q.setValueAtTime(2.2, start);
    const fg = ctx.createGain();
    fg.gain.setValueAtTime(amp, start);
    bp.connect(fg).connect(env);
    for (const detune of [0.985, 1.018]) {
      const o = ctx.createOscillator();
      o.type = "sawtooth";
      o.frequency.setValueAtTime(f0 * detune * 1.06, start);
      o.frequency.linearRampToValueAtTime(f0 * detune * 0.94, start + dur);
      o.connect(bp);
      o.start(start);
      o.stop(start + dur + 0.03);
    }
  }
}

/**
 * Rhythmic protest crowd chant burst: three shouted syllables over a breathy crowd shout,
 * plus a muffled drum thump for tier 2 and up.
 */
export function triggerProtestChantBurst(
  ctx: BaseAudioContext,
  dest: AudioNode,
  t: number,
  noiseBuf: AudioBuffer,
  intensity = 0.7,
  tier = 2,
) {
  const beats = [0, 0.42, 0.84];
  const level = Math.min(1, Math.max(0.3, intensity));
  const shoutVol = 0.34 * level;
  const voiceVol = 0.2 * level;
  // "Hey, hey!" style: first two syllables open, the third a touch higher.
  const pitches = [196, 196, 220];
  const vowels: readonly [number, number][] = [
    [620, 1750],
    [620, 1750],
    [520, 1850],
  ];

  for (const [i, off] of beats.entries()) {
    const start = t + off;
    const src = ctx.createBufferSource();
    src.buffer = noiseBuf;
    const f1 = ctx.createBiquadFilter();
    f1.type = "bandpass";
    f1.frequency.setValueAtTime(700, start);
    f1.frequency.linearRampToValueAtTime(1050, start + 0.14);
    f1.Q.setValueAtTime(1.2, start);

    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, start);
    g.gain.linearRampToValueAtTime(shoutVol, start + 0.05);
    g.gain.exponentialRampToValueAtTime(0.0001, start + 0.32);
    src.connect(f1).connect(g).connect(dest);
    src.start(start, (off * 1.3) % noiseBuf.duration, 0.36);

    chantSyllable(ctx, dest, start, 0.3, pitches[i]!, voiceVol, vowels[i]!);

    if (tier >= 2) {
      const drum = ctx.createOscillator();
      drum.type = "sine";
      drum.frequency.setValueAtTime(112, start);
      drum.frequency.exponentialRampToValueAtTime(58, start + 0.16);
      const dg = ctx.createGain();
      const dVol = level * (tier >= 3 ? 0.34 : 0.24);
      dg.gain.setValueAtTime(0.0001, start);
      dg.gain.linearRampToValueAtTime(dVol, start + 0.01);
      dg.gain.exponentialRampToValueAtTime(0.0001, start + 0.2);
      drum.connect(dg).connect(dest);
      drum.start(start);
      drum.stop(start + 0.22);
    }
  }
}

// ---------- Game moment effects ----------

function bellNote(
  ctx: BaseAudioContext,
  dest: AudioNode,
  t: number,
  freq: number,
  dur: number,
  vol: number,
  bright = 0.85,
) {
  const partials: readonly [number, number, number][] = [
    [1, 1, 1],
    [2, 0.24 * bright, 0.55],
    [3.01, 0.08 * bright, 0.32],
  ];
  for (const [mult, amp, decay] of partials) {
    const o = ctx.createOscillator();
    o.type = "sine";
    o.frequency.setValueAtTime(freq * mult, t);
    const g = ctx.createGain();
    const d = dur * decay;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, vol * amp), t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t + d);
    o.connect(g).connect(dest);
    o.start(t);
    o.stop(t + d + 0.03);
  }
}

/** Soft, tactile button click. */
export function playClickSynth(ctx: BaseAudioContext, dest: AudioNode, t: number) {
  const o = ctx.createOscillator();
  o.type = "triangle";
  o.frequency.setValueAtTime(760, t);
  o.frequency.exponentialRampToValueAtTime(360, t + 0.032);
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.linearRampToValueAtTime(0.065, t + 0.004);
  g.gain.exponentialRampToValueAtTime(0.0001, t + 0.038);
  o.connect(g).connect(dest);
  o.start(t);
  o.stop(t + 0.045);
}

/** Warm ledger-turn sound when "Simulating city-state" starts. */
export function playAdvanceStartSynth(ctx: BaseAudioContext, dest: AudioNode, t: number) {
  // Subtle low mechanical thump
  const thump = ctx.createOscillator();
  thump.type = "sine";
  thump.frequency.setValueAtTime(160, t);
  thump.frequency.exponentialRampToValueAtTime(74, t + 0.14);
  const tg = ctx.createGain();
  tg.gain.setValueAtTime(0.0001, t);
  tg.gain.linearRampToValueAtTime(0.14, t + 0.012);
  tg.gain.exponentialRampToValueAtTime(0.0001, t + 0.18);
  thump.connect(tg).connect(dest);
  thump.start(t);
  thump.stop(t + 0.2);

  // Gentle rising shimmer across the simulation pause
  const notes = [293.66, 369.99, 440]; // D4, F#4, A4
  notes.forEach((f, i) => {
    bellNote(ctx, dest, t + 0.12 + i * 0.18, f, 0.55, 0.055, 0.6);
  });
}

/** Satisfying warm civic chime when a year finishes advancing cleanly. */
export function playAdvanceCompleteSynth(ctx: BaseAudioContext, dest: AudioNode, t: number) {
  bellNote(ctx, dest, t, 392.0, 0.55, 0.11, 0.8); // G4
  bellNote(ctx, dest, t + 0.13, 587.33, 0.85, 0.12, 0.9); // D5
}

/** Power-down buzz when the year ends in a blackout or utility shortfall. */
export function playBlackoutSynth(ctx: BaseAudioContext, dest: AudioNode, t: number) {
  const lp = ctx.createBiquadFilter();
  lp.type = "lowpass";
  lp.frequency.setValueAtTime(520, t);
  lp.frequency.exponentialRampToValueAtTime(140, t + 1.15);
  lp.connect(dest);

  // Relay clunk
  const clunk = ctx.createOscillator();
  clunk.type = "triangle";
  clunk.frequency.setValueAtTime(210, t);
  clunk.frequency.exponentialRampToValueAtTime(55, t + 0.08);
  const cg = ctx.createGain();
  cg.gain.setValueAtTime(0.18, t);
  cg.gain.exponentialRampToValueAtTime(0.0001, t + 0.09);
  clunk.connect(cg).connect(dest);
  clunk.start(t);
  clunk.stop(t + 0.11);

  // Dropping transformer buzz
  for (const [f0, f1, type, amp] of [
    [120, 44, "sawtooth", 0.13],
    [180, 66, "square", 0.05],
  ] as const) {
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(f0, t + 0.04);
    o.frequency.exponentialRampToValueAtTime(f1, t + 1.2);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t + 0.04);
    g.gain.linearRampToValueAtTime(amp, t + 0.09);
    g.gain.setValueAtTime(amp * 0.85, t + 0.72);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 1.28);
    o.connect(g).connect(lp);
    o.start(t + 0.04);
    o.stop(t + 1.32);
  }
}

/** Small warm civic fanfare for positive milestones. */
export function playMilestoneSynth(ctx: BaseAudioContext, dest: AudioNode, t: number) {
  const chord: readonly [number, number, number][] = [
    [0, 293.66, 0.5], // D4
    [0.11, 369.99, 0.55], // F#4
    [0.22, 440.0, 0.65], // A4
    [0.34, 587.33, 1.05], // D5
  ];
  for (const [off, freq, dur] of chord) {
    bellNote(ctx, dest, t + off, freq, dur, 0.115, 0.95);
  }
}

/** Somber resonant descending sting on game over. */
export function playGameOverSynth(ctx: BaseAudioContext, dest: AudioNode, t: number) {
  const notes: readonly [number, number, number][] = [
    [0, 293.66, 0.75], // D4
    [0.32, 261.63, 0.75], // C4
    [0.64, 233.08, 0.85], // Bb3
    [0.98, 220.0, 1.6], // A3
  ];
  for (const [off, freq, dur] of notes) {
    bellNote(ctx, dest, t + off, freq, dur, 0.11, 0.45);
  }
  // Low somber bass drone
  const bass = ctx.createOscillator();
  bass.type = "triangle";
  bass.frequency.setValueAtTime(110, t + 0.95);
  const lp = ctx.createBiquadFilter();
  lp.type = "lowpass";
  lp.frequency.setValueAtTime(240, t + 0.95);
  const bg = ctx.createGain();
  bg.gain.setValueAtTime(0.0001, t + 0.95);
  bg.gain.linearRampToValueAtTime(0.12, t + 1.15);
  bg.gain.exponentialRampToValueAtTime(0.0001, t + 2.65);
  bass.connect(lp).connect(bg).connect(dest);
  bass.start(t + 0.95);
  bass.stop(t + 2.7);
}
