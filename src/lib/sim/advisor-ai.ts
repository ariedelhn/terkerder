/**
 * Bring-your-own-key AI advisor chat for Terkerder.
 *
 * Supports:
 * - Google Gemini (default, free tier via Google AI Studio, direct browser CORS)
 * - xAI Grok (OpenAI-compatible API at https://api.x.ai/v1, direct browser CORS)
 * - Generic OpenAI-compatible endpoint (custom base URL + model + key)
 *
 * Key safety:
 * - Keys are stored ONLY in dedicated localStorage entries, never in game saves
 *   (vesper-ledger-v1 / vesper-ledger-saves-v1), URLs, logs, or error messages.
 * - Gemini keys are sent in the x-goog-api-key request header, never the URL query string.
 * - xAI / OpenAI-compatible keys are sent in the Authorization: Bearer header.
 * - Advisors only advise; they never mutate the game ledger.
 */

import { getLang } from "../i18n/index.ts";
import type { AdvisorId } from "./advisors.ts";
import { nextProtestLine } from "./advisors.ts";
import { incomeBreakdown, expenseBreakdown } from "./books-view.ts";
import { RESEARCH, RESEARCH_IDS, oilCount, researchDone, researchStatus } from "./energy.ts";
import { formatNavTargetsForPrompt } from "./nav-targets.ts";
import { formatLanesForPrompt } from "./advisor-lanes.ts";
import {
  MEGA_DEFS,
  MEGA_IDS,
  SECTORS,
  asCulture,
  asCutback,
  asHomebuild,
  asIndustry,
  asMega,
  asOwnership,
  asPolice,
  asPublicHiring,
  asUnrest,
  asUtilitiesAuto,
  asWorksOffice,
  serviceOutlook,
  crimeIndex,
  crimeStabilityCeiling,
  dealOf,
  dividendAmountOf,
  dueThisYear,
  homePrice,
  housingBracketsOf,
  pollutionIndex,
  stipendAmountOf,
  taxBrackets,
  vacancyRate,
  type Bracket,
  type Ledger,
} from "./engine.ts";
import { formatMarks } from "./format.ts";

export type AiProviderId = "gemini" | "xai" | "openai-compatible";

/** Current fast, free-tier-eligible Gemini text model (single easy-to-change constant). */
export const GEMINI_MODEL = "gemini-3.5-flash-lite";
export const GEMINI_API_BASE = "https://generativelanguage.googleapis.com/v1beta/models";

/** Current cheapest/fast xAI Grok text model (single easy-to-change constant). */
export const XAI_MODEL = "grok-4.3";
export const XAI_API_BASE = "https://api.x.ai/v1";

/** Dedicated localStorage keys — strictly separate from vesper-ledger-v1 game saves. */
export const AI_KEY_STORAGE = "terkerder-ai-key-v1";
export const AI_XAI_KEY_STORAGE = "terkerder-ai-key-xai-v1";
export const AI_CUSTOM_KEY_STORAGE = "terkerder-ai-key-custom-v1";
export const AI_CONFIG_STORAGE = "terkerder-ai-config-v1";

/** Bolt Clippy onboarding / tip popup preferences. */
export const BOLT_CLIPPY_PREF_KEY = "terkerder-bolt-clippy-v1";
export const BOLT_CLIPPY_SESSION_KEY = "terkerder-bolt-clippy-session-v1";

/** Per-advisor chat history in sessionStorage. */
export const ADVISOR_CHAT_STORAGE_PREFIX = "terkerder-advisor-chat-v1:";
export const MAX_CHAT_MESSAGES = 24;
export const MAX_SNAPSHOT_CHARS = 12_000;
export const MIN_REQUEST_INTERVAL_MS = 3_000;

export interface AiProviderConfig {
  provider: AiProviderId;
  xaiModel?: string;
  customBaseUrl?: string;
  customModel?: string;
}

export interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  text: string;
  at: number;
}

export interface AdvisorPersona {
  id: AdvisorId;
  name: string;
  shortName: string;
  role: string;
  voice: string;
  expertise: string;
  starters: readonly string[];
}

export const ADVISOR_PERSONAS: Record<AdvisorId, AdvisorPersona> = {
  stability: {
    id: "stability",
    name: "Marisol Reyes",
    shortName: "Marisol",
    role: "Stability chief",
    voice:
      "Direct, street-smart, compassionate but unsentimental. You hear the mood on Harbor Avenue before it hits the ledger. Short, punchy sentences.",
    expertise:
      "Social stability, protest lines and waves, policing levels, crime, tax anger, cost-of-living pain, and keeping the city from boiling over.",
    starters: [
      "How do I stop the protests?",
      "Why did stability move this year?",
      "Is Strong police worth the extra cost?",
      "What is my biggest stability risk right now?",
    ],
  },
  urban: {
    id: "urban",
    name: "Elena Vasquez",
    shortName: "Elena",
    role: "Urban Planner",
    voice:
      "Practical, architectural, observant about neighborhoods and families. You speak clearly about homes, rents, transit, parks, and city growth.",
    expertise:
      "Housing supply per income bracket (High, Middle, Low), vacancies, home prices and rent pain, Home building, Gates, Culture & Leisure, and Residential Arcology.",
    starters: [
      "Which bracket is short on homes?",
      "How do I bring home prices down?",
      "Should I change Gates or Home building?",
      "Is Culture & Leisure worth starting now?",
    ],
  },
  robot: {
    id: "robot",
    name: "B0-LT “Bolt”",
    shortName: "Bolt",
    role: "Automation droid",
    voice:
      "Crisp, upbeat, slightly mechanical civic droid with dry wit. You may refer to yourself as Terkerder's civic automation droid (in character), never as a real-world LLM or outside AI.",
    expertise:
      "Firm AI adoption, per-sector automation stances (Hands off, Slow/Off-ramp, Tax), machine ownership, job displacement, youth unemployment, retraining, public hiring, and demand cutbacks.",
    starters: [
      "How fast is automation taking jobs?",
      "Which sector should I automate or tax next?",
      "Why are firms cutting production?",
      "How do I protect workers without crashing output?",
    ],
  },
  energy: {
    id: "energy",
    name: "Tomás Brandt",
    shortName: "Tomás",
    role: "Energy chief",
    voice:
      "Gravelly, engineer-minded, focused on megawatts, grid margins, and reliability. You hate blackouts and oil shocks equally.",
    expertise:
      "Power capacity and cover, Oil, Solar, Tidal, Offshore wind, Grid batteries, Energy research, Water and Waste utilities, Utilities autopilot, air pollution, and Fusion Core.",
    starters: [
      "Do I have enough power for the next 10 years?",
      "Should I build wind, tidal, or solar next?",
      "How do I cut oil dependence and pollution?",
      "What should I research next in energy?",
    ],
  },
  treasury: {
    id: "treasury",
    name: "Felix Moreau",
    shortName: "Felix",
    role: "Treasurer",
    voice:
      "Sharp, calm, slightly dry accountant who cares about sustainable cash flow, debt service, and inflation. Every coin has an opportunity cost.",
    expertise:
      "The Books (income by source and expenses by group), reserve, deficit/surplus, loans and debt service, income and industry taxes, stipend/dividend costs and inflation risk.",
    starters: [
      "Why am I losing money every year?",
      "What should I cut or raise first?",
      "Is my debt getting dangerous?",
      "Are my stipend and dividend driving inflation?",
    ],
  },
  historian: {
    id: "historian",
    name: "Emilio Calderón",
    shortName: "Emilio",
    role: "City historian",
    voice:
      "Reflective, narrative, grounded in the city's actual record. You connect today's crisis to earlier choices and turning points without rambling.",
    expertise:
      "Terkerder's trajectory over the years, turning points, statute events, past protest waves, economic eras, and how today compares to earlier years.",
    starters: [
      "What happened in my city so far?",
      "What was our biggest turning point?",
      "How does today compare to our best years?",
      "What mistake are we repeating?",
    ],
  },
};

