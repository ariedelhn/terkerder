/**
 * Sound for the new-game intro cards, built on the game's shared audio graph (sound.ts).
 *
 * Card 1  election : recorded happy crowd (cheers and applause), no words; city ducked.
 *                    Plays once and fades out under the returning city ambience.
 *                    Synthesized crowd only if the recording cannot be loaded.
 * Card 2  dawn     : normal city ambience + light synthesized drones and servo/robot-arm moves.
 * Card 3  job      : the game's tier-1 protest chant (recorded clip 1, "They took our jobs!").
 * Card 4  desk     : normal city soundscape only.
 * Card 5  advisors : normal city soundscape only.
 *
 * Synthesized layers are generated with WebAudio (noise + oscillators), like the existing
 * soundscape. Everything respects the sound on/off setting and the
 * ambience/effects volume sliders, and fades out cleanly on Skip or Start governing.
 */
import {
  getIntroAudioBus,
  getElectionCheerBuffer,
  loadElectionCheer,
  getProtestChantBuffer,
  protestChantClipsSettled,
  setAmbienceDuck,
  subscribeSoundSettings,
  getSoundSettings,
} from "./sound.ts";
import { createNoiseBuffer } from "./sound-synth.ts";

export type IntroSoundScene = "cheer" | "industry" | "protest" | "city";

/** Which sound scene each intro card uses, in card order. */
export const INTRO_CARD_SCENES: readonly IntroSoundScene[] = ["cheer", "industry", "protest", "city", "city"];

export function introSceneForCard(index: number): IntroSoundScene {
  return INTRO_CARD_SCENES[Math.max(0, Math.min(INTRO_CARD_SCENES.length - 1, index))]!;
}

/** How far the city ambience is lowered under each scene. */
const CITY_DUCK: Record<IntroSoundScene, number> = {
  cheer: 0.12,
  industry: 1,
  protest: 0.7,
  city: 1,
};

const FADE_IN = 1.1;
const FADE_OUT = 0.9;

type Layer = {
  scene: IntroSoundScene;
  gain: GainNode;
  stoppables: AudioScheduledSourceNode[];
  timer: number | null;
  stopped: boolean;
};

let current: Layer | null = null;
let currentCard = -1;
let active = false;
let unsubscribe: (() => void) | null = null;
let gestureInstalled = false;
let noiseWhite: AudioBuffer | null = null;
let noisePink: AudioBuffer | null = null;
const listeners = new Set<() => void>();
const introEvents: string[] = [];

function log(name: string) {
  introEvents.push(name);
  if (introEvents.length > 80) introEvents.shift();
  for (const fn of listeners) fn();
}

function rand(min: number, max: number) {
  return min + Math.random() * (max - min);
}

function whiteNoise(ctx: AudioContext): AudioBuffer {
  if (noiseWhite && noiseWhite.sampleRate === ctx.sampleRate) return noiseWhite;
  const len = ctx.sampleRate * 3;
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
  noiseWhite = buf;
  return buf;
}

function pinkNoise(ctx: AudioContext): AudioBuffer {
  if (noisePink && noisePink.sampleRate === ctx.sampleRate) return noisePink;
  noisePink = createNoiseBuffer(ctx, "pink", 4, 4242);
  return noisePink;
}

function loopSource(ctx: AudioContext, buf: AudioBuffer, at: number): AudioBufferSourceNode {
  const src = ctx.createBufferSource();
  src.buffer = buf;
  src.loop = true;
  src.start(at, Math.random() * buf.duration * 0.5);
  return src;
}

// ---------- Card 1: happy crowd ----------

