import { BASE_POP } from "./constants.ts";
import { livingBasket, basketInputsOf } from "./cost-of-living.ts";
import { pollutionIndex } from "./environment.ts";
import {
  asHousingShortYears,
  housingBracketsOf,
  housingShortageImpact,
} from "./housing-brackets.ts";
import { housingPressure, vacancyRate } from "./housing.ts";
import { clamp, wave } from "./math.ts";
import { asCulture, asPublicHiring } from "./normalize.ts";
import { taxBrackets } from "./policies.ts";
import { OPEN_STABILITY } from "./constants.ts";
import type { CultureLeisure, Ledger, MigrationState, Policies } from "./types.ts";
import { worstCover } from "./utilities.ts";
import { megaAttractionRate } from "./mega-buildings.ts";

/**
 * Stage 2 step 4: attracting citizens.
 * Quality of life, spare homes, Culture & Leisure, and public hiring pull people in, gently:
 * stacked pulls shrink with diminishing returns, and pulls fade as the city grows past its census size.
 */

export const CULTURE: Record<
  Exclude<CultureLeisure, "off">,
  { name: string; cost: number; pull: number; stability: number; jobs: number; setupYears: number }
> = {
  some: { name: "Parks & Arts", cost: 14_000_000, pull: 0.0025, stability: 0.8, jobs: 150, setupYears: 1 },
  big: { name: "Cultural Hub", cost: 32_000_000, pull: 0.005, stability: 1.5, jobs: 350, setupYears: 2 },
};

/** Culture and public hiring only draw people while the city is calm enough (stability 65+). */
export const ATTRACT_STABILITY_MIN = 65;
/** Spare homes pull up to this much per year (design: 0.30%). */
export const HOUSING_ABUNDANCE_MAX = 0.0015;
/** Public hiring already draws people through the jobs it offers; its extra pull is kept to a third so fragile early cities are not tipped over. */
export const PUBLIC_HIRING_PULL_SCALE = 0.5;
/** Quality-of-life pull of the opening city, subtracted so the baseline stays as before. */
export const QOL_BASELINE = 0.0025;
/** Below-baseline quality of life pushes people out, at half the design slope so collapsing cities do not empty out. */
export const QOL_NEGATIVE_SCALE = 0.5;
/** Stacked attraction pulls approach this yearly ceiling instead of adding up without limit. */
export const ATTRACT_STACK_CEILING = 0.005;
/** Above this population, attraction pulls fade (down to ATTRACT_SIZE_FLOOR). */
export const ATTRACT_SIZE_REF = 110_000;
export const ATTRACT_SIZE_FLOOR = 0.25;
export const POP_GROWTH_MIN = -0.02;
export const POP_GROWTH_MAX = 0.025;

/** Same small yearly migration swing as jobs.yearForces (kept separate to avoid an import cycle). */
function worldMigration(year: number): number {
  if (year <= 1) return 0;
  return wave(year, 8.9) * 0.0015;
}

export type CultureProgress = {
  mode: CultureLeisure;
  /** Funded years already completed for this program. */
  years: number;
};

/**
 * Culture progress at the start of a year, given the program chosen now.
 * Same program: keep its years. Downgrade Hub -> Parks & Arts: the parks are already there if the hub
 * had at least one year. Anything else (starting, upgrading, restarting after a lapse) starts setup over.
 */
export function cultureProgressBefore(
  policies: Partial<Pick<Policies, "culture">>,
  migration?: Partial<Pick<MigrationState, "cultureMode" | "cultureYears">> | null,
): CultureProgress {
  const chosen = asCulture(policies.culture);
  if (chosen === "off") return { mode: "off", years: 0 };
  const storedMode = asCulture(migration?.cultureMode);
  const storedYears =
    typeof migration?.cultureYears === "number" && Number.isFinite(migration.cultureYears)
      ? Math.max(0, Math.round(migration.cultureYears))
      : 0;
  if (storedMode === chosen) return { mode: chosen, years: storedYears };
  if (chosen === "some" && storedMode === "big" && storedYears >= 1)
    return { mode: "some", years: Math.max(1, storedYears) };
  return { mode: chosen, years: 0 };
}

/** Share of the full benefit this year: ramps in while the program is being set up, full afterwards. */
export function cultureRamp(mode: CultureLeisure, yearsBefore: number): number {
  if (mode === "off") return 0;
  const setup = CULTURE[mode].setupYears;
  return Math.min(1, (Math.max(0, yearsBefore) + 1) / (setup + 1));
}

