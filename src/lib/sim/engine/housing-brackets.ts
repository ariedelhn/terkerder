/**
 * Housing availability by income bracket (Roadmap #9 + Stage 2 Step 1).
 *
 * Brackets match the Books tab (High income / Middle income / Low income). Internal ids remain
 * rich / middle / poor for save compatibility.
 *
 * Higher-income brackets claim market homes first, while reserved affordable homes built by city
 * home building (socialHousing) go to low-income households first. Shortages feed back into
 * stability, crime (which slows private job creation), and migration.
 */
import { OPEN_HOUSING_SLACK } from "./constants.ts";
import { clamp } from "./math.ts";
import type { Bracket, Ledger, MigrationState, YearMark } from "./types.ts";

/**
 * Dynamic headcount bounds for the low-income / middle-income split.
 * Future step: high-income share may also move as residents move up or down across brackets.
 */
export const RICH_SHARE = 0.1;
export const POOR_SHARE_BASE = 0.35;
export const POOR_SHARE_MIN = 0.28;
export const POOR_SHARE_MAX = 0.55;
export const REFERENCE_REAL_WAGE = 42_000;

/** Baseline census headcount shares (used when no economy inputs are supplied). */
export const BRACKET_HEADCOUNT: Record<Bracket, number> = {
  rich: RICH_SHARE,
  middle: 1 - RICH_SHARE - POOR_SHARE_BASE,
  poor: POOR_SHARE_BASE,
};

/** Highest income first: the order market homes are claimed in. */
export const BRACKET_ORDER: readonly Bracket[] = ["rich", "middle", "poor"];

export const BRACKET_LABEL: Record<Bracket, string> = {
  rich: "High income",
  middle: "Middle income",
  poor: "Low income",
};

/**
 * Income per person relative to middle income, from wage-bill share / headcount share:
 * low (0.15/0.35) / (0.47/0.55) = 0.50, middle 1, high (0.38/0.10) / (0.47/0.55) = 4.45.
 */
export const BRACKET_RELATIVE_INCOME: Record<Bracket, number> = {
  rich: 4.45,
  middle: 1,
  poor: 0.5,
};

/**
 * Affordability scale. At the census price (100) middle- and high-income households can afford
 * every market home, and low-income households can afford 75% of market homes (0.5 x 1.5).
 */
export const HOUSING_AFFORD = 1.5;

/** Shortage threshold (1% of bracket demand) above which consecutive shortage years accumulate. */
export const HOUSING_SHORTAGE_THRESHOLD = 0.01;

export type BracketEconomy = {
  unemployment?: number;
  incomeReplacement?: number;
  realWage?: number;
};

export type BracketHousing = {
  bracket: Bracket;
  label: string;
  /** People in this bracket who need a home. Newcomers still settling count with low income. */
  demand: number;
  /** Share of the market housing stock this bracket can afford at this year's home prices, 0..1. */
  affordableShare: number;
  /** Homes this bracket can afford (includes reserved affordable units for low income). */
  affordable: number;
  /** Homes higher-income brackets took. */
  takenByRicher: number;
  /** Homes left for this bracket after higher-income brackets are housed, limited to affordable homes. */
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
  /** Housing stock: people the city's homes can hold (market + reserved affordable). */
  stock: number;
  /** Reserved affordable homes from city home building (claimed by low-income households first). */
  socialHousing: number;
  newcomers: number;
  homePrice: number;
  /** Active headcount share per bracket this year. */
  headcount: Record<Bracket, number>;
  /** population + newcomers still settling. */
  totalDemand: number;
  /** population / stock. Above 1 the city is crowded. */
  pressure: number;
  /** Homes nobody lives in after every bracket is housed. */
  vacant: number;
  brackets: Record<Bracket, BracketHousing>;
  /** Bracket with the lowest availability (lower-income bracket wins a tie). */
  tightest: Bracket;
};

export type HousingInputs = {
  population: number;
  stock: number;
  newcomers: number;
  homePrice: number;
  socialHousing?: number;
  unemployment?: number;
  incomeReplacement?: number;
  realWage?: number;
};

export type HousingShortageImpact = {
  bracketPain: number;
  maxStreak: number;
  durationMult: number;
  stabilityHit: number;
  crimeAdd: number;
  popOutflow: number;
};

const safe = (n: unknown, fallback: number) =>
  typeof n === "number" && Number.isFinite(n) ? n : fallback;

