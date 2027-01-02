import { asEnergy, freshEnergy, oilMw } from "../energy.ts";
import { formatInt, formatPct } from "../format.ts";
import { emptySpend } from "./budget.ts";
import { supportViewOf } from "./cost-of-living.ts";
import {
  asIncomeParts,
  asSpendGroups,
  rebuildLatestIncome,
  spendGroups,
} from "./books-breakdown.ts";
import { asProjects, syncWorksStaged } from "./projects.ts";
import {
  AI_GDP_WEIGHT,
  BASE_POP,
  INFLATION_TARGET,
  NEUTRAL,
  OPENING_POLICIES,
  OPEN_STABILITY,
  OPEN_TREASURY,
  PARTICIPATION,
  PRICE_CENSUS,
  SECTORS,
  YOUNG_ADULT_SHARE,
} from "./constants.ts";
import { homePrice, pollutionIndex } from "./environment.ts";
import { asMigration, openingMigration } from "./housing.ts";
import { asAi, blankTechFlags, cityAges, enactedTechMap, freshAi, freshTechs } from "./jobs.ts";
import { asIndustry, freshIndustry, industryHistory } from "./industry.ts";
import { asDemand, asDemandYear, demandYear, normalDemand } from "./demand.ts";
import { asUtilitiesAuto, freshUtilitiesAuto } from "./utilities-autopilot.ts";
import { debtOf, loansFromBalance } from "./loans.ts";
import { clamp } from "./math.ts";
import { cleanPolicies } from "./policies.ts";
import { project } from "./projection.ts";
import type {
  Ages,
  CharterId,
  JobsView,
  Ledger,
  Policies,
  Project,
  TechId,
  TechState,
  TrailInput,
  YearMark,
} from "./types.ts";
import { asUnrest, crimeIndex, freshUnrest } from "./unrest.ts";
import {
  asPlant,
  asShortYears,
  coverOf,
  emptyShortYears,
  openingWorks,
  serviceBill,
  worstCover,
} from "./utilities.ts";

function policiesFor(charter: CharterId): Policies {
  if (charter === "safety") {
    return { ...OPENING_POLICIES, tax: "high", taxRich: "high", stipend: true, works: true };
  }
  if (charter === "docks") {
    return { ...OPENING_POLICIES, tax: "low", taxRich: "low", taxPoor: "low", gates: "open" };
  }
  return { ...OPENING_POLICIES };
}

function techsFor(charter: CharterId): Record<TechId, TechState> {
  const techs = freshTechs();
  if (charter === "docks") techs.transport = { on: true, activeYears: 0 };
  return techs;
}

function openingBulletin(charter: CharterId, census: Project): string {
  const line = `Opening census. ${formatInt(census.employed)} people are at work and unemployment is ${formatPct(census.unemployment)}.`;
  if (charter === "safety") {
    return `${line} High tax, a stipend, and public works are staged. They take effect when you advance the year.`;
  }
  if (charter === "docks") {
    return `${line} Freight automation is staged, with a low tax and open gates. They take effect when you advance the year.`;
  }
  return `${line} Nothing is automated. Trade, turnover, and new workers still move the figures every year.`;
}

