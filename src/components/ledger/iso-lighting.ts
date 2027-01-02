/**
 * Lighting profiles, color-tinting math, and time-of-day selection for the
 * Terkerder isometric map graphics overhaul (Step 1: directional shading,
 * cast shadows, richer ground/roads/foliage, and night window glow).
 */

export type MapStyle = "classic" | "morning" | "day" | "evening" | "night";
export type TimeOfDayChoice = "auto" | MapStyle;

export const TIME_OF_DAY_CHOICES: readonly TimeOfDayChoice[] = [
  "auto",
  "morning",
  "day",
  "evening",
  "night",
  "classic",
];

export const MAP_STYLE_LABEL: Record<TimeOfDayChoice, string> = {
  auto: "Auto",
  morning: "Morning",
  day: "Day",
  evening: "Evening",
  night: "Night",
  classic: "Classic",
};

export const AUTO_CYCLE: readonly Exclude<MapStyle, "classic">[] = [
  "morning",
  "day",
  "evening",
  "night",
];

export const MAP_STYLE_STORAGE_KEY = "terkerder-map-style-v1";

/**
 * Year-stepped Auto cycle: each Advance year steps cleanly through
 * Morning -> Day -> Evening -> Night -> Morning... so the map never shifts
 * distractingly mid-turn and static layer caches never rebuild unnecessarily.
 */
export function resolveMapStyle(choice: TimeOfDayChoice, year: number): MapStyle {
  if (choice !== "auto") return choice;
  const idx = ((Math.floor(year) - 1) % AUTO_CYCLE.length + AUTO_CYCLE.length) % AUTO_CYCLE.length;
  return AUTO_CYCLE[idx]!;
}

export function parseTimeOfDayChoice(raw: string | null | undefined): TimeOfDayChoice | null {
  if (!raw) return null;
  const v = raw.trim().toLowerCase();
  if (
    v === "auto" ||
    v === "classic" ||
    v === "morning" ||
    v === "day" ||
    v === "evening" ||
    v === "night"
  ) {
    return v;
  }
  return null;
}

export type FaceTint = {
  readonly mul: readonly [number, number, number];
  readonly add: readonly [number, number, number];
};

export type LightingProfile = {
  readonly mode: MapStyle;
  readonly isOverhaul: boolean;
  readonly backdrop: string;
  /** Which visible isometric box face receives the primary directional key light. */
  readonly sunSide: "left" | "right";
  readonly top: FaceTint;
  readonly left: FaceTint;
  readonly right: FaceTint;
  readonly ground: FaceTint;
  readonly treeSun: FaceTint;
  readonly treeMid: FaceTint;
  readonly treeShadow: FaceTint;
  /** Ambient tint for dynamic entities (cars, walkers, boats) so they stay cohesive at night. */
  readonly entityTint: FaceTint;
  /** Screen px cast-shadow offset per px of structure height h. */
  readonly shadowDx: number;
  readonly shadowDy: number;
  readonly shadowColor: string;
  readonly shadowAlpha: number;
  /** Subtle contact ambient occlusion at building bases. */
  readonly aoAlpha: number;
  /** Thin sunlit rim highlight on sun-facing roof ridges. */
  readonly rimColor: string;
  readonly rimAlpha: number;
  /** High-contrast road, lane marking, crosswalk, and curb palette. */
  readonly roadColor: string;
  readonly roadStripe: string;
  readonly roadCrosswalk: string;
  readonly curbColor: string;
  /** Step 1 ambient-tinted water colors (full mirror water/reflections come in Step 2). */
  readonly seaColors: readonly [string, string, string];
  readonly riverColor: string;
  readonly waterSparkle: string;
  /** Window glass colors on sunlit vs shadowed faces. */
  readonly windowSun: string;
  readonly windowShadow: string;
  /** 0..1 strength of warm interior window lights & night glows. */
  readonly emissiveStrength: number;
  /** Optional subtle full-frame atmospheric color wash. */
  readonly washColor: string | null;
};

