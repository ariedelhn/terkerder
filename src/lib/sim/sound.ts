import { useEffect, useState } from "react";
import {
  DEFAULT_SOUND_SETTINGS,
  SILENT_MIX,
  SOUND_STORAGE_KEY,
  PROTEST_CHANT_CLIPS,
  parseSoundSettings,
  pickProtestChantClip,
  serializeSoundSettings,
  type SoundMix,
  type SoundSettings,
  type YearSoundOutcome,
} from "./sound-mix.ts";
import {
  createAmbienceBeds,
  createNoiseBuffer,
  playAdvanceCompleteSynth,
  playAdvanceStartSynth,
  playBlackoutSynth,
  playClickSynth,
  playGameOverSynth,
  playMilestoneSynth,
  triggerClank,
  triggerFootsteps,
  triggerHonk,
  triggerProtestChantBurst,
  triggerShipHorn,
  type AmbienceBeds,
} from "./sound-synth.ts";

type DebugWin = Window & {
  webkitAudioContext?: typeof AudioContext;
  __terkerderSound?: {
    settings: () => SoundSettings;
    mix: () => SoundMix;
    events: string[];
    state: () => string;
    chantsLoaded?: () => number;
  };
};

let settings: SoundSettings = loadSettings();
let currentMix: SoundMix = { ...SILENT_MIX };
let cutsceneTier = 0;

let ctx: AudioContext | null = null;
let masterGain: GainNode | null = null;
let ambienceGain: GainNode | null = null;
let electionCheerGain: GainNode | null = null;
let effectsGain: GainNode | null = null;
let beds: AmbienceBeds | null = null;
let oneShotNoise: AudioBuffer | null = null;
let schedulerId: number | null = null;
let listenersInstalled = false;

const subscribers = new Set<(next: SoundSettings) => void>();
const eventLog: string[] = [];

// Cooldowns (in AudioContext seconds) for randomized ambient one-shots
let nextHonkAt = 0;
let nextShipAt = 0;
let nextClankAt = 0;
let nextStepAt = 0;
let nextChantAt = 0;
/** True while the view is on a protest loud enough to chant; used to fire a prompt first chant. */
let protestAudible = false;
let protestClose = false;
let lastChantAt = -10;
const PROTEST_CHANT_THRESHOLD = 0.18;
const PROTEST_CLOSE_LEVEL = 0.6;
let variantCounter = 0;

// Recorded crowd chants ("They took our jobs!" ... "Ter-ker-der!"), loaded lazily on first enable.
const chantBuffers: (AudioBuffer | null)[] = Array.from({ length: PROTEST_CHANT_CLIPS }, () => null);
let chantLoadStarted = false;
let chantLoadsSettled = 0;
let lastChantClip = 0;
/** Peak gain of a recorded chant at full protest intensity (clips are mastered near -1 dBFS). */
const CHANT_CLIP_GAIN = 0.95;

function chantClipUrl(n: number): string {
  const base = import.meta.env.BASE_URL || "/";
  return `${base.endsWith("/") ? base : `${base}/`}audio/protest-chant-${n}.mp3`;
}

function preloadChantClips(c: AudioContext) {
  if (chantLoadStarted || typeof fetch !== "function") return;
  chantLoadStarted = true;
  for (let n = 1; n <= PROTEST_CHANT_CLIPS; n++) {
    fetch(chantClipUrl(n))
      .then((res) => {
        if (!res.ok) throw new Error(`chant ${n}: HTTP ${res.status}`);
        return res.arrayBuffer();
      })
      .then((data) => c.decodeAudioData(data))
      .then((buf) => {
        chantBuffers[n - 1] = buf;
        logEvent(`protest-chant-loaded-${n}`);
      })
      .catch(() => {
        // Offline or blocked: the procedural chant keeps playing instead.
        logEvent(`protest-chant-missing-${n}`);
      })
      .finally(() => {
        chantLoadsSettled += 1;
      });
  }
}

