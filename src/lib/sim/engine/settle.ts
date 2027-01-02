import { MEGA_DEFS, asMega, megaCrews, megaProtestCut, megaStabilityDelta, megaUpkeepBill, tickMegaProjects } from "./mega-buildings.ts";
import { stepCutback } from "./cutback.ts";
import {
  asEnergy,
  chooseResearch,
  nextOilPrice,
  oilInflation,
  researchBill,
  researchDef,
  tickResearch,
} from "../energy.ts";
import { formatInt, formatMarks, formatPct, stabilityWord } from "../format.ts";
import { programCosts, spendTotal, trimDiscretionary } from "./budget.ts";
import {
  LIVING_BASKET_BASE,
  dividendAmountOf,
  livingBasket,
  overallGoodsRatio,
  sectorGoodsRatio,
  stipendAmountOf,
  supportLevel,
  policyDividendPaid,
  basketInputsOf,
} from "./cost-of-living.ts";
import {
  AUTOMATON_OUTPUT,
  DIVIDEND_PER,
  STIPEND_PER,
  BAND_RANK,
  BASE_POP,
  INFLATION_TARGET,
  LOAN_SIZE,
  NEWCOMER_DEMAND_GAP,
  OPEN_STABILITY,
  POLICE,
  PRICE_CENSUS,
  SECTORS,
  SECTOR_SHORT,
  TAX_ANGER_FADE,
  TECHS,
  UNREST_HIT,
} from "./constants.ts";
import {
  homePrice,
  newcomerStrain,
  pollutionIndex,
  pollutionMood,
  rentPain,
} from "./environment.ts";
import { asMigration, crowdingPenalty, housingPressure, nextMigration } from "./housing.ts";
import { asHousingTiers, bracketDemand, deriveHousingTiers, nextHousingTiers } from "./housing-brackets.ts";
import {
  asHousingShortYears,
  housingBracketsOf,
  housingByBracket,
  housingShortageImpact,
  nextHousingShortYears,
} from "./housing-brackets.ts";
import { retrainSetupBill, retrainWasBuilt } from "./welfare.ts";
import {
  CULTURE,
  cultureCost,
  cultureStability,
  cultureYearOf,
  populationChange,
} from "./attraction.ts";
import {
  asAi,
  enactedTechMap,
  freshTechs,
  jobsGap,

  richTenure,
  tickTechs,
  trainingTenure,
  yearForces,
} from "./jobs.ts";
import {
  asIndustry,
  industryMoney,
  industryStanceDiffer,
  industryStanceLabels,
  mirrorTechs,
  stepIndustry,
} from "./industry.ts";
import { coverOverdraft, debtOf, earlyDebtLabel, loanLabels, serviceLoans } from "./loans.ts";
import { clamp, ramp } from "./math.ts";
import { asCulture, asHomebuild, asPolice, asPublicHiring, asTaxBand, asWorksOffice } from "./normalize.ts";
import { ensureTrail, snapshot } from "./opening.ts";
import { cleanPolicies, dealOf, incomeRate, taxBrackets, taxChange } from "./policies.ts";
import { project } from "./projection.ts";
import type {
  Ledger,
  Police,
  Policies,
  Project,
  ServiceCover,
  StabilityBreakdown,
  StabilityDriverKey,
  StabilityPart,
  TaxBand,
  TechId,
  TechState,
  UnrestWave,
} from "./types.ts";
import { CRIME_CEILING_MAX_DROP, CRIME_PENALTY_CAP, asUnrest, crimeIndex, crimeStabilityCeiling, nextUnrest, waveDamage, willProtest } from "./unrest.ts";
import {
  asProjects,
  constructionJobs,
  crewsSummary,
  syncWorksStaged,
  tickProjects,
} from "./projects.ts";
import {
  asUtilitiesAuto,
  automateUtilityPlants,
  automateUtilityProjects,
  planAutopilotBuilds,
  stepUtilitiesAuto,
  utilityAutopilotBill,
  utilityAutopilotLabels,
  utilityJobsLost,
  UTILITY_IDS,
} from "./utilities-autopilot.ts";
import type { ServiceId, UtilitiesAuto } from "./types.ts";
import {
  asPlant,
  asShortYears,
  businessClimate,
  coverOf,
  machineCount,
  nextShortYears,
  serviceOpex,
  shortfallPain,
  stagedMachines,
  utilityShortPain,
  worstCover,
} from "./utilities.ts";

export function nextPopulation(state: Ledger): number {
  return populationChange(state).population;
}

function holdTechs(state: Ledger): Record<TechId, TechState> {
  const next = freshTechs();
  for (const tech of TECHS) {
    if (!state.enactedTech[tech.id]) continue;
    next[tech.id] = { on: true, activeYears: state.techs[tech.id].activeYears + 1 };
  }
  return next;
}

function statuteLabels(state: Ledger, nextTechs: Record<TechId, TechState>): string[] {
  const prev = state.enacted;
  const next = state.policies;
  const labels: string[] = [];
  const before = taxBrackets(prev);
  const after = taxBrackets(next);
  const taxRows: [string, TaxBand, TaxBand][] = [
    ["Middle-income tax", before.middle, after.middle],
    ["High-income tax", before.rich, after.rich],
    ["Low-income tax", before.poor, after.poor],
    ["Heavy industry tax", asTaxBand(prev.taxHeavy), asTaxBand(next.taxHeavy)],
    ["Commerce tax", asTaxBand(prev.taxCommerce), asTaxBand(next.taxCommerce)],
    ["Tech tax", asTaxBand(prev.taxTech), asTaxBand(next.taxTech)],
  ];
  for (const [name, from, to] of taxRows) {
    if (from === to) continue;
    labels.push(`${name} ${BAND_RANK[to] > BAND_RANK[from] ? "raised" : "cut"} to ${to}`);
  }
  if (asHomebuild(prev.homebuild) !== asHomebuild(next.homebuild)) {
    const mode = asHomebuild(next.homebuild);
    labels.push(
      mode === "off"
        ? "Home building ended"
        : mode === "big"
          ? "Big home building began"
          : "Home building began",
    );
  }
  if (asCulture(prev.culture) !== asCulture(next.culture)) {
    const mode = asCulture(next.culture);
    labels.push(
      mode === "off"
        ? "Culture & Leisure ended"
        : mode === "big"
          ? "Cultural Hub begun: 1 Build crew for each of its first 2 years"
          : "Parks & Arts begun: 1 Build crew for its first year",
    );
  }
  if (asWorksOffice(prev.worksOffice) !== asWorksOffice(next.worksOffice)) {
    const office = asWorksOffice(next.worksOffice);
    labels.push(
      office === "major"
        ? "Public works office set to major"
        : office === "expanded"
          ? "Public works office expanded"
          : "Public works office back to standard",
    );
  }
  if (prev.gates !== next.gates) {
    const word =
      next.gates === "open" ? "opened" : next.gates === "tight" ? "tightened" : "steadied";
    labels.push(`Gates ${word}`);
  }
  if (prev.ownership !== next.ownership) {
    const who =
      next.ownership === "city"
        ? "the city"
        : next.ownership === "citizens"
          ? "residents"
          : "firms";
    labels.push(`Machine profits to ${who}`);
  }
  if (asPublicHiring(prev.publicHiring) !== asPublicHiring(next.publicHiring)) {
    const mode = asPublicHiring(next.publicHiring);
    labels.push(
      mode === "off"
        ? "Public hiring ended"
        : mode === "big"
          ? "Big public hiring began"
          : "Public hiring began",
    );
  }
  const prevDeal = dealOf(prev);
  const nextDeal = dealOf(next);
  if (prevDeal !== nextDeal) {
    if (nextDeal === "offramp") labels.push("Firms fund the off-ramp");
    else if (prevDeal === "offramp") labels.push("Firms stopped funding the off-ramp");
  }
  // Moving between the levy and the off-ramp flips aiLevy as a side effect. The off-ramp line
  // already tells that story, and "AI levy ended" would wrongly say firms kept more of the profit.
  // Going back to the levy still logs "AI levy began", which is accurate.
  const levySideEffect = prevDeal === "levy" && nextDeal === "offramp";
  const toggles: readonly [keyof Policies, string][] = [
    ["stipend", "Jobless stipend"],
    ["dividend", "Citizen dividend"],
    ["works", "Public works"],
    ["retrain", "Retraining"],
    ["wageFloor", "Wage floor"],
    ["aiLevy", "AI levy"],
  ];
  for (const [key, name] of toggles) {
    if (key === "aiLevy" && levySideEffect) continue;
    if (Boolean(prev[key]) === Boolean(next[key])) continue;
    labels.push(`${name} ${next[key] ? "began" : "ended"}`);
  }
  for (const tech of TECHS) {
    const now = nextTechs[tech.id].activeYears > 0;
    if (!state.enactedTech[tech.id] && now) {
      labels.push(`Automation began · ${SECTOR_SHORT[tech.sectorId]}`);
    }
  }
  return labels;
}