function buildCheer(ctx: AudioContext, layer: Layer) {
  const out = layer.gain;
  const now = ctx.currentTime;

  // Crowd wash: pink noise shaped like a mass of voices (no words), swelling with excitement.
  const wash = loopSource(ctx, pinkNoise(ctx), now);
  const washBp = ctx.createBiquadFilter();
  washBp.type = "bandpass";
  washBp.frequency.setValueAtTime(950, now);
  washBp.Q.setValueAtTime(0.55, now);
  const washHp = ctx.createBiquadFilter();
  washHp.type = "highpass";
  washHp.frequency.setValueAtTime(320, now);
  const washGain = ctx.createGain();
  washGain.gain.setValueAtTime(0.55, now);
  const swell = ctx.createOscillator();
  swell.frequency.setValueAtTime(0.23, now);
  const swellDepth = ctx.createGain();
  swellDepth.gain.setValueAtTime(0.22, now);
  swell.connect(swellDepth).connect(washGain.gain);
  swell.start(now);
  const sway = ctx.createOscillator();
  sway.frequency.setValueAtTime(0.07, now);
  const swayDepth = ctx.createGain();
  swayDepth.gain.setValueAtTime(260, now);
  sway.connect(swayDepth).connect(washBp.frequency);
  sway.start(now);
  wash.connect(washHp).connect(washBp).connect(washGain).connect(out);
  layer.stoppables.push(wash, swell, sway);

  // Brighter "woo!" band that rises and falls with the cheers.
  const bright = loopSource(ctx, pinkNoise(ctx), now);
  const brightBp = ctx.createBiquadFilter();
  brightBp.type = "bandpass";
  brightBp.frequency.setValueAtTime(2100, now);
  brightBp.Q.setValueAtTime(0.9, now);
  const brightGain = ctx.createGain();
  brightGain.gain.setValueAtTime(0.16, now);
  const brightLfo = ctx.createOscillator();
  brightLfo.frequency.setValueAtTime(0.31, now);
  const brightDepth = ctx.createGain();
  brightDepth.gain.setValueAtTime(0.1, now);
  brightLfo.connect(brightDepth).connect(brightGain.gain);
  brightLfo.start(now);
  bright.connect(brightBp).connect(brightGain).connect(out);
  layer.stoppables.push(bright, brightLfo);

  const schedule = () => {
    if (layer.stopped) return;
    const t = ctx.currentTime;
    // Applause: clusters of short hand-clap noise ticks.
    const claps = Math.round(rand(10, 18));
    for (let i = 0; i < claps; i++) clap(ctx, out, t + rand(0.02, 0.7), rand(0.05, 0.13));
    // Whistles now and then.
    if (Math.random() < 0.55) whistle(ctx, out, t + rand(0.05, 0.6));
    // Occasional happy "woo" swell from part of the crowd.
    if (Math.random() < 0.45) cheerSwell(ctx, out, t + rand(0.1, 0.5));
    layer.timer = window.setTimeout(schedule, rand(520, 820));
  };
  // Opening burst of applause right away.
  const t0 = now + 0.05;
  for (let i = 0; i < 26; i++) clap(ctx, out, t0 + rand(0, 0.9), rand(0.06, 0.15));
  whistle(ctx, out, t0 + 0.4);
  layer.timer = window.setTimeout(schedule, 700);
}