function loadSettings(): SoundSettings {
  if (typeof window === "undefined") return { ...DEFAULT_SOUND_SETTINGS };
  try {
    return parseSoundSettings(window.localStorage.getItem(SOUND_STORAGE_KEY));
  } catch {
    return { ...DEFAULT_SOUND_SETTINGS };
  }
}

function saveSettings(next: SoundSettings) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(SOUND_STORAGE_KEY, serializeSoundSettings(next));
  } catch {
    // storage unavailable
  }
}

function logEvent(name: string) {
  eventLog.push(name);
  if (eventLog.length > 60) eventLog.shift();
}

function exposeDebug() {
  if (typeof window === "undefined") return;
  const w = window as DebugWin;
  w.__terkerderSound = {
    settings: () => ({ ...settings }),
    mix: () => ({ ...currentMix }),
    events: eventLog,
    state: () => ctx?.state ?? "uninitialized",
    chantsLoaded: () => chantBuffers.filter(Boolean).length,
  };
}

function notify() {
  for (const fn of subscribers) fn({ ...settings });
}

function ensureContext(): AudioContext | null {
  if (typeof window === "undefined") return null;
  if (ctx) return ctx;
  try {
    const AC = window.AudioContext || (window as DebugWin).webkitAudioContext;
    if (!AC) return null;
    ctx = new AC();
    masterGain = ctx.createGain();
    masterGain.gain.setValueAtTime(settings.enabled ? 0.92 : 0.0001, ctx.currentTime);

    const comp = ctx.createDynamicsCompressor();
    comp.threshold.setValueAtTime(-14, ctx.currentTime);
    comp.knee.setValueAtTime(12, ctx.currentTime);
    comp.ratio.setValueAtTime(4, ctx.currentTime);
    comp.attack.setValueAtTime(0.005, ctx.currentTime);
    comp.release.setValueAtTime(0.18, ctx.currentTime);

    ambienceGain = ctx.createGain();
    ambienceGain.gain.setValueAtTime(settings.ambience, ctx.currentTime);
    effectsGain = ctx.createGain();
    effectsGain.gain.setValueAtTime(settings.effects, ctx.currentTime);

    ambienceGain.connect(masterGain);
    // The recorded election cheer follows the ambience slider, but not the city's ducking.
    electionCheerGain = ctx.createGain();
    electionCheerGain.gain.setValueAtTime(settings.ambience, ctx.currentTime);
    electionCheerGain.connect(masterGain);
    effectsGain.connect(masterGain);
    masterGain.connect(comp).connect(ctx.destination);

    beds = createAmbienceBeds(ctx, ambienceGain, ctx.currentTime);
    oneShotNoise = createNoiseBuffer(ctx, "pink", 2, 777);
    preloadChantClips(ctx);
    void loadElectionCheer();

    const now = ctx.currentTime;
    nextHonkAt = now + 2.5;
    nextShipAt = now + 5.0;
    nextClankAt = now + 3.0;
    nextStepAt = now + 2.2;
    nextChantAt = now + 1.2;

    applyGains();
    applyCurrentMix();
    startScheduler();
    exposeDebug();
    return ctx;
  } catch {
    ctx = null;
    return null;
  }
}

function applyGains() {
  if (!ctx || !masterGain || !ambienceGain || !effectsGain) return;
  const now = ctx.currentTime;
  const active = settings.enabled && !document.hidden;
  masterGain.gain.setTargetAtTime(active ? 0.92 : 0.0001, now, 0.08);
  ambienceGain.gain.setTargetAtTime(settings.ambience * ambienceDuck, now, 0.08);
  electionCheerGain?.gain.setTargetAtTime(settings.ambience, now, 0.06);
  effectsGain.gain.setTargetAtTime(settings.effects, now, 0.06);
}