function settle(
  state: Ledger,
  policiesIn: Policies,
  techsIn: Record<TechId, TechState>,
  book: boolean,
  blockCheapSolar = false,
): Ledger {
  let policies = policiesIn;
  // Firm cutbacks: plan this year's output from last year's sales (missing on older saves: full output).
  const cutbackPlan = stepCutback(state.cutback, state.demand ?? null, Boolean(state.hasClosedYear));
  const industry0 = asIndustry(state.industry, state.techs, asAi(state.ai).adoption);
  // The real close applies the chosen stances; the shadow city keeps the stances in force before the change.
  const stanceNow = book ? industry0.stance : industry0.enactedStance;
  const civicNow = book ? industry0.civic : industry0.enactedCivic;
  const stepped = stepIndustry(
    industry0,
    state.year + 1,
    policies,
    state.unemployment,
    stanceNow,
    civicNow,
    waveDamage(asUnrest(state.unrest, state.stability).wave, asPolice(policies.police)).buildSlowdown,
    cutbackPlan,
    state.mega,
  );
  const industry = book
    ? stepped
    : { ...stepped, stance: { ...industry0.stance }, civic: { ...industry0.civic } };
  const techs = mirrorTechs(techsIn, industry);
  const popChange = populationChange({ ...state, policies });
  const population = popChange.population;
  const newTechNames = TECHS.filter(
    (tech) => state.techs[tech.id].activeYears === 0 && techs[tech.id].activeYears === 1,
  ).map((tech) => tech.name);
  const deepening =
    TECHS.some(
      (tech) => ramp(techs[tech.id].activeYears) > ramp(state.techs[tech.id].activeYears),
    ) ||
    SECTORS.some((sector) => {
      // Compare this year's adoption with the machine share already reflected in last year's jobs,
      // so a sudden jump (a loaded or seeded state) is not smoothed away by the gentle hiring cap.
      const prev = state.sectors.find((snap) => snap.id === sector.id);
      const humans = prev?.employed ?? 0;
      const machines = prev?.automatons ?? 0;
      const reflected = humans + machines > 0 ? machines / (humans + machines) : 0;
      const before = reflected;
      return (industry.adoption[sector.id] ?? 0) - before > 0.03;
    });
  // Utilities autopilot: apply the switches, convert plants of utilities going live.
  const pilot0 = asUtilitiesAuto(state.utilitiesAuto);
  const pilotStep = stepUtilitiesAuto(pilot0, state.year + 1, book);
  // Utilities live after this close plan builds; one switched off at this close does not.
  const pilotLive = UTILITY_IDS.filter((id) => pilotStep.next[id].phase === "on");
  const energyStart = asEnergy(state.energy, asPlant(state.works.power));
  let worksStart = state.works;
  let energyBase = energyStart;
  let projectsStart = asProjects(state.projects, state.works, energyStart, state.techs, state.year);
  const jobsLost: Partial<Record<ServiceId, number>> = {};
  for (const id of pilotStep.activated) {
    jobsLost[id] = utilityJobsLost(id, worksStart, energyBase);
    const converted = automateUtilityPlants(id, worksStart, energyBase);
    worksStart = converted.works;
    energyBase = converted.energy;
    projectsStart = automateUtilityProjects(id, projectsStart);
  }
  const pilotBill = book
    ? utilityAutopilotBill(
        {
          started: pilotStep.started,
          // The yearly fee starts with the first live year, the close that puts it live.
          liveDuringYear: [...pilotStep.liveDuringYear, ...pilotStep.activated],
        },
        state.population,
      )
    : { setup: 0, fees: 0 };
  const pausedLastYear =
    state.hasClosedYear &&
    (state.projects ?? []).length > 0 &&
    state.spend.construction <= 0 &&
    state.events.some((e) => e.year === state.year && e.label === "Austerity") &&
    (state.projects ?? []).some((p) => p.startedYear < state.year);
  const crewsBefore = crewsSummary({
    ...state,
    policies,
    techs: state.techs,
    projects: projectsStart,
    industry: industry0,
    utilitiesAuto: pilot0,
  });
  const plan = book
    ? planAutopilotBuilds({
        works: worksStart,
        energy: energyBase,
        projects: projectsStart,
        live: pilotLive,
        population: state.population,
        employed: state.employed,
        year: state.year,
        machines: machineCount(state) + stagedMachines({ techs }),
        nextPopulation: nextPopulation({ ...state, policies }),
        techs,
        treasury: state.treasury + state.taxRevenue - state.spending,
        cola: Math.max(0.1, (state.priceIndex ?? PRICE_CENSUS) / PRICE_CENSUS),
        crewsAvailable: crewsBefore.available,
        crewsUsed: crewsBefore.used,
        buildsPausedLastYear: pausedLastYear,
        austerityLastYear: state.events.some(
          (e) => e.year === state.year && e.label === "Austerity",
        ),
        cashOnHand: state.treasury,
        blockCheapSolar,
        mega: asMega(state.mega),
      })
    : {
        projects: projectsStart,
        started: [],
        paused: {},
        researchStarted: null,
        retireOil: false,
        cleanHeld: false,
        cheapSolar: false,
      };
  const pilotNext: UtilitiesAuto = { ...pilotStep.next };
  for (const id of UTILITY_IDS) {
    pilotNext[id] = { ...pilotNext[id], paused: plan.paused[id] ?? null };
    if (id === "power") {
      if (plan.cleanHeld) pilotNext[id].cleanHeld = true;
      else delete pilotNext[id].cleanHeld;
    }
  }
  let energy0 = energyBase;
  if (book) {
    if (plan.researchStarted && energy0.active === null) {
      energy0 = chooseResearch(energy0, plan.researchStarted);
    }
    if (plan.retireOil && energy0.retire === 0) {
      energy0 = { ...energy0, retire: 1 };
    }
  }
  const projects0 = plan.projects;
  const crews = crewsSummary({
    ...state,
    policies,
    techs: state.techs,
    projects: projects0,
    industry: industry0,
    utilitiesAuto: pilot0,
  });
  const committed = book
    ? tickProjects(projects0, worksStart, energy0, crews.speed, crews.costMultiplier)
    : {
        projects: projects0,
        works: worksStart,
        energy: energy0,
        constructionCost: 0,
        opened: [] as string[],
      };
  const megaStart = asMega(state.mega);
  const megaCommitted = book
    ? tickMegaProjects(megaStart, crews.speed, crews.costMultiplier)
    : {
        mega: megaStart,
        constructionCost: 0,
        opened: [] as import("./types.ts").MegaId[],
        arcologyHomesAdded: 0,
        arcologySocialAdded: 0,
      };
  const builtWorks = committed.works;
  const opened = [
    ...committed.opened,
    ...megaCommitted.opened.map((id) => `Mega-building opened · ${MEGA_DEFS[id].name}`),
  ];
  const oilPrice = nextOilPrice(energy0.oilPrice, state.year + 1, energy0.oilSeed);
  const oilShock = oilInflation(committed.energy, oilPrice);
  const researchCost = book ? researchBill(energy0) : 0;
  // Research finishes at this close; its effects count from the new year.
  const priced = { ...committed.energy, oilPrice };
  const jobsForDemand = state.employed;
  const billed = serviceLoans(state.loans ?? []);
  const machines = machineCount(state) + stagedMachines({ techs });
  const covers = coverOf(population, jobsForDemand, builtWorks, state.year + 1, machines, priced, megaCommitted.mega);
  const needsMet =
    policies.stipend ||
    policies.dividend ||
    policies.ownership === "citizens" ||
    dealOf(policies) === "offramp" ||
    policies.retrain;
  const protest = willProtest(covers, state.unemployment, state.stability, needsMet);
  const unrest0 = asUnrest(state.unrest, state.stability);
  const rawDamage = waveDamage(unrest0.wave, asPolice(policies.police));
  const spireCut = 1 - megaProtestCut(megaCommitted.mega, policies, false);
  const damage =
    spireCut < 1
      ? {
          ...rawDamage,
          share: rawDamage.share * spireCut,
          closed: rawDamage.closed * spireCut,
          buildSlowdown: rawDamage.buildSlowdown * spireCut,
          cut: Object.fromEntries(
            Object.entries(rawDamage.cut).map(([k, v]) => [k, (v ?? 0) * spireCut]),
          ),
        }
      : rawDamage;
  const migration0 = asMigration(state.migration, state.population, state.policies.gates);
  // Retraining setup (stage 2 step 3): a one-time cost the first time it is switched on.
  const retrainBuiltBefore = retrainWasBuilt(migration0, state.enacted);
  // Culture & Leisure (stage 2 step 4): setup progress at the start of this year.
  const cultureNow = cultureYearOf(policies, migration0);
  const retrainBill = retrainSetupBill(
    Boolean(state.enacted?.retrain),
    Boolean(policies.retrain),
    retrainBuiltBefore,
    state.population,
  );
  const baseMigration = nextMigration(
    migration0,
    state.population,
    population,
    policies,
    techs,
  );
  const migration =
    megaCommitted.arcologyHomesAdded > 0
      ? {
          ...baseMigration,
          housing: baseMigration.housing + megaCommitted.arcologyHomesAdded,
          socialHousing: (baseMigration.socialHousing ?? 0) + megaCommitted.arcologySocialAdded,
        }
      : baseMigration;
  // In the first two open years newcomers create no jobs at all yet: they only add to the people looking.
  const earlyGates = policies.gates === "open" && (migration.openYears ?? 3) <= 2;
  const demandPop = population - (earlyGates ? 1 : NEWCOMER_DEMAND_GAP) * migration.newcomers;
  // Hiring stays capped unless new automation, a protest, or a utility short forces a jump.
  // Retraining and other programs keep the cap: people cannot be placed all in one year.
  // The year the newcomers' hiring arrives (third open year), firms take on the waiting arrivals at once.
  const hiringWave = policies.gates === "open" && (migration.openYears ?? 0) === 3;
  const gentle = !deepening && !protest && !hiringWave && worstCover(covers) >= 0.95;
  const prevEmployed = new Map(state.sectors.map((sector) => [sector.id, sector.employed]));
  const ai0 = asAi(state.ai);
  // Firms' own AI, kept for older charts and labels: the drop-in part of each industry's automation.
  const adoption = { ...ai0.adoption };
  for (const sector of SECTORS) {
    const gone = industry.adoption[sector.id] ?? 0;
    adoption[sector.id] = Math.max(0, gone - (industry.deep[sector.id] ?? 0));
  }
  const money = industryMoney(industry, state.sectors, stanceNow, civicNow, state.population);
  // Cost of living this year: home prices and last year's housing squeeze, oil, and air quality.
  const livingPain = housingShortageImpact(
    housingBracketsOf(state),
    state.migration?.housingShortYears ?? { poor: 0, middle: 0, rich: 0 },
  ).bracketPain;
  const livingAir = pollutionIndex({
    sectors: state.sectors,
    energy: priced,
    policies,
    covers,
    population,
  });
  const livingInputs = {
    homePrice: migration.price ?? 100,
    bracketPain: livingPain,
    oilPrice,
    pollution: livingAir,
  };
  const econ = project({
    pop: population,
    living: livingInputs,
    policies,
    techs,
    year: state.year + 1,
    prevEmployed,
    prevUnemployment: state.unemployment,
    gentle,
    climate: businessClimate(covers, protest),
    serviceSpend: {
      services: serviceOpex(builtWorks, priced),
      interest: billed.interest,
      principal: billed.principal,
      construction: book ? committed.constructionCost + megaCommitted.constructionCost : 0,
      research: researchCost,
    },
    works: builtWorks,
    energy: priced,
    oilShock,
    priceLevel: state.priceIndex ?? PRICE_CENSUS,
    wageScale: state.wageScale ?? 1,
    prevInflation: state.inflation ?? INFLATION_TARGET,
    prevTechs: state.techs,
    covers,
    treasury: state.treasury,
    adoption,
    prevAdoption: ai0.adoption,
    industry,
    prevIndustry: industry0,
    automationTax: money.tax,
    automationSubsidies: money.subsidy + money.modernization,
    utilitiesAuto: pilotBill.setup + pilotBill.fees,
    retrainSetup: retrainBill.cost,
    cultureCost: cultureCost(policies, population),
    megaUpkeep: megaUpkeepBill(megaCommitted.mega, policies, false),
    mega: megaCommitted.mega,
    prevHouseholds: {
      sectors: state.sectors,
      spend: state.spend,
      firmPaid: state.firmPaid,
      priceIndex: state.priceIndex ?? PRICE_CENSUS,
      population: state.population,
    },
    prevYouthGap: ai0.youthGap,
    extra: {
      gateRamp: migration.gateRamp,
      demandPop,
      cut: damage.cut,
      closed: damage.closed,
      retrainYears: trainingTenure(state, policies, state.year + 1),
      jobRamp: policies.gates === "open" ? clamp((migration.openYears ?? 3) - 2, 0, 1) : 1,
      richYears: richTenure(state, policies, state.year + 1),
      unhired: earlyGates ? migration.newcomers * 0.6 : 0,
      constructionJobs: book ? constructionJobs(projects0, techs) + megaCrews(megaStart) * 90 : 0,
      programSlowdown: Math.min(0.45, damage.buildSlowdown + (protest && damage.buildSlowdown === 0 ? 0.15 : 0)),
      crime: state.crime,
      cutback: cutbackPlan,
      culture: { mode: cultureNow.mode, ramp: cultureNow.ramp },
    },
  });
  let withCrews = econ;
  let treasury = state.treasury + withCrews.taxRevenue - withCrews.spending;
  let loans = billed.loans;
  const rescue = coverOverdraft(treasury, loans);
  treasury = rescue.treasury;
  loans = rescue.loans;
  let openedPlants = opened;
  let finalProjects = committed.projects;
  let finalMega = megaCommitted.mega;
  let finalWorks = builtWorks;
  let finalEnergy = priced;
  let researchFunded = researchCost > 0;
  let austerity: string[] = [];
  let cultureLapsed = false;
  if (treasury < 0) {
    const trimmed = trimDiscretionary(withCrews.spend, -treasury);
    austerity = trimmed.cut;
    if ((withCrews.spend.culture ?? 0) > 0 && (trimmed.spend.culture ?? 0) < (withCrews.spend.culture ?? 0)) {
      // The city could not fund Culture & Leisure: it lapses, and starting it again later needs its setup crews again.
      cultureLapsed = true;
      policies = { ...policies, culture: "off" };
    }
    const pausedBuild =
      withCrews.spend.construction > 0 && trimmed.spend.construction < withCrews.spend.construction;
    if (pausedBuild) {
      // Pause builds in place: keep prior progress intact and spend nothing on construction this year.
      finalProjects = projects0;
      finalMega = megaStart;
      // Keep autopilot builds queued this year, paused at their start, like player builds.
      finalWorks = syncWorksStaged(worksStart, projects0);
      finalEnergy = { ...energy0, oilPrice, retire: 0 };
      openedPlants = [];
      trimmed.spend.construction = 0;
    }
    if (withCrews.spend.research > 0 && trimmed.spend.research < withCrews.spend.research)
      researchFunded = false;
    withCrews = { ...withCrews, spend: trimmed.spend, spending: spendTotal(trimmed.spend) };
    treasury =
      state.treasury + withCrews.taxRevenue - withCrews.spending + rescue.taken.length * LOAN_SIZE;
  }
  const researched = book
    ? tickResearch(finalEnergy, researchFunded)
    : { energy: finalEnergy, finished: null };
  finalEnergy = researched.energy;
  const researchLabels = researched.finished
    ? [`Research done · ${researchDef(researched.finished).name}`]
    : [];
  const police = POLICE[asPolice(policies.police)];
  const pressure = population / Math.max(1, migration.housing);
  const adoptionNow = adoption;
  const yearBasket = livingBasket({
    ...livingInputs,
    foodGoods: sectorGoodsRatio("food", techs, adoptionNow, industry),
    transportGoods: sectorGoodsRatio("transport", techs, adoptionNow, industry),
    goods: overallGoodsRatio(techs, adoptionNow, industry),
  });
  const support = incomeReplacement({ ...state, policies }, withCrews, yearBasket.total);
  const colaNow = Math.max(0.1, (withCrews.priceIndex ?? PRICE_CENSUS) / PRICE_CENSUS);
  const joblessSupport =
    withCrews.spend.stipend / colaNow / Math.max(1, withCrews.unemployed) +
    policyDividendPaid(withCrews.spend.dividend, policies, population, colaNow) /
      Math.max(1, population);
  // Homes per bracket (strictly per tier): reserved affordable homes built this year go to Low income,
  // the rest of the new homes is split by demand, price and how tight each tier is.
  const economyNow = {
    unemployment: withCrews.unemployment,
    incomeReplacement: support,
    realWage: withCrews.realWage,
  };
  const prevTiers =
    asHousingTiers(migration0.housingTiers, migration0.housing) ??
    deriveHousingTiers(
      migration0.housing,
      migration0.socialHousing ?? 0,
      bracketDemand(state.population, migration0.newcomers),
    );
  const tieredMigration = {
    ...migration,
    housingTiers: nextHousingTiers(
      prevTiers,
      migration0.housing,
      migration.housing,
      Math.max(0, (migration.socialHousing ?? 0) - (migration0.socialHousing ?? 0)),
      bracketDemand(population, migration.newcomers, economyNow),
      migration0.price ?? 100,
    ),
  };
  const yearHousing = housingByBracket({
    population,
    stock: tieredMigration.housing,
    socialHousing: tieredMigration.socialHousing ?? 0,
    newcomers: tieredMigration.newcomers,
    homePrice: tieredMigration.price ?? 100,
    tiers: tieredMigration.housingTiers,
    unemployment: withCrews.unemployment,
    incomeReplacement: support,
    realWage: withCrews.realWage,
  });
  const housingShortYears = nextHousingShortYears(yearHousing, migration.housingShortYears);
  const cultureAfter = cultureLapsed ? { mode: "off" as const, years: 0 } : cultureNow;
  const finalMigration = {
    ...tieredMigration,
    housingShortYears,
    retrainBuilt: retrainBuiltBefore || Boolean(policies.retrain),
    cultureMode: cultureAfter.mode,
    cultureYears: cultureAfter.mode === "off" ? 0 : cultureNow.years + 1,
  };
  const shortImpact = housingShortageImpact(yearHousing, housingShortYears);
  const crime = clamp(
    Math.round(
      crimeIndex(withCrews.unemployment, worstCover(covers), needsMet, shortImpact.crimeAdd) *
        police.crime,
    ),
    0,
    100,
  );
  // Tax hikes sting in the year they bite and fade over two or three years; cuts earn a small bump.
  const taxStep = taxChange(cleanPolicies(state.enacted ?? state.policies), policies);
  const taxAnger = Math.round(((unrest0.taxAnger ?? 0) * TAX_ANGER_FADE + taxStep.anger) * 10) / 10;
  const strain = newcomerStrain(
    finalMigration,
    population,
    policies.gates === "open",
    withCrews.unemployment,
    pressure,
  );
  const rent = rentPain(homePrice({ migration: finalMigration }));
  const crowd = crowdingPenalty(pressure);
  const shortHit = shortImpact.stabilityHit;
  // Merge bracket shortage with overall crowding via max() and cap total housing pain at -7/yr.
  const totalHousing = Math.min(7, Math.max(crowd, shortHit) + rent);
  let housingShortagePart = 0;
  let crowdingRentPart = 0;
  if (shortHit > 0 && shortHit >= crowd) {
    housingShortagePart = -Math.min(shortHit, totalHousing);
    crowdingRentPart = -Math.max(0, totalHousing - shortHit);
  } else {
    crowdingRentPart = -totalHousing;
  }
  const shortYears = nextShortYears(covers, state.shortYears);
  const air = pollutionMood(
    pollutionIndex({
      sectors: withCrews.sectors,
      energy: finalEnergy,
      policies,
      covers,
      population,
    }),
  );
  const calmResult = nextStability(
    { ...state, policies, crime, protest, covers, shortYears },
    withCrews,
    treasury,
    newTechNames.length,
    techs,
    {
      rescued: rescue.taken.length > 0,
      taken: rescue.taken.length,
      debt: debtOf(loans),
      austerity: austerity.length > 0,
      culture:
        (cultureLapsed ? 0 : cultureStability(cultureNow)) +
        megaStabilityDelta(finalMega, policies, covers, austerity.length > 0).spire +
        megaStabilityDelta(finalMega, policies, covers, austerity.length > 0).arcologyBlackout,
      police: police.stability,
      housingShortage: housingShortagePart,
      crowding: crowdingRentPart,
      rent: 0,
      taxAnger: -taxAnger,
      taxCut: taxStep.cut,
      newcomerStrain: -strain,
      pollution: air,
    },
  );
  const calmStability = calmResult.stability;
  const year = state.year + 1;
  const unrestStep = nextUnrest(unrest0, calmStability, asPolice(policies.police), year);
  const afterWave = unrestStep.started ? clamp(calmStability - UNREST_HIT, 0, 100) : calmStability;
  // Crime ceiling: high crime caps how stable the city can feel. Above the ceiling,
  // stability slides down toward it by at most CRIME_CEILING_MAX_DROP a year.
  const crimeCeiling = crimeStabilityCeiling(crime);
  let stability = afterWave;
  let ceilingDrop = 0;
  if (crimeCeiling != null && afterWave > crimeCeiling) {
    stability = Math.max(crimeCeiling, afterWave - CRIME_CEILING_MAX_DROP);
    ceilingDrop = stability - afterWave;
  }
  const stabilityBreakdown = book
    ? finalizeBreakdown(
        state.stability,
        stability,
        ceilingDrop !== 0
          ? { ...calmResult.rawParts, crime: (calmResult.rawParts.crime ?? 0) + ceilingDrop }
          : calmResult.rawParts,
        Boolean(unrestStep.started),
      )
    : undefined;
  const newlyCalmed = unrestStep.unrest.calmed.filter((line) => !unrest0.calmed.includes(line));
  const nextView = { ...withCrews, stability, treasury };
  const labels = book
    ? [
        ...statuteLabels(state, techs),
        ...(retrainBill.kind === "setup"
          ? ["Retraining setup cost " + formatMarks(Math.round((withCrews.spend.retrainSetup ?? retrainBill.cost)))]
          : retrainBill.kind === "restart"
            ? ["Retraining restarted, reopening cost " + formatMarks(Math.round((withCrews.spend.retrainSetup ?? retrainBill.cost)))]
            : []),
        ...industryStanceLabels(industry0, industry),
        ...utilityAutopilotLabels(
          pilotStep,
          jobsLost,
          plan,
          Boolean(asUtilitiesAuto(state.utilitiesAuto).power.cleanHeld) ||
            state.events.some(
              (e) => e.label === "Power autopilot holding off clean builds: reserve too low",
            ),
        ),
        ...loanLabels(state, rescue.taken, loans, {
          interest: withCrews.spend.interest,
          principal: withCrews.spend.principal,
          taxRevenue: withCrews.taxRevenue,
        }),
        ...earlyDebtLabel(state, loans, withCrews.taxRevenue),
        ...openedPlants,
        ...researchLabels,
        ...(protest ? ["Protest"] : []),
        ...(unrestStep.started ? [`Protest wave · below ${unrestStep.started.line}`] : []),
        // A police budget change is logged, but it is not a statute: it does not unsettle hiring.
        ...(asPolice(state.enacted?.police) !== asPolice(policies.police)
          ? [
              asPolice(policies.police) === "strong"
                ? "Police force strengthened"
                : asPolice(policies.police) === "low"
                  ? "Police budget cut"
                  : "Police back to normal",
            ]
          : []),
        ...(austerity.length > 0 ? ["Austerity"] : []),
        ...(cultureLapsed ? ["Culture & Leisure lapsed: the city could not fund it"] : []),
        ...(cultureLapsed
          ? []
          : cultureNow.mode !== "off" && cultureNow.years + 1 === CULTURE[cultureNow.mode].setupYears
            ? [CULTURE[cultureNow.mode].name + " opened: upkeep is money only from now on"]
            : []),
      ]
    : [];
  const built: Ledger = {
    version: 1,
    year,
    population,
    treasury,
    stability,
    unemployment: withCrews.unemployment,
    avgWage: withCrews.avgWage,
    taxRevenue: withCrews.taxRevenue,
    spending: withCrews.spending,
    spend: withCrews.spend,
    employed: withCrews.employed,
    laborForce: withCrews.laborForce,
    ages: withCrews.ages,
    sectors: withCrews.sectors,
    policies,
    techs,
    industry: book
      ? industry
      : { ...industry, stance: { ...industry0.stance }, civic: { ...industry0.civic } },
    automationTax: money.tax,
    demand: withCrews.demand,
    cutback: withCrews.cutback ?? cutbackPlan,
    mega: megaCommitted.mega,
    income: withCrews.income,
    works: syncWorksStaged(finalWorks, finalProjects),
    projects: finalProjects,
    utilitiesAuto: book
      ? pilotNext
      : { ...pilotNext, ...keepChoices(pilot0, pilotNext) },
    energy: finalEnergy,
    ai: { adoption, youthGap: withCrews.youthGap },
    jobs: withCrews.jobs,
    unrest: { ...unrestStep.unrest, taxAnger },
    migration: finalMigration,
    priceIndex: withCrews.priceIndex,
    inflation: withCrews.inflation,
    wageScale: withCrews.wageScale,
    profit: withCrews.profit,
    firmPaid: withCrews.firmPaid,
    realWage: Math.round(withCrews.realWage),
    transition: withCrews.transition,
    loans,
    debt: debtOf(loans),
    crime,
    protest,
    covers,
    shortYears,
    incomeReplacement: Math.round(support * 1000) / 1000,
    livingBasket: Math.round(yearBasket.total),
    joblessSupport: Math.round(joblessSupport),
    stabilityBreakdown,
    ...(book ? { populationBreakdown: popChange.breakdown } : {}),
    bulletin: book
      ? writeBulletin(state, nextView, newTechNames, {
          protest,
          covers,
          shorts: utilityShortPain(covers, shortYears),
          opened: openedPlants,
          loans: rescue.taken.map(
            (loan) => `Loan ${loan.name} at ${(loan.rate * 100).toFixed(1)}%`,
          ),
          austerity,
          research: researched.finished ? researchDef(researched.finished).name : null,
          wave: unrestStep.started,
          ongoing: unrest0.wave ? { ...unrest0.wave, cut: damage.share } : null,
          police: asPolice(policies.police),
          calmed: newlyCalmed.length > 0 ? Math.min(...newlyCalmed) : null,
          crowded: Math.max(0, Math.round(population - migration.housing)),
          newcomers: migration.newcomers,
          oil: {
            from: energy0.oilPrice,
            to: oilPrice,
            share: oilShock !== 0 || energy0.fleet.oil.crew + energy0.fleet.oil.auto > 0,
          },
        })
      : "",
    hasClosedYear: true,
    deltas: {
      unemployment: withCrews.unemployment - state.unemployment,
      avgWage: withCrews.avgWage - state.avgWage,
      taxRevenue: withCrews.taxRevenue - state.taxRevenue,
      stability: stability - state.stability,
    },
    history: [],
    events: [],
    enacted: policies,
    enactedTech: enactedTechMap(techs),
    shadow: null,
    pace: null,
  };
  if (!book) return built;
  return {
    ...built,
    history: [...state.history, snapshot(built)],
    events: [...state.events, ...labels.map((label) => ({ year, label }))],
  };
}