/**
 * Dynamic headcount shares. Unsupported unemployment swells the low-income share (up to
 * POOR_SHARE_MAX); high real wages lift residents into middle income (down to POOR_SHARE_MIN).
 * Returns the census 10/55/35 split when no economy inputs are provided.
 */
export function bracketHeadcount(economy?: BracketEconomy): Record<Bracket, number> {
  if (
    !economy ||
    (economy.unemployment === undefined &&
      economy.incomeReplacement === undefined &&
      economy.realWage === undefined)
  ) {
    return { ...BRACKET_HEADCOUNT };
  }
  const u = safe(economy.unemployment, 0.06);
  const support = clamp(safe(economy.incomeReplacement, 0), 0, 1);
  const realWage = safe(economy.realWage, REFERENCE_REAL_WAGE);
  const wageFactor = realWage > 0 ? realWage / REFERENCE_REAL_WAGE : 1;
  const poor = clamp(
    POOR_SHARE_BASE +
      Math.max(0, u - 0.06) * (1 - support) * 0.6 -
      Math.max(0, wageFactor - 1.15) * 0.15,
    POOR_SHARE_MIN,
    POOR_SHARE_MAX,
  );
  return {
    rich: RICH_SHARE,
    middle: 1 - RICH_SHARE - poor,
    poor,
  };
}

/**
 * Share of the market housing stock a bracket can afford at a home price index (100 = census).
 * For low-income households, higher real wages and income support (stipend/dividend) raise
 * effective purchasing power.
 */
export function affordableShare(
  bracket: Bracket,
  homePrice: number,
  economy?: BracketEconomy,
): number {
  const price = Number.isFinite(homePrice) && homePrice > 0 ? homePrice : 100;
  let rel = BRACKET_RELATIVE_INCOME[bracket];
  if (bracket === "poor" && economy && (economy.realWage !== undefined || economy.incomeReplacement !== undefined)) {
    const rw = safe(economy.realWage, REFERENCE_REAL_WAGE);
    const wageMult = rw > 0 ? clamp(rw / REFERENCE_REAL_WAGE, 0.75, 1.35) : 1;
    const support = clamp(safe(economy.incomeReplacement, 0), 0, 1);
    rel = rel * wageMult * (1 + support * 0.18);
  }
  return clamp((rel * HOUSING_AFFORD) / (price / 100), 0, 1);
}

/**
 * Filtering, top-down. Reserved affordable homes (socialHousing) are set aside for low-income
 * households first. Remaining market homes are ranked by price; each bracket takes the dearest
 * free market homes it can afford, so rising prices squeeze low-income households first.
 */
export function housingByBracket(input: HousingInputs): HousingBrackets {
  const population = Math.max(0, Math.round(safe(input.population, 0)));
  const stock = Math.max(0, Math.round(safe(input.stock, population * OPEN_HOUSING_SLACK)));
  const socialHousing = clamp(Math.round(safe(input.socialHousing, 0)), 0, stock);
  const marketStock = Math.max(0, stock - socialHousing);
  const newcomers = Math.max(0, Math.round(safe(input.newcomers, 0)));
  const homePrice = safe(input.homePrice, 100);
  const economy: BracketEconomy | undefined =
    input.unemployment !== undefined ||
    input.incomeReplacement !== undefined ||
    input.realWage !== undefined
      ? {
          unemployment: input.unemployment,
          incomeReplacement: input.incomeReplacement,
          realWage: input.realWage,
        }
      : undefined;

  const headcount = bracketHeadcount(economy);
  const demand: Record<Bracket, number> = {
    rich: population * headcount.rich,
    middle: population * headcount.middle,
    poor: population * headcount.poor + newcomers,
  };

  const brackets = {} as Record<Bracket, BracketHousing>;
  // Top of the free market homes, counted from the cheapest market home.
  let freeTop = marketStock;
  let taken = 0;
  for (const bracket of BRACKET_ORDER) {
    const share = affordableShare(bracket, homePrice, economy);
    const marketAffordable = marketStock * share;
    const marketTop = Math.min(freeTop, marketAffordable);
    const marketAvailable = Math.max(0, marketTop);
    const reserved = bracket === "poor" ? socialHousing : 0;
    const affordable = marketAffordable + reserved;
    const available = marketAvailable + reserved;
    const housed = Math.min(demand[bracket], available);
    // Low-income households fill reserved affordable units first, then draw from market stock.
    const marketHoused = bracket === "poor" ? Math.max(0, housed - reserved) : housed;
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
    freeTop = marketTop - marketHoused;
    taken += housed;
  }

  let tightest: Bracket = "rich";
  for (const bracket of BRACKET_ORDER) {
    if (brackets[bracket].availability <= brackets[tightest].availability) tightest = bracket;
  }

  return {
    population,
    stock,
    socialHousing,
    newcomers,
    homePrice,
    headcount,
    totalDemand: population + newcomers,
    pressure: population / Math.max(1, stock),
    vacant: Math.max(0, stock - taken),
    brackets,
    tightest,
  };
}

