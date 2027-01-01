import { megaInflationDelta, megaPublicJobs, megaSupplyMult } from "./mega-buildings.ts";
import type { MegaState } from "./types.ts";
import type { EnergyState } from "../energy.ts";
import { programCosts, spendTotal } from "./budget.ts";
import {
  dividendAmountOf,
  policyDividendPaid,
  healthSurcharge,
  livingBasket,
  stipendAmountOf,
  sectorGoodsRatio,
  overallGoodsRatio,
  type BasketInputs,
} from "./cost-of-living.ts";
import {
  PARTICIPATION_CEILING,
  PARTICIPATION_FLOOR,
  RETRAIN_PARTICIPATION_LIFT,
  welfareTrap,
} from "./welfare.ts";
import { incomeParts } from "./books-breakdown.ts";
import {
  AI_GDP_WEIGHT,
  CITIZEN_PAYOUT,
  ENTRY_SHARE,
  HEAVY_SECTORS,
  INDUSTRY_RATE,
  INFLATION_TARGET,
  JOB_ELASTICITY,
  LEVY_TAKE,
  LOAN_SIZE,
  OFFRAMP_TAKE,
  OFFRAMP_TRAIN_SPLIT,
  OPEN_WAGE_FACTOR,
  PARTICIPATION,
  POLICE,
  PRICE_CENSUS,
  PROFIT_TAKE,
  PUBLIC_JOB_OVERHEAD,
  SECTORS,
  TECH_TAKE,
  YOUNG_ADULT_SHARE,
  YOUTH_GAP_FADE,
} from "./constants.ts";
import { homebuildCost } from "./housing.ts";
import { worksOfficeCost } from "./projects.ts";
import {
  absorption,
  blendEmployment,
  deepShareOf,
  cityAges,
  desiredSlots,
  displacedShare,
  firmOnlyShare,
  intensityOf,
  lookingCount,
  machineOutput,
  priceRatio,
  retrainRamp,
  yearForces,
} from "./jobs.ts";
import { clamp, peopleScale, sumOf, wave } from "./math.ts";
import { asCutback, cutbackSupply } from "./cutback.ts";
import {
  computeDemand,
  householdIncome,
  CIVIC_SAVE_PER_MACHINE,
  DEMAND_MODEL,
  GLUT_COOLING,
  profitPriceFactor,
  realizedUnits,
  spendingPower,
} from "./demand.ts";
import { asOwnership, asPolice, asTaxBand } from "./normalize.ts";
import { dealOf, incomeRate, taxBrackets, trainsNow } from "./policies.ts";
import { nextPriceIndex, nextWageScale, yearInflation } from "./prices.ts";
import type {
  CultureLeisure,
  DemandBook,
  DemandExtra,
  FirmPaid,
  IndustryBook,
  JobsView,
  Policies,
  Project,
  SectorDef,
  SectorId,
  SectorSnap,
  ServiceCover,
  SpendParts,
  TechId,
  TechState,
  Works,
} from "./types.ts";


/** Real stipend + dividend for a jobless person, divided by the cost-of-living basket. */
function supportRatioFor(
  books: { spend: { stipend: number; dividend: number } },
  priceLevel: number,
  pop: number,
  unemployed: number,
  policies: Policies,
  goods: { food: number; transport: number; all: number },
  living: Partial<BasketInputs> | undefined,
): number {
  const cola = Math.max(0.1, priceLevel / PRICE_CENSUS);
  const stipend = books.spend.stipend / cola / Math.max(1, unemployed);
  // Only the stipend and dividend the city itself pays count as overpaying. Profit shares from
  // citizen ownership and firm off-ramps are earnings, not a payout the player sets.
  const dividend = policyDividendPaid(books.spend.dividend, policies, pop, cola) / Math.max(1, pop);
  const basket = livingBasket({
    ...(living ?? {}),
    foodGoods: goods.food,
    transportGoods: goods.transport,
    goods: goods.all,
  }).total;
  return basket > 0 ? (stipend + dividend) / basket : 0;
}