/** Shadow city: keep the player's pending autopilot switches as they were chosen. */
function keepChoices(before: UtilitiesAuto, after: UtilitiesAuto): Partial<UtilitiesAuto> {
  const out: Partial<UtilitiesAuto> = {};
  for (const id of UTILITY_IDS) out[id] = { ...after[id], choice: before[id].choice };
  return out;
}

/**
 * A cheap solar farm below the reserve floor must not be paid for in a year the city borrows
 * or ends overdrawn. The close is replayed without it when that happens.
 */
function borrowedOrOverdrawn(closed: Ledger): boolean {
  const borrowed = closed.events.some(
    (e) => e.year === closed.year && /^Emergency loans? taken/.test(e.label),
  );
  return borrowed || closed.treasury < 0;
}

function startedCheapSolar(closed: Ledger): boolean {
  return closed.events.some(
    (e) =>
      e.year === closed.year &&
      e.label === "Power autopilot started 1 cheap solar farm below the reserve floor",
  );
}

export function advance(input: Ledger): Ledger {
  const state = ensureTrail(input);
  const techs = tickTechs(state.techs);
  const labels = statuteLabels(state, techs);
  let closed = settle(state, state.policies, techs, true);
  if (startedCheapSolar(closed) && borrowedOrOverdrawn(closed)) {
    closed = settle(state, state.policies, techs, true, true);
  }
  const stanceChanged = Boolean(state.industry && industryStanceDiffer(state.industry));
  if (labels.length > 0 || stanceChanged) {
    const shadow = settle(state, state.enacted, holdTechs(state), false);
    return { ...closed, shadow, pace: [snapshot(shadow)] };
  }
  if (state.shadow && state.pace) {
    const shadowState = ensureTrail({ ...state.shadow, shadow: null, pace: null });
    const shadow = settle(shadowState, shadowState.policies, tickTechs(shadowState.techs), false);
    return { ...closed, shadow, pace: [...state.pace, snapshot(shadow)] };
  }
  return closed;
}

