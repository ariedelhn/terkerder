import {
  BLOCKADE_SECTORS,
  POLICE,
  UNREST_COOLDOWN,
  UNREST_LINES,
  UNREST_START,
} from "./constants.ts";
import { clamp } from "./math.ts";
import { asPolice, finiteOr } from "./normalize.ts";
import type {
  Police,
  SectorId,
  ServiceCover,
  UnrestFlare,
  UnrestState,
  UnrestWave,
} from "./types.ts";

export function crimeIndex(
  unemployment: number,
  worstCover: number,
  needsMet = true,
  housingCrime = 0,
): number {
  const fromJobs = Math.max(0, unemployment - 0.04) * 220;
  const fromShortage = Math.max(0, 1 - worstCover) * 55;
  const fromNeed = !needsMet && unemployment > 0.07 ? (unemployment - 0.07) * 90 : 0;
  const fromHousing = Math.max(0, housingCrime);
  return clamp(Math.round(fromJobs + fromShortage + fromNeed + fromHousing), 0, 100);
}

/** Crime above this level starts costing stability. */
export const CRIME_HURTS_ABOVE = 22;
/** Largest yearly stability loss from the crime penalty itself. */
export const CRIME_PENALTY_CAP = 16;
/** Most stability can fall toward the crime ceiling in one year. */
export const CRIME_CEILING_MAX_DROP = 8;

/**
 * Stability ceiling from crime: above 22, stability cannot stay above
 * 100 - (crime - 22) * 0.65 (about 75 at crime 60), never below 30.
 * Returns null when crime does not cap stability.
 */
export function crimeStabilityCeiling(crime: number): number | null {
  if (!(crime > CRIME_HURTS_ABOVE)) return null;
  return Math.max(30, Math.round(100 - (crime - CRIME_HURTS_ABOVE) * 0.65));
}

export function willProtest(
  covers: ServiceCover,
  unemployment: number,
  stability: number,
  needsMet = false,
): boolean {
  // Low stability now brings protest waves (see nextUnrest); this is the overflow kind, from a deep shortfall.
  void unemployment;
  void stability;
  void needsMet;
  return covers.waste < 0.9 || covers.power < 0.9 || covers.water < 0.9;
}

export function freshUnrest(): UnrestState {
  return { fired: [], cooldown: 0, wave: null, calmed: [], taxAnger: 0, flare: null };
}

/** Unrest from any save: older cities start calm, with every line armed below their current stability. */
export function asUnrest(raw: unknown, stability: number): UnrestState {
  const lines = (value: unknown) =>
    Array.isArray(value) ? UNREST_LINES.filter((line) => value.includes(line)) : [];
  if (!raw || typeof raw !== "object") {
    // An old save already below a line should not erupt for lines it crossed long ago.
    return { ...freshUnrest(), fired: UNREST_LINES.filter((line) => stability < line) };
  }
  const value = raw as Partial<UnrestState>;
  const w = value.wave as Partial<UnrestWave> | null | undefined;
  const wave: UnrestWave | null =
    w && typeof w === "object" && finiteOr(w.yearsLeft, 0) > 0
      ? {
          started: finiteOr(w.started, 0),
          yearsLeft: clamp(Math.round(finiteOr(w.yearsLeft, 1)), 1, 3),
          length: clamp(Math.round(finiteOr(w.length, 1)), 1, 3),
          cut: clamp(finiteOr(w.cut, 0.05), 0, 0.25),
          closed: clamp(finiteOr(w.closed, 0), 0, 0.12),
          line: finiteOr(w.line, UNREST_START),
        }
      : null;
  return {
    fired: lines(value.fired),
    cooldown: clamp(Math.round(finiteOr(value.cooldown, 0)), 0, UNREST_COOLDOWN),
    wave,
    calmed: lines(value.calmed),
    taxAnger: clamp(finiteOr(value.taxAnger, 0), 0, 20),
    flare: asFlare(value.flare),
  };
}

function asFlare(raw: unknown): UnrestFlare | null {
  if (!raw || typeof raw !== "object") return null;
  const value = raw as Partial<UnrestFlare>;
  const line = finiteOr(value.line, 0);
  const year = finiteOr(value.year, 0);
  if (!UNREST_LINES.includes(line) || year <= 0) return null;
  return {
    year: Math.round(year),
    line,
    punished: value.punished !== false,
    seen: value.seen === true ? true : undefined,
  };
}