export function openingState(charter: CharterId = "census", options?: { oilSeed?: number }): Ledger {
  const census = project({
    pop: BASE_POP,
    // The census is the city before any rule bites, so the opening figures stay the same with or without the levy.
    policies: NEUTRAL,
    techs: freshTechs(),
    year: 1,
    prevEmployed: null,
    prevUnemployment: null,
    gentle: false,
    climate: 1,
    serviceSpend: { services: 0, interest: 0, principal: 0, construction: 0 },
    works: openingWorks(),
    energy: freshEnergy(),
    priceLevel: PRICE_CENSUS,
    wageScale: 1,
    prevInflation: INFLATION_TARGET,
    freezePrices: true,
  });
  const openingWorksState = openingWorks();
  const openingEnergy = freshEnergy(
    openingWorksState.power.plants,
    openingWorksState.power.auto,
    options?.oilSeed,
  );
  const openingCovers = coverOf(BASE_POP, census.employed, openingWorksState, 1, 0, openingEnergy);
  const base: Ledger = {
    version: 1,
    year: 1,
    population: BASE_POP,
    treasury: OPEN_TREASURY,
    stability: OPEN_STABILITY,
    unemployment: census.unemployment,
    avgWage: census.avgWage,
    taxRevenue: census.taxRevenue,
    spending: 0,
    spend: emptySpend(),
    employed: census.employed,
    laborForce: census.laborForce,
    ages: census.ages,
    sectors: census.sectors,
    policies: policiesFor(charter),
    techs: techsFor(charter),
    works: openingWorksState,
    projects: [],
    energy: openingEnergy,
    ai: freshAi(),
    industry: freshIndustry(),
    utilitiesAuto: freshUtilitiesAuto(),
    automationTax: 0,
    demand: census.demand ?? normalDemand(),
    income: census.income,
    jobs: census.jobs,
    unrest: freshUnrest(),
    migration: openingMigration(BASE_POP),
    priceIndex: census.priceIndex,
    inflation: INFLATION_TARGET,
    wageScale: 1,
    profit: census.profit,
    realWage: Math.round(census.realWage),
    transition: census.transition,
    loans: [],
    debt: 0,
    crime: crimeIndex(census.unemployment, worstCover(openingCovers)),
    protest: false,
    covers: openingCovers,
    shortYears: emptyShortYears(),
    bulletin: openingBulletin(charter, census),
    hasClosedYear: false,
    deltas: {
      unemployment: null,
      avgWage: null,
      taxRevenue: null,
      stability: null,
    },
    history: [],
    events: [],
    enacted: { ...OPENING_POLICIES },
    enactedTech: blankTechFlags(),
    shadow: null,
    pace: null,
  };
  return { ...base, history: [snapshot(base)] };
}

/** Cost of living and jobless support for a saved year. Older years without a recorded basket get it rebuilt from that year's state. */
function livingMark(state: Ledger): { livingBasket: number; joblessSupport: number } {
  if (
    typeof state.livingBasket === "number" &&
    Number.isFinite(state.livingBasket) &&
    typeof state.joblessSupport === "number" &&
    Number.isFinite(state.joblessSupport)
  ) {
    return { livingBasket: state.livingBasket, joblessSupport: state.joblessSupport };
  }
  const view = supportViewOf(state);
  return { livingBasket: Math.round(view.basket.total), joblessSupport: Math.round(view.joblessSupport) };
}

export function snapshot(state: Ledger): YearMark {
  const bill = serviceBill(state.works, state.energy);
  return {
    year: state.year,
    unemployment: state.unemployment,
    avgWage: state.avgWage,
    taxRevenue: state.taxRevenue,
    spending: state.spending,
    stability: state.stability,
    population: state.population,
    treasury: state.treasury,
    employed: state.employed,
    laborForce: state.laborForce,
    priceIndex: state.priceIndex,
    profit: state.profit,
    realWage: state.realWage,
    inflation: state.inflation,
    oilPrice: state.energy?.oilPrice ?? 1,
    output: state.jobs?.output,
    youthUnemployment: state.jobs?.youthUnemployment,
    homePrice: homePrice(state),
    aiJobs: state.jobs?.aiJobs ?? 0,
    publicJobs: state.jobs?.publicJobs ?? 0,
    covers: state.covers
      ? { power: state.covers.power, water: state.covers.water, waste: state.covers.waste }
      : undefined,
    protest: Boolean(
      state.protest ||
      (state.unrest?.wave && state.unrest.wave.yearsLeft > 0) ||
      (state.unrest?.flare && state.unrest.flare.year === state.year),
    ),
    powerCost: bill.power,
    waterCost: bill.water,
    wasteCost: bill.waste,
    industries: state.industry ? industryHistory(state.industry, state.sectors) : undefined,
    demand: state.demand ? demandYear(state.demand) : undefined,
    income: asIncomeParts(state.income),
    // Opening census: no year has closed, so nothing was spent yet.
    spendGroups: state.hasClosedYear ? spendGroups(state.spend) : spendGroups(emptySpend()),
    // Indicator only (roadmap #9): lets charts show housing supply by bracket for past years.
    housing: state.migration?.housing,
    newcomers: state.migration?.newcomers,
    socialHousing: state.migration?.socialHousing,
    housingTiers: state.migration?.housingTiers,
    // Hidden KPIs & yearly stability breakdown (roadmap #10).
    pollution: pollutionIndex({
      sectors: state.sectors,
      energy: state.energy,
      policies: state.policies,
      covers: state.covers,
      population: state.population,
    }),
    oilMw: state.energy ? Math.round(oilMw(state.energy) * 10) / 10 : undefined,
    crime: state.crime,
    incomeReplacement: state.incomeReplacement,
    ...livingMark(state),
    stabilityBreakdown: state.stabilityBreakdown,
    ...(state.populationBreakdown ? { populationBreakdown: state.populationBreakdown } : {}),
  };
}