function listNames(names: string[]): string {
  if (names.length === 1) return names[0]!;
  if (names.length === 2) return `${names[0]} and ${names[1]}`;
  return `${names.slice(0, -1).join(", ")}, and ${names[names.length - 1]}`;
}

function yearCause(
  prev: Ledger,
  next: Project,
  worst: { name: string; delta: number } | null,
): string {
  const du = next.unemployment - prev.unemployment;
  const dJobs = next.employed - prev.employed;
  const dSeekers = next.laborForce - prev.laborForce;
  const forces = yearForces(prev.year + 1);

  if (du >= 0.004) {
    if (worst && worst.delta < 0) {
      const explained = -worst.delta / Math.max(1, next.laborForce);
      if (explained >= Math.max(0.004, du * 0.5)) {
        return `${worst.name} cut ${formatInt(-worst.delta)} jobs.`;
      }
    }
    if (dSeekers > dJobs + 60) return "More people came looking for work than firms hired.";
    if (forces.slot.housing < 0.97) return "Construction slowed.";
    if (forces.slot.transport < 0.985) return "Freight traffic was thin.";
    if (forces.slot.food < 0.985) return "Food orders were light.";
    if (forces.friction >= 0.042) return "More people were between jobs.";
    if (prev.population > BASE_POP * 1.2) {
      return "The city is not adding shifts as fast as it adds people.";
    }
    return "Hiring fell short of the people already looking for work.";
  }
  if (du <= -0.004) {
    if (forces.slot.transport > 1.02) return "Freight traffic was heavy.";
    if (forces.slot.housing > 1.035) return "Construction sites took on crews.";
    if (forces.slot.food > 1.02) return "Food plants had a full order book.";
    if (dSeekers < 40 && dJobs > dSeekers) return "Fewer new workers entered the labor force.";
    if (forces.friction <= 0.032) return "People stayed in the jobs they had.";
    if (dJobs > 80) return "Firms hired more people than joined the labor force.";
    return "Openings were easier to fill than last year.";
  }
  return "Trade, hiring, and new workers roughly cancelled out.";
}

