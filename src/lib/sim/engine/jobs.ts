import type { EnergyState } from "../energy.ts";
import { formatPct } from "../format.ts";
import {
  ADULT_LOOK,
  AGE_SHARE,
  AUTOMATON_OUTPUT,
  BASE_POP,
  DOWNSHIFT_SHARE,
  FIRM_AI,
  FIRM_AI_OUTPUT,
  HEAVY_SECTORS,
  HOMEBUILD,
  JOB_ELASTICITY,
  LEVY_PACE,
  OKUN_ELASTICITY,
  OWNER_AI_PACE,
  PARTICIPATION,
  PRIVATE_SECTORS,
  PUBLIC_HIRING,
  PUBLIC_SPLIT,
  SECTORS,
  SENIOR_LOOK,
  TECHS,
  TEEN_LOOK,
} from "./constants.ts";
import { deepProgress, industryMachineOutput } from "./industry.ts";
import { clamp, clampNum, peopleScale, ramp, scaleOf, scaleTo, sumOf, wave } from "./math.ts";
import { asHomebuild, asOwnership, asPublicHiring, asTaxBand } from "./normalize.ts";
import { dealOf, taxBrackets, trainsNow } from "./policies.ts";
import type {
  Ages,
  AiState,
  Demand,
  DemandExtra,
  IndustryBook,
  JobsGap,
  Ledger,
  Policies,
  PublicHiring,
  SectorDef,
  SectorId,
  TaxBand,
  TechId,
  TechState,
  Works,
  YearForces,
  YearMark,
} from "./types.ts";
import { asPlant, plantJobs } from "./utilities.ts";
import { policeStaffFactor } from "./welfare.ts";
import { cultureJobs } from "./attraction.ts";
import { cutbackJobFactor } from "./cutback.ts";

export function blankAdoption(): Record<SectorId, number> {
  return {
    housing: 0,
    transport: 0,
    food: 0,
    energy: 0,
    services: 0,
    government: 0,
    health: 0,
    education: 0,
    law: 0,
    office: 0,
  };
}

export function freshAi(): AiState {
  return { adoption: blankAdoption(), youthGap: 0 };
}

/** Accept saved AI state or start fresh, clamping damaged numbers so the books stay numeric. */
export function asAi(raw: unknown): AiState {
  const base = freshAi();
  if (typeof raw !== "object" || raw === null) return base;
  const record = raw as Record<string, unknown>;
  const adoption = base.adoption;
  const rawAdoption =
    typeof record.adoption === "object" && record.adoption !== null
      ? (record.adoption as Record<string, unknown>)
      : {};
  for (const id of Object.keys(adoption) as SectorId[]) {
    const value = rawAdoption[id];
    adoption[id] =
      typeof value === "number" && Number.isFinite(value)
        ? clampNum(value, 0, FIRM_AI[id].ceiling)
        : 0;
  }
  const gap = record.youthGap;
  return {
    adoption,
    youthGap: typeof gap === "number" && Number.isFinite(gap) && gap > 0 ? gap : 0,
  };
}

/** How capable and cheap AI is for firms. Slow at first, half way by year 10, near full by 20. */
export function aiMaturity(year: number): number {
  return 1 / (1 + Math.exp(-(year - 10) / 3.5));
}

/**
 * One year of firms handing work to AI on their own. Tight labor and high wages push them faster;
 * a slack market slows them. Sharing the profit, or the levy, slows them too.
 */
export function nextAdoption(
  adoption: Record<SectorId, number>,
  year: number,
  policies: Pick<Policies, "ownership" | "aiLevy"> & Partial<Pick<Policies, "taxTech">>,
  prevUnemployment: number,
): Record<SectorId, number> {
  const next = blankAdoption();
  const owner = OWNER_AI_PACE[asOwnership(policies.ownership)];
  // A heavy tech tax stacks with the levy: firms invest in AI more slowly. A light one speeds them up.
  const tech = asTaxBand(policies.taxTech);
  const levy =
    (dealOf(policies) === "levy" ? LEVY_PACE : 1) *
    (tech === "high" ? 0.8 : tech === "low" ? 1.15 : 1);
  const u = Number.isFinite(prevUnemployment) ? prevUnemployment : 0.06;
  const labor = 1 + clampNum((0.06 - u) * 5, -0.35, 0.25);
  const pace = aiMaturity(year) * owner * levy * labor;
  for (const id of Object.keys(next) as SectorId[]) {
    const { ceiling, speed } = FIRM_AI[id];
    const share = clampNum(adoption[id] ?? 0, 0, ceiling);
    if (ceiling <= 0) continue;
    const room = 1 - share / ceiling;
    next[id] = clampNum(share + speed * pace * room, 0, ceiling);
  }
  return next;
}