export const LIGHTING_PROFILES: Record<MapStyle, LightingProfile> = {
  classic: {
    mode: "classic",
    isOverhaul: false,
    backdrop: "#12202c",
    sunSide: "left",
    top: { mul: [1, 1, 1], add: [0, 0, 0] },
    left: { mul: [1, 1, 1], add: [0, 0, 0] },
    right: { mul: [1, 1, 1], add: [0, 0, 0] },
    ground: { mul: [1, 1, 1], add: [0, 0, 0] },
    treeSun: { mul: [1, 1, 1], add: [0, 0, 0] },
    treeMid: { mul: [1, 1, 1], add: [0, 0, 0] },
    treeShadow: { mul: [1, 1, 1], add: [0, 0, 0] },
    entityTint: { mul: [1, 1, 1], add: [0, 0, 0] },
    shadowDx: 0,
    shadowDy: 0,
    shadowColor: "#000000",
    shadowAlpha: 0,
    aoAlpha: 0,
    rimColor: "#ffffff",
    rimAlpha: 0,
    roadColor: "#474c55",
    roadStripe: "#e3d27a",
    roadCrosswalk: "rgba(235,235,230,0.55)",
    curbColor: "#8f949b",
    seaColors: ["#2a6f97", "#2b7299", "#286b93"],
    riverColor: "#3d93c4",
    waterSparkle: "rgba(200,235,255,0.5)",
    windowSun: "#4e6d88",
    windowShadow: "#4e6d88",
    emissiveStrength: 0,
    washColor: null,
  },

  morning: {
    mode: "morning",
    isOverhaul: true,
    backdrop: "#151722",
    sunSide: "right",
    // Golden-pink sunrise from the right (east): right face catches warm rose-peach key light,
    // left face gets cool lavender-blue dawn shadow fill.
    top: { mul: [1.14, 1.06, 1.01], add: [15, 9, 11] },
    left: { mul: [0.56, 0.60, 0.78], add: [6, 6, 18] },
    right: { mul: [1.22, 1.03, 0.90], add: [26, 11, 8] },
    ground: { mul: [0.97, 0.93, 0.92], add: [10, 6, 9] },
    treeSun: { mul: [1.10, 1.08, 0.88], add: [16, 11, 4] },
    treeMid: { mul: [0.84, 0.92, 0.84], add: [4, 7, 6] },
    treeShadow: { mul: [0.50, 0.60, 0.70], add: [3, 5, 12] },
    entityTint: { mul: [0.98, 0.94, 0.95], add: [10, 6, 8] },
    shadowDx: -1.06,
    shadowDy: 0.16,
    shadowColor: "#1a1632",
    shadowAlpha: 0.36,
    aoAlpha: 0.22,
    rimColor: "#ffd8cc",
    rimAlpha: 0.56,
    roadColor: "#333542",
    roadStripe: "#f5dba4",
    roadCrosswalk: "rgba(246,238,236,0.72)",
    curbColor: "#b0a6b2",
    seaColors: ["#2d5e80", "#306285", "#29597a"],
    riverColor: "#4a82a6",
    waterSparkle: "rgba(255,222,208,0.62)",
    windowSun: "#e0b09c",
    windowShadow: "#384462",
    emissiveStrength: 0.32,
    washColor: "rgba(255,198,208,0.045)",
  },

  day: {
    mode: "day",
    isOverhaul: true,
    backdrop: "#131c26",
    sunSide: "left",
    // High crisp midday sun slightly from SW.
    top: { mul: [1.16, 1.16, 1.12], add: [11, 11, 8] },
    left: { mul: [1.04, 1.03, 0.98], add: [7, 6, 2] },
    right: { mul: [0.64, 0.71, 0.82], add: [0, 5, 14] },
    ground: { mul: [1.02, 1.04, 0.98], add: [4, 6, 2] },
    treeSun: { mul: [1.10, 1.16, 0.94], add: [10, 14, 2] },
    treeMid: { mul: [0.90, 1.02, 0.86], add: [2, 8, 2] },
    treeShadow: { mul: [0.56, 0.70, 0.68], add: [0, 4, 8] },
    entityTint: { mul: [1.02, 1.02, 1.0], add: [3, 3, 2] },
    shadowDx: 0.30,
    shadowDy: 0.18,
    shadowColor: "#102033",
    shadowAlpha: 0.22,
    aoAlpha: 0.20,
    rimColor: "#fffef6",
    rimAlpha: 0.45,
    roadColor: "#353a44",
    roadStripe: "#f6e184",
    roadCrosswalk: "rgba(248,248,244,0.75)",
    curbColor: "#b8bec6",
    seaColors: ["#256c96", "#28729e", "#236891"],
    riverColor: "#3b92c2",
    waterSparkle: "rgba(232,248,255,0.62)",
    windowSun: "#89b7d6",
    windowShadow: "#3d5973",
    emissiveStrength: 0,
    washColor: null,
  },

  evening: {
    mode: "evening",
    isOverhaul: true,
    backdrop: "#141213",
    sunSide: "left",
    // Golden-hour sunset from the left (SW), matching the Golden-Hour Miniature reference:
    // rich warm amber key on left, cool slate-violet fill on right, long raking shadows.
    top: { mul: [1.15, 1.03, 0.86], add: [17, 7, -4] },
    left: { mul: [1.26, 1.02, 0.74], add: [30, 10, -6] },
    right: { mul: [0.50, 0.52, 0.66], add: [4, 2, 12] },
    ground: { mul: [1.00, 0.91, 0.78], add: [12, 4, -5] },
    treeSun: { mul: [1.18, 1.06, 0.70], add: [18, 10, -4] },
    treeMid: { mul: [0.88, 0.88, 0.68], add: [6, 4, -2] },
    treeShadow: { mul: [0.46, 0.54, 0.56], add: [4, 2, 8] },
    entityTint: { mul: [1.05, 0.93, 0.80], add: [12, 4, -4] },
    shadowDx: 1.10,
    shadowDy: 0.16,
    shadowColor: "#181020",
    shadowAlpha: 0.44,
    aoAlpha: 0.25,
    rimColor: "#ffe2a6",
    rimAlpha: 0.64,
    roadColor: "#333038",
    roadStripe: "#f6d072",
    roadCrosswalk: "rgba(250,236,214,0.72)",
    curbColor: "#b29f8b",
    seaColors: ["#335f75", "#36637a", "#2e596e"],
    riverColor: "#4b7b91",
    waterSparkle: "rgba(255,216,138,0.72)",
    windowSun: "#e3b37a",
    windowShadow: "#2f3852",
    emissiveStrength: 0.42,
    washColor: "rgba(255,168,92,0.045)",
  },

  night: {
    mode: "night",
    isOverhaul: true,
    backdrop: "#080c18",
    sunSide: "left",
    // Moonlit indigo night: deep cool ambient walls so warm interior window glow pops.
    top: { mul: [0.28, 0.35, 0.52], add: [2, 5, 16] },
    left: { mul: [0.34, 0.42, 0.60], add: [2, 6, 18] },
    right: { mul: [0.20, 0.26, 0.42], add: [0, 3, 12] },
    ground: { mul: [0.27, 0.33, 0.49], add: [2, 5, 14] },
    treeSun: { mul: [0.30, 0.42, 0.52], add: [0, 5, 10] },
    treeMid: { mul: [0.23, 0.34, 0.44], add: [0, 3, 9] },
    treeShadow: { mul: [0.16, 0.24, 0.34], add: [0, 2, 8] },
    entityTint: { mul: [0.42, 0.48, 0.66], add: [4, 6, 14] },
    shadowDx: 0.34,
    shadowDy: 0.16,
    shadowColor: "#030612",
    shadowAlpha: 0.28,
    aoAlpha: 0.30,
    rimColor: "#7ba4db",
    rimAlpha: 0.26,
    roadColor: "#181e2c",
    roadStripe: "#6d7688",
    roadCrosswalk: "rgba(155,172,202,0.42)",
    curbColor: "#39445c",
    seaColors: ["#0d1e38", "#102340", "#0b1a30"],
    riverColor: "#142c4d",
    waterSparkle: "rgba(165,198,242,0.34)",
    windowSun: "#1c2b48",
    windowShadow: "#131e36",
    emissiveStrength: 1,
    washColor: "rgba(8,16,44,0.10)",
  },
};

const tintCache = new Map<string, string>();

function parseHex(hex: string): [number, number, number] {
  const clean = hex.startsWith("#") ? hex.slice(1) : hex;
  if (clean.length === 3) {
    const r = parseInt(clean[0]! + clean[0]!, 16);
    const g = parseInt(clean[1]! + clean[1]!, 16);
    const b = parseInt(clean[2]! + clean[2]!, 16);
    return [r, g, b];
  }
  const n = parseInt(clean, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

export function tintHex(hex: string, tint: FaceTint, keyPrefix: string): string {
  const key = `${keyPrefix}|${hex}`;
  let out = tintCache.get(key);
  if (!out) {
    const [r, g, b] = parseHex(hex);
    const cr = Math.max(0, Math.min(255, Math.round(r * tint.mul[0] + tint.add[0])));
    const cg = Math.max(0, Math.min(255, Math.round(g * tint.mul[1] + tint.add[1])));
    const cb = Math.max(0, Math.min(255, Math.round(b * tint.mul[2] + tint.add[2])));
    out = `rgb(${cr},${cg},${cb})`;
    tintCache.set(key, out);
  }
  return out;
}