/** One recording of a celebrating indoor crowd; never loops. */
function buildRecordedCheer(ctx: AudioContext, layer: Layer) {
  const bus = getIntroAudioBus();
  layer.gain.disconnect();
  if (bus) layer.gain.connect(bus.electionCheer);

  const begin = (clip: AudioBuffer | null) => {
    if (layer.stopped || current !== layer) return;
    // A first page load may open the intro before any user gesture. Wait for running audio
    // so the cheer and its fade-to-city timer start together.
    if (ctx.state !== "running") {
      const onState = () => {
        if (layer.stopped || current !== layer) {
          ctx.removeEventListener("statechange", onState);
          return;
        }
        if (ctx.state === "running") {
          ctx.removeEventListener("statechange", onState);
          begin(clip);
        }
      };
      ctx.addEventListener("statechange", onState);
      return;
    }
    const t = ctx.currentTime;
    layer.gain.gain.cancelScheduledValues(t);
    if (!clip) {
      // The recording failed to load: restore the previous synthesized crowd and its routing.
      layer.gain.disconnect();
      const live = getIntroAudioBus();
      if (live) layer.gain.connect(live.ambience);
      layer.gain.gain.setValueAtTime(0.0001, t);
      layer.gain.gain.exponentialRampToValueAtTime(1, t + FADE_IN);
      buildCheer(ctx, layer);
      log("intro-cheer-synth-fallback");
      return;
    }
    const src = ctx.createBufferSource();
    src.buffer = clip;
    src.loop = false;
    src.connect(layer.gain);
    layer.stoppables.push(src);
    // Almost immediate start, with only a few milliseconds to avoid a click.
    layer.gain.gain.setValueAtTime(0, t);
    layer.gain.gain.linearRampToValueAtTime(0.9, t + 0.015);
    src.start(t);
    log("intro-cheer-recorded-clip");

    // The clip itself fades from 5.6 s. Bring the city back as it fades.
    layer.timer = window.setTimeout(() => {
      if (layer.stopped || current !== layer) return;
      setAmbienceDuck(1, Math.max(0.5, clip.duration - 5.6));
      log("intro-cheer-fading-to-city");
      layer.timer = null;
    }, 5600);
    src.onended = () => {
      src.disconnect();
      if (layer.stopped || current !== layer) return;
      setAmbienceDuck(1, FADE_OUT);
      log("intro-cheer-recorded-ended");
    };
  };

  const ready = getElectionCheerBuffer();
  if (ready) begin(ready);
  else void loadElectionCheer().then(begin);
}

function clap(ctx: AudioContext, dest: AudioNode, t: number, vol: number) {
  const src = ctx.createBufferSource();
  src.buffer = whiteNoise(ctx);
  const bp = ctx.createBiquadFilter();
  bp.type = "bandpass";
  bp.frequency.setValueAtTime(rand(1100, 2600), t);
  bp.Q.setValueAtTime(0.8, t);
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.linearRampToValueAtTime(vol, t + 0.003);
  g.gain.exponentialRampToValueAtTime(0.0001, t + rand(0.035, 0.07));
  src.connect(bp).connect(g).connect(dest);
  src.start(t, Math.random() * 2, 0.09);
}

function whistle(ctx: AudioContext, dest: AudioNode, t: number) {
  const o = ctx.createOscillator();
  o.type = "sine";
  const base = rand(1700, 2400);
  o.frequency.setValueAtTime(base, t);
  o.frequency.linearRampToValueAtTime(base * 1.35, t + 0.18);
  o.frequency.linearRampToValueAtTime(base * 1.2, t + 0.55);
  // Finger-whistle warble.
  const vib = ctx.createOscillator();
  vib.frequency.setValueAtTime(rand(5, 7), t);
  const vibDepth = ctx.createGain();
  vibDepth.gain.setValueAtTime(base * 0.025, t);
  vib.connect(vibDepth).connect(o.frequency);
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.linearRampToValueAtTime(0.07, t + 0.06);
  g.gain.setValueAtTime(0.07, t + 0.4);
  g.gain.exponentialRampToValueAtTime(0.0001, t + 0.62);
  o.connect(g).connect(dest);
  o.start(t);
  vib.start(t);
  o.stop(t + 0.66);
  vib.stop(t + 0.66);
}

function cheerSwell(ctx: AudioContext, dest: AudioNode, t: number) {
  const src = ctx.createBufferSource();
  src.buffer = pinkNoise(ctx);
  const bp = ctx.createBiquadFilter();
  bp.type = "bandpass";
  bp.frequency.setValueAtTime(700, t);
  bp.frequency.linearRampToValueAtTime(1500, t + 0.35);
  bp.frequency.linearRampToValueAtTime(900, t + 1.1);
  bp.Q.setValueAtTime(1.1, t);
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.linearRampToValueAtTime(0.5, t + 0.3);
  g.gain.exponentialRampToValueAtTime(0.0001, t + 1.2);
  src.connect(bp).connect(g).connect(dest);
  src.start(t, Math.random() * 2, 1.3);
}