/** Public jobs wanted this year for a given number of displaced workers. */
export function publicHires(mode: PublicHiring, displaced: number, pop: number): number {
  if (mode === "off") return 0;
  const rule = PUBLIC_HIRING[mode];
  const scale = Math.max(0.2, pop / BASE_POP);
  const cap = rule.cap * BASE_POP * PARTICIPATION * scale;
  return Math.round(
    Math.min(cap, Math.max(rule.floor * scale, Math.max(0, displaced) * rule.share)),
  );
}

/**
 * Jobs the city "should" have given how much its real output grew, Okun-style.
 * The elasticity is measured on early years before AI took a real share of output; with too little
 * of that history it defaults to 1, since the game has no other source of productivity growth.
 * Capped at full employment: growth cannot promise more jobs than there are people looking.
 */
export function jobsGapSeries(history: readonly YearMark[]): (JobsGap & { year: number })[] {
  const marks = history.filter((mark) => typeof mark.output === "number" && (mark.output ?? 0) > 0);
  if (marks.length === 0) return [];
  const anchor = marks[0]!;
  const y0 = anchor.output!;
  const e0 = Math.max(1, anchor.employed);
  let elasticity = OKUN_ELASTICITY;
  const early = marks.filter(
    (mark) => (mark.aiJobs ?? 0) < mark.employed * 0.01 && mark.year > anchor.year,
  );
  const sample = early.filter((mark) => Math.abs(Math.log(mark.output! / y0)) > 0.02);
  if (sample.length >= 3) {
    let num = 0;
    let den = 0;
    for (const mark of sample) {
      const ly = Math.log(mark.output! / y0);
      num += ly * Math.log(Math.max(1, mark.employed) / e0);
      den += ly * ly;
    }
    if (den > 0) elasticity = clampNum(num / den, 0.6, 1.2);
  }
  return marks.map((mark) => {
    const looking = mark.laborForce ?? Math.round(mark.population * PARTICIPATION);
    const raw = e0 * Math.pow(mark.output! / y0, elasticity);
    const expected = Math.round(Math.min(raw, looking * 0.97));
    return {
      year: mark.year,
      expected,
      actual: mark.employed,
      gap: expected - mark.employed,
      elasticity,
    };
  });
}

/** Latest missing-jobs gap, or null when there is no output history yet. */
export function jobsGap(history: readonly YearMark[]): JobsGap | null {
  const series = jobsGapSeries(history);
  return series.length > 0 ? series[series.length - 1]! : null;
}

/** Split residents into ages, then decide who is looking. That sum is the labor force. */
export function cityAges(pop: number, participation: number): Ages {
  const children = Math.round(pop * AGE_SHARE.children);
  const teens = Math.round(pop * AGE_SHARE.teens);
  const seniors = Math.round(pop * AGE_SHARE.seniors);
  const adults = Math.max(0, pop - children - teens - seniors);
  const teenLooking = Math.round(teens * TEEN_LOOK);
  const seniorLooking = Math.round(seniors * SENIOR_LOOK);
  const baseLooking = teenLooking + Math.round(adults * ADULT_LOOK) + seniorLooking;
  const target = clamp(Math.round(pop * participation), 1, Math.max(1, pop));
  let adultLooking = Math.round(adults * ADULT_LOOK) + (target - baseLooking);
  adultLooking = clamp(adultLooking, Math.round(adults * 0.7), Math.round(adults * 0.98));
  return {
    children,
    teens,
    adults,
    seniors,
    looking: { children: 0, teens: teenLooking, adults: adultLooking, seniors: seniorLooking },
  };
}

export function lookingCount(ages: Ages): number {
  return ages.looking.teens + ages.looking.adults + ages.looking.seniors;
}