/**
 * How a new wave plays out, from how far stability has fallen. `cut` and `closed` are for normal police;
 * the police budget in force each year scales them (see waveDamage). The budget at the start sets the length.
 */
export function waveFor(stability: number, police: Police, year: number, line: number): UnrestWave {
  const rule = POLICE[asPolice(police)];
  const severity = clamp((UNREST_START - stability) / 50, 0, 1);
  const length = clamp((severity >= 0.3 ? 2 : 1) - rule.shorten, 1, 2);
  return {
    started: year,
    yearsLeft: length,
    length,
    cut: clamp(0.05 + 0.1 * severity, 0.05, 0.15),
    closed: clamp(0.02 + 0.04 * severity, 0.02, 0.06),
    line,
  };
}

/**
 * Close the unrest books for a year that ended at `stability`.
 * A line fires once on the way down; it re-arms only after stability climbs back above it.
 * After a wave starts, lines crossed during the cooldown pass without a new wave
 * (and without a second stability hit), but they still light a flare for the cutscene.
 */
export function nextUnrest(
  prev: UnrestState,
  stability: number,
  police: Police,
  year: number,
): { unrest: UnrestState; started: UnrestWave | null } {
  // Strong police brought in mid-wave clear the roads a year early.
  const extra = asPolice(police) === "strong" ? 1 : 0;
  let wave = prev.wave ? { ...prev.wave, yearsLeft: prev.wave.yearsLeft - 1 - extra } : null;
  if (wave && wave.yearsLeft <= 0) wave = null;
  // The cooldown covers the years the wave's damage plays out, so it blocks before it ticks down.
  const blocked = prev.cooldown > 0;
  const cooldown = Math.max(0, prev.cooldown - 1);
  const fired = prev.fired.filter((line) => stability <= line);
  const calmedBefore = prev.calmed.filter((line) => stability <= line);
  const crossed = UNREST_LINES.filter((line) => stability < line && !fired.includes(line));
  if (crossed.length === 0) {
    return { unrest: { fired, cooldown, wave, calmed: calmedBefore, flare: null }, started: null };
  }
  const nowFired = [...fired, ...crossed].sort((a, b) => b - a);
  // One scene per year, at the lowest line crossed: a drop past 70 and 60 shows the strike, not the march.
  const flare: UnrestFlare = { year, line: Math.min(...crossed), punished: !blocked };
  if (blocked) {
    return {
      unrest: {
        fired: nowFired,
        cooldown,
        wave,
        calmed: [...calmedBefore, ...crossed].sort((a, b) => b - a),
        flare,
      },
      started: null,
    };
  }
  const started = waveFor(stability, police, year, flare.line);
  return {
    unrest: {
      fired: nowFired,
      cooldown: UNREST_COOLDOWN,
      wave: started,
      calmed: calmedBefore,
      flare,
    },
    started,
  };
}

/** Business lost to the current wave this year: blockade cut by sector, and looted shops still shut. */
export function waveDamage(
  wave: UnrestWave | null,
  police: Police = "normal",
): { cut: Partial<Record<SectorId, number>>; closed: number; share: number; buildSlowdown: number } {
  if (!wave || wave.yearsLeft <= 0) return { cut: {}, closed: 0, share: 0, buildSlowdown: 0 };
  const damage = POLICE[asPolice(police)].damage;
  const share = clamp(wave.cut * damage, 0.03, 0.15);
  const cut: Partial<Record<SectorId, number>> = {};
  for (const id of BLOCKADE_SECTORS) cut[id] = share;
  // Looted shops reopen as the wave winds down.
  const closed =
    clamp(wave.closed * damage, 0.01, 0.08) * (wave.yearsLeft / Math.max(1, wave.length));
  // Protests delay public works, construction crews, and city programs without forcing policy changes.
  const buildSlowdown = clamp(Math.round(share * 2.5 * 100) / 100, 0.08, 0.4);
  return { cut, closed, share, buildSlowdown };
}