function effectiveMix(): SoundMix {
  if (cutsceneTier > 0) {
    return {
      ...currentMix,
      protest: Math.max(currentMix.protest, Math.min(1, 0.58 + cutsceneTier * 0.1)),
      protestTier: Math.max(currentMix.protestTier, cutsceneTier),
    };
  }
  return currentMix;
}

function applyCurrentMix() {
  if (!ctx || !beds) return;
  beds.applyMix(effectiveMix(), ctx.currentTime, 0.45, false);
  noteProtestArrival();
}

function randRange(min: number, max: number): number {
  return min + Math.random() * (max - min);
}

function tickOneShots() {
  if (!ctx || !ambienceGain || !oneShotNoise) return;
  if (
    !settings.enabled ||
    settings.ambience <= 0.01 ||
    document.hidden ||
    ctx.state !== "running"
  ) {
    return;
  }
  const now = ctx.currentTime;
  const mix = effectiveMix();
  variantCounter += 1;

  if (mix.traffic > 0.25 && now >= nextHonkAt) {
    triggerHonk(ctx, ambienceGain, now + 0.05, mix.traffic, variantCounter);
    nextHonkAt = now + randRange(5.5, 13.5) / (0.6 + mix.traffic * 0.6);
  }
  if (mix.harbor > 0.2 && now >= nextShipAt) {
    triggerShipHorn(ctx, ambienceGain, now + 0.05, mix.harbor);
    nextShipAt = now + randRange(15, 28);
  }
  if (mix.construction > 0.15 && now >= nextClankAt) {
    triggerClank(ctx, ambienceGain, now + 0.05, mix.construction, variantCounter);
    nextClankAt = now + randRange(4.2, 10.5);
  }
  if (mix.street > 0.35 && now >= nextStepAt) {
    triggerFootsteps(ctx, ambienceGain, now + 0.05, oneShotNoise, mix.street);
    nextStepAt = now + randRange(3.8, 8.5);
  }
  if (mix.protest > 0.18 && now >= nextChantAt) {
    fireChant(now + 0.05, mix.protest, mix.protestTier || 1);
    nextChantAt = now + randRange(2.2, 4.5);
  }
}

/** Subtle drum thump under a recorded chant (tier 2 and up), on the chant's stressed beats. */
function chantDrum(c: AudioContext, dest: AudioNode, t: number, level: number, tier: number) {
  const drum = c.createOscillator();
  drum.type = "sine";
  drum.frequency.setValueAtTime(112, t);
  drum.frequency.exponentialRampToValueAtTime(58, t + 0.16);
  const g = c.createGain();
  const vol = level * (tier >= 3 ? 0.26 : 0.18);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.linearRampToValueAtTime(vol, t + 0.01);
  g.gain.exponentialRampToValueAtTime(0.0001, t + 0.2);
  drum.connect(g).connect(dest);
  drum.start(t);
  drum.stop(t + 0.22);
}