export function freshTechs(): Record<TechId, TechState> {
  const techs = {} as Record<TechId, TechState>;
  for (const tech of TECHS) techs[tech.id] = { on: false, activeYears: 0 };
  return techs;
}

export function intensityOf(sector: SectorDef, techs: Record<TechId, TechState>): number {
  const tech = techs[sector.tech];
  if (!tech.on || tech.activeYears <= 0) return 0;
  return sector.exposure * ramp(tech.activeYears);
}

/**
 * Pressures that move the city even when statutes do not.
 * Year 1 is the census: flat, so the opening books stay a clean baseline.
 */
function flatSlots(): Record<SectorId, number> {
  return {
    housing: 1,
    transport: 1,
    food: 1,
    energy: 1,
    services: 1,
    government: 1,
    health: 1,
    education: 1,
    law: 1,
    office: 1,
  };
}

export function yearForces(year: number): YearForces {
  if (year <= 1) {
    return {
      slot: flatSlots(),
      participation: 0,
      friction: 0.032,
      migration: 0,
      trade: 1,
      pay: 1,
    };
  }
  const freight = wave(year, 0.4);
  const housing = wave(year, 2.15);
  const food = wave(year, 3.7);
  const energy = wave(year, 5.05);
  const services = wave(year, 1.25);
  const entry = wave(year, 6.6);
  const quits = wave(year, 7.8);
  const migrants = wave(year, 8.9);
  const pay = wave(year, 4.35);

  return {
    slot: {
      housing: clamp(1 + housing * 0.09, 0.86, 1.14),
      transport: clamp(1 + freight * 0.055, 0.9, 1.1),
      food: clamp(1 + food * 0.045, 0.92, 1.08),
      energy: clamp(1 + energy * 0.04, 0.93, 1.07),
      services: clamp(1 + services * 0.03, 0.94, 1.06),
      government: clamp(1 + wave(year, 9.2) * 0.015, 0.97, 1.03),
      health: clamp(1 + wave(year, 1.8) * 0.02, 0.96, 1.05),
      education: clamp(1 + wave(year, 2.8) * 0.015, 0.97, 1.04),
      law: clamp(1 + wave(year, 4.1) * 0.02, 0.96, 1.04),
      office: clamp(1 + wave(year, 10.3) * 0.03, 0.95, 1.05),
    },
    participation: entry * 0.011,
    friction: clamp(0.034 + quits * 0.012, 0.028, 0.05),
    migration: migrants * 0.0015,
    trade: clamp(1 + freight * 0.045, 0.94, 1.06),
    pay: clamp(1 + pay * 0.02, 0.975, 1.025),
  };
}

export function worksJobCount(pop: number): number {
  const scale = scaleOf(pop);
  return Math.round(1500 * scale) + Math.round(700 * scale);
}

/**
 * Share of a sector's work done by machines.
 * With an industry book (item #7) this is the industry's one adoption level; without one it falls back
 * to the older rule: the player's automation or firms' own AI, whichever is further along.
 */
export function displacedShare(
  sector: SectorDef,
  techs: Record<TechId, TechState>,
  adoption?: Record<SectorId, number> | null,
  industry?: IndustryBook | null,
): number {
  if (industry) return clampNum(industry.adoption[sector.id] ?? 0, 0, 1);
  return Math.max(intensityOf(sector, techs), adoption?.[sector.id] ?? 0);
}

/** Goods per machine in a sector: the player's rebuilt lines make ten workers' worth, firms' drop-in AI about two. */
export function machineOutput(
  sector: SectorDef,
  techs: Record<TechId, TechState>,
  adoption?: Record<SectorId, number> | null,
  industry?: IndustryBook | null,
): number {
  if (industry) {
    return industryMachineOutput(industry.adoption[sector.id] ?? 0, industry.deep[sector.id] ?? 0, sector.id);
  }
  const gone = displacedShare(sector, techs, adoption);
  if (gone <= 0) return AUTOMATON_OUTPUT;
  const firm = firmOnlyShare(sector, techs, adoption) / gone;
  return firm * FIRM_AI_OUTPUT + (1 - firm) * AUTOMATON_OUTPUT;
}