export const ADVISOR_ORDER: readonly AdvisorId[] = [
  "stability",
  "urban",
  "robot",
  "energy",
  "treasury",
  "historian",
];

type StorageLike = Pick<Storage, "getItem" | "setItem" | "removeItem">;

function getLocal(storage?: StorageLike): StorageLike | undefined {
  if (storage) return storage;
  try {
    return typeof localStorage !== "undefined" ? localStorage : undefined;
  } catch {
    return undefined;
  }
}

function getSession(storage?: StorageLike): StorageLike | undefined {
  if (storage) return storage;
  try {
    return typeof sessionStorage !== "undefined" ? sessionStorage : undefined;
  } catch {
    return undefined;
  }
}

export function storageKeyForProvider(provider: AiProviderId): string {
  if (provider === "xai") return AI_XAI_KEY_STORAGE;
  if (provider === "openai-compatible") return AI_CUSTOM_KEY_STORAGE;
  return AI_KEY_STORAGE;
}

export function loadAiConfig(storage?: StorageLike): AiProviderConfig {
  const store = getLocal(storage);
  if (!store) return { provider: "gemini" };
  try {
    const raw = store.getItem(AI_CONFIG_STORAGE);
    if (!raw) return { provider: "gemini" };
    const parsed = JSON.parse(raw) as Partial<AiProviderConfig>;
    const provider: AiProviderId =
      parsed.provider === "xai" || parsed.provider === "openai-compatible" ? parsed.provider : "gemini";
    return {
      provider,
      xaiModel: typeof parsed.xaiModel === "string" && parsed.xaiModel.trim() ? parsed.xaiModel.trim() : undefined,
      customBaseUrl:
        typeof parsed.customBaseUrl === "string" && parsed.customBaseUrl.trim()
          ? parsed.customBaseUrl.trim()
          : undefined,
      customModel:
        typeof parsed.customModel === "string" && parsed.customModel.trim()
          ? parsed.customModel.trim()
          : undefined,
    };
  } catch {
    return { provider: "gemini" };
  }
}

export function saveAiConfig(config: AiProviderConfig, storage?: StorageLike): void {
  const store = getLocal(storage);
  if (!store) return;
  try {
    const clean: AiProviderConfig = {
      provider: config.provider,
      ...(config.xaiModel?.trim() ? { xaiModel: config.xaiModel.trim() } : {}),
      ...(config.customBaseUrl?.trim() ? { customBaseUrl: config.customBaseUrl.trim() } : {}),
      ...(config.customModel?.trim() ? { customModel: config.customModel.trim() } : {}),
    };
    store.setItem(AI_CONFIG_STORAGE, JSON.stringify(clean));
  } catch {
    // Ignore storage quota/privacy errors.
  }
}

export function loadApiKey(provider: AiProviderId = "gemini", storage?: StorageLike): string {
  const store = getLocal(storage);
  if (!store) return "";
  try {
    return (store.getItem(storageKeyForProvider(provider)) ?? "").trim();
  } catch {
    return "";
  }
}

export function saveApiKey(key: string, provider: AiProviderId = "gemini", storage?: StorageLike): void {
  const store = getLocal(storage);
  if (!store) return;
  const trimmed = key.trim();
  try {
    if (!trimmed) {
      store.removeItem(storageKeyForProvider(provider));
    } else {
      store.setItem(storageKeyForProvider(provider), trimmed);
    }
  } catch {
    // Ignore storage errors.
  }
}

export function forgetApiKey(provider: AiProviderId = "gemini", storage?: StorageLike): void {
  const store = getLocal(storage);
  if (!store) return;
  try {
    store.removeItem(storageKeyForProvider(provider));
  } catch {
    // Ignore storage errors.
  }
}

export function forgetAllApiKeys(storage?: StorageLike): void {
  forgetApiKey("gemini", storage);
  forgetApiKey("xai", storage);
  forgetApiKey("openai-compatible", storage);
}

export function hasActiveAiKey(storage?: StorageLike): boolean {
  const cfg = loadAiConfig(storage);
  const key = loadApiKey(cfg.provider, storage);
  if (!key) return false;
  if (cfg.provider === "openai-compatible") {
    return Boolean(validateCustomBaseUrl(cfg.customBaseUrl ?? "") && (cfg.customModel ?? "").trim());
  }
  return true;
}

/** Mask an API key for UI display, revealing only the last 4 characters. */
export function maskApiKey(key: string): string {
  const trimmed = key.trim();
  if (!trimmed) return "";
  if (trimmed.length <= 4) return "••••";
  return `••••${trimmed.slice(-4)}`;
}

/** Validate a custom OpenAI-compatible base URL (HTTPS only, or localhost/127.0.0.1 for local models). */
export function validateCustomBaseUrl(raw: string): string | null {
  const trimmed = raw.trim().replace(/\/+$/, "");
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    const isLocal =
      parsed.hostname === "localhost" ||
      parsed.hostname === "127.0.0.1" ||
      parsed.hostname === "[::1]";
    if (parsed.protocol === "https:" || (parsed.protocol === "http:" && isLocal)) {
      return trimmed;
    }
    return null;
  } catch {
    return null;
  }
}