/** Labor detail for a city saved before AI adoption existed: youth from the usual ratio, nothing frozen. */
function asJobs(
  raw: Partial<JobsView> | undefined,
  state: Pick<Ledger, "unemployment" | "laborForce" | "employed" | "sectors"> & { ages?: Ages },
): JobsView {
  const num = (value: unknown, fallback: number) =>
    typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : fallback;
  const u = Number.isFinite(state.unemployment) ? state.unemployment : 0;
  const looking = state.ages?.looking;
  const youthLooking = looking
    ? looking.teens + Math.round(looking.adults * YOUNG_ADULT_SHARE)
    : Math.round((state.laborForce || 0) * 0.15);
  const unemployed = Math.max(0, (state.laborForce || 0) - (state.employed || 0));
  const youthUnemployed = Math.round(
    Math.min(unemployed, youthLooking * clamp(u * 1.8 + 0.015, 0, 0.9)),
  );
  const output = (state.sectors ?? []).reduce((sum, sector) => {
    const def = SECTORS.find((item) => item.id === sector.id);
    return (
      sum +
      ((sector.employed || 0) + (sector.automatons || 0) * AI_GDP_WEIGHT) *
        (def?.baseWage ?? 40_000)
    );
  }, 0);
  const base: JobsView = {
    youthLooking,
    youthUnemployed,
    youthUnemployment: youthLooking > 0 ? youthUnemployed / youthLooking : 0,
    aiJobs: 0,
    frozen: 0,
    publicJobs: 0,
    downshift: 0,
    officeJobless: 0,
    output: Math.round(output),
  };
  if (!raw || typeof raw !== "object") return base;
  return {
    youthLooking: num(raw.youthLooking, base.youthLooking),
    youthUnemployed: num(raw.youthUnemployed, base.youthUnemployed),
    youthUnemployment: clamp(num(raw.youthUnemployment, base.youthUnemployment), 0, 1),
    aiJobs: num(raw.aiJobs, 0),
    frozen: num(raw.frozen, 0),
    publicJobs: num(raw.publicJobs, 0),
    downshift: num(raw.downshift, 0),
    officeJobless: num(raw.officeJobless, 0),
    output: num(raw.output, base.output),
  };
}