function writeBulletin(
  prev: Ledger,
  next: Project & { stability: number; treasury: number },
  newTechNames: string[],
  city?: {
    protest: boolean;
    covers: ServiceCover;
    opened: string[];
    loans?: string[];
    austerity?: string[];
    research?: string | null;
    oil?: { from: number; to: number; share: boolean };
    /** A protest wave that broke out at this close. */
    wave?: UnrestWave | null;
    /** The wave whose damage this year carried. */
    ongoing?: UnrestWave | null;
    police?: Police;
    /** A stability line crossed during the cooldown, with no new wave. */
    calmed?: number | null;
    /** People without a home slot. */
    crowded?: number;
    newcomers?: number;
    shorts?: { total: number; power: number; water: number; waste: number };
  },
): string {
  let worst: { name: string; delta: number } | null = null;
  for (const sector of next.sectors) {
    if (sector.prevEmployed == null) continue;
    const delta = sector.employed - sector.prevEmployed;
    if (!worst || delta < worst.delta) {
      const def = SECTORS.find((item) => item.id === sector.id);
      worst = { name: def?.name ?? sector.id, delta };
    }
  }

  const sentences: string[] = [];
  const du = next.unemployment - prev.unemployment;
  if (newTechNames.length > 0) {
    sentences.push(`${listNames(newTechNames)} entered service.`);
  }

  const cause = newTechNames.length > 0 && du >= 0.004 ? "" : yearCause(prev, next, worst);
  if (du >= 0.004) {
    sentences.push(`Unemployment rose to ${formatPct(next.unemployment)}. ${cause}`.trim());
  } else if (du <= -0.004) {
    sentences.push(`Unemployment fell to ${formatPct(next.unemployment)}. ${cause}`.trim());
  } else {
    sentences.push(`Unemployment held near ${formatPct(next.unemployment)}. ${cause}`.trim());
  }

  const revRatio = prev.taxRevenue > 0 ? next.taxRevenue / prev.taxRevenue : 1;
  if (next.spending > next.taxRevenue + 1_500_000) {
    sentences.push("Spending ran ahead of the take.");
  } else if (revRatio < 0.97) {
    sentences.push("Tax revenue slipped.");
  } else if (revRatio > 1.045) {
    sentences.push("Tax revenue rose.");
  } else if (newTechNames.length > 0) {
    sentences.push("Tax revenue held as output per worker rose.");
  }

  if (next.treasury < 0 && prev.treasury >= 0) {
    sentences.push("The reserve is overdrawn.");
  }
  if (city?.loans?.length) {
    sentences.push(
      city.loans.length === 1
        ? `${city.loans[0]} was taken to cover the reserve.`
        : `${listNames(city.loans)} were taken to cover the reserve.`,
    );
  }
  const infl = next.inflation;
  if (infl <= -0.003) sentences.push(`Prices fell ${formatPct(-infl)}.`);
  else if (infl >= 0.003) sentences.push(`Prices rose ${formatPct(infl)}.`);
  else sentences.push("Prices held nearly steady.");

  const word = stabilityWord(next.stability);
  const sd = next.stability - prev.stability;
  if (sd <= -4) sentences.push(`Stability fell to ${next.stability}, ${word}.`);
  else if (sd >= 3) sentences.push(`Stability rose to ${next.stability}, ${word}.`);
  else sentences.push(`Stability is ${next.stability}, ${word}.`);

  const lead = sentences[0] ?? "";
  const jobless = sentences.find((line) => line.startsWith("Unemployment")) ?? "";
  const money = sentences.find(
    (line) =>
      line.startsWith("Spending") || line.startsWith("Tax") || line.startsWith("The reserve"),
  );
  const stable = sentences.find((line) => line.startsWith("Stability")) ?? "";
  const cityLines: string[] = [];
  if (city?.wave) {
    const fresh = waveDamage(city.wave, city.police ?? "normal");
    const w = { ...city.wave, cut: fresh.share, closed: fresh.closed };
    const years = w.length === 1 ? "next year" : `the next ${w.length} years`;
    cityLines.push(
      `Protests broke out as stability fell below ${w.line}. Road blockades will cut shop, office and freight business about ${formatPct(w.cut)} for ${years}, and looting shut ${formatPct(w.closed)} of shops.`,
    );
  } else if (city?.ongoing) {
    const left = city.ongoing.yearsLeft - 1 - (city.police === "strong" ? 1 : 0);
    cityLines.push(
      left > 0
        ? `Protesters blocked roads again: business lost about ${formatPct(city.ongoing.cut)}. One more year to go.`
        : `Protesters blocked roads one last year: business lost about ${formatPct(city.ongoing.cut)}. Looted shops are reopening.`,
    );
  } else if (city?.calmed != null) {
    cityLines.push(
      `Stability slipped below ${city.calmed}, but people are waiting to see if the last protests changed anything.`,
    );
  }
  if (city?.crowded && city.crowded > next.laborForce * 0.008) {
    cityLines.push(
      `Homes are short by about ${formatInt(city.crowded)} places. Rents are climbing and tempers with them.`,
    );
  }
  if (city?.opened.length)
    cityLines.push(`${listNames(city.opened.map((line) => line.replace(" opened", "")))} opened.`);
  if (city?.research) cityLines.push(`${city.research} research is done.`);
  if (city?.austerity?.length) cityLines.push(`${city.austerity[0]}.`);
  if (city?.oil?.share && city.oil.from > 0) {
    const move = city.oil.to / city.oil.from - 1;
    if (move >= 0.07) cityLines.push(`Oil import prices jumped ${formatPct(move)}.`);
    else if (move <= -0.07) cityLines.push(`Oil import prices fell ${formatPct(-move)}.`);
  }
  if (city?.protest) cityLines.push("A protest broke out. Some firms left.");
  if (city) {
    const bits: string[] = [];
    const pct = (cover: number) => `${Math.round(cover * 100)}%`;
    const hit = (n: number) => n.toFixed(1).replace(/\.0$/, "");
    if ((city.covers.power ?? 1) < 1) {
      bits.push(
        `rolling blackouts (power ${pct(city.covers.power)}, about ${hit(city.shorts?.power ?? shortfallPain(city.covers.power))} stability)`,
      );
    }
    if ((city.covers.water ?? 1) < 1) {
      bits.push(
        `water rationing and health strain (water ${pct(city.covers.water)}, about ${hit(city.shorts?.water ?? shortfallPain(city.covers.water))} stability)`,
      );
    }
    if ((city.covers.waste ?? 1) < 1) {
      bits.push(
        `garbage piling up (waste ${pct(city.covers.waste)}, about ${hit(city.shorts?.waste ?? shortfallPain(city.covers.waste))} stability)`,
      );
    }
    if (bits.length === 1) cityLines.push(`${bits[0]![0]!.toUpperCase()}${bits[0]!.slice(1)}.`);
    else if (bits.length > 1) cityLines.push(`Utilities are short: ${bits.join("; ")}.`);
  }
  const loanLine = sentences.find((line) => line.includes("taken to cover")) ?? "";
  const priceLine = sentences.find((line) => line.startsWith("Prices")) ?? "";
  const jobsNow = next.jobs;
  let aiLine = "";
  if (jobsNow && jobsNow.frozen >= 40) {
    aiLine = `Firms left ${formatInt(jobsNow.frozen)} openings unfilled as AI took the work.`;
    if (jobsNow.youthUnemployment >= 0.2) {
      aiLine = `${aiLine.slice(0, -1)}; ${formatPct(jobsNow.youthUnemployment)} of young people looking have no job.`;
    }
  }
  let gapLine = "";
  if (jobsNow) {
    const gap = jobsGap([
      ...prev.history,
      {
        year: prev.year + 1,
        unemployment: next.unemployment,
        avgWage: next.avgWage,
        taxRevenue: next.taxRevenue,
        spending: next.spending,
        stability: next.stability,
        population: prev.population,
        treasury: next.treasury,
        employed: next.employed,
        laborForce: next.laborForce,
        output: jobsNow.output,
        aiJobs: jobsNow.aiJobs,
      },
    ]);
    if (gap && gap.gap >= next.laborForce * 0.03) {
      gapLine = `Output growth says the city should have ${formatInt(gap.gap)} more jobs than it does.`;
    }
  }
  // Firms' own payments under the off-ramp, told right after the AI jobs line.
  const paid = (next.firmPaid?.retrain ?? 0) + (next.firmPaid?.dividend ?? 0);
  const firmLine =
    paid > 0
      ? `Firms paid ${formatMarks(paid)} of machine profit into retraining and a dividend. Their adoption did not slow.`
      : "";
  const picked = [
    ...cityLines,
    lead,
    jobless,
    aiLine,
    firmLine,
    priceLine,
    money,
    loanLine,
    gapLine,
    stable,
  ].filter((line, index, all) => line && all.indexOf(line) === index);
  return picked.slice(0, 7).join(" ");
}