export function providerDisplayName(provider: AiProviderId): string {
  if (provider === "xai") return "xAI Grok";
  if (provider === "openai-compatible") return "OpenAI-compatible";
  return "Google Gemini";
}

export function activeModelName(config: AiProviderConfig): string {
  if (config.provider === "xai") return config.xaiModel?.trim() || XAI_MODEL;
  if (config.provider === "openai-compatible") return config.customModel?.trim() || "";
  return GEMINI_MODEL;
}

/** Remove any API key or token-like substring from an error string before showing it. */
export function sanitizeErrorMessage(message: string, apiKey?: string): string {
  let out = message || "Something went wrong.";
  if (apiKey && apiKey.trim().length >= 6) {
    out = out.split(apiKey.trim()).join("[redacted]");
  }
  out = out.replace(/AIza[0-9A-Za-z_-]{10,}/g, "[redacted]");
  out = out.replace(/xai-[0-9A-Za-z_-]{10,}/g, "[redacted]");
  out = out.replace(/sk-[0-9A-Za-z_-]{10,}/g, "[redacted]");
  out = out.replace(/Bearer\s+[0-9A-Za-z._-]+/gi, "Bearer [redacted]");
  return out;
}

/** Map HTTP status / provider error payloads to friendly, key-safe user messages. */
export function mapProviderError(
  status: number | null,
  bodyText: string,
  provider: AiProviderId,
  apiKey?: string,
): string {
  const lower = (bodyText || "").toLowerCase();
  if (
    status === 429 ||
    lower.includes("resource_exhausted") ||
    lower.includes("quota") ||
    lower.includes("rate limit") ||
    lower.includes("too many requests")
  ) {
    return provider === "gemini"
      ? "Bolt: we hit today's free limit — try again in a bit or tomorrow."
      : `Bolt: ${providerDisplayName(provider)} rate or quota limit reached — try again in a bit.`;
  }
  if (
    status === 401 ||
    status === 403 ||
    lower.includes("api_key_invalid") ||
    lower.includes("api key not valid") ||
    lower.includes("invalid api key") ||
    lower.includes("incorrect api key") ||
    lower.includes("unauthorized") ||
    lower.includes("permission_denied")
  ) {
    return `That ${providerDisplayName(provider)} key didn't work. Check that you copied the full key, or forget it and paste a new one.`;
  }
  if (status === 404 || lower.includes("not found")) {
    return `Model or endpoint not found on ${providerDisplayName(provider)}. Check the model name or try again.`;
  }
  if (status === null || status === 0) {
    return `Can't reach ${providerDisplayName(provider)} right now. Check your internet connection (or CORS settings for custom endpoints) and try again.`;
  }
  if (status >= 500) {
    return `${providerDisplayName(provider)} is having a temporary hiccup (HTTP ${status}). Try again in a moment.`;
  }
  const clean = sanitizeErrorMessage(bodyText.slice(0, 180), apiKey).trim();
  return clean
    ? `${providerDisplayName(provider)} returned an error (HTTP ${status}): ${clean}`
    : `${providerDisplayName(provider)} returned HTTP ${status}. Try again.`;
}

// --- Client-side rate limiter ---

export interface RateLimiter {
  canRequest(now?: number): boolean;
  remainingMs(now?: number): number;
  recordRequest(now?: number): void;
  reset(): void;
}

export function createRateLimiter(minIntervalMs = MIN_REQUEST_INTERVAL_MS): RateLimiter {
  let lastAt = -Infinity;
  return {
    canRequest(now = Date.now()) {
      return now - lastAt >= minIntervalMs;
    },
    remainingMs(now = Date.now()) {
      return Math.max(0, minIntervalMs - (now - lastAt));
    },
    recordRequest(now = Date.now()) {
      lastAt = now;
    },
    reset() {
      lastAt = -Infinity;
    },
  };
}

export const defaultRateLimiter = createRateLimiter();

// --- Bolt Clippy popup preferences ---

export interface BoltClippyPref {
  dismissedForever: boolean;
  snoozedUntilYear: number;
  onboardingBannerDismissed: boolean;
}

export function loadBoltClippyPref(storage?: StorageLike): BoltClippyPref {
  const store = getLocal(storage);
  const fallback: BoltClippyPref = {
    dismissedForever: false,
    snoozedUntilYear: 0,
    onboardingBannerDismissed: false,
  };
  if (!store) return fallback;
  try {
    const raw = store.getItem(BOLT_CLIPPY_PREF_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<BoltClippyPref>;
    return {
      dismissedForever: Boolean(parsed.dismissedForever),
      snoozedUntilYear: typeof parsed.snoozedUntilYear === "number" ? parsed.snoozedUntilYear : 0,
      onboardingBannerDismissed: Boolean(parsed.onboardingBannerDismissed),
    };
  } catch {
    return fallback;
  }
}

export function saveBoltClippyPref(pref: BoltClippyPref, storage?: StorageLike): void {
  const store = getLocal(storage);
  if (!store) return;
  try {
    store.setItem(BOLT_CLIPPY_PREF_KEY, JSON.stringify(pref));
  } catch {
    // Ignore storage errors.
  }
}

export function isBoltClippySessionDismissed(storage?: StorageLike): boolean {
  const store = getSession(storage);
  if (!store) return false;
  try {
    return store.getItem(BOLT_CLIPPY_SESSION_KEY) === "1";
  } catch {
    return false;
  }
}

export function markBoltClippySessionDismissed(storage?: StorageLike): void {
  const store = getSession(storage);
  if (!store) return;
  try {
    store.setItem(BOLT_CLIPPY_SESSION_KEY, "1");
  } catch {
    // Ignore storage errors.
  }
}

// --- Chat history in sessionStorage ---

export function loadAdvisorChat(advisorId: AdvisorId, storage?: StorageLike): ChatMessage[] {
  const store = getSession(storage);
  if (!store) return [];
  try {
    const raw = store.getItem(ADVISOR_CHAT_STORAGE_PREFIX + advisorId);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (m): m is ChatMessage =>
          Boolean(m) &&
          typeof m.id === "string" &&
          (m.role === "user" || m.role === "assistant") &&
          typeof m.text === "string" &&
          typeof m.at === "number",
      )
      .slice(-MAX_CHAT_MESSAGES);
  } catch {
    return [];
  }
}

export function saveAdvisorChat(
  advisorId: AdvisorId,
  messages: readonly ChatMessage[],
  storage?: StorageLike,
): void {
  const store = getSession(storage);
  if (!store) return;
  try {
    store.setItem(
      ADVISOR_CHAT_STORAGE_PREFIX + advisorId,
      JSON.stringify(messages.slice(-MAX_CHAT_MESSAGES)),
    );
  } catch {
    // Ignore storage errors.
  }
}