/** Share of a sector's jobs firms took on their own, beyond what the player automated. */
export function firmOnlyShare(
  sector: SectorDef,
  techs: Record<TechId, TechState>,
  adoption?: Record<SectorId, number> | null,
  industry?: IndustryBook | null,
): number {
  if (industry) {
    const gone = industry.adoption[sector.id] ?? 0;
    return Math.max(0, gone - (industry.deep[sector.id] ?? 0));
  }
  return Math.max(0, (adoption?.[sector.id] ?? 0) - intensityOf(sector, techs));
}

/** Deep-rollout share for the wage premium, from the industry book or the old techs. */
export function deepShareOf(
  sector: SectorDef,
  techs: Record<TechId, TechState>,
  industry?: IndustryBook | null,
): number {
  if (industry) return sector.exposure * deepProgress(sector.id, industry.deep[sector.id] ?? 0);
  return intensityOf(sector, techs);
}

/**
 * Years retraining has been in force at `year`, including the first year it takes effect.
 * Saves that already had it on, with no "Retraining began" event, are treated as established.
 */
export function retrainTenure(
  state: Pick<Ledger, "events" | "enacted">,
  policies: Pick<Policies, "retrain">,
  year: number,
): number {
  if (!policies.retrain) return 0;
  if (!state.enacted?.retrain) return 1;
  let began = 0;
  let ended = 0;
  for (const event of state.events ?? []) {
    if (event.label === "Retraining began") began = event.year;
    if (event.label === "Retraining ended") ended = event.year;
  }
  if (began > ended) return Math.max(1, year - began + 1);
  return 99;
}

/** Years firms have been paying the off-ramp, including the first year it takes effect. */
function offrampTenure(state: Pick<Ledger, "events" | "enacted">, year: number): number {
  if (dealOf(state.enacted) !== "offramp") return 1;
  let began = 0;
  let ended = 0;
  for (const event of state.events ?? []) {
    if (event.label === "Firms fund the off-ramp") began = event.year;
    if (event.label === "Firms stopped funding the off-ramp") ended = event.year;
  }
  if (began > ended) return Math.max(1, year - began + 1);
  return 99;
}

export function trainingTenure(
  state: Pick<Ledger, "events" | "enacted">,
  policies: Policies,
  year: number,
): number {
  const city = policies.retrain ? retrainTenure(state, policies, year) : 0;
  const firm = dealOf(policies) === "offramp" ? offrampTenure(state, year) : 0;
  return Math.max(city, firm);
}

/**
 * Years the wealthy have been taxed at the high band, counting the first year. Older saves and charters
 * without a "raised" event count as three years in.
 */
export function richTenure(
  state: Pick<Ledger, "events">,
  policies: Pick<Policies, "tax"> & Partial<Pick<Policies, "taxRich">>,
  year: number,
): number {
  if (taxBrackets(policies).rich !== "high") return 0;
  let raised = 0;
  let left = 0;
  for (const event of state.events ?? []) {
    if (
      event.label === "Tax on the wealthy raised to high" ||
      event.label === "High-income tax raised to high"
    )
      raised = event.year;
    if (
      event.label.startsWith("Tax on the wealthy cut") ||
      event.label.startsWith("High-income tax cut")
    )
      left = event.year;
  }
  if (raised > left && raised > 0) return Math.max(1, year - raised + 1);
  return raised === 0 ? 3 : 1;
}

/** Retraining slots and absorption build up over three years. */
export function retrainRamp(years: number): number {
  return clamp(years / 3, 0, 1);
}

/** Share of displaced workers who have a new job. Grows over several years of retraining or a firm off-ramp. */
export function absorption(
  techs: Record<TechId, TechState>,
  policies: Policies,
  tenure = 99,
  industry?: IndustryBook | null,
): number {
  if (industry) {
    let years = 0;
    let weight = 0;
    for (const sector of SECTORS) {
      const progress = deepProgress(sector.id, industry.deep[sector.id] ?? 0);
      if (progress <= 0) continue;
      years += (1 + progress * 4) * sector.baseSlots;
      weight += sector.baseSlots;
    }
    if (weight <= 0) return dealOf(policies) === "offramp" ? 0.5 * retrainRamp(tenure) : 0;
    if (!trainsNow(policies)) return 0;
    const avgYears = years / weight;
    return (1 - Math.pow(0.7, avgYears)) * 0.55 * retrainRamp(tenure);
  }
  if (!trainsNow(policies)) return 0;
  let years = 0;
  let weight = 0;
  for (const sector of SECTORS) {
    const tech = techs[sector.tech];
    if (!tech?.on || tech.activeYears <= 0) continue;
    years += tech.activeYears * sector.baseSlots;
    weight += sector.baseSlots;
  }
  // Firms' own AI never flips a city technology. The off-ramp still places those people.
  if (weight <= 0) return dealOf(policies) === "offramp" ? 0.5 * retrainRamp(tenure) : 0;
  const avgYears = years / weight;
  return (1 - Math.pow(0.7, avgYears)) * 0.55 * retrainRamp(tenure);
}

