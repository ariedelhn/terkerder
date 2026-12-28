/**
 * Roadmap #9, Step B: chart rows and table rows for the "Housing by bracket" view in Charts.
 * Reads the Step A indicator only; nothing here feeds back into the simulation.
 */
import {
  BRACKET_LABEL,
  housingBracketSeries,
  housingBracketsOf,
  type Bracket,
  type Ledger,
  type YearMark,
} from "./engine.ts";
import { formatInt } from "./format.ts";

/** Display order, matching the Books bracket list: Wealthy, Middle class, Poor. */
export const HOUSING_VIEW_ORDER: readonly Bracket[] = ["rich", "middle", "poor"];

/** Same colors as the Books brackets: Wealthy gold, Middle class water, Poor ok. */
export const HOUSING_BRACKET_COLOR: Record<Bracket, string> = {
  rich: "var(--color-gold)",
  middle: "var(--color-water)",
  poor: "var(--color-ok)",
};

export const HOUSING_BRACKET_TEXT: Record<Bracket, string> = {
  rich: "text-gold",
  middle: "text-water",
  poor: "text-ok",
};

export const housingBracketLabel = (bracket: Bracket): string => BRACKET_LABEL[bracket];

/**
 * Availability % is plotted up to this cap. Wealthy households can afford any home, so their
 * availability sits near 1,000% and would flatten the Poor and Middle class lines.
 */
export const HOUSING_AVAIL_CAP = 200;

export type HousingAvailRow = {
  year: number;
  /** Plotted values, capped at HOUSING_AVAIL_CAP. */
  rich: number;
  middle: number;
  poor: number;
  /** Real availability %, for tooltips. */
  richActual: number;
  middleActual: number;
  poorActual: number;
};

export type HousingSupplyRow = {
  year: number;
  /** Homes available to the chosen bracket. */
  available: number;
  /** People in the chosen bracket who need a home. */
  demand: number;
};

export type HousingTableRow = {
  bracket: Bracket;
  label: string;
  demand: number;
  available: number;
  availability: number;
  short: number;
};

const finite = (n: unknown): n is number => typeof n === "number" && Number.isFinite(n);

/** Value to plot for an availability %, capped so surplus brackets stay on the chart. */
export function capAvailability(n: number, cap = HOUSING_AVAIL_CAP): number {
  if (!finite(n)) return 0;
  return Math.min(Math.max(0, n), cap);
}

/** "96%", or "200%+" when the real figure is above the chart cap. */
export function formatAvailability(n: number, cap = HOUSING_AVAIL_CAP): string {
  if (!finite(n)) return "–";
  if (n > cap) return `${cap}%+`;
  return `${Math.round(n)}%`;
}

/** Real availability, always the true number: "1,026%". */
export function formatAvailabilityActual(n: number): string {
  if (!finite(n)) return "–";
  return `${formatInt(n)}%`;
}

/** Yearly availability % per bracket. Years saved before housing was recorded are skipped. */
export function housingAvailabilityRows(
  history: readonly YearMark[] | undefined,
): HousingAvailRow[] {
  return housingBracketSeries(history ?? []).map(({ year, housing }) => {
    const rich = housing.brackets.rich.availability;
    const middle = housing.brackets.middle.availability;
    const poor = housing.brackets.poor.availability;
    return {
      year,
      rich: capAvailability(rich),
      middle: capAvailability(middle),
      poor: capAvailability(poor),
      richActual: rich,
      middleActual: middle,
      poorActual: poor,
    };
  });
}

/** Yearly homes available vs people needing one, for one bracket. */
export function housingSupplyRows(
  history: readonly YearMark[] | undefined,
  bracket: Bracket,
): HousingSupplyRow[] {
  return housingBracketSeries(history ?? []).map(({ year, housing }) => ({
    year,
    available: housing.brackets[bracket].available,
    demand: housing.brackets[bracket].demand,
  }));
}

/** This year's housing by bracket, from the live ledger, so it works for old saves too. */
export function housingTableRows(
  ledger: Pick<Ledger, "population"> & Partial<Pick<Ledger, "migration">>,
): HousingTableRow[] {
  const housing = housingBracketsOf(ledger);
  return HOUSING_VIEW_ORDER.map((bracket) => {
    const row = housing.brackets[bracket];
    return {
      bracket,
      label: row.label,
      demand: row.demand,
      available: row.available,
      availability: row.availability,
      short: row.short,
    };
  });
}

export type HousingHistoryState = {
  /** Recorded years in the chart. */
  recorded: number;
  /** No year has housing recorded yet (a save from before this update, not yet advanced). */
  none: boolean;
  /** Some earlier years were saved before housing was recorded. */
  skippedEarlier: boolean;
  /** First year with housing recorded, or null. */
  startYear: number | null;
};

export function housingHistoryState(history: readonly YearMark[] | undefined): HousingHistoryState {
  const marks = history ?? [];
  const series = housingBracketSeries(marks);
  const startYear = series.length > 0 ? series[0]!.year : null;
  return {
    recorded: series.length,
    none: series.length === 0,
    skippedEarlier: series.length > 0 && series.length < marks.length,
    startYear,
  };
}

/** Y-axis top for the availability chart: at least 120 so the 100% line is never at the edge, at most the cap. */
export function availabilityAxisTop(rows: readonly HousingAvailRow[]): number {
  const top = rows.reduce((max, row) => Math.max(max, row.rich, row.middle, row.poor), 0);
  return Math.min(HOUSING_AVAIL_CAP, Math.max(120, Math.ceil((top + 5) / 20) * 20));
}
