import { useSyncExternalStore } from "react";
import type { MapStyle } from "./iso-lighting";

/**
 * Graphics quality setting (Low / Medium / High).
 * - low: Classic look.
 * - medium: overhaul colors and lighting, but cheap (no tilt-shift, no mirror
 *   reflections or night streaks, static water, simplified foam, no headlight
 *   cones or drone glows, fewer walkers, DPR capped at 1.5). Medium and High always use the
 * automatic time-of-day cycle (steps each Advance year).
 * - high: everything on, Auto time of day.
 */
export type GfxQuality = "low" | "medium" | "high";

export const GFX_QUALITIES: readonly GfxQuality[] = ["low", "medium", "high"];
export const GFX_QUALITY_STORAGE_KEY = "terkerder-gfx-quality-v1";
export const MEDIUM_MAX_DPR = 1.5;
export const PHONE_MAX_WIDTH = 820;

export function parseGfxQuality(raw: string | null | undefined): GfxQuality | null {
  if (!raw) return null;
  const v = raw.trim().toLowerCase();
  return v === "low" || v === "medium" || v === "high" ? v : null;
}

/** Phones, touch screens and narrow windows count as phone-like. */
export function isPhoneLike(coarsePointer: boolean, width: number): boolean {
  return coarsePointer || width < PHONE_MAX_WIDTH;
}

/**
 * Saved quality wins. Otherwise a player who explicitly picked Classic keeps
 * Low; everyone else gets Medium on phone-like screens and High on desktop.
 */
export function resolveDefaultGfxQuality(
  saved: string | null | undefined,
  savedMapStyle: string | null | undefined,
  phoneLike: boolean,
): GfxQuality {
  const q = parseGfxQuality(saved);
  if (q) return q;
  if (qualityFromOldMapStyle(savedMapStyle) === "low") return "low";
  return phoneLike ? "medium" : "high";
}

/**
 * Old saved time-of-day choices map to a quality level:
 * Classic -> Low; Auto or a fixed time -> the device default.
 */
export function qualityFromOldMapStyle(savedMapStyle: string | null | undefined): "low" | null {
  return (savedMapStyle ?? "").trim().toLowerCase() === "classic" ? "low" : null;
}

/**
 * The time-of-day style actually drawn for a quality level. Low is Classic.
 * Medium and High always follow the automatic cycle. A dev URL override
 * (?isoStyle=...) may pin a style for testing.
 */
export function styleForQuality(
  quality: GfxQuality,
  autoResolved: MapStyle,
  devOverride: MapStyle | null = null,
): MapStyle {
  if (devOverride) return devOverride;
  if (quality === "low") return "classic";
  return autoResolved === "classic" ? "day" : autoResolved;
}

/** Auto cycle with a per-page-load offset, so a refresh also changes the time of day. */
export function autoStyleForLoad(year: number, loadOffset: number): MapStyle {
  const cycle: readonly MapStyle[] = ["morning", "day", "evening", "night"];
  const n = cycle.length;
  const idx = (((Math.floor(year) - 1 + Math.floor(loadOffset)) % n) + n) % n;
  return cycle[idx]!;
}

/** Random 0..3 chosen once per page load. */
export const PAGE_LOAD_OFFSET = Math.floor(Math.random() * 4);

function readInitial(): GfxQuality {
  if (typeof window === "undefined") return "high";
  const params = new URLSearchParams(window.location.search);
  const fromUrl = parseGfxQuality(params.get("gfx"));
  if (fromUrl) return fromUrl;
  let saved: string | null = null;
  let style: string | null = null;
  try {
    saved = window.localStorage.getItem(GFX_QUALITY_STORAGE_KEY);
    style = window.localStorage.getItem("terkerder-map-style-v1");
  } catch {
    // ignore storage errors
  }
  // Dev URL ?isoStyle=classic behaves like a saved Classic choice.
  const urlStyle = params.get("isoStyle");
  if (urlStyle && !saved) style = urlStyle;
  let coarse = false;
  try {
    coarse = window.matchMedia?.("(pointer: coarse)").matches ?? false;
  } catch {
    coarse = false;
  }
  return resolveDefaultGfxQuality(saved, style, isPhoneLike(coarse, window.innerWidth));
}

let current: GfxQuality | null = null;
const listeners = new Set<() => void>();

export function getGfxQuality(): GfxQuality {
  if (current === null) current = readInitial();
  return current;
}

export function setGfxQuality(next: GfxQuality): void {
  if (!parseGfxQuality(next)) return;
  current = next;
  try {
    window.localStorage.setItem(GFX_QUALITY_STORAGE_KEY, next);
  } catch {
    // ignore storage errors
  }
  for (const l of listeners) l();
}

function subscribe(l: () => void) {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
}

export function useGfxQuality(): GfxQuality {
  return useSyncExternalStore(subscribe, getGfxQuality, () => "high" as GfxQuality);
}

/** True while Medium is active: drawing code skips the expensive effects. */
export function gfxCheap(): boolean {
  return getGfxQuality() === "medium";
}