/** 1.00 is the census. Machines make goods abundant; this is a disinflationary force, not the CPI. */
export function priceRatio(
  techs: Record<TechId, TechState>,
  adoption?: Record<SectorId, number> | null,
  industry?: IndustryBook | null,
): number {
  let base = 0;
  let output = 0;
  for (const sector of SECTORS) {
    const gone = displacedShare(sector, techs, adoption, industry);
    const humans = sector.baseSlots * (1 - gone);
    const machines = gone > 0 && gone < 0.98 ? sector.baseSlots * gone : 0;
    base += sector.baseSlots;
    output += humans + machines * machineOutput(sector, techs, adoption, industry);
  }
  if (base <= 0) return 1;
  return clamp(1 / Math.pow(output / base, 0.35), 0.55, 1.08);
}

export function desiredSlots(
  pop: number,
  policies: Policies,
  techs: Record<TechId, TechState>,
  year: number,
  climate?: number,
  works?: Works,
  energy?: EnergyState | null,
  adoption?: Record<SectorId, number> | null,
  extra?: DemandExtra,
  industry?: IndustryBook | null,
): Demand {
  const forces = yearForces(year);
  const gateRamp0 =
    extra?.gateRamp ?? (policies.gates === "open" ? 1 : policies.gates === "tight" ? -1 : 0);
  // Open gates bring strain first: the hiring newcomers create only arrives from the third open year.
  const gateRamp = gateRamp0 > 0 ? gateRamp0 * (extra?.jobRamp ?? 1) : gateRamp0;
  // Newcomers still settling in spend less, so the jobs they bring lag them.
  const demandPop = Math.max(1, extra?.demandPop ?? pop);
  const cheap = clamp(1 - priceRatio(techs, adoption, industry), 0, 0.45);
  const tenure = extra?.retrainYears ?? 99;
  const protestDrag = 1 - clamp(extra?.programSlowdown ?? 0, 0, 0.45);
  const absorb = absorption(techs, policies, tenure, industry) * protestDrag;
  const trainRamp = retrainRamp(tenure);
  let displacedJobs = 0;
  let machineTotal = 0;
  let officeDisplaced = 0;
  const ownMachines = SECTORS.map((sector) => {
    const scale = peopleScale(demandPop, JOB_ELASTICITY[sector.id]);
    const gone = displacedShare(sector, techs, adoption, industry);
    const machines = sector.baseSlots * scale * gone;
    displacedJobs += sector.baseSlots * scale * gone;
    if (sector.id === "office") officeDisplaced = sector.baseSlots * scale * gone;
    machineTotal += machines;
    return machines;
  });
  // Displaced desk workers go after shop and service jobs; some get them.
  const downshift = officeDisplaced * DOWNSHIFT_SHARE * (1 - absorb);
  const hires = Math.round(publicHires(asPublicHiring(policies.publicHiring), displacedJobs, pop) * protestDrag);
  const sponge = SECTORS.map((sector) => hires * (PUBLIC_SPLIT[sector.id] ?? 0));
  const people0 = scaleOf(pop);
  const worksJobs = policies.works ? (1500 + 400 + 300) * people0 : 0;
  // Public works compete with private hiring; public hiring of displaced workers crowds out less.
  const crowdOut = clamp(
    (worksJobs * 0.45 + hires * 0.15) / Math.max(1, demandPop * PARTICIPATION),
    0,
    0.12,
  );
  // Each bracket's tax trims hiring a little: investment (wealthy), spending (middle), and demand (poor).
  const bands = taxBrackets(policies);
  const bandDrag = (band: TaxBand, up: number) =>
    band === "high" ? 0.985 : band === "low" ? up : 1;
  const taxDrag =
    bandDrag(bands.rich, 1.006) * bandDrag(bands.middle, 1.005) * bandDrag(bands.poor, 1.004);
  // Investors pull out slowly while high-income earners stay taxed high: up to 2.5% of private hiring after four years.
  const investorFlight = 1 - Math.min(0.025, 0.006 * (extra?.richYears ?? 0));
  // Crime above 20 slows private job creation, up to -6% at crime 70+.
  const prevCrime = extra?.crime ?? 0;
  const crimeJobDrag = prevCrime > 20 ? 1 - clamp((prevCrime - 20) * 0.0012, 0, 0.06) : 1;
  const heavyTax = asTaxBand(policies.taxHeavy);
  const commerceTax = asTaxBand(policies.taxCommerce);
  const program = asHomebuild(policies.homebuild);
  // Police staffing (stage 2 step 3): Strong police hire proportionally more officers, Low fewer.
  const policeStaff = policeStaffFactor(policies.police);
  const slots = SECTORS.map((sector, index) => {
    const gone = displacedShare(sector, techs, adoption, industry);
    let slots =
      sector.baseSlots * peopleScale(demandPop, JOB_ELASTICITY[sector.id]) * forces.slot[sector.id];
    slots *= 1 - gone;
    slots *= taxDrag;
    if (HEAVY_SECTORS.has(sector.id))
      slots *= heavyTax === "high" ? 0.94 : heavyTax === "low" ? 1.02 : 1;
    if (sector.id === "services")
      slots *= commerceTax === "high" ? 0.95 : commerceTax === "low" ? 1.02 : 1;
    // Open gates bring traders and new businesses, but that takes a year or two to build up.
    if (sector.id === "transport") slots *= 1 + (gateRamp > 0 ? 0.08 : 0.05) * gateRamp;
    else slots *= 1 + (gateRamp > 0 ? 0.03 : 0.015) * gateRamp;
    if (
      policies.wageFloor &&
      (sector.id === "transport" || sector.id === "services" || sector.id === "government")
    ) {
      slots *= 0.96;
    }
    if (gone < 0.2) slots *= 1 + cheap * 0.22;
    const people = scaleOf(pop);
    if (sector.id === "housing" && policies.works) slots += 1500 * people;
    // Home building crews; site machines need far fewer.
    if (sector.id === "housing" && program !== "off")
      slots +=
        HOMEBUILD[program].jobs *
        people *
        ((industry ? (industry.deep.housing ?? 0) > 0 : techs.housing?.on) ? 0.4 : 1);
    if (sector.id === "housing" && (extra?.constructionJobs ?? 0) > 0)
      slots += extra!.constructionJobs!;
    if (sector.id === "health" && policies.works) slots += 400 * people;
    if (sector.id === "education" && policies.works) slots += 300 * people;
    if (sector.id === "government" && trainsNow(policies)) slots += 420 * people * trainRamp;
    if (sector.id === "law") slots *= policeStaff;
    // Culture & Leisure staff: parks, arts, tourism, and events (stage 2 step 4).
    if (sector.id === "services" && extra?.culture && extra.culture.mode !== "off")
      slots += cultureJobs(
        { mode: extra.culture.mode, years: 0, ramp: extra.culture.ramp, crews: 0 },
        pop,
      );
    if (PRIVATE_SECTORS.has(sector.id) && crowdOut > 0) slots *= 1 - crowdOut;
    if (PRIVATE_SECTORS.has(sector.id)) slots *= investorFlight * crimeJobDrag;
    // Firm cutbacks: weak orders mean fewer new hires, then layoffs if the glut lasts.
    if (PRIVATE_SECTORS.has(sector.id)) slots *= cutbackJobFactor(extra?.cutback, sector.id);
    slots += (ownMachines[index] ?? 0) * 0.02;
    if (sector.id === "services") slots += machineTotal * 0.05 + downshift * 0.5;
    if (dealOf(policies) === "levy" && PRIVATE_SECTORS.has(sector.id)) slots *= 0.99;
    slots += sponge[index] ?? 0;
    if (
      absorb > 0 &&
      (sector.id === "services" || sector.id === "health" || sector.id === "education")
    ) {
      slots += (displacedJobs * absorb) / 3;
    }
    // City plants are real jobs: power crews in energy, water and waste in government.
    if (works) {
      if (sector.id === "energy") slots += plantJobs("power", asPlant(works.power), energy);
      if (sector.id === "government") {
        slots += plantJobs("water", asPlant(works.water));
        slots += plantJobs("waste", asPlant(works.waste));
      }
    }
    // Blockades cost some jobs outright; looted shops stay shut for a while.
    const cut = extra?.cut?.[sector.id] ?? 0;
    slots *= 1 - cut * 0.4;
    if (sector.id === "services") slots *= 1 - (extra?.closed ?? 0);
    return Math.max(0, slots * (climate ?? 1));
  });
  return { slots, sponge, displaced: displacedJobs, officeDisplaced, downshift, absorb };
}