export function emptyHousingShortYears(): Record<Bracket, number> {
  return { rich: 0, middle: 0, poor: 0 };
}

export function asHousingShortYears(raw: unknown): Record<Bracket, number> {
  if (!raw || typeof raw !== "object") return emptyHousingShortYears();
  const v = raw as Partial<Record<Bracket, unknown>>;
  const clean = (x: unknown) => (typeof x === "number" && Number.isFinite(x) ? Math.max(0, Math.round(x)) : 0);
  return {
    rich: clean(v.rich),
    middle: clean(v.middle),
    poor: clean(v.poor),
  };
}

/** Update consecutive shortage-year streaks for each bracket (shortage > 1% of demand). */
export function nextHousingShortYears(
  housing: HousingBrackets,
  prev: unknown,
): Record<Bracket, number> {
  const before = asHousingShortYears(prev);
  const next = emptyHousingShortYears();
  for (const b of BRACKET_ORDER) {
    const row = housing.brackets[b];
    const gap = row.demand > 0 ? row.short / row.demand : 0;
    next[b] = gap > HOUSING_SHORTAGE_THRESHOLD ? before[b] + 1 : 0;
  }
  return next;
}

/**
 * Real-world consequences of bracket housing shortages, growing with severity and duration:
 * - stabilityHit: up to 4.5 pts/yr (merged with crowding via max, total housing capped at 7/yr)
 * - crimeAdd: up to +12 crime (scaled by police in settle)
 * - popOutflow: up to 1.0%/yr population drag (merged with crowding outflow via max)
 */
export function housingShortageImpact(
  housing: HousingBrackets,
  shortYears: Record<Bracket, number>,
): HousingShortageImpact {
  const gapOf = (b: Bracket) =>
    clamp(housing.brackets[b].short / Math.max(1, housing.brackets[b].demand), 0, 0.5);
  const bracketPain = gapOf("poor") * 1.0 + gapOf("middle") * 1.3 + gapOf("rich") * 0.4;
  if (bracketPain <= 0) {
    return { bracketPain: 0, maxStreak: 0, durationMult: 1, stabilityHit: 0, crimeAdd: 0, popOutflow: 0 };
  }
  const maxStreak = Math.max(shortYears.poor, shortYears.middle, shortYears.rich);
  const durationMult = maxStreak > 0 ? 1 + clamp((maxStreak - 1) * 0.25, 0, 1.5) : 1;
  return {
    bracketPain,
    maxStreak,
    durationMult,
    stabilityHit: Math.min(4.5, bracketPain * 22 * durationMult),
    crimeAdd: Math.min(12, bracketPain * 75 * (0.7 + 0.3 * durationMult)),
    popOutflow: Math.min(0.01, bracketPain * 0.055 * (0.8 + 0.2 * durationMult)),
  };
}

/** This year's housing by bracket, from the live ledger. */
export function housingBracketsOf(
  state: Pick<Ledger, "population"> &
    Partial<Pick<Ledger, "migration" | "unemployment" | "incomeReplacement" | "realWage">>,
): HousingBrackets {
  const migration = state.migration;
  return housingByBracket({
    population: state.population,
    stock: migration?.housing ?? state.population * OPEN_HOUSING_SLACK,
    socialHousing: migration?.socialHousing ?? 0,
    newcomers: migration?.newcomers ?? 0,
    homePrice: migration?.price ?? 100,
    unemployment: state.unemployment,
    incomeReplacement: state.incomeReplacement,
    realWage: state.realWage,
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
    socialHousing: mark.socialHousing ?? 0,
    newcomers: mark.newcomers ?? 0,
    homePrice: mark.homePrice ?? 100,
    unemployment: mark.unemployment,
    incomeReplacement: mark.incomeReplacement,
    realWage: mark.realWage,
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