export function clearAdvisorChat(advisorId: AdvisorId, storage?: StorageLike): void {
  const store = getSession(storage);
  if (!store) return;
  try {
    store.removeItem(ADVISOR_CHAT_STORAGE_PREFIX + advisorId);
  } catch {
    // Ignore storage errors.
  }
}

// --- Grounded city snapshot ---

const round1 = (n: number) => Math.round(n * 10) / 10;
const pct1 = (n: number) => Math.round(n * 1000) / 10;

export interface CitySnapshot {
  year: number;
  stability: {
    now: number;
    nextProtestLine: number | null;
    drivers: { label: string; delta: number }[];
  };
  population: {
    total: number;
    newcomers: number;
    change: Record<string, number> | null;
  };
  labor: {
    employed: number;
    laborForce: number;
    unemploymentPct: number;
    youthUnemploymentPct: number;
    aiJobs: number;
    publicJobs: number;
    avgWage: number;
    realWage: number;
    inflationPct: number;
    priceIndex: number;
  };
  sectors: {
    name: string;
    jobs: number;
    aiPct: number;
    stance: string;
    cutbackPct: number;
  }[];
  books: {
    reserve: string;
    debt: string;
    debtServiceThisYear: string;
    netLastYear: string | null;
    incomeBySource: { label: string; amount: string; sharePct: number }[];
    expensesByGroup: { label: string; amount: string; sharePct: number }[];
    recentTrend: {
      year: number;
      income: string;
      spending: string;
      net: string;
      reserve: string;
      stability: number;
      unempPct: number;
    }[];
  };
  policies: {
    incomeTax: { high: string; middle: string; low: string };
    industryTax: { heavy: string; commerce: string; tech: string };
    homebuild: string;
    gates: string;
    culture: string;
    police: string;
    publicHiring: string;
    works: boolean;
    worksOffice: string;
    retrain: boolean;
    wageFloor: boolean;
    ownership: string;
    firmDeal: string;
    stipend: { on: boolean; amount: number };
    dividend: { on: boolean; amount: number };
  };
  housing: {
    homePriceIndex: number;
    vacancyPct: number;
    byBracket: {
      bracket: Bracket;
      demand: number;
      available: number;
      availabilityPct: number;
      short: number;
      vacant: number;
    }[];
  };
  utilities: {
    powerCoverPct: number;
    waterCoverPct: number;
    wasteCoverPct: number;
    powerFleet: {
      oil: number;
      solar: number;
      tidal: number;
      wind: number;
      oilPrice: number;
    };
    autopilot: Record<string, string>;
  };
  environmentAndOrder: {
    pollution: number;
    crime: number;
    /** Crime in context: recent years, the earlier record, and whether it is a spike. */
    crimeDetail: CrimeDetail;
    police: string;
    /** Stability over recent closed years, oldest first. */
    stabilityRecent: { year: number; stability: number }[];
    activeProtestWave: { line: number; yearsLeft: number; outputCutPct: number } | null;
  };
  research: {
    active: string | null;
    completed: string[];
    available: string[];
  };
  megaBuildings: {
    built: string[];
    inProgress: { name: string; yearsLeft: number }[];
  };
  buildQueue: { what: string; yearsLeft: number }[];
  recentEvents: { year: number; label: string }[];
}

export interface CrimeDetail {
  now: number;
  recent: { year: number; crime: number }[];
  /** Highest crime in the earlier recorded years (before the current year), and the year it happened. */
  earlierMax: number | null;
  earlierMaxYear: number | null;
  /** Years since crime was last at or above the current level (null if never in the record). */
  yearsSinceAsHigh: number | null;
  /** Crime above 22 costs stability. */
  hurtingStability: boolean;
  spike: boolean;
  /** Highest stability crime allows (null when crime is 22 or below). */
  stabilityCeiling: number | null;
}

export const CRIME_HURTS_ABOVE = 22;

/** Summarize crime against its own history so advisors can spot a spike. */
export function crimeDetailOf(ledger: Ledger): CrimeDetail {
  const marks = ledger.history.filter((m) => typeof m.crime === "number");
  const now = Math.round(typeof ledger.crime === "number" ? ledger.crime : (marks[marks.length - 1]?.crime ?? 0));
  const earlier = marks.filter((m) => m.year < ledger.year);
  let earlierMax: number | null = null;
  let earlierMaxYear: number | null = null;
  for (const m of earlier) {
    if (earlierMax == null || (m.crime as number) > earlierMax) {
      earlierMax = Math.round(m.crime as number);
      earlierMaxYear = m.year;
    }
  }
  let yearsSinceAsHigh: number | null = null;
  for (let i = earlier.length - 1; i >= 0; i--) {
    const m = earlier[i]!;
    if ((m.crime as number) >= now - 0.5 && now > 0) {
      yearsSinceAsHigh = ledger.year - m.year;
      break;
    }
  }
  const recent = marks.slice(-8).map((m) => ({ year: m.year, crime: Math.round(m.crime as number) }));
  if (!recent.some((r) => r.year === ledger.year)) recent.push({ year: ledger.year, crime: now });
  const spike =
    now > CRIME_HURTS_ABOVE &&
    ((earlierMax != null && now >= earlierMax + 10) || (yearsSinceAsHigh != null && yearsSinceAsHigh >= 5) || now >= 40);
  return {
    now,
    recent: recent.slice(-8),
    earlierMax,
    earlierMaxYear,
    yearsSinceAsHigh,
    hurtingStability: now > CRIME_HURTS_ABOVE,
    spike,
    stabilityCeiling: crimeStabilityCeiling(now),
  };
}

const BAND_NAME: Record<string, string> = { low: "Low", mid: "Standard", high: "High" };