/** Build crews used to start the program: Parks & Arts 1 crew in its first year, Cultural Hub 1 crew in each of its first 2 years. */
export function cultureCrews(
  policies: Partial<Pick<Policies, "culture">>,
  migration?: Partial<Pick<MigrationState, "cultureMode" | "cultureYears">> | null,
): number {
  const { mode, years } = cultureProgressBefore(policies, migration);
  if (mode === "off") return 0;
  return years < CULTURE[mode].setupYears ? 1 : 0;
}

/** Yearly cost at census prices, scaled with city size like home building. */
export function cultureCost(policies: Partial<Pick<Policies, "culture">>, pop: number): number {
  const mode = asCulture(policies.culture);
  if (mode === "off") return 0;
  return Math.round(CULTURE[mode].cost * (Math.max(0, pop) / BASE_POP));
}

export type CultureYear = CultureProgress & {
  /** Benefit share this year, 0..1. */
  ramp: number;
  crews: number;
};

export function cultureYearOf(
  policies: Partial<Pick<Policies, "culture">>,
  migration?: Partial<Pick<MigrationState, "cultureMode" | "cultureYears">> | null,
): CultureYear {
  const before = cultureProgressBefore(policies, migration);
  return {
    ...before,
    ramp: cultureRamp(before.mode, before.years),
    crews: cultureCrews(policies, migration),
  };
}

/** Service jobs (parks staff, arts, tourism, events) from the running program, scaled by city size and ramp. */
export function cultureJobs(year: CultureYear, pop: number): number {
  if (year.mode === "off") return 0;
  return Math.round(CULTURE[year.mode].jobs * (Math.max(0, pop) / BASE_POP) * year.ramp);
}

export function cultureStability(year: CultureYear): number {
  if (year.mode === "off") return 0;
  return CULTURE[year.mode].stability * year.ramp;
}

export type PopulationDriverKey =
  | "births"
  | "jobs"
  | "gates"
  | "taxes"
  | "stability"
  | "qualityOfLife"
  | "housing"
  | "culture"
  | "publicHiring"
  | "countryside"
  | "water"
  | "world"
  | "diminishing"
  | "limits";

export type PopulationPart = { key: PopulationDriverKey; value: number };

export type PopulationBreakdown = {
  from: number;
  to: number;
  /** People gained or lost by driver. Sum of parts equals to - from. */
  parts: PopulationPart[];
};

export type PopulationChange = {
  population: number;
  growth: number;
  breakdown: PopulationBreakdown;
};

function livingRatio(state: Ledger): number {
  const basket = livingBasket(basketInputsOf(state)).total;
  const wage = state.realWage || state.avgWage || 0;
  return basket > 0 ? wage / basket : 0;
}

/** Quality of life pull: clean air, low crime, affordable living, full utility cover. Can be negative. */
export function qualityOfLifePull(state: Ledger): number {
  let pull = 0;
  const pollution = pollutionIndex({
    sectors: state.sectors,
    energy: state.energy,
    policies: state.policies,
    covers: state.covers,
    population: state.population,
  });
  if (pollution < 95) pull += 0.0025 * clamp((95 - pollution) / 25, 0, 1);
  else if (pollution > 120) pull -= 0.0035 * clamp((pollution - 120) / 40, 0, 1);
  const crime = state.crime ?? 0;
  if (crime < 15) pull += 0.0015;
  else if (crime > 35) pull -= 0.003;
  const ratio = livingRatio(state);
  if (ratio > 2.8) pull += 0.0025 * clamp((ratio - 2.8) / 1.2, 0, 1);
  if (state.covers && worstCover(state.covers) >= 1) pull += 0.001;
  pull += megaAttractionRate(state.mega, state.policies);
  // Centered on the opening city (low crime, full utilities: +0.25%/yr), so an ordinary city is not
  // pulled either way and only better or worse living than the start moves people.
  return pull >= QOL_BASELINE ? pull - QOL_BASELINE : (pull - QOL_BASELINE) * QOL_NEGATIVE_SCALE;
}

/**
 * Spare homes pull people in, using the empty-homes share from the bracket model (the Housing chart figure).
 * Above the healthy 7%, up to +0.30%/yr at 15% empty, only while homes are not expensive (price index < 105)
 * and no bracket is short.
 */