/**
 * Share of lost income replaced for unemployed and displaced residents (0 .. 1), computed from
 * actual transfers (stipend, dividend, citizen profit payout, firm off-ramp, retraining) and public jobs.
 * Losing a job with income replaced causes mild unrest; losing job AND income causes severe unrest.
 */
export function incomeReplacement(
  prev: Pick<Ledger, "population" | "policies">,
  econ: Pick<Project, "spend" | "firmPaid" | "avgWage" | "unemployed" | "jobs"> &
    Partial<Pick<Project, "priceIndex">>,
  /** Cost of living per person-year, census coins. Defaults to the 16,000 census basket. */
  livingFloor: number = LIVING_BASKET_BASE,
): number {
  // Compare transfers in real census coins against the cost-of-living basket (16,000 at the census),
  // so deflation from abundant automated goods does not make CPI-indexed stipends look tiny.
  const cola = Math.max(0.1, (econ.priceIndex ?? PRICE_CENSUS) / PRICE_CENSUS);
  if (!(livingFloor > 0)) livingFloor = LIVING_BASKET_BASE;
  const unemployed = Math.max(1, econ.unemployed);
  const stipendReal = econ.spend.stipend / cola / unemployed;
  const dividendReal =
    (econ.spend.dividend + (econ.firmPaid?.dividend ?? 0)) / cola / Math.max(1, prev.population);
  const retrainReal =
    (econ.spend.retrain + (econ.firmPaid?.retrain ?? 0)) / cola / unemployed;
  const pubJobs = econ.jobs?.publicJobs ?? 0;
  const pubShare = pubJobs > 0 ? clamp(pubJobs / Math.max(1, econ.unemployed + pubJobs), 0, 0.5) : 0;
  const transferRatio = (stipendReal + dividendReal + retrainReal * 0.5) / livingFloor;
  return clamp(transferRatio + pubShare * 0.5, 0, 1);
}