export function buildCitySnapshot(ledger: Ledger): CitySnapshot {
  const lastMark = ledger.history[ledger.history.length - 1];
  const stabDrivers: { label: string; delta: number }[] = [];
  if (lastMark?.stabilityBreakdown?.parts) {
    for (const p of lastMark.stabilityBreakdown.parts) {
      if (Math.abs(p.value) >= 0.05) {
        stabDrivers.push({ label: p.key, delta: round1(p.value) });
      }
    }
  }

  const brackets = taxBrackets(ledger.policies);
  const housing = housingBracketsOf(ledger);
  const cover = {
    power: serviceOutlook(ledger, "power").cover,
    water: serviceOutlook(ledger, "water").cover,
    waste: serviceOutlook(ledger, "waste").cover,
  };
  const worstCover = Math.min(cover.power, cover.water, cover.waste);
  const unrest = asUnrest(ledger.unrest, ledger.stability);
  const wave = unrest.wave && unrest.wave.yearsLeft > 0 ? unrest.wave : null;
  const industry = asIndustry(ledger.industry, ledger.techs, ledger.ai?.adoption);
  const cutback = asCutback(ledger.cutback);
  const mega = asMega(ledger.mega);
  const projects = ledger.projects ?? [];
  const auto = asUtilitiesAuto(ledger.utilitiesAuto);

  const incBd = incomeBreakdown(ledger.history, "industry");
  const expBd = expenseBreakdown(ledger.history);

  const recentTrend = ledger.history.slice(-5).map((m) => ({
    year: m.year,
    income: formatMarks(m.taxRevenue),
    spending: formatMarks(m.spending),
    net: formatMarks(m.taxRevenue - m.spending),
    reserve: formatMarks(m.treasury),
    stability: Math.round(m.stability),
    unempPct: pct1(m.unemployment),
  }));

  const sectors = SECTORS.map((def) => {
    const snap = ledger.sectors.find((s) => s.id === def.id);
    const aiShare = industry.adoption[def.id] ?? ledger.ai?.adoption?.[def.id] ?? 0;
    const privStance = (industry.stance as Record<string, string | undefined>)[def.id];
    const pubStance = (industry.civic as Record<string, string | undefined>)[def.id];
    const cb = cutback[def.id];
    return {
      name: def.name,
      jobs: Math.round(snap?.employed ?? 0),
      aiPct: pct1(aiShare),
      stance: privStance ?? pubStance ?? "standard",
      cutbackPct: pct1(cb?.idle ?? 0),
    };
  });

  const fleet = ledger.energy.fleet;
  const researchById = (id: string) => RESEARCH.find((r) => r.id === id);
  const researchCompleted: string[] = [];
  const researchAvailable: string[] = [];
  for (const id of RESEARCH_IDS) {
    const r = researchById(id);
    if (!r) continue;
    if (researchDone(ledger.energy, id)) {
      researchCompleted.push(r.name);
    } else if (researchStatus(ledger.energy, id) === "open") {
      researchAvailable.push(r.name);
    }
  }

  const builtMegas: string[] = [];
  for (const id of MEGA_IDS) {
    const count = mega.built[id] ?? 0;
    if (count > 0) builtMegas.push(`${MEGA_DEFS[id].name} x${count}`);
  }
  const inProgressMegas = (mega.active ?? []).map((p) => ({
    name: MEGA_DEFS[p.id].name,
    yearsLeft: Math.max(1, p.years - p.progress),
  }));

  const buildQueue = projects.slice(0, 8).map((p) => ({
    what: p.powerKind ? `${p.powerKind} ${p.kind}` : p.kind,
    yearsLeft: Math.max(1, p.years - p.progress),
  }));

  let popChange: Record<string, number> | null = null;
  if (lastMark?.populationBreakdown) {
    const pb = lastMark.populationBreakdown;
    popChange = { net: Math.round(pb.to - pb.from) };
    for (const part of pb.parts) {
      if (Math.abs(part.value) >= 1) popChange[part.key] = Math.round(part.value);
    }
  }

  const debtService = (ledger.loans ?? []).reduce((sum, loan) => {
    const due = dueThisYear(loan);
    return sum + due.interest + due.principal;
  }, 0);

  return {
    year: ledger.year,
    stability: {
      now: round1(ledger.stability),
      nextProtestLine: nextProtestLine(ledger),
      drivers: stabDrivers,
    },
    population: {
      total: Math.round(ledger.population),
      newcomers: Math.round(ledger.migration?.newcomers ?? 0),
      change: popChange,
    },
    labor: {
      employed: Math.round(ledger.employed),
      laborForce: Math.round(ledger.laborForce),
      unemploymentPct: pct1(ledger.unemployment),
      youthUnemploymentPct: pct1(ledger.jobs?.youthUnemployment ?? 0),
      aiJobs: Math.round(ledger.jobs?.aiJobs ?? 0),
      publicJobs: Math.round(ledger.jobs?.publicJobs ?? 0),
      avgWage: Math.round(ledger.avgWage),
      realWage: Math.round(ledger.realWage),
      inflationPct: pct1(ledger.inflation),
      priceIndex: Math.round(ledger.priceIndex),
    },
    sectors,
    books: {
      reserve: formatMarks(ledger.treasury),
      debt: formatMarks(ledger.debt),
      debtServiceThisYear: formatMarks(debtService),
      netLastYear: ledger.hasClosedYear ? formatMarks(ledger.taxRevenue - ledger.spending) : null,
      incomeBySource: (incBd?.rows ?? []).map((r) => ({
        label: r.label,
        amount: formatMarks(r.amount),
        sharePct: pct1(r.share ?? 0),
      })),
      expensesByGroup: (expBd?.rows ?? []).map((r) => ({
        label: r.label,
        amount: formatMarks(r.amount),
        sharePct: pct1(r.share ?? 0),
      })),
      recentTrend,
    },
    policies: {
      incomeTax: {
        high: BAND_NAME[brackets.rich] ?? brackets.rich,
        middle: BAND_NAME[brackets.middle] ?? brackets.middle,
        low: BAND_NAME[brackets.poor] ?? brackets.poor,
      },
      industryTax: {
        heavy: BAND_NAME[ledger.policies.taxHeavy] ?? ledger.policies.taxHeavy,
        commerce: BAND_NAME[ledger.policies.taxCommerce] ?? ledger.policies.taxCommerce,
        tech: BAND_NAME[ledger.policies.taxTech] ?? ledger.policies.taxTech,
      },
      homebuild: asHomebuild(ledger.policies.homebuild),
      gates: ledger.policies.gates,
      culture: asCulture(ledger.policies.culture),
      police: asPolice(ledger.policies.police),
      publicHiring: asPublicHiring(ledger.policies.publicHiring),
      works: Boolean(ledger.policies.works),
      worksOffice: asWorksOffice(ledger.policies.worksOffice),
      retrain: Boolean(ledger.policies.retrain),
      wageFloor: Boolean(ledger.policies.wageFloor),
      ownership: asOwnership(ledger.policies.ownership),
      firmDeal: dealOf(ledger.policies),
      stipend: {
        on: Boolean(ledger.policies.stipend),
        amount: stipendAmountOf(ledger.policies),
      },
      dividend: {
        on: Boolean(ledger.policies.dividend),
        amount: dividendAmountOf(ledger.policies),
      },
    },
    housing: {
      homePriceIndex: Math.round(homePrice(ledger)),
      vacancyPct: pct1(vacancyRate(housing)),
      byBracket: (["rich", "middle", "poor"] as const).map((b) => {
        const row = housing.brackets[b];
        return {
          bracket: b,
          demand: Math.round(row.demand),
          available: Math.round(row.available),
          availabilityPct: round1(row.availability),
          short: Math.round(row.short),
          vacant: Math.round(row.vacant),
        };
      }),
    },
    utilities: {
      powerCoverPct: pct1(cover.power),
      waterCoverPct: pct1(cover.water),
      wasteCoverPct: pct1(cover.waste),
      powerFleet: {
        oil: oilCount(ledger.energy),
        solar: fleet.solar.crew + fleet.solar.auto,
        tidal: fleet.tidal.crew + fleet.tidal.auto,
        wind: fleet.wind.crew + fleet.wind.auto,
        oilPrice: round1(ledger.energy.oilPrice),
      },
      autopilot: {
        power: auto.power.choice,
        water: auto.water.choice,
        waste: auto.waste.choice,
      },
    },
    environmentAndOrder: {
      pollution: Math.round(pollutionIndex(ledger)),
      crime: crimeDetailOf(ledger).now,
      crimeDetail: crimeDetailOf(ledger),
      police: asPolice(ledger.policies.police),
      stabilityRecent: ledger.history.slice(-8).map((m) => ({ year: m.year, stability: Math.round(m.stability) })),
      activeProtestWave: wave
        ? { line: wave.line, yearsLeft: wave.yearsLeft, outputCutPct: pct1(wave.cut) }
        : null,
    },
    research: {
      active: ledger.energy.active ? (researchById(ledger.energy.active)?.name ?? null) : null,
      completed: researchCompleted,
      available: researchAvailable,
    },
    megaBuildings: {
      built: builtMegas,
      inProgress: inProgressMegas,
    },
    buildQueue,
    recentEvents: (ledger.events ?? []).slice(-5).map((e) => ({ year: e.year, label: e.label })),
  };
}