function fireChant(at: number, intensity: number, tier: number, waitedMs = 0) {
  if (!ctx || !ambienceGain || !oneShotNoise) return;
  // The first chant can come right as sound turns on, before the clips finish loading.
  // Give them a moment (up to ~1.5 s) so the recorded crowd plays instead of the fallback.
  if (
    chantLoadStarted &&
    chantLoadsSettled < PROTEST_CHANT_CLIPS &&
    !chantBuffers.some(Boolean) &&
    waitedMs < 1500 &&
    typeof window !== "undefined"
  ) {
    window.setTimeout(() => fireChant(Math.max(at, (ctx?.currentTime ?? 0) + 0.05), intensity, tier, waitedMs + 150), 150);
    return;
  }
  const clip = pickProtestChantClip(tier, lastChantClip);
  // Prefer the chosen clip; if it has not loaded, use any other loaded clip before falling back.
  let chosen = chantBuffers[clip - 1] ? clip : 0;
  if (!chosen) {
    for (let n = 1; n <= PROTEST_CHANT_CLIPS; n++) {
      if (chantBuffers[n - 1] && n !== lastChantClip) {
        chosen = n;
        break;
      }
    }
  }
  const buffer = chosen ? chantBuffers[chosen - 1] : null;
  if (buffer) {
    const level = Math.min(1, Math.max(0.35, intensity));
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    src.playbackRate.setValueAtTime(randRange(0.94, 1.06), at);
    const g = ctx.createGain();
    g.gain.setValueAtTime(CHANT_CLIP_GAIN * (0.55 + 0.45 * level), at);
    src.connect(g).connect(ambienceGain);
    src.start(at);
    src.onended = () => {
      try {
        src.disconnect();
        g.disconnect();
      } catch {
        // already disconnected
      }
    };
    if (tier >= 2) {
      chantDrum(ctx, ambienceGain, at + 0.02, level, tier);
      chantDrum(ctx, ambienceGain, at + Math.min(0.9, buffer.duration * 0.55), level * 0.8, tier);
    }
    lastChantClip = chosen;
    logEvent(`protest-chant-${chosen}`);
  } else {
    triggerProtestChantBurst(ctx, ambienceGain, at, oneShotNoise, intensity, tier);
    logEvent("protest-chant");
  }
  lastChantAt = ctx.currentTime;
}

/**
 * When the view arrives on a protest (zooming in, panning over, turning sound on while looking
 * at one), swell the crowd and chant within a fraction of a second instead of waiting for the
 * next scheduled chant.
 */
function noteProtestArrival() {
  if (!ctx || !beds) return;
  const mix = effectiveMix();
  const level = mix.protest;
  const canPlay =
    settings.enabled && settings.ambience > 0.01 && !document.hidden && ctx.state === "running";
  // If the audio context is still starting, keep waiting so the arrival chant fires once it runs.
  if (settings.enabled && ctx.state !== "running") return;
  const audible = canPlay && level > PROTEST_CHANT_THRESHOLD;
  // "Close" means street-level on the protest: zooming in from a distant murmur counts as arriving.
  const close = canPlay && level >= PROTEST_CLOSE_LEVEL;
  const arrived = (audible && !protestAudible) || (close && !protestClose);
  if (arrived) {
    const now = ctx.currentTime;
    if (now - lastChantAt > 1.5) {
      fireChant(now + 0.3, level, mix.protestTier || 1);
      nextChantAt = now + 0.3 + randRange(2.2, 4.5);
    }
  }
  protestAudible = audible;
  protestClose = close;
}

function startScheduler() {
  if (schedulerId != null || typeof window === "undefined") return;
  schedulerId = window.setInterval(tickOneShots, 750);
}

function syncContextState() {
  if (!ctx) return;
  applyGains();
  if (settings.enabled && !document.hidden) {
    if (ctx.state === "suspended") void ctx.resume().catch(() => undefined);
  } else if (ctx.state === "running") {
    void ctx.suspend().catch(() => undefined);
  }
}

export function installSoundLifecycle() {
  if (typeof window === "undefined" || listenersInstalled) return;
  listenersInstalled = true;
  exposeDebug();

  const onGesture = () => {
    if (!settings.enabled) return;
    const c = ensureContext();
    if (c && c.state !== "running" && !document.hidden) {
      void c.resume().catch(() => undefined);
    }
  };
  const onVisibility = () => {
    syncContextState();
  };

  window.addEventListener("pointerdown", onGesture, true);
  window.addEventListener("keydown", onGesture, true);
  // Touch browsers grant audio activation on release, not on pointerdown.
  window.addEventListener("pointerup", onGesture, true);
  window.addEventListener("touchend", onGesture, true);
  window.addEventListener("click", onGesture, true);
  document.addEventListener("visibilitychange", onVisibility);
}

export function getSoundSettings(): SoundSettings {
  return { ...settings };
}