// ---------- Card 2: drones and robot arms ----------

function buildIndustry(ctx: AudioContext, layer: Layer) {
  const out = layer.gain;
  const schedule = () => {
    if (layer.stopped) return;
    const t = ctx.currentTime;
    if (Math.random() < 0.7) dronePass(ctx, out, t + 0.05);
    if (Math.random() < 0.8) servoMove(ctx, out, t + rand(0.3, 1.6));
    if (Math.random() < 0.5) servoMove(ctx, out, t + rand(1.8, 3.0));
    layer.timer = window.setTimeout(schedule, rand(2600, 4200));
  };
  dronePass(ctx, out, ctx.currentTime + 0.6);
  servoMove(ctx, out, ctx.currentTime + 1.8);
  layer.timer = window.setTimeout(schedule, 3200);
}

/** A small drone flies by: buzzing rotor tone with a doppler dip and stereo-ish fade in/out. */
function dronePass(ctx: AudioContext, dest: AudioNode, t: number) {
  const dur = rand(2.6, 3.8);
  const base = rand(150, 210);
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(0.075, t + dur * 0.45);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  const lp = ctx.createBiquadFilter();
  lp.type = "lowpass";
  lp.frequency.setValueAtTime(2600, t);
  lp.connect(g).connect(dest);
  for (const [mult, amp, type] of [
    [1, 0.5, "sawtooth"],
    [2.01, 0.35, "square"],
    [3.02, 0.18, "sawtooth"],
  ] as const) {
    const o = ctx.createOscillator();
    o.type = type;
    // Doppler: slightly higher approaching, lower leaving.
    o.frequency.setValueAtTime(base * mult * 1.06, t);
    o.frequency.linearRampToValueAtTime(base * mult * 0.93, t + dur);
    const og = ctx.createGain();
    og.gain.setValueAtTime(amp, t);
    o.connect(og).connect(lp);
    o.start(t);
    o.stop(t + dur + 0.05);
  }
  // Rotor blade flutter.
  const flutter = ctx.createOscillator();
  flutter.frequency.setValueAtTime(rand(22, 30), t);
  const flutterDepth = ctx.createGain();
  flutterDepth.gain.setValueAtTime(0.03, t);
  flutter.connect(flutterDepth).connect(g.gain);
  flutter.start(t);
  flutter.stop(t + dur + 0.05);
  // Airy rotor wash.
  const air = ctx.createBufferSource();
  air.buffer = whiteNoise(ctx);
  air.loop = true;
  const airBp = ctx.createBiquadFilter();
  airBp.type = "bandpass";
  airBp.frequency.setValueAtTime(3800, t);
  airBp.Q.setValueAtTime(1.2, t);
  const airG = ctx.createGain();
  airG.gain.setValueAtTime(0.35, t);
  air.connect(airBp).connect(airG).connect(g);
  air.start(t);
  air.stop(t + dur + 0.05);
}