export function housingAbundancePull(state: Ledger): number {
  const housing = housingBracketsOf(state);
  const vacancy = vacancyRate(housing);
  const price = state.migration?.price ?? 100;
  if (vacancy <= 0.07 || price >= 105) return 0;
  const shortage = housingShortageImpact(
    housing,
    asHousingShortYears(state.migration?.housingShortYears),
  ).popOutflow;
  if (shortage > 0) return 0;
  return HOUSING_ABUNDANCE_MAX * clamp((vacancy - 0.07) / 0.08, 0, 1);
}

export function populationChange(state: Ledger): PopulationChange {
  const u = state.unemployment;
  const parts: Record<PopulationDriverKey, number> = {
    births: 0.0035,
    jobs: 0,
    gates: 0,
    taxes: 0,
    stability: (state.stability - OPEN_STABILITY) * 0.00009,
    qualityOfLife: qualityOfLifePull(state),
    housing: 0,
    culture: 0,
    publicHiring: 0,
    countryside: -Math.max(0, u - 0.08) * 0.05,
    water: 0,
    world: worldMigration(state.year + 1),
    diminishing: 0,
    limits: 0,
  };
  if (u < 0.07) parts.jobs += 0.002;
  // Open gates draw people looking for work; word of a jobless city travels and the flow dries up.
  if (state.policies.gates === "open") parts.gates += 0.008 * clamp(1 - (u - 0.08) / 0.1, 0, 1);
  if (state.policies.gates === "tight") parts.gates -= 0.005;
  // A high tax on the wealthy pushes some firms and high earners out; open gates make leaving easy.
  if (taxBrackets(state.policies).rich === "high") {
    parts.taxes -= 0.003;
    if (state.policies.gates === "open") parts.taxes -= 0.003;
  }
  if (state.realWage > 43_000) parts.jobs += 0.001;
  const water = state.covers?.water ?? 1;
  if (water < 1) parts.water -= (1 - water) * 0.015;
  // Crowded homes or bracket shortages keep newcomers away and push some residents out (merged, no double-count).
  const hbPop = housingBracketsOf(state);
  const popShortImpact = housingShortageImpact(
    hbPop,
    asHousingShortYears(state.migration?.housingShortYears),
  );
  parts.housing -= Math.max(Math.max(0, housingPressure(state) - 1) * 0.1, popShortImpact.popOutflow);
  parts.housing += housingAbundancePull(state);

  const calm = state.stability >= ATTRACT_STABILITY_MIN;
  const culture = cultureYearOf(state.policies, state.migration);
  if (calm && culture.mode !== "off") parts.culture = CULTURE[culture.mode].pull * culture.ramp;
  const hiring = asPublicHiring(state.policies.publicHiring);
  if (calm && hiring !== "off") parts.publicHiring = (hiring === "big" ? 0.003 : 0.0015) * PUBLIC_HIRING_PULL_SCALE;

  // Diminishing returns on the attraction levers: stacking them helps less and less,
  // and a city far bigger than its census size draws proportionally fewer newcomers.
  const attractKeys: PopulationDriverKey[] = ["qualityOfLife", "housing", "culture", "publicHiring"];
  const positive = attractKeys.reduce((sum, key) => sum + Math.max(0, parts[key]), 0);
  if (positive > 0) {
    const stacked = ATTRACT_STACK_CEILING * (1 - Math.exp(-positive / ATTRACT_STACK_CEILING));
    const size = clamp(ATTRACT_SIZE_REF / state.population, ATTRACT_SIZE_FLOOR, 1);
    parts.diminishing = stacked * size - positive;
  }

  const raw = (Object.keys(parts) as PopulationDriverKey[])
    .filter((key) => key !== "limits")
    .reduce((sum, key) => sum + parts[key], 0);
  const growth = clamp(raw, POP_GROWTH_MIN, POP_GROWTH_MAX);
  const population = clamp(Math.round(state.population * (1 + growth)), 12_000, 5_000_000);

  // Convert rates to people so the panel reads in residents; limits and rounding close the gap.
  const out: PopulationPart[] = [];
  let sum = 0;
  for (const key of Object.keys(parts) as PopulationDriverKey[]) {
    if (key === "limits") continue;
    const value = Math.round(state.population * parts[key]);
    if (value === 0) continue;
    out.push({ key, value });
    sum += value;
  }
  const rest = population - state.population - sum;
  if (rest !== 0) out.push({ key: "limits", value: rest });
  return {
    population,
    growth,
    breakdown: { from: state.population, to: population, parts: out },
  };
}
