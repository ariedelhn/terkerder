import {
  AUTO_BUILD_COST,
  AUTO_BUILD_SPEED,
  GATE_RAMP_STEP,
  HOMEBUILD,
  NATURAL_GROWTH,
  OPEN_HOUSING_SLACK,
  SETTLE_RATE,
  VACANCY_BUILD_SLOW_MAX,
  VACANCY_BUILD_SLOW_PER_POINT,
  VACANCY_PRICE_DOWN_MAX,
  VACANCY_PRICE_DOWN_PER_POINT,
  VACANCY_PRICE_UP_MAX,
  VACANCY_PRICE_UP_PER_POINT,
  VACANCY_SOFT,
  VACANCY_TIGHT,
} from "./constants.ts";
import { clamp, scaleOf } from "./math.ts";
import {
  asHousingShortYears,
  asHousingTiers,
  bracketDemand,
  deriveHousingTiers,
  emptyHousingShortYears,
  housingByBracket,

  type HousingBrackets,
} from "./housing-brackets.ts";
import { asCulture, asHomebuild, finiteOr } from "./normalize.ts";
import type { Gates, Ledger, MigrationState, Policies, TechId, TechState } from "./types.ts";

/** Opening tiers: the stock split by the census headcount shares (10% / 55% / 35%). */
function openingTiers(housing: number) {
  return deriveHousingTiers(housing, 0, bracketDemand(housing / OPEN_HOUSING_SLACK, 0));
}

export function openingMigration(pop: number): MigrationState {
  const housing = Math.round(pop * OPEN_HOUSING_SLACK);
  return {
    newcomers: 0,
    housing,
    housingTiers: openingTiers(housing),
    gateRamp: 0,
    price: 100,
    openYears: 0,
    socialHousing: 0,
    housingShortYears: emptyHousingShortYears(),
  };
}

export function asMigration(raw: unknown, pop: number, gates: Gates): MigrationState {
  if (!raw || typeof raw !== "object") {
    // An old save gets the gate effect at full strength, as it had before, and homes for everyone.
    return {
      ...openingMigration(pop),
      gateRamp: gates === "open" ? 1 : gates === "tight" ? -1 : 0,
      openYears: gates === "open" ? 3 : 0,
    };
  }
  const value = raw as Partial<MigrationState>;
  const housing = Math.max(1, Math.round(finiteOr(value.housing, pop * OPEN_HOUSING_SLACK)));
  return {
    newcomers: Math.max(0, Math.round(finiteOr(value.newcomers, 0))),
    housing,
    gateRamp: clamp(finiteOr(value.gateRamp, 0), -1, 1),
    price: clamp(finiteOr(value.price, 100), 50, 400),
    // Older saves that already had open gates count as settled: their jobs have arrived.
    openYears: Math.max(0, Math.round(finiteOr(value.openYears, gates === "open" ? 3 : 0))),
    socialHousing: clamp(Math.round(finiteOr(value.socialHousing, 0)), 0, housing),
    // Old saves have no tiers: split the stock by who needs a home, reserved affordable homes to Low income.
    housingTiers:
      asHousingTiers(value.housingTiers, housing) ??
      deriveHousingTiers(
        housing,
        clamp(Math.round(finiteOr(value.socialHousing, 0)), 0, housing),
        bracketDemand(pop, Math.max(0, Math.round(finiteOr(value.newcomers, 0)))),
      ),
    housingShortYears: asHousingShortYears(value.housingShortYears),
    ...(typeof value.retrainBuilt === "boolean" ? { retrainBuilt: value.retrainBuilt } : {}),
    ...(value.cultureMode !== undefined ? { cultureMode: asCulture(value.cultureMode) } : {}),
    ...(typeof value.cultureYears === "number" && Number.isFinite(value.cultureYears)
      ? { cultureYears: Math.max(0, Math.round(value.cultureYears)) }
      : {}),
  };
}

/** People per home slot. Above 1 the city is crowded: rents climb and tempers fray. */
export function housingPressure(
  state: Pick<Ledger, "population"> & { migration?: MigrationState },
): number {
  const housing = state.migration?.housing ?? state.population * OPEN_HOUSING_SLACK;
  return state.population / Math.max(1, housing);
}