/** RoboCop-style arm: a servo whir that rises then settles, ending in a small mechanical clank. */
function servoMove(ctx: AudioContext, dest: AudioNode, t: number) {
  const dur = rand(0.45, 0.8);
  const start = rand(320, 420);
  const peak = start * rand(1.6, 2.1);
  const o = ctx.createOscillator();
  o.type = "sawtooth";
  o.frequency.setValueAtTime(start, t);
  o.frequency.exponentialRampToValueAtTime(peak, t + dur * 0.55);
  o.frequency.exponentialRampToValueAtTime(start * 0.9, t + dur);
  const bp = ctx.createBiquadFilter();
  bp.type = "bandpass";
  bp.frequency.setValueAtTime(1400, t);
  bp.Q.setValueAtTime(2.2, t);
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.linearRampToValueAtTime(0.05, t + 0.05);
  g.gain.setValueAtTime(0.05, t + dur * 0.8);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(bp).connect(g).connect(dest);
  o.start(t);
  o.stop(t + dur + 0.02);
  // Gear chatter.
  const chatter = ctx.createOscillator();
  chatter.type = "square";
  chatter.frequency.setValueAtTime(rand(38, 55), t);
  const chDepth = ctx.createGain();
  chDepth.gain.setValueAtTime(0.02, t);
  chatter.connect(chDepth).connect(g.gain);
  chatter.start(t);
  chatter.stop(t + dur + 0.02);
  // Clank as the arm stops.
  const ct = t + dur;
  for (const [f, amp, decay] of [
    [520, 0.05, 0.16],
    [1310, 0.025, 0.09],
    [2470, 0.012, 0.05],
  ] as const) {
    const c = ctx.createOscillator();
    c.type = "triangle";
    c.frequency.setValueAtTime(f * rand(0.95, 1.05), ct);
    const cg = ctx.createGain();
    cg.gain.setValueAtTime(0.0001, ct);
    cg.gain.linearRampToValueAtTime(amp, ct + 0.003);
    cg.gain.exponentialRampToValueAtTime(0.0001, ct + decay);
    c.connect(cg).connect(dest);
    c.start(ct);
    c.stop(ct + decay + 0.02);
  }
}

// ---------- Card 3: first protest ----------

function buildProtest(ctx: AudioContext, layer: Layer, waitedMs = 0) {
  if (layer.stopped) return;
  const clip = getProtestChantBuffer(1) ?? getProtestChantBuffer(2);
  if (!clip && !protestChantClipsSettled() && waitedMs < 2500) {
    layer.timer = window.setTimeout(() => buildProtest(ctx, layer, waitedMs + 150), 150);
    return;
  }
  const playOnce = () => {
    if (layer.stopped) return;
    const t = ctx.currentTime + 0.05;
    if (clip) {
      const src = ctx.createBufferSource();
      src.buffer = clip;
      src.playbackRate.setValueAtTime(rand(0.96, 1.03), t);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.8, t);
      src.connect(g).connect(layer.gain);
      src.start(t);
      log("intro-protest-chant-clip");
      layer.timer = window.setTimeout(playOnce, (clip.duration + rand(1.2, 2.0)) * 1000);
    } else {
      // Clips unavailable: a wordless crowd murmur instead of silence.
      cheerSwell(ctx, layer.gain, t);
      log("intro-protest-murmur-fallback");
      layer.timer = window.setTimeout(playOnce, 2600);
    }
  };
  playOnce();
}

// ---------- Layer lifecycle ----------

function startLayer(scene: IntroSoundScene): Layer | null {
  const bus = getIntroAudioBus();
  if (!bus) return null;
  const { ctx } = bus;
  const gain = ctx.createGain();
  const now = ctx.currentTime;
  gain.gain.setValueAtTime(0.0001, now);
  // Crowd and machines sit with the ambience; route through the ambience bus so its slider applies.
  gain.connect(bus.ambience);
  const layer: Layer = { scene, gain, stoppables: [], timer: null, stopped: false };
  if (scene === "cheer") {
    current = layer;
    buildRecordedCheer(ctx, layer);
    return layer;
  }
  else if (scene === "industry") buildIndustry(ctx, layer);
  else if (scene === "protest") buildProtest(ctx, layer);
  if (scene !== "city") {
    gain.gain.exponentialRampToValueAtTime(1, now + FADE_IN);
  }
  return layer;
}