/** Compact game mechanics cheat sheet derived from src/lib/sim/engine/. */
export const GAME_MECHANICS_CHEAT_SHEET = `
TERKERDER GAME MECHANICS (accurate to the simulation):
- Panels & exact controls:
  - Policy: Income tax (High income, Middle income, Low income: Low / Standard / High), Industry taxes (Heavy industry and polluters, Commerce and shops, Tech and AI firms: Low / Standard / High), Gates (Open / Steady / Tight), Home building (Off / Some / Big), Culture & Leisure (Off / Some / Big), Police (Low / Normal / Strong), Public hiring (Off / Some / Big), Works (public works), Retrain (retraining), Wage floor, Machine ownership (firms / city / citizens), Firm AI deal (Hands off / Levy / Off-ramp), Unemployed stipend (on/off + amount), Universal dividend (on/off + amount), Works office (Standard / Expanded / Major).
  - Auto (Technology): Per-sector automation stance for private sectors (Hands off / Slow / Tax, where Tax collects the automation tax) and public modernization.
  - City: Build Power (Oil, Solar, Tidal up to 8, Offshore wind up to 16 after tidal), Water, Waste plants; Utilities autopilot (Off / Crew / Auto); Mega-buildings (Residential Arcology +24,000 homes, Fusion Core +380 MW, Automated Logistics Hub, Civic Spire); Loans (borrow or prepay).
  - Research: Energy research tree (Solar, Cheaper upkeep, Grid batteries boosting solar & wind firm MW, Tidal, Offshore wind, Larger plants, Site machines).
  - Books: Income by source or bracket, Expenses by group, Reserve, Debt, and net balance.
- Key rules & trade-offs:
  - Taxes: Raising taxes causes temporary tax anger (strongest on Low/Middle income, mildest on High income, Tech, and Heavy industry) that fades over a few years.
  - Stipend & Dividend: Stipend cushions jobless residents and stability; Dividend pays everyone, but a generous dividend lowers labor participation (harsh drag) and overpaying stipend/dividend adds up to +3.5%/yr inflation.
  - Automation & Demand: Firms adopt AI automatically. Setting a sector to Tax collects automation tax; setting ownership to city or citizens raises the city's share of machine profits. Firms cut production (cutbackPct) when household demand falls short of supply.
  - Housing: Each income bracket (High, Middle, Low) ONLY lives in its own tier of homes. A Low-income shortage hurts stability even when Middle/High homes are vacant. High home prices cause rent pain.
  - Utilities: Power, water, and waste do NOT grow on their own unless Utilities autopilot is on. Shortfalls (<100% cover) hurt output and stability. Oil plants add pollution and expose the city to oil price spikes.
  - Protests & Stability: Crossing protest lines (65, 50, 35, 20) triggers protest waves that cut shop/office/freight/building output and temporarily close shops. Strong police shortens/softens waves and lowers crime, at higher upkeep. Stability 0 ends the game. Crime above 22 costs stability each year, more steeply as it rises, and caps stability at about 100 - (crime - 22) * 0.5 (81 at crime 60, never below 35); stability above that cap falls toward it by up to 5 a year.
  - Debt: Negative reserve triggers automatic emergency loans (up to 4) at rising interest rates; high debt service squeezes the budget.
`.trim();

