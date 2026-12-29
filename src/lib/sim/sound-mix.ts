import type { Ledger } from "./engine.ts";
import { isGameOver } from "./events.ts";
import {
  darkness,
  nightLightGlow,
  project,
  type IsoState,
  type IsoWorld,
  type Spot,
  type StructureKind,
} from "./iso.ts";

export const SOUND_STORAGE_KEY = "terkerder-sound-v1";

export type SoundSettings = {
  enabled: boolean;
  /** 0..1 */
  ambience: number;
  /** 0..1 */
  effects: number;
};

export const DEFAULT_SOUND_SETTINGS: SoundSettings = {
  enabled: false,
  ambience: 0.75,
  effects: 0.85,
};

export type MixRect = { x0: number; y0: number; x1: number; y1: number };

export type SoundMix = {
  /** 0 = zoomed out (rooftop), 1 = zoomed in (street level). */
  zoom: number;
  rooftop: number;
  traffic: number;
  street: number;
  harbor: number;
  industry: number;
  park: number;
  /** Park birds: matches the park level by day and fades to silence at night. */
  birds: number;
  /** 1 by day, fading through dusk to 0 at night; controls bird volume and frequency. */
  birdDaylight: number;
  construction: number;
  protest: number;
  protestTier: number;
  waterShort: boolean;
  blackout: number;
};

export const SILENT_MIX: SoundMix = {
  zoom: 0,
  rooftop: 0,
  traffic: 0,
  street: 0,
  harbor: 0,
  industry: 0,
  park: 0,
  birds: 0,
  birdDaylight: 0,
  construction: 0,
  protest: 0,
  protestTier: 0,
  waterShort: false,
  blackout: 0,
};

export type YearSoundOutcome = {
  gameOver: boolean;
  blackout: boolean;
  shortfall: boolean;
  milestone: boolean;
  protestTier: number;
};