export function project(args: {
  pop: number;
  policies: Policies;
  techs: Record<TechId, TechState>;
  year: number;
  prevEmployed: Map<SectorId, number> | null;
  prevUnemployment: number | null;
  /** When false, unemployment may jump. Statutes and new automation steps use that. */
  gentle: boolean;
  climate: number;
  serviceSpend: {
    services: number;
    interest: number;
    principal: number;
    construction: number;
    research?: number;
  };
  works: Works;
  energy?: EnergyState | null;
  oilShock?: number;
  /** Last year's cumulative price index (100 at census). */
  priceLevel?: number;
  /** Last year's nominal wage scale (1 at census). */
  wageScale?: number;
  prevInflation?: number;
  prevTechs?: Record<TechId, TechState>;
  covers?: ServiceCover;
  treasury?: number;
  /** Opening census: keep prices at 100 and inflation at the target. */
  freezePrices?: boolean;
  /** Firms' own AI this year, and last year's, for frozen hiring. */
  adoption?: Record<SectorId, number> | null;
  prevAdoption?: Record<SectorId, number> | null;
  prevYouthGap?: number;
  /** Built-up gate effect, newcomers' lag, and protest damage. */
  extra?: DemandExtra;
  /** Industry automation book (item #7). When present it drives displacement instead of the old techs. */
  industry?: IndustryBook | null;
  /** Last year's industry book, for the price trend. */
  prevIndustry?: IndustryBook | null;
  /** Automation tax collected this year, added to revenue. */
  automationTax?: number;
  /** Cost-of-living drivers other than goods prices (stage 2 step 2). Missing: census values. */
  living?: Partial<BasketInputs>;
  /** Automation subsidies and public modernization cost this year, added to spending. */
  automationSubsidies?: number;
  /** Utilities autopilot setup and yearly fees this year, census coins (scaled by prices here). */
  utilitiesAuto?: number;
  /** One-time retraining setup or restart cost this year, census coins (scaled by prices here). */
  retrainSetup?: number;
  /** Culture & Leisure yearly cost at census prices (stage 2 step 4). */
  cultureCost?: number;
  /** Completed mega-buildings yearly upkeep at census prices (stage 3 step 3). */
  megaUpkeep?: number;
  /** Active mega-buildings state (stage 3 step 3). */
  mega?: MegaState;
  /** Culture & Leisure program and benefit ramp this year, for its service jobs. */
  culture?: { mode: CultureLeisure; ramp: number };
  /**
   * Last year's closed books, for spending power (roadmap #4). Spending power follows last year's
   * household income, so profit, dividend and demand cannot loop inside one year.
   * Missing (opening census, older callers): spending power is normal.
   */
  prevHouseholds?: {
    sectors: SectorSnap[];
    spend: SpendParts;
    firmPaid?: FirmPaid;
    priceIndex: number;
    population: number;
  } | null;
}): Project {
  const gateRamp =
    args.extra?.gateRamp ??
    (args.policies.gates === "open" ? 1 : args.policies.gates === "tight" ? -1 : 0);
  const jobGate = gateRamp > 0 ? gateRamp * (args.extra?.jobRamp ?? 1) : gateRamp;
  const cutOf = (id: SectorId) => args.extra?.cut?.[id] ?? 0;
  const forces = yearForces(args.year);
  let participation = PARTICIPATION + forces.participation;
  const priorU = args.prevUnemployment;
  if (priorU != null) {
    if (priorU < 0.05) participation += 0.008;
    else if (priorU < 0.065) participation += 0.003;
    if (priorU > 0.14) participation -= 0.014;
    else if (priorU > 0.1) participation -= 0.006;
  }
  // Stage 2 step 3: no stipend participation boost. Stipend and dividend pull people out of work.
  const trapTrain = trainsNow(args.policies) ? retrainRamp(args.extra?.retrainYears ?? 99) : 0;
  const trapBasket = livingBasket({
    ...(args.living ?? {}),
    foodGoods: sectorGoodsRatio("food", args.techs, args.adoption, args.industry),
    transportGoods: sectorGoodsRatio("transport", args.techs, args.adoption, args.industry),
    goods: overallGoodsRatio(args.techs, args.adoption, args.industry),
  }).total;
  const trap = welfareTrap({
    stipend: stipendAmountOf(args.policies),
    dividend: dividendAmountOf(args.policies),
    basket: trapBasket,
    train: trapTrain,
  });
  participation -= trap.totalDrag;
  participation += gateRamp > 0 ? 0.004 * gateRamp : 0.006 * gateRamp;
  const shock = priceRatio(args.techs, args.adoption, args.industry);
  if (shock < 0.97) participation -= (0.97 - shock) * 0.03;
  if (trainsNow(args.policies)) participation += RETRAIN_PARTICIPATION_LIFT * trapTrain;
  participation = clamp(participation, PARTICIPATION_FLOOR, PARTICIPATION_CEILING);

  const ages = cityAges(args.pop, participation);
  const laborForce = Math.max(1, lookingCount(ages));
  const demand = desiredSlots(
    args.pop,
    args.policies,
    args.techs,
    args.year,
    args.climate,
    args.works,
    args.energy,
    args.adoption,
    args.extra,
    args.industry,
  );
  const wantedRaw = demand.slots;
  const wanted = Math.round(sumOf(wantedRaw) * trap.jobFinding);
  const fillCap = Math.max(0, Math.round(laborForce * (1 - forces.friction)));
  const structuralTotal = Math.min(wanted, fillCap, laborForce);
  const structuralU = (laborForce - structuralTotal) / laborForce;

  let employedTarget = structuralTotal;
  if (args.gentle && priorU != null && args.prevEmployed) {
    const sway = wave(args.year, 11.7);
    const cap = clamp(0.009 + sway * 0.007, 0.004, 0.018);
    const uStar = clamp(structuralU, priorU - cap, priorU + cap);
    employedTarget = clamp(Math.round(laborForce * (1 - uStar)), 0, laborForce);
  }
  // Fresh arrivals in the first open years join the people looking, but firms have not hired them yet.
  const unhired = Math.round((args.extra?.unhired ?? 0) * (laborForce / Math.max(1, args.pop)));
  if (unhired > 0)
    employedTarget = clamp(Math.min(employedTarget, structuralTotal) - unhired, 0, laborForce);

  const prevCounts = args.prevEmployed
    ? SECTORS.map((sector) => args.prevEmployed?.get(sector.id) ?? 0)
    : null;
  const employedCounts = blendEmployment(wantedRaw, prevCounts, structuralTotal, employedTarget);
  const employed = sumOf(employedCounts);
  const tightness = employed / laborForce;
  let factor = clamp(0.74 + tightness * 0.34, 0.66, 1.36);
  if (args.policies.wageFloor) factor = Math.max(factor, OPEN_WAGE_FACTOR * 1.08);
  const relative = factor / OPEN_WAGE_FACTOR;

  // Overqualified desk workers crowd into shops and services and push that pay down.
  const servicesIndex = SECTORS.findIndex((sector) => sector.id === "services");
  const servicesSlots = Math.max(1, wantedRaw[servicesIndex] ?? 1);
  const downPay = 1 - clamp((demand.downshift / servicesSlots) * 0.5, 0, 0.18);
  const sectors: SectorSnap[] = SECTORS.map((sector, index) => {
    const gone = displacedShare(sector, args.techs, args.adoption, args.industry);
    const humans = employedCounts[index] ?? 0;
    const automatons = gone <= 0 || gone >= 0.98 ? 0 : Math.round((humans * gone) / (1 - gone));
    const premium = 1 + deepShareOf(sector, args.techs, args.industry) * 0.28;
    const squeeze = sector.id === "services" ? downPay : 1;
    const wage =
      Math.round(
        (sector.baseWage * relative * premium * squeeze * forces.pay * (args.wageScale ?? 1)) / 100,
      ) * 100;
    const prev = args.prevEmployed?.get(sector.id);
    return {
      id: sector.id,
      employed: humans,
      wage,
      prevEmployed: prev ?? null,
      automatons,
    };
  });

  const wageBill0 = sectors.reduce((sum, sector) => sum + sector.employed * sector.wage, 0);
  const goodsRatio = priceRatio(args.techs, args.adoption, args.industry);
  const spongeFilled = SECTORS.map((_, index) => {
    const want = wantedRaw[index] ?? 0;
    const sponge = demand.sponge[index] ?? 0;
    if (sponge <= 0 || want <= 0) return 0;
    return sponge * Math.min(1, (employedCounts[index] ?? 0) / want);
  });
  const spireJobs = megaPublicJobs(args.mega);
  const publicJobs = Math.round(sumOf(spongeFilled)) + spireJobs;
  const automatons = sectors.reduce((sum, sector) => sum + sector.automatons, 0);
  // Firm cutbacks: idle machines stop counting as supply; installed machines are kept.
  const adjusted = cutbackSupply(
    asCutback(args.extra?.cutback),
    sectors.map((sector, index) => ({
      id: sector.id,
      employed: sector.employed,
      automatons: sector.automatons,
      machineEach: machineOutput(SECTORS[index]!, args.techs, args.adoption, args.industry),
      protestCut: cutOf(sector.id),
    })),
  );
  const supplyBySector = adjusted.supply;
  const cutbackBook = adjusted.book;
  // Demand curves: only what the city can buy (plus capped exports) earns revenue.
  const prevBooks = args.prevHouseholds ?? null;
  const spendPower = spendingPower(prevBooks);
  const demandBook: DemandBook = computeDemand({
    sectors: supplyBySector,
    population: args.pop,
    spendPower,
    householdIncome: prevBooks
      ? householdIncome(prevBooks) /
        Math.max(0.1, (prevBooks.priceIndex ?? PRICE_CENSUS) / PRICE_CENSUS) /
        Math.max(1, prevBooks.population)
      : undefined,
  });
  const outputUnits = realizedUnits(demandBook);
  // City services: machine output beyond the worker each machine replaced is not sold.
  // It saves cost instead, up to a modest amount per machine.
  const civicSavedUnits = demandBook.sectors
    .filter((row) => DEMAND_MODEL[row.id].civic)
    .reduce((sum, row) => {
      const src = supplyBySector.find((item) => item.id === row.id);
      const machines = Math.max(0, src?.machines ?? 0);
      return sum + CIVIC_SAVE_PER_MACHINE * Math.min(row.unsold, machines);
    }, 0);
  const prevPrice = args.priceLevel ?? PRICE_CENSUS;
  const prevWageScale = args.wageScale ?? 1;
  const priceLevel0 = prevPrice;
  function booksFor(
    wageSectors: SectorSnap[],
    wageScale: number,
    priceIndex: number,
  ): {
    avgWage: number;
    profit: number;
    taxRevenue: number;
    spend: SpendParts;
    spending: number;
    firmPaid: FirmPaid;
  } {
    const wageBill = wageSectors.reduce((sum, sector) => sum + sector.employed * sector.wage, 0);
    const avgWage = employed > 0 ? wageBill / employed : 0;
    const goods = outputUnits * avgWage * profitPriceFactor(priceIndex, wageScale);
    const profit = Math.max(0, Math.round(goods - wageBill));
    let humanBase = 0;
    let heavyBase = 0;
    let commerceBase = 0;
    for (let index = 0; index < SECTORS.length; index += 1) {
      const sector = SECTORS[index]!;
      const snap = wageSectors[index]!;
      let activity = 1;
      if (sector.id === "transport") activity *= forces.trade;
      if (sector.id === "transport") activity *= 1 + (jobGate > 0 ? 0.05 : 0.03) * jobGate;
      activity *= 1 - cutOf(sector.id);
      if (sector.id === "housing") activity *= forces.slot.housing;
      const base = snap.employed * snap.wage * activity;
      humanBase += base;
      if (HEAVY_SECTORS.has(sector.id)) heavyBase += base;
      if (sector.id === "services") commerceBase += base;
    }
    const bands = taxBrackets(args.policies);
    // Most machine profit lands with the wealthy, so their bracket sets how hard it is taxed.
    const band = bands.rich === "high" ? 1.12 : bands.rich === "low" ? 0.88 : 1;
    const ownership = asOwnership(args.policies.ownership);
    const deal = dealOf(args.policies);
    const levy = deal === "levy" ? LEVY_TAKE : 0;
    const offrampFund = deal === "offramp" ? Math.round(profit * OFFRAMP_TAKE) : 0;
    const taxableProfit = Math.max(0, profit - offrampFund);
    const techTake = TECH_TAKE[asTaxBand(args.policies.taxTech)];
    const profitTax = Math.max(
      0,
      Math.round(taxableProfit * (PROFIT_TAKE[ownership] + levy + techTake) * band),
    );
    let taxRevenue =
      Math.round(humanBase * incomeRate(args.policies)) +
      Math.round(heavyBase * INDUSTRY_RATE[asTaxBand(args.policies.taxHeavy)]) +
      Math.round(commerceBase * INDUSTRY_RATE[asTaxBand(args.policies.taxCommerce)]) +
      profitTax +
      Math.round(args.automationTax ?? 0);
    // Capital flight: a fat reserve while the wealthy are taxed hard means some of the base has already left.
    if (bands.rich === "high" && (args.treasury ?? 0) > 400_000_000) {
      const flight = (args.treasury ?? 0) > 800_000_000 ? 0.9 : 0.94;
      taxRevenue = Math.round(taxRevenue * flight);
    }
    const unemployed = Math.max(0, laborForce - employed);
    const cola = priceIndex / PRICE_CENSUS;
    const costs = programCosts(args.pop, unemployed, args.policies);
    const stipendEach = stipendAmountOf(args.policies);
    const dividendEach = dividendAmountOf(args.policies);
    // City clinics and public health cost more when the air is dirty.
    const health = 1 + healthSurcharge(args.living?.pollution ?? 100);
    let dividend = dividendEach > 0 ? Math.round(costs.dividend * cola) : 0;
    if (ownership === "citizens") dividend += Math.round(taxableProfit * CITIZEN_PAYOUT);
    const trainPay = Math.round(offrampFund * OFFRAMP_TRAIN_SPLIT);
    const firmPaid: FirmPaid = { retrain: trainPay, dividend: offrampFund - trainPay };
    const spend: SpendParts = {
      // Standing services are mostly public pay, so they rise with wages rather than with every price.
      standing: Math.round(costs.standing * Math.max(wageScale, 0.2) * health),
      stipend: stipendEach > 0 ? Math.round(costs.stipend * cola) : 0,
      dividend,
      works: args.policies.works ? Math.round(costs.works * cola) : 0,
      retrain:
        (args.policies.retrain ? Math.round(costs.retrain * cola) : 0) +
        Math.round((args.retrainSetup ?? 0) * cola),
      services: Math.round(args.serviceSpend.services * cola),
      interest: args.serviceSpend.interest,
      construction: Math.round(args.serviceSpend.construction * cola),
      principal: args.serviceSpend.principal,
      research: Math.round((args.serviceSpend.research ?? 0) * cola),
      publicJobs: Math.round(
        wageSectors.reduce(
          (sum, sector, index) => sum + (spongeFilled[index] ?? 0) * sector.wage,
          0,
        ) * PUBLIC_JOB_OVERHEAD,
      ),
      // Police are public pay too.
      police: Math.round(
        args.pop * POLICE[asPolice(args.policies.police)].perCapita * Math.max(wageScale, 0.2),
      ),
      homes: Math.round(homebuildCost(args.policies, args.pop, args.techs) * cola),
      worksOffice: Math.round(worksOfficeCost(args.policies, args.pop) * cola),
      culture: Math.round((args.cultureCost ?? 0) * cola),
      automationSubsidies: Math.round(args.automationSubsidies ?? 0),
      utilitiesAuto: Math.round((args.utilitiesAuto ?? 0) * cola),
      megaUpkeep: Math.round((args.megaUpkeep ?? 0) * cola),
      civicSavings: Math.max(
        0,
        Math.round(
          civicSavedUnits *
            avgWage *
            profitPriceFactor(priceIndex, wageScale) *
            civicSavingsKeep(
              args.treasury ?? 0,
              priceIndex,
              Math.round(costs.standing * Math.max(wageScale, 0.2)) +
                Math.round(
                  args.pop *
                    POLICE[asPolice(args.policies.police)].perCapita *
                    Math.max(wageScale, 0.2),
                ),
            ),
        ),
      ),
    };
    const spending = spendTotal(spend);
    return { avgWage, profit, taxRevenue, spend, spending, firmPaid };
  }

  const first = booksFor(sectors, prevWageScale, priceLevel0);
  const unemployment = first && employed >= 0 ? (laborForce - employed) / laborForce : 0;
  const unemployed = Math.max(0, laborForce - employed);
  let inflation = args.prevInflation ?? INFLATION_TARGET;
  let priceIndex = priceLevel0;
  let wageScale = prevWageScale;
  let pricedSectors = sectors;
  let priced = first;

  if (!args.freezePrices) {
    const covers = args.covers ?? { power: 1, water: 1, waste: 1 };
    const gap = (args.treasury ?? 0) + first.taxRevenue - first.spending;
    const moneyFinancing = gap < 0 ? Math.min(8, Math.ceil(-gap / LOAN_SIZE)) * LOAN_SIZE : 0;
    inflation = yearInflation({
      prevInflation: args.prevInflation ?? INFLATION_TARGET,
      unemployment,
      covers,
      goodsRatio,
      prevGoodsRatio: priceRatio(
        args.prevTechs ?? args.techs,
        args.prevAdoption ?? args.adoption,
        args.prevIndustry ?? args.industry,
      ),
      gdp: wageBill0 + first.profit,
      deficit: first.spending - first.taxRevenue,
      transfers: first.spend.stipend + first.spend.dividend + first.spend.works,
      moneyFinancing,
      oilShock: args.oilShock,
      supportRatio: supportRatioFor(
        first,
        priceLevel0,
        args.pop,
        unemployed,
        args.policies,
        {
          food: sectorGoodsRatio("food", args.techs, args.adoption, args.industry),
          transport: sectorGoodsRatio("transport", args.techs, args.adoption, args.industry),
          all: goodsRatio,
        },
        args.living,
      ),
    });
    // Unsold output is a glut: it cools prices, so a city that cannot sell what it makes
    // does not inflate its way into an endless debt spiral.
    {
      const glut = Math.max(0, 1 - demandBook.unitsSold);
      inflation = Math.max(-0.08, inflation - Math.min(GLUT_COOLING * glut, 0.08) + megaInflationDelta(args.mega));
      // A lasting glut in a city that can still pay its bills settles at a low price level
      // instead of sliding to the floor. A city running a deficit keeps its own price path.
      if (priceLevel0 < 70 && inflation < 0 && priced.spending <= priced.taxRevenue * 1.18) {
        inflation = Math.min(0, inflation + 0.075 * clamp((70 - priceLevel0) / 50, 0, 1));
      }
    }
    priceIndex = nextPriceIndex(priceLevel0, inflation);
    wageScale = nextWageScale(prevWageScale, inflation);
    // Prices stop at their ceiling (1,000,000). Pay cannot keep compounding past that ceiling,
    // or wages would outrun frozen prices and wipe out profit while public pay explodes.
    if (inflation > 0 && priceIndex < priceLevel0 * (1 + inflation) - 1e-9) {
      const priceLift = priceIndex / Math.max(priceLevel0, 1e-9);
      wageScale = Math.min(wageScale, prevWageScale * Math.max(1, priceLift));
    }
    const wageLift = wageScale / Math.max(prevWageScale, 1e-9);
    pricedSectors = sectors.map((sector) => ({
      ...sector,
      wage: Math.round((sector.wage * wageLift) / 100) * 100,
    }));
    priced = booksFor(pricedSectors, wageScale, priceIndex);
  }

  // Firms stop refilling the jobs AI now does. Most of those openings would have gone to young entrants.
  const scaleNow = (sector: SectorDef) =>
    sector.baseSlots * peopleScale(args.pop, JOB_ELASTICITY[sector.id]);
  let frozen = 0;
  let aiJobs = 0;
  for (const sector of SECTORS) {
    const now = firmOnlyShare(sector, args.techs, args.adoption, args.industry);
    const before = args.industry
      ? firmOnlyShare(sector, args.techs, args.prevAdoption, args.prevIndustry ?? args.industry)
      : Math.max(
          0,
          (args.prevAdoption?.[sector.id] ?? args.adoption?.[sector.id] ?? 0) -
            intensityOf(sector, args.techs),
        );
    aiJobs += scaleNow(sector) * now;
    frozen += scaleNow(sector) * Math.max(0, now - before);
  }
  const youthLooking = ages.looking.teens + Math.round(ages.looking.adults * YOUNG_ADULT_SHARE);
  const youthGap = Math.min(
    youthLooking * 0.6,
    Math.max(0, (args.prevYouthGap ?? 0) * YOUTH_GAP_FADE + frozen * ENTRY_SHARE),
  );
  const youthBase = youthLooking * clamp(unemployment * 1.8 + 0.015, 0, 0.9);
  const youthUnemployed = Math.round(
    Math.min(unemployed, youthLooking * 0.95, youthBase + youthGap),
  );
  const officeShare = demand.displaced > 0 ? demand.officeDisplaced / demand.displaced : 0;
  const officeJobless = Math.round(
    clamp(
      demand.officeDisplaced * (1 - demand.absorb) -
        demand.downshift * 0.5 -
        publicJobs * officeShare,
      0,
      unemployed * 0.5,
    ),
  );
  const output = Math.round(
    sectors.reduce((sum, sector, index) => {
      const def = SECTORS[index]!;
      const each = Math.min(
        AI_GDP_WEIGHT,
        machineOutput(def, args.techs, args.adoption, args.industry),
      );
      return sum + (sector.employed + sector.automatons * each) * def.baseWage;
    }, 0),
  );
  const jobs: JobsView = {
    youthLooking,
    youthUnemployed,
    youthUnemployment: youthLooking > 0 ? youthUnemployed / youthLooking : 0,
    aiJobs: Math.round(aiJobs),
    frozen: Math.round(frozen),
    publicJobs,
    downshift: Math.round(demand.downshift),
    officeJobless,
    output,
  };

  // Books charts (roadmap #8): split this year's tax income. Bookkeeping only.
  const incomeGateRamp =
    args.extra?.gateRamp ??
    (args.policies.gates === "open" ? 1 : args.policies.gates === "tight" ? -1 : 0);
  const income = incomeParts({
    sectors: pricedSectors,
    policies: args.policies,
    profit: priced.profit,
    automationTax: args.automationTax ?? 0,
    taxRevenue: priced.taxRevenue,
    year: args.year,
    gateRamp: incomeGateRamp,
    jobRamp: args.extra?.jobRamp ?? 1,
    cut: args.extra?.cut,
  });

  return {
    jobs,
    youthGap,
    sectors: pricedSectors,
    employed,
    laborForce,
    ages,
    unemployed,
    unemployment,
    avgWage: priced.avgWage,
    taxRevenue: priced.taxRevenue,
    spending: priced.spending,
    spend:
      (args.retrainSetup ?? 0) > 0
        ? { ...priced.spend, retrainSetup: Math.round((args.retrainSetup ?? 0) * (priceIndex / PRICE_CENSUS)) }
        : priced.spend,
    wanted,
    automatons,
    priceIndex,
    inflation,
    wageScale,
    goodsRatio,
    profit: priced.profit,
    demand: demandBook,
    cutback: cutbackBook,
    income,
    realWage: priceIndex > 0 ? priced.avgWage / (priceIndex / PRICE_CENSUS) : priced.avgWage,
    firmPaid: priced.firmPaid,
    transition: {
      laidOff: Math.round(automatons * (trainsNow(args.policies) ? 0.45 : 0.82)),
      retraining: trainsNow(args.policies)
        ? Math.round(
            automatons *
              absorption(args.techs, args.policies, args.extra?.retrainYears ?? 99, args.industry),
          )
        : 0,
      tenders: Math.round(automatons * 0.08),
    },
  };
}

/**
 * Share of automated city-service savings that stays in the treasury.
 * While the real reserve is modest, modernization savings relieve the budget.
 * Once the real reserve is already large, those savings are spent on upkeep and renewal
 * instead of piling up forever.
 */
export function civicSavingsKeep(treasury: number, priceIndex: number, operating: number): number {
  const cola = Math.max(0.2, priceIndex / PRICE_CENSUS);
  const real = Math.max(0, treasury) / cola;
  const rich = clamp((real - 800_000_000) / 2_200_000_000, 0, 1);
  // A reserve worth several years of city services is already large in nominal terms,
  // even while prices are high. Savings then go to upkeep instead of being banked.
  const years = operating > 0 ? Math.max(0, treasury) / operating : 0;
  const piled = clamp((years - 2.2) / 1.6, 0, 1);
  return 1 - Math.max(rich, piled);
}