/** Yearly stability cost of crowding. */
export function crowdingPenalty(pressure: number): number {
  return Math.min(3, Math.max(0, pressure - 1) * 50);
}

/**
 * Builders answer last year's crowding, slowly. Automated building and public works add capacity.
 */
/**
 * Share of homes standing empty, 0..1. Uses the bracket model so reserved affordable homes and
 * affordability count the same way as the Housing chart.
 */
export function vacancyRate(h: Pick<HousingBrackets, "stock" | "vacant">): number {
  return h.stock > 0 ? clamp(h.vacant / h.stock, 0, 1) : 0;
}

/**
 * Empty homes and the market (stage 2 step 3). Above VACANCY_SOFT (7%) prices drift down and
 * private builders slow; below VACANCY_TIGHT (3%) prices rise faster. Gentle on purpose.
 */
export function vacancyPriceDrift(vacancy: number): number {
  if (!Number.isFinite(vacancy)) return 0;
  if (vacancy > VACANCY_SOFT)
    return -Math.min(VACANCY_PRICE_DOWN_MAX, (vacancy - VACANCY_SOFT) * VACANCY_PRICE_DOWN_PER_POINT);
  if (vacancy < VACANCY_TIGHT)
    return Math.min(VACANCY_PRICE_UP_MAX, (VACANCY_TIGHT - vacancy) * VACANCY_PRICE_UP_PER_POINT);
  return 0;
}

/** Multiplier on private home building: 1 normally, down to 1 - VACANCY_BUILD_SLOW_MAX when many homes are empty. */
export function vacancyBuildFactor(vacancy: number): number {
  if (!Number.isFinite(vacancy) || vacancy <= VACANCY_SOFT) return 1;
  return 1 - Math.min(VACANCY_BUILD_SLOW_MAX, (vacancy - VACANCY_SOFT) * VACANCY_BUILD_SLOW_PER_POINT);
}

/**
 * The vacancy the single home-price index reacts to, with homes strictly per bracket.
 * A shortage in any bracket means that tier is full, so its empty share is 0 and prices rise faster,
 * even if another bracket has empty homes. Otherwise the city-wide empty share decides, as before:
 * above 7% prices drift down. So empty high-income homes never hide a low-income shortage.
 */
export function priceVacancySignal(h: Pick<HousingBrackets, "stock" | "vacant" | "brackets">): number {
  const city = vacancyRate(h);
  let tightest = 1;
  for (const b of ["rich", "middle", "poor"] as const) {
    const row = h.brackets[b];
    const v = row.homes > 0 ? row.vacant / row.homes : row.demand > 0 ? 0 : 1;
    tightest = Math.min(tightest, v);
  }
  if (tightest < VACANCY_TIGHT) return tightest;
  return city;
}

/** Private building slows only when the city as a whole has many empty homes and no bracket is short. */
export function buildVacancySignal(h: Pick<HousingBrackets, "stock" | "vacant" | "brackets">): number {
  const city = vacancyRate(h);
  for (const b of ["rich", "middle", "poor"] as const) {
    if (h.brackets[b].short > 0) return Math.min(city, VACANCY_SOFT);
  }
  return city;
}

export function nextHousing(
  housing: number,
  pressure: number,
  policies: Pick<Policies, "works"> & Partial<Pick<Policies, "homebuild">>,
  techs: Record<TechId, TechState>,
  vacancy?: number,
): number {
  // Private builders answer crowding slowly: homes take years to plan and build.
  let build = 0.003 + clamp((pressure - 0.97) * 0.12, 0, 0.005);
  if (vacancy !== undefined) build *= vacancyBuildFactor(vacancy);
  if (techs.housing?.on) build += 0.006;
  if (policies.works) build += 0.004;
  const program = asHomebuild(policies.homebuild);
  if (program !== "off")
    build += HOMEBUILD[program].build * (techs.housing?.on ? AUTO_BUILD_SPEED : 1);
  return Math.round(housing * (1 + build));
}