function clamp01(n: number): number {
  if (!Number.isFinite(n)) return 0;
  return Math.min(1, Math.max(0, n));
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp01((x - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

export function parseSoundSettings(raw: string | null | undefined): SoundSettings {
  if (!raw) return { ...DEFAULT_SOUND_SETTINGS };
  try {
    const parsed = JSON.parse(raw) as Partial<SoundSettings>;
    return {
      enabled: parsed.enabled === true,
      ambience:
        typeof parsed.ambience === "number" && Number.isFinite(parsed.ambience)
          ? clamp01(parsed.ambience)
          : DEFAULT_SOUND_SETTINGS.ambience,
      effects:
        typeof parsed.effects === "number" && Number.isFinite(parsed.effects)
          ? clamp01(parsed.effects)
          : DEFAULT_SOUND_SETTINGS.effects,
    };
  } catch {
    return { ...DEFAULT_SOUND_SETTINGS };
  }
}

export function serializeSoundSettings(settings: SoundSettings): string {
  return JSON.stringify({
    enabled: Boolean(settings.enabled),
    ambience: Math.round(clamp01(settings.ambience) * 100) / 100,
    effects: Math.round(clamp01(settings.effects) * 100) / 100,
  });
}

/**
 * Convert viewport ground share (0..1, smaller = closer) into a smooth 0..1 zoom factor.
 * At >= 0.45 share (wide rooftop view), returns 0; at <= 0.045 share (close street view), returns 1.
 */
export function zoomLevelFromShare(share: number): number {
  if (!Number.isFinite(share)) return 0;
  return 1 - smoothstep(0.045, 0.45, share);
}

const HARBOR_KINDS = new Set<StructureKind>(["ship", "containers", "warehouse", "tidal"]);
const INDUSTRY_KINDS = new Set<StructureKind>([
  "factory",
  "data",
  "wasteplant",
  "waterworks",
  "battery",
]);
const PARK_KINDS = new Set<StructureKind>(["tree", "fountain"]);

/**
 * Weight a point inside/near the viewport rect: 1 inside, smooth falloff over a soft margin.
 */
function rectWeight(x: number, y: number, rect: MixRect, padX: number, padY: number): number {
  const dx = x < rect.x0 ? rect.x0 - x : x > rect.x1 ? x - rect.x1 : 0;
  const dy = y < rect.y0 ? rect.y0 - y : y > rect.y1 ? y - rect.y1 : 0;
  if (dx === 0 && dy === 0) return 1;
  if (dx >= padX || dy >= padY) return 0;
  const wx = 1 - dx / padX;
  const wy = 1 - dy / padY;
  return wx * wy;
}

/**
 * Sample visible structures and protest crowds to produce the target ambient sound mix.
 * Cheap enough to run ~4 times per second without affecting frame rate.
 */
export function sampleCityMix(input: {
  world: IsoWorld;
  state: IsoState;
  crowd: readonly Spot[];
  /** Barricades and protest fires: protest activity you can see even where few protesters stand. */
  protestActivity?: readonly Spot[];
  rect: MixRect;
  viewShare: number;
  cutsceneTier?: number;
  /** Day phase drawn by the city map (0..1). Omitted means full daylight. */
  phase?: number;
}): SoundMix {
  const {
    world,
    state,
    crowd,
    protestActivity = [],
    rect,
    viewShare,
    cutsceneTier = 0,
    phase,
  } = input;
  const zoom = zoomLevelFromShare(viewShare);
  const w = Math.max(1, rect.x1 - rect.x0);
  const h = Math.max(1, rect.y1 - rect.y0);
  const padX = w * 0.22;
  const padY = h * 0.22;

  let totalWeight = 0;
  let harborScore = 0;
  let industryScore = 0;
  let parkScore = 0;
  let constructionScore = 0;

  for (const s of world.structures) {
    const p = project(s.wx + s.size * 0.5, s.wy + s.size * 0.5);
    const wt = rectWeight(p.x, p.y, rect, padX, padY);
    if (wt <= 0) continue;

    const area = s.size === 2 ? 1.8 : 1;
    const contrib = wt * area;
    totalWeight += contrib;

    if (HARBOR_KINDS.has(s.kind)) {
      harborScore += contrib * (s.kind === "ship" ? 1.9 : 1.2);
    }
    if (INDUSTRY_KINDS.has(s.kind) || s.automated) {
      const mult = s.kind === "factory" || s.kind === "data" ? 1.35 : s.automated ? 0.9 : 1.0;
      industryScore += contrib * mult;
    }
    if (PARK_KINDS.has(s.kind)) {
      parkScore += contrib * (s.kind === "fountain" ? 2.2 : 0.9);
    }
    if (s.kind === "crane" || s.staged) {
      constructionScore += contrib * (s.kind === "crane" ? 2.0 : 1.4);
    }
  }

  // Also check sea/pier cells sparsely (every 3rd cell = 1 per sim tile) so open harbor water counts.
  let seaTiles = 0;
  let sampledTiles = 0;
  const size = world.size;
  for (let wy = 1; wy < size; wy += 3) {
    for (let wx = 1; wx < size; wx += 3) {
      const cell = world.cells[wy * size + wx];
      if (!cell) continue;
      const p = project(wx, wy);
      const wt = rectWeight(p.x, p.y, rect, padX * 0.6, padY * 0.6);
      if (wt <= 0) continue;
      sampledTiles += wt;
      if (cell.kind === "sea" || cell.kind === "pier") {
        seaTiles += wt * (cell.kind === "pier" ? 1.4 : 0.8);
      }
    }
  }

  const denom = Math.max(8, totalWeight);
  const zoomPresence = 0.28 + 0.72 * zoom;

  const seaShare = sampledTiles > 0 ? clamp01(seaTiles / Math.max(4, sampledTiles * 0.45)) : 0;
  const harborRaw = clamp01(harborScore / Math.max(5, denom * 0.28) + seaShare * 0.65);
  const industryRaw = clamp01(industryScore / Math.max(5, denom * 0.34));
  const parkRaw = clamp01(parkScore / Math.max(5, denom * 0.32));
  const constructionRaw = clamp01(constructionScore / Math.max(3, denom * 0.16));

  const blackout = clamp01(state.blackout);
  const powerScale = 1 - blackout * 0.45;

  // Zoom-based core ambience
  const rooftop = clamp01(0.32 + (1 - zoom) * 0.68);
  const carDensity = clamp01(state.cars / 45);
  const walkerDensity = clamp01(state.walkers / 32);
  const traffic = clamp01(smoothstep(0.12, 0.85, zoom) * (0.45 + 0.55 * carDensity) * powerScale);
  const street = clamp01(smoothstep(0.28, 0.95, zoom) * (0.4 + 0.6 * walkerDensity));

  // Protest proximity: driven by the protesters actually on (or just off) screen, not by the
  // share of the whole city's crowd. Zooming in on any protest group, even a small splinter of a
  // big protest spread across town, brings its noise up; panning away lets it fade out.
  let protest = 0;
  const activeTier = Math.max(cutsceneTier, state.protest.tier);
  if (cutsceneTier > 0) {
    protest = clamp01(0.55 + cutsceneTier * 0.11);
  } else if (state.protest.tier > 0 && (crowd.length > 0 || protestActivity.length > 0)) {
    let visibleCrowd = 0;
    for (const spot of crowd) {
      const p = project(spot.wx, spot.wy);
      visibleCrowd += rectWeight(p.x, p.y, rect, padX * 1.3, padY * 1.3);
    }
    for (const spot of protestActivity) {
      const p = project(spot.wx, spot.wy);
      visibleCrowd += 1.5 * rectWeight(p.x, p.y, rect, padX * 1.3, padY * 1.3);
    }
    // About 3 protesters in view already read as a crowd; more adds little.
    const presence = 1 - Math.exp(-visibleCrowd / 2.2);
    const tierScale = 0.8 + state.protest.tier * 0.05; // tier 1: 0.85, tier 4: 1.0
    // From far above, a protest is a distant murmur; at street level it is right beside you.
    const protestZoom = 0.3 + 0.7 * zoom;
    protest = clamp01(presence * tierScale * protestZoom);
  }

  const park = clamp01(parkRaw * zoomPresence);
  // Birds settle down as the map's lights come on, and stay silent while those lights are fully on.
  const birdDaylight = phase === undefined ? 1 : 1 - clamp01(nightLightGlow(darkness(phase, 0.55)));

  return {
    zoom,
    rooftop,
    traffic,
    street,
    harbor: clamp01(harborRaw * zoomPresence),
    industry: clamp01(industryRaw * zoomPresence * powerScale),
    park,
    birds: park * birdDaylight,
    birdDaylight,
    construction: clamp01(constructionRaw * (0.25 + 0.75 * zoom)),
    protest,
    protestTier: activeTier,
    waterShort: state.waterShort,
    blackout,
  };
}

const POP_MILESTONES = [100_000, 150_000, 200_000, 250_000, 300_000, 400_000, 500_000];

/**
 * Determine which game-moment sound(s) should play when a year finishes advancing.
 */
export function classifyYearOutcome(prev: Ledger, next: Ledger): YearSoundOutcome {
  const gameOver = isGameOver(next);
  const covers = next.covers ?? { power: 1, water: 1, waste: 1 };
  const blackout = covers.power < 1;
  const shortfall = covers.water < 1 || covers.waste < 1;
  const protestTier =
    next.unrest?.flare?.year === next.year
      ? next.unrest.flare.line <= 30
        ? 4
        : next.unrest.flare.line <= 50
          ? 3
          : next.unrest.flare.line <= 60
            ? 2
            : 1
      : 0;

  let milestone = false;
  if (!gameOver && !blackout && !shortfall && !next.protest && protestTier === 0) {
    const newEvents = (next.events ?? []).filter((e) => e.year === next.year);
    const hasPositiveEvent = newEvents.some(
      (e) =>
        /research/i.test(e.label) ||
        /opened|completed|built/i.test(e.label) ||
        /automation completed/i.test(e.label),
    );
    const crossedPop = POP_MILESTONES.some((m) => prev.population < m && next.population >= m);
    const hitDecade = next.year > 1 && next.year % 10 === 0 && next.stability >= 70;
    const strongRecovery = prev.stability < 75 && next.stability >= 82;
    milestone = hasPositiveEvent || crossedPop || hitDecade || strongRecovery;
  }

  return { gameOver, blackout, shortfall, milestone, protestTier };
}

/**
 * Protest crowd chant clips (public/audio/protest-chant-N.mp3):
 * 1 "They took our jobs!", 2 "They took— they took our jobs!",
 * 3 "Dey terk er jerbs!", 4 "Ter-ker-der! Der-ka-derr!".
 */
export const PROTEST_CHANT_CLIPS = 4;

/**
 * Pick which recorded chant the crowd shouts next. Small protests (tier 1-2) mostly shout the
 * clear "They took our jobs!" lines with an occasional slurred "Dey terk er jerbs!"; big protests
 * (tier 3-4) lean heavily on the slurred and fully garbled "Ter-ker-der!" chants. The previous
 * clip is never repeated straight away.
 */
export function pickProtestChantClip(
  tier: number,
  previous: number,
  random: () => number = Math.random,
): number {
  const weights = tier >= 3 ? [0.15, 0.15, 0.32, 0.38] : [0.42, 0.4, 0.18, 0];
  if (previous >= 1 && previous <= PROTEST_CHANT_CLIPS) weights[previous - 1] = 0;
  const total = weights.reduce((a, b) => a + b, 0);
  let roll = random() * total;
  for (let i = 0; i < weights.length; i++) {
    roll -= weights[i]!;
    if (roll < 0 && weights[i]! > 0) return i + 1;
  }
  for (let i = weights.length - 1; i >= 0; i--) if (weights[i]! > 0) return i + 1;
  return 1;
}