export function setSoundEnabled(enabled: boolean) {
  settings = { ...settings, enabled };
  saveSettings(settings);
  logEvent(enabled ? "enabled" : "disabled");
  if (enabled) {
    const c = ensureContext();
    if (c && !document.hidden && c.state !== "running") {
      void c.resume().catch(() => undefined);
    }
  }
  syncContextState();
  // Turning sound on while already looking at a protest should bring the chant in promptly.
  if (!enabled) {
    protestAudible = false;
    protestClose = false;
  } else noteProtestArrival();
  notify();
}

export function setAmbienceVolume(value: number) {
  const ambience = Math.min(1, Math.max(0, Number.isFinite(value) ? value : 0));
  settings = { ...settings, ambience };
  saveSettings(settings);
  applyGains();
  notify();
}

export function setEffectsVolume(value: number) {
  const effects = Math.min(1, Math.max(0, Number.isFinite(value) ? value : 0));
  settings = { ...settings, effects };
  saveSettings(settings);
  applyGains();
  notify();
}

export function subscribeSoundSettings(listener: (next: SoundSettings) => void): () => void {
  subscribers.add(listener);
  return () => {
    subscribers.delete(listener);
  };
}

export function useSoundSettings(): SoundSettings {
  const [state, setState] = useState<SoundSettings>(() => getSoundSettings());
  useEffect(() => {
    installSoundLifecycle();
    setState(getSoundSettings());
    return subscribeSoundSettings(setState);
  }, []);
  return state;
}

export function updateCityMix(mix: SoundMix) {
  currentMix = mix;
  if (!settings.enabled || !ctx) return;
  applyCurrentMix();
}

export function setProtestCutsceneTier(tier: number) {
  cutsceneTier = Math.max(0, Math.min(4, Math.round(tier)));
  if (!settings.enabled || !ctx) return;
  applyCurrentMix();
  if (cutsceneTier > 0 && ambienceGain && oneShotNoise && ctx.state === "running") {
    fireChant(ctx.currentTime + 0.08, Math.min(1, 0.58 + cutsceneTier * 0.1), cutsceneTier);
    protestAudible = true;
    protestClose = true;
  }
}

function readyForEffect(): { c: AudioContext; dest: GainNode } | null {
  if (!settings.enabled || settings.effects <= 0.01) return null;
  if (typeof document !== "undefined" && document.hidden) return null;
  const c = ensureContext();
  if (!c || !effectsGain) return null;
  if (c.state === "suspended") void c.resume().catch(() => undefined);
  return { c, dest: effectsGain };
}

export function playClick() {
  logEvent("click");
  const r = readyForEffect();
  if (!r) return;
  playClickSynth(r.c, r.dest, r.c.currentTime);
}

export function playAdvanceStart() {
  logEvent("advance-start");
  const r = readyForEffect();
  if (!r) return;
  playAdvanceStartSynth(r.c, r.dest, r.c.currentTime);
}

export function playYearOutcome(outcome: YearSoundOutcome) {
  if (outcome.gameOver) {
    logEvent("game-over");
    const r = readyForEffect();
    if (r) playGameOverSynth(r.c, r.dest, r.c.currentTime);
    return;
  }
  if (outcome.blackout || outcome.shortfall) {
    logEvent("blackout");
    const r = readyForEffect();
    if (r) playBlackoutSynth(r.c, r.dest, r.c.currentTime);
    return;
  }
  if (outcome.milestone) {
    logEvent("milestone");
    const r = readyForEffect();
    if (r) playMilestoneSynth(r.c, r.dest, r.c.currentTime);
    return;
  }
  logEvent("advance-complete");
  const r = readyForEffect();
  if (r) playAdvanceCompleteSynth(r.c, r.dest, r.c.currentTime);
}

// ---------- Intro cutscene hooks ----------

export interface IntroAudioBus {
  ctx: AudioContext;
  /** City ambience bus (respects the ambience volume slider). */
  ambience: GainNode;
  /** Effects bus (respects the effects volume slider). */
  effects: GainNode;
  /** Recorded election cheer bus (ambience volume, without city ducking). */
  electionCheer: GainNode;
}