/** Move job counts toward this year's demand, without inventing a sector mix. */
export function blendEmployment(
  rawSlots: number[],
  prev: number[] | null,
  structuralTotal: number,
  employedTarget: number,
): number[] {
  if (!prev) return scaleTo(rawSlots, employedTarget);
  const previousTotal = sumOf(prev);
  if (Math.abs(structuralTotal - previousTotal) < 1) return scaleTo(rawSlots, employedTarget);
  const speed = (employedTarget - previousTotal) / (structuralTotal - previousTotal);
  if (speed >= 0 && speed <= 1) {
    const blended = rawSlots.map((slots, index) => prev[index]! + (slots - prev[index]!) * speed);
    return scaleTo(blended, employedTarget);
  }
  if (speed > 1) return scaleTo(rawSlots, employedTarget);
  // Total moves against demand (more people hired from a growing labor force while demand dips):
  // still drift the mix halfway toward demand so new plant crews and frozen sectors show up.
  const halfway = rawSlots.map((slots, index) => prev[index]! + (slots - prev[index]!) * 0.5);
  return scaleTo(halfway, employedTarget);
}

export function tickTechs(techs: Record<TechId, TechState>): Record<TechId, TechState> {
  const next = { ...techs };
  for (const tech of TECHS) {
    const current = techs[tech.id];
    if (current?.on) next[tech.id] = { on: true, activeYears: current.activeYears + 1 };
  }
  return next;
}