/** Yearly cost of the home building program at census prices. Site machines make it cheaper. */
export function homebuildCost(
  policies: Partial<Pick<Policies, "homebuild">>,
  pop: number,
  techs: Record<TechId, TechState>,
): number {
  const program = asHomebuild(policies.homebuild);
  if (program === "off") return 0;
  return Math.round(
    HOMEBUILD[program].cost * scaleOf(pop) * (techs.housing?.on ? AUTO_BUILD_COST : 1),
  );
}

/**
 * Next year's home price index: arrivals beyond the homes built push it up; spare homes let it drift down.
 */
export function nextHomePrice(
  price: number,
  prevPop: number,
  pop: number,
  built: number,
  pressure: number,
  vacancy?: number,
): number {
  const gap = (pop - prevPop - built) / Math.max(1, prevPop);
  let change = clamp(gap * 6 + (pressure - 1) * 0.8, -0.03, 0.12);
  // Empty homes pull prices down; a tight market pushes them up faster.
  if (vacancy !== undefined) change = clamp(change + vacancyPriceDrift(vacancy), -0.05, 0.13);
  return clamp(Math.round(price * (1 + change) * 10) / 10, 50, 400);
}

/**
 * One year of arrivals. Newcomers look for work right away, but only half settle into a job and a home
 * each year, so the hiring they bring trails them by a year or two.
 */
export function nextMigration(
  prev: MigrationState,
  prevPop: number,
  pop: number,
  policies: Pick<Policies, "gates" | "works"> & Partial<Pick<Policies, "homebuild">>,
  techs: Record<TechId, TechState>,
): MigrationState {
  const arrivals = Math.max(0, pop - prevPop - prevPop * NATURAL_GROWTH);
  const target = policies.gates === "open" ? 1 : policies.gates === "tight" ? -1 : 0;
  const step = clamp(target - prev.gateRamp, -GATE_RAMP_STEP, GATE_RAMP_STEP);
  const pressure = prevPop / Math.max(1, prev.housing);
  // Last year's empty-homes share, from the same bracket model as the Housing chart.
  const prevHousing = housingByBracket({
    population: prevPop,
    stock: prev.housing,
    socialHousing: prev.socialHousing ?? 0,
    newcomers: prev.newcomers,
    homePrice: prev.price ?? 100,
    tiers: prev.housingTiers ?? null,
  });
  const vacancy = buildVacancySignal(prevHousing);
  const priceVacancy = priceVacancySignal(prevHousing);
  const housing = nextHousing(prev.housing, pressure, policies, techs, vacancy);
  const program = asHomebuild(policies.homebuild);
  const homebuildAdded =
    program !== "off"
      ? prev.housing * HOMEBUILD[program].build * (techs.housing?.on ? AUTO_BUILD_SPEED : 1)
      : 0;
  // Half of city-built homes are reserved as affordable units for low-income households.
  const socialHousing = clamp(
    Math.round((prev.socialHousing ?? 0) + homebuildAdded * 0.5),
    0,
    housing,
  );
  return {
    newcomers: Math.round(prev.newcomers * (1 - SETTLE_RATE) + arrivals),
    housing,
    // Last year's tiers; settle.ts updates them once the year's building and arcologies are known.
    ...(prev.housingTiers ? { housingTiers: prev.housingTiers } : {}),
    gateRamp: clamp(prev.gateRamp + step, -1, 1),
    price: nextHomePrice(
      prev.price ?? 100,
      prevPop,
      pop,
      housing - prev.housing,
      pop / Math.max(1, housing),
      priceVacancy,
    ),
    openYears: policies.gates === "open" ? (prev.openYears ?? 0) + 1 : 0,
    socialHousing,
    housingShortYears: asHousingShortYears(prev.housingShortYears),
    ...(typeof prev.retrainBuilt === "boolean" ? { retrainBuilt: prev.retrainBuilt } : {}),
    ...(prev.cultureMode !== undefined ? { cultureMode: asCulture(prev.cultureMode) } : {}),
    ...(typeof prev.cultureYears === "number" ? { cultureYears: prev.cultureYears } : {}),
  };
}