/**
 * The shared audio graph for the new-game intro, or null when sound is off or unavailable.
 * Starting it counts on a user gesture having happened (the preset click, or the first tap/key).
 */
export function getIntroAudioBus(): IntroAudioBus | null {
  if (!settings.enabled) return null;
  const c = ensureContext();
  if (!c || !ambienceGain || !effectsGain || !electionCheerGain) return null;
  if (c.state === "suspended" && !document.hidden) void c.resume().catch(() => undefined);
  return { ctx: c, ambience: ambienceGain, effects: effectsGain, electionCheer: electionCheerGain };
}

// Recorded election crowd: two CC0 indoor recordings mixed together.
// - "Audience Clapping 03.wav" by Zeraora, CC0: https://freesound.org/people/Zeraora/sounds/447961/
// - "Applause 4.mp3" by FunWithSound, CC0: https://freesound.org/people/FunWithSound/sounds/381358/
export const ELECTION_CHEER_FILE = "audio/intro-election-cheer.mp3";
let electionCheerBuffer: AudioBuffer | null = null;
let electionCheerLoad: Promise<AudioBuffer | null> | null = null;

/** Load the recorded card 1 cheer; null means the synthesized fallback should be used. */
export function loadElectionCheer(): Promise<AudioBuffer | null> {
  if (electionCheerBuffer) return Promise.resolve(electionCheerBuffer);
  if (electionCheerLoad) return electionCheerLoad;
  const c = ctx;
  if (!c || typeof fetch !== "function") return Promise.resolve(null);
  const base = import.meta.env.BASE_URL || "/";
  const url = [base.endsWith("/") ? base : base + "/", ELECTION_CHEER_FILE].join("");
  const controller = typeof AbortController !== "undefined" ? new AbortController() : null;
  let timeout: ReturnType<typeof setTimeout> | undefined;
  const load = fetch(url, controller ? { signal: controller.signal } : undefined)
    .then((res) => {
      if (!res.ok) throw new Error("election cheer: HTTP " + res.status);
      return res.arrayBuffer();
    })
    .then((data) => c.decodeAudioData(data));
  const expired = new Promise<never>((_, reject) => {
    timeout = setTimeout(() => {
      reject(new Error("election cheer: load timed out"));
      controller?.abort();
    }, 5000);
  });
  electionCheerLoad = Promise.race([load, expired])
    .then((buf) => {
      electionCheerBuffer = buf;
      logEvent("intro-election-cheer-loaded");
      return buf;
    })
    .catch(() => {
      logEvent("intro-election-cheer-missing");
      return null;
    })
    .finally(() => {
      if (timeout !== undefined) clearTimeout(timeout);
      electionCheerLoad = null;
    });
  return electionCheerLoad;
}

export function getElectionCheerBuffer(): AudioBuffer | null {
  return electionCheerBuffer;
}

/** A recorded protest chant clip (1-4), if it has loaded. */
export function getProtestChantBuffer(n: number): AudioBuffer | null {
  return chantBuffers[n - 1] ?? null;
}

/** True once every chant clip finished loading (or failed). */
export function protestChantClipsSettled(): boolean {
  return chantLoadStarted && chantLoadsSettled >= PROTEST_CHANT_CLIPS;
}

let ambienceDuck = 1;

/**
 * Temporarily lower the city ambience (0-1) under an intro card, without touching the saved
 * volume settings. 1 restores the normal level.
 */
export function setAmbienceDuck(factor: number, rampSec = 0.8) {
  ambienceDuck = Math.max(0, Math.min(1, factor));
  if (!ctx || !ambienceGain) return;
  ambienceGain.gain.setTargetAtTime(settings.ambience * ambienceDuck, ctx.currentTime, Math.max(0.01, rampSec / 3));
}
