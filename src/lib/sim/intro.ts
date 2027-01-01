/**
 * New-game intro cutscene: when it plays, and the slide copy.
 * The intro plays every time a new game starts (first visit, or after picking a charter).
 * It never plays when an existing save loads. A small sessionStorage marker lets an intro
 * that was open survive a page reload; nothing is stored in localStorage or in the save.
 */
import { OPEN_STABILITY } from "./engine/constants.ts";

export const INTRO_PENDING_KEY = "terkerder-intro-open";
export const SAVE_KEY = "vesper-ledger-v1";

/** Starting stability of every new city, read from the engine so the intro never drifts. */
export const INTRO_START_STABILITY = OPEN_STABILITY;

export interface IntroStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

function sessionStore(): IntroStorage | null {
  try {
    if (typeof sessionStorage === "undefined") return null;
    return sessionStorage;
  } catch {
    return null;
  }
}

function localStore(): IntroStorage | null {
  try {
    if (typeof localStorage === "undefined") return null;
    return localStorage;
  } catch {
    return null;
  }
}

/** True while an intro is open in this tab (survives a reload, cleared when it closes). */
export function isIntroPending(storage: IntroStorage | null = sessionStore()): boolean {
  if (!storage) return false;
  try {
    return storage.getItem(INTRO_PENDING_KEY) === "1";
  } catch {
    return false;
  }
}

export function setIntroPending(pending: boolean, storage: IntroStorage | null = sessionStore()): void {
  if (!storage) return;
  try {
    if (pending) storage.setItem(INTRO_PENDING_KEY, "1");
    else storage.removeItem(INTRO_PENDING_KEY);
  } catch {
    // Storage blocked: a reload simply skips the rest of the intro.
  }
}

/** True when a saved city exists in this browser (the auto-save or an older save). */
export function hasSavedCity(storage: IntroStorage | null = localStore()): boolean {
  if (!storage) return false;
  try {
    return storage.getItem(SAVE_KEY) != null;
  } catch {
    return false;
  }
}

/**
 * Should the intro play when the page loads?
 * - An intro was open when the page reloaded: resume it.
 * - Otherwise only for a brand-new city (no save yet), never when an existing save loads.
 */
export function shouldShowIntroOnLoad(pending: boolean, savedCityExists: boolean): boolean {
  if (pending) return true;
  return !savedCityExists;
}

/** A new game (a charter was picked) always plays the intro, however often it was seen before. */
export function shouldShowIntroOnNewGame(): boolean {
  return true;
}

export type IntroSlideId = "election" | "dawn" | "job" | "desk" | "advisors";

/** Which picture a card shows: one of the story scenes, or the advisor portraits. */
export type IntroArt = "election" | "dawn" | "protest" | "desk" | "advisors";

export interface IntroSlide {
  id: IntroSlideId;
  kicker: string;
  title: string;
  lines: string[];
  art: IntroArt;
  imageAlt: string;
}

export const INTRO_SLIDES: readonly IntroSlide[] = [
  {
    id: "election",
    kicker: "Election night",
    title: "Election night",
    lines: [
      "The crowd is cheering for you. Tonight, you became the governor of the city-state of Terkerder.",
    ],
    art: "election",
    imageAlt: "Election night, seen through the governor's eyes, as a crowd cheers under Terkerder banners",
  },
  {
    id: "dawn",
    kicker: "A new era",
    title: "A new era",
    lines: [
      `The previous government left stability at ${INTRO_START_STABILITY}.`,
      "A new era awaits: the birth of AI and automation.",
    ],
    art: "dawn",
    imageAlt: "Dawn over Terkerder, with drones, robot arms and a glowing AI core in the sky",
  },
  {
    id: "job",
    kicker: "Your job",
    title: "Keep the people content",
    lines: [
      "Your job is to keep the people of Terkerder content, so they allow you to keep taking care of them.",
      "If you let them protest too long, they will block the city's growth. It becomes a perpetual cycle of destruction.",
    ],
    art: "protest",
    imageAlt: "Protesters blocking a street in Terkerder with barricades",
  },
  {
    id: "desk",
    kicker: "The governor's office",
    title: "The governor's desk",
    lines: [
      "In this age, you manage everything electronically.",
      "Keep an eye on energy, water and waste, on unemployment, and on the stability indicator.",
      "Stability is in the top bar. Power (energy), water, waste and unemployment are in the Overview: tap the top bar on a phone, or open the Overview window on a desktop.",
    ],
    art: "desk",
    imageAlt: "The governor's desk with three monitors showing the power grid, water systems and city overview, and a phone",
  },
  {
    id: "advisors",
    kicker: "Your advisors",
    title: "Your advisors",
    lines: [
      "Your advisors will give you advice, but from here on out, no more hand-holding.",
      "Good luck.",
    ],
    art: "advisors",
    imageAlt: "The governor's advisors",
  },
];

export const INTRO_SLIDE_COUNT = INTRO_SLIDES.length;

export function clampSlide(index: number): number {
  if (!Number.isFinite(index)) return 0;
  return Math.max(0, Math.min(INTRO_SLIDE_COUNT - 1, Math.floor(index)));
}