/** Fill the trend trail for a city saved before charts existed. */
export function ensureTrail(state: TrailInput): Ledger {
  const enactedRaw = state.enacted ?? (state.hasClosedYear ? state.policies : { ...NEUTRAL });
  const policies = cleanPolicies(state.policies);
  const enacted = cleanPolicies({
    ...enactedRaw,
    ownership: enactedRaw.ownership ?? policies.ownership,
  });
  const enactedTech =
    state.enactedTech ?? (state.hasClosedYear ? enactedTechMap(state.techs) : blankTechFlags());
  const ages =
    state.ages ?? cityAges(state.population, state.laborForce / Math.max(1, state.population));
  const works = {
    power: asPlant(state.works?.power, openingWorks().power),
    water: asPlant(state.works?.water, openingWorks().water),
    waste: asPlant(state.works?.waste, openingWorks().waste),
  };
  const energy = asEnergy(state.energy, works.power);
  const projects = asProjects(state.projects, works, energy, state.techs, state.year);
  const syncedWorks = syncWorksStaged(works, projects);
  const loans = state.loans ?? loansFromBalance(state.debt ?? 0);
  const debt = debtOf(loans);
  const covers =
    state.covers ?? coverOf(state.population, state.employed, works, state.year, 0, energy);
  const industry = asIndustry(state.industry, state.techs, asAi(state.ai).adoption);
  const utilitiesAuto = asUtilitiesAuto(state.utilitiesAuto);
  const demand = asDemand(state.demand);
  const rawHistory = state.history?.length ? state.history : [];
  // Books charts (roadmap #8): older saves have no breakdowns. Fill the latest closed year from the
  // saved city when possible; older years stay missing and the charts start where the breakdown does.
  const savedIncome = asIncomeParts(state.income);
  const latestIncome =
    savedIncome ??
    rebuildLatestIncome({ ...state, policies, enacted, migration: asMigration(state.migration, state.population, policies.gates) } as Ledger);
  const latestGroups = state.hasClosedYear
    ? spendGroups({ ...emptySpend(), ...state.spend })
    : spendGroups(emptySpend());
  const history = rawHistory.map((mark, index, all) => {
    const isCurrent = index === all.length - 1 && mark.year === state.year;
    const laborForce =
      typeof mark.laborForce === "number"
        ? mark.laborForce
        : isCurrent
          ? state.laborForce
          : Math.round(mark.population * PARTICIPATION);
    const isLatest = index === all.length - 1 && mark.year === state.year;
    const industries =
      mark.industries ??
      (isLatest && state.sectors ? industryHistory(industry, state.sectors) : undefined);
    const markDemand =
      asDemandYear(mark.demand) ?? (isLatest && state.demand ? demandYear(demand) : undefined);
    const markIncome = asIncomeParts(mark.income) ?? (isLatest ? latestIncome : undefined);
    const markGroups = asSpendGroups(mark.spendGroups) ?? (isLatest ? latestGroups : undefined);
    return {
      ...mark,
      income: markIncome,
      spendGroups: markGroups,
      demand: markDemand,
      industries,
      laborForce,
      inflation: mark.inflation ?? INFLATION_TARGET,
      priceIndex: mark.priceIndex ?? PRICE_CENSUS,
    };
  });
  const shadowLoans = state.shadow
    ? (state.shadow.loans ?? loansFromBalance(state.shadow.debt ?? 0))
    : [];
  const withBooks: Ledger = {
    ...state,
    policies,
    priceIndex: state.priceIndex ?? PRICE_CENSUS,
    inflation: state.inflation ?? INFLATION_TARGET,
    wageScale: state.wageScale ?? 1,
    profit: state.profit ?? 0,
    realWage: state.realWage ?? state.avgWage,
    transition: state.transition ?? { laidOff: 0, retraining: 0, tenders: 0 },
    history,
    events: state.events ?? [],
    enacted,
    enactedTech,
    ages,
    works: syncedWorks,
    projects,
    energy,
    ai: asAi(state.ai),
    industry,
    utilitiesAuto,
    demand,
    jobs: asJobs(state.jobs, state),
    unrest: asUnrest(state.unrest, state.stability),
    migration: asMigration(state.migration, state.population, policies.gates),
    loans,
    debt,
    crime:
      state.crime ??
      crimeIndex(
        state.unemployment,
        worstCover(covers),
        state.policies.stipend || state.policies.dividend,
      ),
    protest: state.protest ?? false,
    covers,
    shortYears: asShortYears(state.shortYears),
    spend: { ...emptySpend(), ...state.spend },
    income: latestIncome,
    shadow: state.shadow
      ? {
          ...state.shadow,
          policies: cleanPolicies(state.shadow.policies),
          ai: asAi(state.shadow.ai),
          utilitiesAuto: asUtilitiesAuto(state.shadow.utilitiesAuto),
          demand: asDemand(state.shadow.demand),
          industry: asIndustry(
            state.shadow.industry,
            state.shadow.techs,
            asAi(state.shadow.ai).adoption,
          ),
          jobs: asJobs(state.shadow.jobs, state.shadow),
          unrest: asUnrest(state.shadow.unrest, state.shadow.stability),
          migration: asMigration(
            state.shadow.migration,
            state.shadow.population,
            cleanPolicies(state.shadow.policies).gates,
          ),
          loans: shadowLoans,
          debt: debtOf(shadowLoans),
          inflation: state.shadow.inflation ?? INFLATION_TARGET,
          wageScale: state.shadow.wageScale ?? 1,
          priceIndex: state.shadow.priceIndex ?? PRICE_CENSUS,
          energy: asEnergy(
            state.shadow.energy,
            asPlant(state.shadow.works?.power, openingWorks().power),
          ),
        }
      : null,
    pace: state.pace ?? null,
  };
  if (withBooks.history.length > 0) return withBooks;
  return { ...withBooks, history: [snapshot(withBooks)] };
}