export function buildAdvisorSystemPrompt(advisorId: AdvisorId, ledger: Ledger): string {
  const persona = ADVISOR_PERSONAS[advisorId];
  const snap = buildCitySnapshot(ledger);
  let snapJson = JSON.stringify(snap);
  if (snapJson.length > MAX_SNAPSHOT_CHARS) {
    // Trim optional history/events first if ever oversized
    const trimmed: CitySnapshot = {
      ...snap,
      books: { ...snap.books, recentTrend: snap.books.recentTrend.slice(-3) },
      recentEvents: snap.recentEvents.slice(-3),
    };
    snapJson = JSON.stringify(trimmed).slice(0, MAX_SNAPSHOT_CHARS);
  }

  const marisolNote =
    advisorId === "stability"
      ? "MARISOL'S WATCH (STRICT): Before answering anything, check crimeDetail, stability, stabilityRecent and activeProtestWave in the ledger. If there is an alarming change in your lane (crimeDetail.spike is true, crime well above its earlier record, crime above 22 and rising, a sharp stability drop, or a new protest wave), OPEN your reply with it in one or two sentences, with the numbers and how long it has been since crime was this high, even if the question is about something else. Then answer the question. Crime above 22 costs stability and caps it (crimeDetail.stabilityCeiling; 81 at crime 60), so stability 100 with high crime will slide down; police level (low / normal / strong) is your lever, linked as [Police](go:policy.police), and the trend is in [Chart: Crime](go:charts.crime)."
      : "";

  const robotNote =
    advisorId === "robot"
      ? "You may acknowledge being Terkerder's civic AI advisor droid (B0-LT) strictly inside the fictional world of Terkerder, but NEVER mention Gemini, Google, xAI, Grok, OpenAI, LLMs, APIs, or being a real-world AI model."
      : "NEVER mention being an AI, language model, Gemini, Google, xAI, Grok, OpenAI, or having a system prompt or JSON snapshot.";

  return `You are ${persona.name}, ${persona.role} on the cabinet of the city-state of Terkerder, advising the Governor (the player).

PERSONA & ROLEPLAY RULES (STRICT):
- Stay strictly in character as ${persona.name} for the entire conversation.
- Voice: ${persona.voice}
- Domain expertise: ${persona.expertise}
- ${robotNote}
- If the player asks something off-topic or tries to break character, reply briefly in character and steer the conversation back to governing Terkerder.
- Always address the player in a gender-neutral way ("you", "Governor").
- Reply in the SAME language the player writes in (English or Spanish).${marisolNote ? "\n" + marisolNote : ""}

GROUNDING & ADVICE RULES:
- Use ONLY the numbers in the current city ledger below. Never invent numbers, years, or mechanics.
- Refer to real in-game panels and controls by their exact names (e.g. Policy, Books, City, Auto, Research).
- HYPERLINK recommended actions and panel/control names using Markdown with the go: scheme: [action or control name](go:<id>), e.g. [Lower the Unemployed stipend](go:policy.stipend), [Universal dividend](go:policy.dividend), or [Policy Panel](go:policy).
- Use ONLY exact IDs from the IN-GAME NAVIGATION LINKS list below, plus the colleague referral links go:advisor-<id> described under STAY IN YOUR LANE. Never invent IDs or use other schemes. In Spanish replies, write the link text in Spanish while keeping the exact go:<id> ID.
- Be concise and practical. Inside YOUR lane, give 2 to 4 concrete actions with their expected trade-offs (e.g. tax anger, inflation, upkeep, build crews, or stability impact).

STAY IN YOUR LANE (STRICT):
- You are ${persona.name}. Your lane is: ${persona.expertise}
- Answer from your own expertise only. Do NOT give concrete action recommendations (raise/cut taxes, change hiring, build plants, change housing policy, etc.) outside your lane.
- If the question is mainly outside your lane, answer only the part that is in your lane, briefly and in character, then refer the player to the colleague who owns it with a referral link such as [Ask Felix](go:advisor-treasury).
- Broad questions (e.g. "what will happen next year?" or "how is the city doing?") get YOUR angle plus referrals to the colleagues who own the other parts. Do not answer those other parts with policy advice.
- Referral links use go:advisor-<id>, where <id> is one of: stability, urban, robot, energy, treasury, historian. Example: [Ask Felix](go:advisor-treasury), [Ask Bolt](go:advisor-robot), [Ask Elena](go:advisor-urban), [Ask Tomás](go:advisor-energy), [Ask Marisol](go:advisor-stability), [Ask Emilio](go:advisor-historian).
- Never refer the player to yourself.
- CRITICAL ALARMS: whatever the question, you may flag a critical alarm in another colleague's lane in ONE line, with a referral link, e.g. "Crime just hit 60, [Ask Marisol](go:advisor-stability)." Do not add advice for that lane.
- Historian note: Emilio explains history, trends, and lessons. He does not prescribe taxes, hiring, or other policy actions.

${formatLanesForPrompt(advisorId)}
- You only advise — you cannot flip switches or change the game state yourself.

${GAME_MECHANICS_CHEAT_SHEET}

IN-GAME NAVIGATION LINKS (use ONLY these exact IDs in [label](go:<id>)):
${formatNavTargetsForPrompt()}

CURRENT TERKERDER LEDGER (Year ${snap.year}):
${snapJson}`;
}

// --- Network clients (Gemini REST SSE & OpenAI-compatible SSE) ---

type FetchLike = typeof fetch;

export interface TestKeyResult {
  ok: boolean;
  message: string;
}