/**
 * Share of the cheaper-goods stability bonus kept under current joblessness and income support.
 * Below 8% unemployment and 18% youth jobless, or at >= 55% income replacement, the full bonus is kept.
 */
export const GOODS_TAPER_STRENGTH = 1.0;

export function goodsBonusKeep(
  unemployment: number,
  youthUnemployment: number,
  support: number,
): number {
  const jobPain = clamp((unemployment - 0.08) / 0.07, 0, 1);
  const youthPain = clamp((youthUnemployment - 0.18) / 0.1, 0, 1);
  const pain = 0.6 * jobPain + 0.4 * youthPain;
  const relief = clamp(support / 0.55, 0, 1);
  return 1 - GOODS_TAPER_STRENGTH * pain * (1 - relief);
}

function emptyRawParts(): Record<StabilityDriverKey, number> {
  return {
    goods: 0,
    programs: 0,
    unemployment: 0,
    youthDesk: 0,
    pollution: 0,
    housingShortage: 0,
    crowdingRent: 0,
    newcomerStrain: 0,
    inflation: 0,
    debtLoans: 0,
    taxes: 0,
    crime: 0,
    outages: 0,
    protest: 0,
    realWage: 0,
    gates: 0,
    techShock: 0,
    recovery: 0,
    police: 0,
    other: 0,
  };
}

function finalizeBreakdown(
  from: number,
  to: number,
  rawParts: Record<StabilityDriverKey, number>,
  waveStarted: boolean,
): StabilityBreakdown {
  const combined = { ...rawParts };
  if (waveStarted) combined.protest -= UNREST_HIT;
  const parts: StabilityPart[] = [];
  for (const [key, value] of Object.entries(combined) as [StabilityDriverKey, number][]) {
    const rounded = Math.round(value * 100) / 100;
    if (Math.abs(rounded) >= 0.01) parts.push({ key, value: rounded });
  }
  const partsSum = parts.reduce((sum, p) => sum + p.value, 0);
  const clampAmt = Math.round((to - from - partsSum) * 100) / 100 || 0;
  return { from, to, parts, clamp: clampAmt };
}