function stopLayer(layer: Layer, fade = FADE_OUT) {
  layer.stopped = true;
  if (layer.timer != null) window.clearTimeout(layer.timer);
  layer.timer = null;
  const bus = getIntroAudioBus();
  const ctx = bus?.ctx;
  if (!ctx) return;
  const now = ctx.currentTime;
  layer.gain.gain.cancelScheduledValues(now);
  layer.gain.gain.setTargetAtTime(0.0001, now, fade / 3);
  window.setTimeout(() => {
    for (const s of layer.stoppables) {
      try {
        s.stop();
      } catch {
        // already stopped
      }
    }
    try {
      layer.gain.disconnect();
    } catch {
      // already disconnected
    }
  }, fade * 1000 + 200);
}

function applyCard(index: number) {
  const scene = introSceneForCard(index);
  if (current && current.scene === scene) {
    currentCard = index;
    return;
  }
  if (current) stopLayer(current);
  current = null;
  currentCard = index;
  setAmbienceDuck(CITY_DUCK[scene], FADE_IN);
  if (scene !== "city") current = startLayer(scene);
  log(`intro-sound-card-${index + 1}-${scene}`);
}

const GESTURE_EVENTS = ["pointerdown", "keydown", "pointerup", "touchend", "click"] as const;

function onGesture() {
  if (!active) return;
  if (!getSoundSettings().enabled) return;
  const bus = getIntroAudioBus();
  // Audio may have been blocked until this gesture; start the current card now.
  if (!current && introSceneForCard(currentCard) !== "city") applyCard(currentCard);
  // A touch pointerdown does not unlock audio on every browser; keep listening for release.
  if (bus?.ctx.state === "running") removeGesture();
}

function installGesture() {
  if (gestureInstalled || typeof window === "undefined") return;
  gestureInstalled = true;
  for (const e of GESTURE_EVENTS) window.addEventListener(e, onGesture, true);
}

function removeGesture() {
  if (!gestureInstalled || typeof window === "undefined") return;
  gestureInstalled = false;
  for (const e of GESTURE_EVENTS) window.removeEventListener(e, onGesture, true);
}

/** Start (or restart) intro audio at a card. Safe to call when sound is off. */
export function startIntroAudio(index: number) {
  if (typeof window === "undefined") return;
  active = true;
  if (!unsubscribe) {
    unsubscribe = subscribeSoundSettings(() => {
      if (!active) return;
      if (!getSoundSettings().enabled) {
        if (current) stopLayer(current, 0.2);
        current = null;
        log("intro-sound-muted");
      } else if (!current && introSceneForCard(currentCard) !== "city") {
        applyCard(currentCard);
        log("intro-sound-unmuted");
      }
    });
  }
  if (current) stopLayer(current, 0.3);
  current = null;
  currentCard = -1;
  applyCard(index);
  const bus = getIntroAudioBus();
  if (!bus || bus.ctx.state !== "running") installGesture();
}

/** Move intro audio to another card, crossfading from the previous scene. */
export function setIntroAudioCard(index: number) {
  if (!active) return;
  if (index === currentCard) return;
  applyCard(index);
}

/** Fade out intro sounds and hand back to the normal city soundscape. */
export function stopIntroAudio() {
  if (!active) return;
  active = false;
  if (current) stopLayer(current, FADE_OUT);
  current = null;
  currentCard = -1;
  setAmbienceDuck(1, FADE_OUT);
  removeGesture();
  if (unsubscribe) {
    unsubscribe();
    unsubscribe = null;
  }
  log("intro-sound-stop-city");
}

export function getIntroAudioState() {
  const bus = getIntroAudioBus();
  return {
    active,
    card: currentCard + 1,
    scene: currentCard >= 0 ? introSceneForCard(currentCard) : null,
    layerPlaying: current ? current.scene : null,
    context: bus?.ctx.state ?? "unavailable",
    soundEnabled: getSoundSettings().enabled,
    events: [...introEvents],
  };
}

if (typeof window !== "undefined") {
  (window as unknown as { __terkerderIntroSound?: () => ReturnType<typeof getIntroAudioState> }).__terkerderIntroSound =
    getIntroAudioState;
}