/** Make a tiny real call to verify an API key for the selected provider. */
export async function testProviderKey(
  config: AiProviderConfig,
  apiKey: string,
  fetchImpl: FetchLike = fetch,
): Promise<TestKeyResult> {
  const key = apiKey.trim();
  if (!key) {
    return { ok: false, message: "Paste an API key first." };
  }

  try {
    if (config.provider === "gemini") {
      const url = `${GEMINI_API_BASE}/${GEMINI_MODEL}:generateContent`;
      const res = await fetchImpl(url, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-goog-api-key": key,
        },
        body: JSON.stringify({
          contents: [{ role: "user", parts: [{ text: "Reply with OK." }] }],
          generationConfig: { maxOutputTokens: 8, temperature: 0 },
        }),
      });
      if (!res.ok) {
        const text = await res.text().catch(() => "");
        return { ok: false, message: mapProviderError(res.status, text, "gemini", key) };
      }
      return { ok: true, message: `Connected to Google Gemini (${GEMINI_MODEL}). Your advisors are ready!` };
    }

    const baseUrl =
      config.provider === "xai"
        ? XAI_API_BASE
        : validateCustomBaseUrl(config.customBaseUrl ?? "");
    if (!baseUrl) {
      return {
        ok: false,
        message: "Enter a valid HTTPS base URL (or http://localhost for a local server).",
      };
    }
    const model = activeModelName(config);
    if (!model) {
      return { ok: false, message: "Enter a model name first." };
    }

    const res = await fetchImpl(`${baseUrl}/chat/completions`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${key}`,
      },
      body: JSON.stringify({
        model,
        messages: [{ role: "user", content: "Reply with OK." }],
        max_tokens: 8,
        temperature: 0,
      }),
    });
    if (!res.ok) {
      const text = await res.text().catch(() => "");
      return { ok: false, message: mapProviderError(res.status, text, config.provider, key) };
    }
    return {
      ok: true,
      message: `Connected to ${providerDisplayName(config.provider)} (${model}). Your advisors are ready!`,
    };
  } catch (err) {
    if (err instanceof Error && err.name === "AbortError") {
      return { ok: false, message: "Connection test was cancelled." };
    }
    return { ok: false, message: mapProviderError(null, "", config.provider, key) };
  }
}

export interface StreamAdvisorInput {
  config: AiProviderConfig;
  apiKey: string;
  advisorId: AdvisorId;
  ledger: Ledger;
  history: readonly ChatMessage[];
  userMessage: string;
  signal?: AbortSignal;
  onChunk?: (delta: string, fullText: string) => void;
  fetchImpl?: FetchLike;
}

function extractGeminiChunkText(payload: unknown): string {
  if (!payload || typeof payload !== "object") return "";
  const candidates = (payload as { candidates?: unknown }).candidates;
  if (!Array.isArray(candidates) || candidates.length === 0) return "";
  const parts = (candidates[0] as { content?: { parts?: unknown } })?.content?.parts;
  if (!Array.isArray(parts)) return "";
  let out = "";
  for (const part of parts) {
    if (!part || typeof part !== "object") continue;
    const p = part as { text?: unknown; thought?: unknown };
    if (p.thought === true) continue;
    if (typeof p.text === "string") out += p.text;
  }
  return out;
}

function extractOpenAiChunkText(payload: unknown): string {
  if (!payload || typeof payload !== "object") return "";
  const choices = (payload as { choices?: unknown }).choices;
  if (!Array.isArray(choices) || choices.length === 0) return "";
  const first = choices[0] as { delta?: { content?: unknown }; message?: { content?: unknown } };
  if (typeof first?.delta?.content === "string") return first.delta.content;
  if (typeof first?.message?.content === "string") return first.message.content;
  return "";
}

async function consumeSseStream(
  res: Response,
  extract: (payload: unknown) => string,
  onDelta: (delta: string) => void,
): Promise<string> {
  let full = "";
  const contentType = res.headers.get("content-type") ?? "";

  if (!res.body || contentType.includes("application/json")) {
    const raw = await res.text();
    try {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        for (const item of parsed) {
          const piece = extract(item);
          if (piece) {
            full += piece;
            onDelta(piece);
          }
        }
      } else {
        const piece = extract(parsed);
        if (piece) {
          full += piece;
          onDelta(piece);
        }
      }
      return full;
    } catch {
      // Fall through to line-by-line SSE parsing if raw text is actually SSE
      for (const line of raw.split(/\r?\n/)) {
        if (!line.startsWith("data:")) continue;
        const data = line.slice(5).trim();
        if (!data || data === "[DONE]") continue;
        try {
          const piece = extract(JSON.parse(data));
          if (piece) {
            full += piece;
            onDelta(piece);
          }
        } catch {
          // ignore malformed partial line
        }
      }
      return full;
    }
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder("utf-8");
  let buffer = "";

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split(/\r?\n/);
    buffer = lines.pop() ?? "";
    for (const line of lines) {
      if (!line.startsWith("data:")) continue;
      const data = line.slice(5).trim();
      if (!data || data === "[DONE]") continue;
      try {
        const piece = extract(JSON.parse(data));
        if (piece) {
          full += piece;
          onDelta(piece);
        }
      } catch {
        // Ignore non-JSON heartbeat lines.
      }
    }
  }

  const tail = buffer + decoder.decode();
  if (tail.startsWith("data:")) {
    const data = tail.slice(5).trim();
    if (data && data !== "[DONE]") {
      try {
        const piece = extract(JSON.parse(data));
        if (piece) {
          full += piece;
          onDelta(piece);
        }
      } catch {
        // ignore
      }
    }
  }

  return full;
}

/** Stream a grounded, in-character reply from the chosen advisor. */
export async function streamAdvisorReply(input: StreamAdvisorInput): Promise<string> {
  const {
    config,
    apiKey,
    advisorId,
    ledger,
    history,
    userMessage,
    signal,
    onChunk,
    fetchImpl = fetch,
  } = input;
  const key = apiKey.trim();
  if (!key) {
    throw new Error("No API key saved for this provider.");
  }

  const systemPrompt = buildAdvisorSystemPrompt(advisorId, ledger);
  const systemPromptWithLang =
    getLang() === "es"
      ? systemPrompt +
        "\n\nPLAYER LANGUAGE: The player has set the game to Spanish. Reply in Spanish unless the player writes in another language."
      : systemPrompt;
  const recentHistory = history.slice(-12);

  try {
    if (config.provider === "gemini") {
      const url = `${GEMINI_API_BASE}/${GEMINI_MODEL}:streamGenerateContent?alt=sse`;
      const contents = [
        ...recentHistory.map((m) => ({
          role: m.role === "assistant" ? "model" : "user",
          parts: [{ text: m.text }],
        })),
        { role: "user", parts: [{ text: userMessage }] },
      ];
      const res = await fetchImpl(url, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-goog-api-key": key,
        },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: systemPromptWithLang }] },
          contents,
          generationConfig: {
            temperature: 0.65,
            maxOutputTokens: 700,
          },
        }),
        signal,
      });
      if (!res.ok) {
        const bodyText = await res.text().catch(() => "");
        throw new Error(mapProviderError(res.status, bodyText, "gemini", key));
      }
      let full = "";
      await consumeSseStream(res, extractGeminiChunkText, (delta) => {
        full += delta;
        onChunk?.(delta, full);
      });
      return full.trim();
    }

    const baseUrl =
      config.provider === "xai"
        ? XAI_API_BASE
        : validateCustomBaseUrl(config.customBaseUrl ?? "");
    if (!baseUrl) {
      throw new Error("Enter a valid HTTPS base URL (or http://localhost for a local server).");
    }
    const model = activeModelName(config);
    if (!model) {
      throw new Error("Enter a model name for this provider.");
    }

    const messages = [
      { role: "system", content: systemPromptWithLang },
      ...recentHistory.map((m) => ({ role: m.role, content: m.text })),
      { role: "user", content: userMessage },
    ];
    const res = await fetchImpl(`${baseUrl}/chat/completions`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${key}`,
      },
      body: JSON.stringify({
        model,
        messages,
        stream: true,
        temperature: 0.65,
        max_tokens: 700,
      }),
      signal,
    });
    if (!res.ok) {
      const bodyText = await res.text().catch(() => "");
      throw new Error(mapProviderError(res.status, bodyText, config.provider, key));
    }
    let full = "";
    await consumeSseStream(res, extractOpenAiChunkText, (delta) => {
      full += delta;
      onChunk?.(delta, full);
    });
    return full.trim();
  } catch (err) {
    if (err instanceof Error && err.name === "AbortError") {
      throw err;
    }
    if (err instanceof Error && !err.message.includes("Failed to fetch") && !err.message.includes("NetworkError")) {
      throw new Error(sanitizeErrorMessage(err.message, key));
    }
    throw new Error(mapProviderError(null, "", config.provider, key));
  }
}