function nextStability(
  prev: Ledger,
  econ: Project,
  treasury: number,
  newTechCount: number,
  techs: Record<TechId, TechState>,
  fiscal: {
    rescued: boolean;
    taken: number;
    debt: number;
    austerity?: boolean;
    /** Culture & Leisure stability gain (stage 2 step 4). */
    culture?: number;
    social?: number;
    police?: number;
    housingShortage?: number;
    crowding?: number;
    rent?: number;
    taxAnger?: number;
    taxCut?: number;
    newcomerStrain?: number;
    pollution?: number;
  } = {
    rescued: false,
    taken: 0,
    debt: 0,
  },
): { stability: number; rawParts: Record<StabilityDriverKey, number> } {
  const u = econ.unemployment;
  const price = econ.goodsRatio;
  const rawParts = emptyRawParts();
  let delta = 0;
  const add = (key: StabilityDriverKey, value: number) => {
    if (!Number.isFinite(value) || value === 0) return;
    delta += value;
    rawParts[key] += value;
  };
  const deal = dealOf(prev.policies);
  // Income decides protest risk, not job loss alone.
  const support = incomeReplacement(prev, econ, livingBasket(basketInputsOf(prev)).total);
  // Unemployed with no income support suffer heavily (72x); with full income replacement, job loss alone is mild (14x).
  const uSlope = 72 - support * 58;
  if (u > 0.09) add("unemployment", (0.09 - u) * uSlope);
  else if (u < 0.045) add("unemployment", 0.4);

  // Cheaper goods help people who can still buy them. When joblessness climbs without income
  // replacement, cheap automated goods stop masking the unemployment pain.
  const priceGain = clamp(Math.max(0, 1 - price) * 26, 0, 11);
  const keep = goodsBonusKeep(u, econ.jobs?.youthUnemployment ?? 0, support);
  if (support >= 0.3) {
    add("goods", priceGain * (1 - clamp((u - 0.1) * (1.5 - support * 0.6), 0, 0.25)) * keep);
  } else {
    add("goods", priceGain * clamp(1 - u, 0, 1) * keep);
    if (u > 0.08 && price < 0.98) add("goods", -(0.98 - price) * (u - 0.08) * 32 * (1 - support));
  }

  // Young people shut out of first jobs, and displaced desk workers, are loud — especially when income is not replaced.
  const jobs = econ.jobs;
  if (jobs) {
    const yu = jobs.youthUnemployment;
    if (yu > 0.18) {
      const yuSlope = 15 - support * 11;
      const yuCap = 5.5 - support * 3.5;
      add("youthDesk", -Math.min(yuCap, (yu - 0.18) * yuSlope));
    }
    const desk = jobs.officeJobless / Math.max(1, econ.laborForce);
    const deskSlope = 48 - support * 34;
    const deskCap = 3.8 - support * 2.5;
    add("youthDesk", -Math.min(deskCap, desk * deskSlope));
  }
  // A smaller stipend or dividend helps less; paying above the old standard adds no extra calm.
  const stipendLevel = supportLevel(stipendAmountOf(prev.policies), STIPEND_PER);
  const dividendLevel = supportLevel(dividendAmountOf(prev.policies), DIVIDEND_PER);
  if (stipendLevel > 0)
    add("programs", stipendLevel * (4.2 + (u > 0.08 ? Math.min(3.2, (u - 0.08) * 24) : 0)));
  if (dividendLevel > 0) add("programs", dividendLevel * 3.6);
  if (deal === "offramp" && !prev.policies.dividend && (econ.firmPaid?.dividend ?? 0) > 0) {
    const full = Math.max(1, programCosts(prev.population, econ.unemployed).dividend);
    add("programs", 3.6 * clamp((econ.firmPaid?.dividend ?? 0) / full, 0, 1));
  }
  if (prev.policies.ownership === "citizens" && econ.profit > 0) add("programs", 2.4);
  if (prev.policies.works) add("programs", 1.1);
  if (fiscal.culture) add("programs", fiscal.culture);
  const anyLive = TECHS.some((tech) => techs[tech.id].activeYears > 0);
  if (prev.policies.retrain && anyLive) add("programs", 1.6);
  if (deal === "offramp" && !prev.policies.retrain) add("programs", 1.2);
  if (prev.policies.wageFloor && u < 0.1) add("programs", 0.6);
  if (prev.policies.wageFloor && u > 0.16) add("programs", -1.2);
  // Stacked social programs overlap: the first ones are felt, extras add less.
  const stack = [
    prev.policies.stipend,
    prev.policies.dividend,
    prev.policies.works,
    prev.policies.retrain,
    asPublicHiring(prev.policies.publicHiring) !== "off",
    prev.policies.ownership === "citizens",
    deal === "offramp" && !prev.policies.dividend && !prev.policies.retrain,
  ].filter(Boolean).length;
  if (stack >= 5) add("programs", -3.5);
  else if (stack >= 4) add("programs", -2.4);
  else if (stack >= 3) add("programs", -0.4);
  // Brackets: the middle class and the poor feel a high tax every year; the wealthy grumble but leave instead.
  const bands = taxBrackets(prev.policies);
  if (bands.middle === "high") add("taxes", -1.2);
  if (bands.poor === "high") add("taxes", -1.6);
  if (bands.poor === "low") add("taxes", 0.4);
  if (bands.rich === "high") add("taxes", -0.5);
  // A heavy overall tax burden wears on everyone year after year once two or more brackets sit high.
  const burden = incomeRate(prev.policies);
  if (burden > 0.3) add("taxes", -Math.min(2.5, (burden - 0.3) * 90));
  if (bands.rich === "high" || bands.middle === "high" || bands.poor === "high") {
    // Sitting on a huge surplus under a high tax looks like over-collection.
    if (treasury > 400_000_000) add("taxes", -1.4);
    if (treasury > 800_000_000) add("taxes", -1.2);
  }
  if (bands.middle === "low" && !prev.policies.works && !prev.policies.stipend) add("taxes", -0.4);
  // Shops closing under a heavy commerce tax are noticed.
  if (asTaxBand(prev.policies.taxCommerce) === "high") add("taxes", -0.4);
  if (prev.policies.gates === "open" && u > 0.15) add("gates", -1.7);
  if (prev.policies.gates === "tight" && u > 0.11) add("gates", 0.8);
  const goods = (econ.automatons * AUTOMATON_OUTPUT) / Math.max(1, econ.laborForce);
  if (price >= 0.98) add("goods", clamp(goods * 1.2, 0, 2));
  if (newTechCount > 0) {
    const shock = newTechCount * (0.75 - support * 0.6) + Math.max(0, u - 0.07) * (22 * (1 - support));
    add("techShock", -Math.min(7.5 - support * 5.5, shock));
  }
  // Borrowing is not itself a grievance. People notice emergency loans only a little,
  // and they notice debt when its yearly bill eats a large share of tax revenue.
  if (fiscal.rescued) add("debtLoans", -1);
  if (fiscal.austerity) add("debtLoans", -6);
  const debtBill = (econ.spend.interest ?? 0) + (econ.spend.principal ?? 0);
  const debtBurden = econ.taxRevenue > 0 ? debtBill / econ.taxRevenue : debtBill > 0 ? 1 : 0;
  if (debtBurden > 0.3) add("debtLoans", -Math.min(4, (debtBurden - 0.3) * 10));
  if (fiscal.debt > LOAN_SIZE) {
    add("debtLoans", -Math.min(6, (fiscal.debt - LOAN_SIZE) / 150_000_000));
  }
  if (treasury < 0) add("debtLoans", -(4 + Math.min(12, -treasury / 8_000_000)));
  const prevReal = prev.realWage || prev.avgWage;
  if (econ.realWage < prevReal * 0.97) {
    const drop = 1 - econ.realWage / Math.max(1, prevReal);
    add("realWage", -Math.min(5, drop * 45 * (1 - support * 0.4)));
  }
  if (econ.realWage > prevReal * 1.04 && u < 0.12) add("realWage", 0.4);
  const infl = econ.inflation;
  if (infl > 0.035) {
    const excess = infl - 0.035;
    add("inflation", -(excess * 70 + excess * excess * 350));
  }
  if (infl < -0.01) {
    const gap = -0.01 - infl;
    add("inflation", -(gap * 35 + (u > 0.08 ? gap * 25 : 0)));
  }
  // Utilities under 100% mean outages, rationing, or garbage in the streets. The pain grows if it lasts.
  const outages = utilityShortPain(
    prev.covers ?? { power: 1, water: 1, waste: 1 },
    asShortYears(prev.shortYears),
  );
  add("outages", -outages.total);
  if (prev.crime > 22) {
    const excess = prev.crime - 22;
    add("crime", -Math.min(CRIME_PENALTY_CAP, excess * 0.09 + excess * excess * 0.0045));
  }
  // An active protest keeps dragging stability down while people are still hurting.
  // When jobs are there, or lost income is replaced, the drag is lighter so a city
  // that fixed the cause can calm down.
  if (prev.protest) {
    const eased = u <= 0.09 || support >= 0.45;
    add("protest", -(eased ? 1.5 : 5));
  }
  // Split social bundle into individual drivers for the yearly breakdown.
  if (fiscal.social !== undefined) {
    add("other", fiscal.social);
  } else {
    if (fiscal.police) add("police", fiscal.police);
    if (fiscal.housingShortage) add("housingShortage", fiscal.housingShortage);
    if (fiscal.crowding) add("crowdingRent", fiscal.crowding);
    if (fiscal.rent) add("crowdingRent", fiscal.rent);
    if (fiscal.taxAnger) add("taxes", fiscal.taxAnger);
    if (fiscal.taxCut) add("taxes", fiscal.taxCut);
    if (fiscal.newcomerStrain) add("newcomerStrain", fiscal.newcomerStrain);
    if (fiscal.pollution) add("pollution", fiscal.pollution);
  }
  // Healthy-city stability recovery: when basics are genuinely sound, a dipped city
  // gently recovers back toward 70 instead of staying stuck or bleeding down.
  const coversOk = worstCover(prev.covers ?? { power: 1, water: 1, waste: 1 }) >= 1 && outages.total === 0;
  const healthy =
    prev.stability < 70 &&
    u < 0.07 &&
    coversOk &&
    treasury >= 0 &&
    !fiscal.austerity &&
    !fiscal.rescued &&
    econ.realWage >= prevReal * 0.97;
  if (healthy) {
    add("recovery", Math.min(2, (70 - prev.stability) * 0.08));
  }
  const shock =
    newTechCount >= 3 ||
    fiscal.austerity ||
    debtBurden > 0.45 ||
    treasury < 0 ||
    infl > 0.1;
  delta = clamp(delta, shock ? -20 : -12, 8);
  return {
    stability: clamp(Math.round(prev.stability + delta), 0, 100),
    rawParts,
  };
}