export function blankTechFlags(): Record<TechId, boolean> {
  const flags = {} as Record<TechId, boolean>;
  for (const tech of TECHS) flags[tech.id] = false;
  return flags;
}

export function enactedTechMap(techs: Record<TechId, TechState>): Record<TechId, boolean> {
  const flags = {} as Record<TechId, boolean>;
  for (const tech of TECHS) flags[tech.id] = (techs[tech.id]?.activeYears ?? 0) > 0;
  return flags;
}

export function sectorDef(id: SectorId): SectorDef {
  const found = SECTORS.find((sector) => sector.id === id);
  if (!found) throw new Error(`Unknown sector ${id}`);
  return found;
}

export function techStatus(tech: TechState): "off" | "staged" | "live" {
  if (tech.activeYears > 0) return "live";
  if (tech.on) return "staged";
  return "off";
}

/** Shown under a sector: how hard automation is biting, in plain words. */
export function automationLabel(
  sectorId: SectorId,
  techs: Record<TechId, TechState>,
  adoption?: Record<SectorId, number> | null,
): string {
  const sector = sectorDef(sectorId);
  const tech = techs[sector.tech];
  const status = techStatus(tech);
  const firm = firmOnlyShare(sector, techs, adoption);
  const firmText = `Firms' own AI does ${formatPct(firm)} of the work`;
  if (status === "off")
    return firm >= 0.005 ? firmText : FIRM_AI[sectorId].ceiling > 0 ? "No AI yet" : "No automation";
  if (status === "staged")
    return firm >= 0.005 ? `${firmText} · automation staged` : "Staged for next year";
  const share = intensityOf(sector, techs);
  if (share < 0.22) return `Automated · year ${tech.activeYears} · light`;
  if (share < 0.45) return `Automated · year ${tech.activeYears} · partial`;
  return `Automated · year ${tech.activeYears} · heavy`;
}
