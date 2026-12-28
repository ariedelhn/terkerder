/**
 * Roadmap #9, Step A: housing availability by wealth bracket.
 *
 * A pure indicator. It reads population, the housing stock, newcomers and the home price index,
 * and nothing here feeds back into the simulation, so balance is unchanged.
 *
 * Brackets match the Books tab (Wealthy / Middle class / Poor). The Books weights are shares of the
 * wage bill, so housing uses fixed headcount shares instead: wealthy 10%, middle 55%, poor 35%.
 * Wealthier brackets claim homes first, so shortages and rising home prices squeeze the poor first.
 */
import { OPEN_HOUSING_SLACK } from "./constants.ts";
import { clamp } from "./math.ts";
import type { Bracket, Ledger, MigrationState, YearMark } from "./types.ts";

/** Share of people in each bracket. Fixed for v1. */
export const BRACKET_HEADCOUNT: Record<Bracket, number> = { rich: 0.1, middle: 0.55, poor: 0.35 };

/** Richest first: the order homes are claimed in. */
export const BRACKET_ORDER: readonly Bracket[] = ["rich", "middle", "poor"];

export const BRACKET_LABEL: Record<Bracket, string> = {
  rich: "Wealthy",
  middle: "Middle class",
  poor: "Poor",
};

/**
 * Income per person relative to the middle class, from wage-bill share / headcount share:
 * poor (0.15/0.35) / (0.47/0.55) = 0.50, middle 1, wealthy (0.38/0.10) / (0.47/0.55) = 4.45.
 */
export const BRACKET_RELATIVE_INCOME: Record<Bracket, number> = {
  rich: 4.45,
  middle: 1,
  poor: 0.5,
};

/**
 * Affordability scale. At the census price (100) the middle class and wealthy can afford every home,
 * and the poor can afford 75% of homes (0.5 x 1.5).
 */
export const HOUSING_AFFORD = 1.5;

export type BracketHousing = {
  bracket: Bracket;
  label: string;
  /** People in this bracket who need a home. Newcomers still settling are counted with the poor. */
  demand: number;
  /** Share of the housing stock this bracket can afford at this year's home prices, 0..1. */
  affordableShare: number;
  /** Homes this bracket can afford. */
  affordable: number;
  /** Homes richer brackets took. */
  takenByRicher: number;
  /** Homes left for this bracket after richer brackets are housed, limited to homes it can afford. */
  available: number;
  /** available / demand x 100. Below 100 means a shortage for this bracket. */
  availability: number;
  /** People in this bracket without a home they can get: max(0, demand - available). */
  short: number;
  /** Homes this bracket ends up living in. */
  housed: number;
};

export type HousingBrackets = {
  population: number;
  /** Housing stock: people the city's homes can hold. */
  stock: number;
  newcomers: number;
  homePrice: number;
  /** population + newcomers still settling. */
  totalDemand: number;
  /** population / stock. Above 1 the city is crowded. */
  pressure: number;
  /** Homes nobody lives in after every bracket is housed. */
  vacant: number;
  brackets: Record<Bracket, BracketHousing>;
  /** Bracket with the lowest availability (poorer bracket wins a tie). */
  tightest: Bracket;
};

export type HousingInputs = {
  population: number;
  stock: number;
  newcomers: number;
  homePrice: number;
};

/** Share of the stock a bracket can afford at a home price index (100 = census). */
export function affordableShare(bracket: Bracket, homePrice: number): number {
  const price = Number.isFinite(homePrice) && homePrice > 0 ? homePrice : 100;
  return clamp((BRACKET_RELATIVE_INCOME[bracket] * HOUSING_AFFORD) / (price / 100), 0, 1);
}

const safe = (n: unknown, fallback: number) =>
  typeof n === "number" && Number.isFinite(n) ? n : fallback;

/**
 * Filtering, top-down. Homes are ranked by price. Each bracket takes the dearest homes it can afford
 * that are still free, so when prices rise the middle class slides down into cheaper homes and the
 * poor are left with fewer.
 */
export function housingByBracket(input: HousingInputs): HousingBrackets {
  const population = Math.max(0, Math.round(safe(input.population, 0)));
  const stock = Math.max(0, Math.round(safe(input.stock, population * OPEN_HOUSING_SLACK)));
  const newcomers = Math.max(0, Math.round(safe(input.newcomers, 0)));
  const homePrice = safe(input.homePrice, 100);

  const demand: Record<Bracket, number> = {
    rich: population * BRACKET_HEADCOUNT.rich,
    middle: population * BRACKET_HEADCOUNT.middle,
    poor: population * BRACKET_HEADCOUNT.poor + newcomers,
  };

  const brackets = {} as Record<Bracket, BracketHousing>;
  // Top of the free homes, counted from the cheapest home (0 = none free above the floor).
  let freeTop = stock;
  let taken = 0;
  for (const bracket of BRACKET_ORDER) {
    const share = affordableShare(bracket, homePrice);
    const affordable = stock * share;
    const top = Math.min(freeTop, affordable);
    const available = Math.max(0, top);
    const housed = Math.min(demand[bracket], available);
    brackets[bracket] = {
      bracket,
      label: BRACKET_LABEL[bracket],
      demand: demand[bracket],
      affordableShare: share,
      affordable,
      takenByRicher: taken,
      available,
      availability: demand[bracket] > 0 ? (available / demand[bracket]) * 100 : 100,
      short: Math.max(0, demand[bracket] - available),
      housed,
    };
    freeTop = top - housed;
    taken += housed;
  }

  let tightest: Bracket = "rich";
  for (const bracket of BRACKET_ORDER) {
    if (brackets[bracket].availability <= brackets[tightest].availability) tightest = bracket;
  }

  return {
    population,
    stock,
    newcomers,
    homePrice,
    totalDemand: population + newcomers,
    pressure: population / Math.max(1, stock),
    vacant: Math.max(0, stock - taken),
    brackets,
    tightest,
  };
}

/** This year's housing by bracket, from the live ledger. */
export function housingBracketsOf(
  state: Pick<Ledger, "population"> & { migration?: MigrationState },
): HousingBrackets {
  const migration = state.migration;
  return housingByBracket({
    population: state.population,
    stock: migration?.housing ?? state.population * OPEN_HOUSING_SLACK,
    newcomers: migration?.newcomers ?? 0,
    homePrice: migration?.price ?? 100,
  });
}

/**
 * Housing by bracket for a saved year. Null for years saved before the housing stock was recorded,
 * so charts start at the first year recorded after the update.
 */
export function housingBracketsOfMark(mark: YearMark): HousingBrackets | null {
  if (typeof mark.housing !== "number" || !Number.isFinite(mark.housing)) return null;
  return housingByBracket({
    population: mark.population,
    stock: mark.housing,
    newcomers: mark.newcomers ?? 0,
    homePrice: mark.homePrice ?? 100,
  });
}

/** Yearly housing-by-bracket series for charts. Years without a recorded stock are skipped. */
export function housingBracketSeries(
  history: readonly YearMark[],
): { year: number; housing: HousingBrackets }[] {
  const rows: { year: number; housing: HousingBrackets }[] = [];
  for (const mark of history) {
    const housing = housingBracketsOfMark(mark);
    if (housing) rows.push({ year: mark.year, housing });
  }
  return rows;
}
