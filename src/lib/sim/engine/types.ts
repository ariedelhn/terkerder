import type { EnergyState, PowerKind } from "../energy.ts";
import { PROFIT_TAKE, TAX_RATES } from "./constants.ts";

export type Ownership = keyof typeof PROFIT_TAKE;

export type TaxBand = keyof typeof TAX_RATES;

/** Income-tax brackets. `tax` is the middle class, kept under its old name so older saves read as before. */
export type Bracket = "rich" | "middle" | "poor";

export type Homebuild = "off" | "some" | "big";
/** Culture & Leisure program (stage 2 step 4). */
export type CultureLeisure = "off" | "some" | "big";

export type WorksOffice = "standard" | "expanded" | "major";

export type Gates = "open" | "steady" | "tight";

export type CharterId = "census" | "safety" | "docks";

export type SectorId =
  | "housing"
  | "transport"
  | "food"
  | "energy"
  | "services"
  | "government"
  | "health"
  | "education"
  | "law"
  | "office";

export type TechId =
  | "housing"
  | "transport"
  | "food"
  | "energy"
  | "services"
  | "government"
  | "health"
  | "education"
  | "law"
  | "office";

/** How hard the city hires into health, schools, and city hall to soak up displaced workers. */
export type PublicHiring = "off" | "some" | "big";

export type Police = "low" | "normal" | "strong";

export type UnrestWave = {
  /** Year the wave broke out. Its damage counts in the years after. */
  started: number;
  /** Years of damage still to come. */
  yearsLeft: number;
  length: number;
  /** Share of shop, office, freight, and building output lost to blockades. */
  cut: number;
  /** Share of shop jobs closed by looting at the start. Shops reopen as the wave ends. */
  closed: number;
  /** The stability line that set it off. */
  line: number;
};

export type UnrestState = {
  /** Lines already crossed on the way down. A line re-arms once stability climbs back above it. */
  fired: number[];
  /** Years left before a new wave can start. */
  cooldown: number;
  wave: UnrestWave | null;
  /** Lines crossed during a cooldown: no wave, so the player has time to react. */
  calmed: number[];
  /** Lingering anger at recent tax hikes, in stability points this year. Missing on older saves. */
  taxAnger?: number;
  /**
   * Worst protest line crossed in the year just closed. Set even when the cooldown blocked a new wave,
   * so the cutscene can show the city's mood without a second round of damage. Missing on older saves.
   */
  flare?: UnrestFlare | null;
};

/** A protest-line crossing in a closed year, for the cutscene. */
export type UnrestFlare = {
  year: number;
  line: number;
  /** False when the cooldown blocked a new wave: the scene is mood only. */
  punished: boolean;
  /** The player already dismissed this year's cutscene. */
  seen?: boolean;
};

export type MigrationState = {
  /** Recent arrivals still looking for work and a home. They count as job seekers but barely as customers yet. */
  newcomers: number;
  /** People the city's homes can hold. */
  housing: number;
  /** How far the open- or tight-gates effect on hiring has built up, from -1 (tight) to 1 (open). */
  gateRamp: number;
  /** Home price index, 100 at the census. Climbs when arrivals outrun the homes built. Missing on older saves. */
  price?: number;
  /** Years in a row the gates have been open. The jobs newcomers bring arrive from the third year. */
  openYears?: number;
  /** Affordable homes reserved for low-income households (50% of city home building). Missing on older saves. */
  socialHousing?: number;
  /** Consecutive years each bracket has had a housing shortage (>1% of demand). Missing on older saves. */
  housingShortYears?: Record<Bracket, number>;
  /** Homes of each bracket's own kind; they add up to `housing`. Missing on older saves (derived on load). */
  housingTiers?: Record<Bracket, number>;
  /** Retraining centers have been set up (setup cost paid). Missing on older saves. */
  retrainBuilt?: boolean;
  /** Culture & Leisure program that has been running. Missing on older saves. */
  cultureMode?: CultureLeisure;
  /** Funded years completed for that Culture & Leisure program. Missing on older saves. */
  cultureYears?: number;
};

export type Policies = {
  /** Middle-class income tax. Older saves had one band for everyone; it fills all three brackets. */
  tax: TaxBand;
  /** Income tax on the wealthiest. Missing on older saves: same as `tax`. */
  taxRich: TaxBand;
  /** Income tax on the poor. Missing on older saves: same as `tax`. */
  taxPoor: TaxBand;
  /** Industry taxes: heavy industry and polluters, shops and commerce, tech and AI firms. Missing on older saves: mid. */
  taxHeavy: TaxBand;
  taxCommerce: TaxBand;
  taxTech: TaxBand;
  /** City home building program. Missing on older saves: off. */
  homebuild: Homebuild;
  gates: Gates;
  stipend: boolean;
  dividend: boolean;
  /** Yearly stipend per unemployed person, census coins. Missing on older saves: 11,000 when on. */
  stipendAmount?: number;
  /** Yearly dividend per resident, census coins. Missing on older saves: 1,200 when on. */
  dividendAmount?: number;
  works: boolean;
  retrain: boolean;
  wageFloor: boolean;
  /** Who receives the profit the machines create. */
  ownership: Ownership;
  /** Public jobs in health, education, and government for displaced workers. Missing on older saves. */
  publicHiring: PublicHiring;
  /** A levy on AI that firms adopt on their own. Halves their pace. Missing on older saves. */
  aiLevy: boolean;
  /**
   * What firms are asked to do about the jobs their own AI takes.
   * Missing on older saves: the levy if `aiLevy` is on, otherwise hands off.
   */
  firmDeal: FirmDeal;
  /** Police budget. Strong police shorten protest waves but cost money and a little goodwill. Missing on older saves. */
  police: Police;
  /** Public works department size: adds Build crews each year. Missing on older saves: standard. */
  worksOffice?: WorksOffice;
  /** Culture & Leisure: parks, arts, tourism. Missing on older saves: off. */
  culture?: CultureLeisure;
};

export type TechState = { on: boolean; activeYears: number };

/** Private industries: the city can only tax, stay neutral, or subsidize automation. */
export type PrivateIndustryId = "housing" | "transport" | "food" | "energy" | "services" | "office";

/** Public sectors: the city chooses directly whether to hold or modernize. */
export type PublicIndustryId = "government" | "health" | "education" | "law";

export type PrivateStance = "tax" | "neutral" | "subsidize";

export type PublicStance = "hold" | "modernize";

/**
 * Industry automation (roadmap item #7).
 * adoption: share of each industry's work done by machines, 0..1, never falls.
 * deep: the part of that share done by deep rebuilt lines (output ~10) rather than drop-in AI (~2).
 * stance / civic: chosen by the player; enacted*: in force this year. Changes bite at the next close.
 */
export type IndustryBook = {
  adoption: Record<SectorId, number>;
  deep: Record<SectorId, number>;
  stance: Record<PrivateIndustryId, PrivateStance>;
  enactedStance: Record<PrivateIndustryId, PrivateStance>;
  civic: Record<PublicIndustryId, PublicStance>;
  enactedCivic: Record<PublicIndustryId, PublicStance>;
  /** Old save that still carries player toggles; kept for side effects. */
  legacyTechs?: boolean;
};

/** Demand for one sector this year, in worker-years of goods (roadmap #4). */
export type SectorDemand = {
  id: SectorId;
  /** Produced: people + machines, after protest cuts. */
  supply: number;
  /** Local demand: need for this population, scaled by spending power. */
  demand: number;
  soldLocal: number;
  exported: number;
  unsold: number;
  /** Value earned, in worker-years: local sales after any glut discount + exports at the export price. */
  realized: number;
  /** Share of this sector's output value that was earned, 0..1. The "Sold %" badge reads this. */
  soldShare: number;
};

/** One private industry's output adjustment (firm cutbacks). */
export type SectorCutback = {
  /** Smoothed order book: share of capacity that found buyers, 0..1. */
  orders: number;
  /** Planned output as a share of capacity, 0..1. */
  use: number;
  /** Planned jobs as a share of normal hiring, 0..1. */
  jobs: number;
  /** Years in a row with a glut. */
  glutYears: number;
  /** Actual idle capacity this year, share of capacity, 0..1. */
  idle: number;
  /** Actual job cut from cutbacks this year, 0..1. */
  jobCut: number;
};

export type CutbackBook = Partial<Record<SectorId, SectorCutback>>;

/** City demand this year (roadmap #4). Missing on older saves: read as normal, 100% sold. */
export type DemandBook = {
  /** Last year's real household income per resident vs the census, clamped 0.4..1.35. */
  spendPower: number;
  /** City-wide share of output value earned, 0..1. */
  soldShare: number;
  /** City-wide share of output units sold locally or exported, 0..1. */
  unitsSold: number;
  /** Last year's real household income per resident, census coins. */
  householdIncome: number;
  /** SECTORS order. */
  sectors: SectorDemand[];
};

/**
 * Compact yearly demand record: [spendingPower, soldShare, unitsSold, ...soldShare per sector in SECTORS order].
 * Missing on years saved before demand curves existed.
 */
export type DemandYear = number[];

/** [expectedJobs, actualJobs, output, automation] for one industry. */
export type IndustryYear = [number, number, number, number];

/** Per-industry yearly snapshot, in SECTORS order. */
export type IndustryHistory = IndustryYear[];

/**
 * Where the city's income came from in one closed year (roadmap #8), in nominal coins.
 * Both views add up to that year's taxRevenue:
 * wage + heavy + commerce + profitOwnership + aiLevyTech + automationTax, and
 * rich + middle + poor + (the same business taxes).
 * Industry lines can be negative when a low industry or tech tax works as a subsidy.
 */
export type IncomeParts = {
  /** Wage income tax paid by the wealthy (38% weight of the wage base). */
  rich: number;
  /** Wage income tax paid by the middle class (47% weight). */
  middle: number;
  /** Wage income tax paid by the poor (15% weight). */
  poor: number;
  /** Wage income tax from all citizens: rich + middle + poor. */
  wage: number;
  /** Heavy industry tax (food, transport, energy). */
  heavy: number;
  /** Commerce and shops tax (services). */
  commerce: number;
  /** Profit tax from who owns the machines (firms, city, or citizens). */
  profitOwnership: number;
  /** AI levy plus the tech/AI firms tax, both charged on machine profit. */
  aiLevyTech: number;
  /** Automation tax from private industries set to "tax". */
  automationTax: number;
};

/**
 * The city's spending in one closed year, grouped into six lines (roadmap #8), nominal coins.
 * Taken from the final books after any austerity cuts; the six add up to spending.
 */
export type SpendGroups = {
  /** Standing services, police, and the public works office. */
  staff: number;
  /** Utility running costs plus autopilot fees, minus automated city-service savings. */
  utilities: number;
  /** Jobless stipend and citizen dividend. */
  support: number;
  /** Public works, retraining, public hiring, and automation subsidies. */
  jobs: number;
  /** Plant construction, home building, and energy research. */
  building: number;
  /** Loan interest and principal. */
  debt: number;
};

export type SectorSnap = {
  id: SectorId;
  employed: number;
  wage: number;
  prevEmployed: number | null;
  /** Machines that replaced workers. Each one makes ten times the goods. */
  automatons: number;
};

export type Transition = {
  /** Adults still out of the automated industries. */
  laidOff: number;
  /** People moving into the new jobs. Zero unless retraining is on. */
  retraining: number;
  /** Jobs that exist only because the machines exist. */
  tenders: number;
};

export type SpendParts = {
  standing: number;
  stipend: number;
  dividend: number;
  works: number;
  retrain: number;
  services: number;
  interest: number;
  construction: number;
  principal: number;
  /** Energy research funded this year. Missing on older saves. */
  research: number;
  /** Wages of the extra public jobs hired to soak up displaced workers. Missing on older saves. */
  publicJobs: number;
  /** Police budget. Older saves had it inside standing services. */
  police: number;
  /** City home building. Missing on older saves. */
  homes?: number;
  /** Public works office expansion. Missing on older saves. */
  worksOffice?: number;
  /** Subsidies for private automation plus public modernization programs. Missing on older saves. */
  automationSubsidies?: number;
  /** One-time retraining setup (or restart) cost, included in retrain. Missing on older saves. */
  retrainSetup?: number;
  /** Culture & Leisure yearly cost (stage 2 step 4). Missing on older saves. */
  culture?: number;
  /** Utilities autopilot setup and yearly fees. Missing on older saves. */
  utilitiesAuto?: number;
  megaUpkeep?: number;
  /**
   * Cost saved by automated city services (roadmap #4), stored as a positive number and subtracted
   * from spending. Missing on older saves: 0.
   */
  civicSavings?: number;
};

export type ServiceId = "power" | "water" | "waste";

export type MegaId = "arcology" | "fusion" | "logistics" | "spire";

export type MegaProject = {
  id: MegaId;
  years: number;
  progress: number;
  totalCost: number;
  crews: number;
  startedYear: number;
};

export type MegaState = {
  built: Record<MegaId, number>;
  active: MegaProject[];
};

/** Utilities autopilot switch chosen by the player for one utility. */
export type UtilityAutoChoice = "manual" | "auto";

/** Utilities autopilot phase in force: manual, rolling out (1 year), or live. */
export type UtilityAutoPhase = "manual" | "rolling" | "on";

export type UtilityAutoState = {
  /** Player's switch. Takes effect at the next year close. */
  choice: UtilityAutoChoice;
  /** Phase in force now. */
  phase: UtilityAutoPhase;
  /** Year the current rollout began, or null. */
  startedYear: number | null;
  /** Why the live autopilot started no build at the last close, if it wanted one. */
  paused: "crews" | "reserve" | null;
  /**
   * Power only: live, oil still burning, clean power unlocked, but the reserve is under the
   * autopilot floor, so it is holding off on clean replacement builds. Missing on older saves.
   */
  cleanHeld?: boolean;
};

/** Utilities autopilot (roadmap item #2), one switch per utility. Missing on older saves: all manual. */
export type UtilitiesAuto = Record<ServiceId, UtilityAutoState>;

export type ServicePlant = {
  plants: number;
  auto: number;
  staged: number;
  stagedAuto: boolean;
};

export type Works = Record<ServiceId, ServicePlant>;

export type ServiceCover = Record<ServiceId, number>;

export type CityLoan = {
  id: string;
  name: string;
  rate: number;
  original: number;
  balance: number;
  paid: number;
  term: number;
  payment: number;
};

export type ServiceOutlook = {
  demand: number;
  capacity: number;
  cover: number;
  nextDemand: number;
  nextCover: number;
  /** Total capacity of all in-flight projects for this service (including multi-year builds). */
  pipelineCapacity?: number;
  /** Number of projects currently queued or under construction for this service. */
  inProgress?: number;
};

export type BuildProject = {
  id: string;
  kind: ServiceId;
  powerKind?: PowerKind;
  auto: boolean;
  /** Total years of work needed (halved when Site machines is active, min 1). */
  years: number;
  /** Years of work completed so far (0 .. years). */
  progress: number;
  /** Total build cost in census coins (halved when Site machines is active). */
  totalCost: number;
  /** Build crews required per year while under construction. */
  crews: number;
  startedYear: number;
};

export type CrewsSummary = {
  available: number;
  used: number;
  over: number;
  /** Progress multiplier per year (1.0 normally; reduced by overload and active protest waves, floored at 0.25). */
  speed: number;
  /** Share of build & program speed lost to active protests this year (0 .. 0.45). */
  protestSlowdown: number;
  /** Construction cost multiplier (1.0 normally; +15% per crew over, capped at 1.9). */
  costMultiplier: number;
  breakdown: {
    base: number;
    population: number;
    works: number;
    retrain: number;
    office: number;
    techs: number;
  };
  bySource: {
    plants: number;
    rollouts: number;
    homebuild: number;
    /** Culture & Leisure setup crews. Missing on older summaries: 0. */
    culture?: number;
    mega?: number;
  };
};

/** Years each utility has been under 100% cover, counting this short year. Missing on older saves. */
export type ShortYears = Record<ServiceId, number>;

export type StabilityDriverKey =
  | "goods"
  | "programs"
  | "unemployment"
  | "youthDesk"
  | "pollution"
  | "housingShortage"
  | "crowdingRent"
  | "newcomerStrain"
  | "inflation"
  | "debtLoans"
  | "taxes"
  | "crime"
  | "outages"
  | "protest"
  | "realWage"
  | "gates"
  | "techShock"
  | "recovery"
  | "police"
  | "other";

export type StabilityPart = {
  key: StabilityDriverKey;
  /** Signed yearly stability contribution, rounded to 2 decimals. */
  value: number;
};

/** Yearly stability breakdown (roadmap #10): sum(parts) + clamp === to - from. */
export type StabilityBreakdown = {
  from: number;
  to: number;
  parts: StabilityPart[];
  /** Amount clipped by yearly caps, 0..100 bounds, and integer rounding. */
  clamp: number;
};

/** Yearly population change by driver (stage 2 step 4), in people. */
export type PopulationBreakdown = {
  from: number;
  to: number;
  parts: { key: PopulationDriverKey; value: number }[];
};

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

export type YearMark = {
  year: number;
  unemployment: number;
  avgWage: number;
  taxRevenue: number;
  spending: number;
  stability: number;
  population: number;
  treasury: number;
  employed: number;
  /** People looking for work. Missing on cities saved before ages were counted. */
  laborForce?: number;
  /** Yearly running cost of each utility. Missing on years saved before the split. */
  powerCost?: number;
  waterCost?: number;
  wasteCost?: number;
  /** 100 is the opening census. Cumulative price level. */
  priceIndex?: number;
  profit?: number;
  realWage?: number;
  /** Yearly inflation rate, e.g. 0.02 for 2%. */
  inflation?: number;
  /** Real price of imported oil, 1 at the census. */
  oilPrice?: number;
  /** Real output in census coins. Drives the expected-jobs line. Missing on older years. */
  output?: number;
  /** Unemployment among teens and people in their early twenties. */
  youthUnemployment?: number;
  /** Home price index, 100 at the census. */
  homePrice?: number;
  /** Jobs firms have handed to AI on their own. */
  aiJobs?: number;
  /** Extra public jobs filled to soak up displaced workers. */
  publicJobs?: number;
  /** Booked utility cover this year. Missing on older saved years. */
  covers?: ServiceCover;
  /** True if a protest was running or broke out. Missing on older saved years. */
  protest?: boolean;
  /**
   * Per-industry jobs, output and automation, SECTORS order.
   * Missing on years saved before industry automation existed.
   */
  industries?: IndustryHistory;
  /** Demand record for this year. Missing on years saved before demand curves existed. */
  demand?: DemandYear;
  /** Income breakdown for this year (roadmap #8). Missing on years saved before it existed. */
  income?: IncomeParts;
  /** Spending groups for this year (roadmap #8). Missing on years saved before they existed. */
  spendGroups?: SpendGroups;
  /** Housing stock: people the city's homes can hold (roadmap #9). Missing on years saved before it was recorded. */
  housing?: number;
  /** Recent arrivals still settling (roadmap #9). Missing on years saved before it was recorded. */
  newcomers?: number;
  /** Reserved affordable homes for low-income households. Missing on older saved years. */
  socialHousing?: number;
  /** Homes of each bracket's own kind that year. Missing on years saved before tiers existed. */
  housingTiers?: Record<Bracket, number>;
  /** Pollution index for this year (roadmap #10). Missing on older saved years. */
  pollution?: number;
  /** Oil plant firm output in MW for this year (roadmap #10). Missing on older saved years. */
  oilMw?: number;
  /** Crime index 0..100 for this year (roadmap #10). Missing on older saved years. */
  crime?: number;
  /** Share of lost income replaced by programs & public jobs, 0..1 (roadmap #10). Missing on older saved years. */
  incomeReplacement?: number;
  /** Cost of living per person-year, census coins (stage 2 step 2). Missing on older saved years. */
  livingBasket?: number;
  /** Real stipend + dividend for a jobless person, census coins a year (stage 2 step 2). Missing on older saved years. */
  joblessSupport?: number;
  /** Yearly stability driver breakdown (roadmap #10). Missing on opening census and older saved years. */
  stabilityBreakdown?: StabilityBreakdown;
  /** Yearly population change by driver (stage 2 step 4). Missing on opening census and older saved years. */
  populationBreakdown?: PopulationBreakdown;
};

export type AiState = {
  /** Share of each sector's jobs firms have handed to AI on their own, 0 up to that sector's ceiling. */
  adoption: Record<SectorId, number>;
  /** Young entrants shut out because firms stopped refilling jobs. Fades as those cohorts age. */
  youthGap: number;
};

export type JobsView = {
  /** Teens and people in their early twenties who are looking for work. */
  youthLooking: number;
  youthUnemployed: number;
  youthUnemployment: number;
  /** Jobs firms have handed to AI on their own, at today's city size. */
  aiJobs: number;
  /** Positions that came open this year and were not refilled because AI took the work. */
  frozen: number;
  /** Extra public jobs filled in health, education, and government. */
  publicJobs: number;
  /** Displaced office workers who took lower-paid service and shop work. */
  downshift: number;
  /** Displaced office workers still without work. They are louder than most. */
  officeJobless: number;
  /** Real output in census coins. */
  output: number;
};

export type FirmDeal = "handsOff" | "levy" | "offramp";

export type FirmPaid = { retrain: number; dividend: number };

export type JobsGap = { expected: number; actual: number; gap: number; elasticity: number };

export type AgeId = "children" | "teens" | "adults" | "seniors";

export type Ages = Record<AgeId, number> & {
  looking: Record<AgeId, number>;
};

export type StatuteEvent = {
  year: number;
  label: string;
};

export type Ledger = {
  version: 1;
  year: number;
  population: number;
  treasury: number;
  stability: number;
  unemployment: number;
  avgWage: number;
  taxRevenue: number;
  spending: number;
  spend: SpendParts;
  employed: number;
  laborForce: number;
  ages: Ages;
  sectors: SectorSnap[];
  policies: Policies;
  techs: Record<TechId, TechState>;
  works: Works;
  /** Utility and power plants currently queued or under construction. Missing on older saves. */
  projects?: BuildProject[];
  /** Power plant mix, energy research, and the oil price. */
  energy: EnergyState;
  /** AI that firms adopt on their own, and the young people it shuts out. */
  ai: AiState;
  /** Industry automation levels and stances. Missing on older saves: rebuilt on load. */
  industry?: IndustryBook;
  /** Utilities autopilot per utility. Missing on older saves: all manual. */
  utilitiesAuto?: UtilitiesAuto;
  /** Demand and spending power this year (roadmap #4). Missing on older saves: read as normal. */
  demand?: DemandBook;
  /** Firm output adjustment per private industry. Missing on older saves: full output. */
  cutback?: CutbackBook;
  mega?: MegaState;
  /** Automation tax collected from taxed private industries this year. Missing on older saves. */
  automationTax?: number;
  /** Income breakdown for the latest closed year (roadmap #8). Missing on older saves. */
  income?: IncomeParts;
  /** This year's AI and labor detail: youth jobless, frozen hiring, public jobs, downshift. */
  jobs: JobsView;
  /** Protest waves: lines crossed, the cooldown, and any wave still hurting business. */
  unrest: UnrestState;
  /** Newcomers still settling in, and how many people the city's homes hold. */
  migration: MigrationState;
  /** 100 at the opening census. Cumulative price level. */
  priceIndex: number;
  /** Yearly inflation rate, e.g. 0.02 for 2%. */
  inflation: number;
  /** Nominal wage scale vs the census. Lags the price level. */
  wageScale: number;
  /** Profit left after wages. Taxed, or paid out, depending on ownership. */
  profit: number;
  /** Machine profit firms spent on retraining and a dividend. Not city spending. */
  firmPaid?: FirmPaid;
  /** Nominal wage divided by the price index / 100. What a paycheck buys. */
  realWage: number;
  transition: Transition;
  loans: CityLoan[];
  debt: number;
  crime: number;
  protest: boolean;
  covers: ServiceCover;
  /** Years each utility has been under 100% cover. Missing on older saves. */
  shortYears?: ShortYears;
  /** Share of lost income replaced in the latest closed year, 0..1 (roadmap #10). Missing on older saves. */
  incomeReplacement?: number;
  /** Cost of living per person-year in the latest closed year, census coins (stage 2 step 2). Missing on older saves. */
  livingBasket?: number;
  /** Real stipend + dividend for a jobless person in the latest closed year, census coins (stage 2 step 2). */
  joblessSupport?: number;
  /** Latest closed year's stability driver breakdown (roadmap #10). Missing on opening census and older saves. */
  stabilityBreakdown?: StabilityBreakdown;
  /** Yearly population change by driver (stage 2 step 4). Missing on older saves. */
  populationBreakdown?: PopulationBreakdown;
  bulletin: string;
  hasClosedYear: boolean;
  deltas: {
    unemployment: number | null;
    avgWage: number | null;
    taxRevenue: number | null;
    stability: number | null;
  };
  /** Closed years, including the opening census. */
  history: YearMark[];
  /** Statutes on the year they took effect, not the year they were switched. */
  events: StatuteEvent[];
  /** Rules that produced the current year's books. Edits stay on `policies` until the next close. */
  enacted: Policies;
  enactedTech: Record<TechId, boolean>;
  /**
   * City carried forward under the statutes from before the latest change.
   * Null until a statute actually takes effect.
   */
  shadow: Ledger | null;
  /** KPI path of `shadow`, one mark per year since the latest statute. */
  pace: YearMark[] | null;
};

export type SectorDef = {
  id: SectorId;
  name: string;
  detail: string;
  baseSlots: number;
  baseWage: number;
  exposure: number;
  tech: TechId;
};

export type YearForces = {
  slot: Record<SectorId, number>;
  participation: number;
  friction: number;
  migration: number;
  trade: number;
  pay: number;
};

export type Project = {
  sectors: SectorSnap[];
  employed: number;
  laborForce: number;
  ages: Ages;
  unemployed: number;
  unemployment: number;
  avgWage: number;
  taxRevenue: number;
  spending: number;
  spend: SpendParts;
  wanted: number;
  automatons: number;
  priceIndex: number;
  inflation: number;
  wageScale: number;
  /** Automation abundance, 1 at the census. Used as a disinflationary force, not the CPI. */
  goodsRatio: number;
  profit: number;
  /** Demand and spending power computed for this year (roadmap #4). */
  demand: DemandBook;
  /** Firm output adjustment after this year (idle capacity, job cuts). */
  cutback?: CutbackBook;
  /** Income breakdown for this year (roadmap #8). */
  income: IncomeParts;
  realWage: number;
  firmPaid: FirmPaid;
  transition: Transition;
  jobs: JobsView;
  youthGap: number;
};

export type PriceDrivers = {
  prevInflation: number;
  unemployment: number;
  covers: ServiceCover;
  goodsRatio: number;
  prevGoodsRatio: number;
  gdp: number;
  deficit: number;
  transfers: number;
  moneyFinancing: number;
  /** Inflation pushed by imported oil prices. */
  oilShock?: number;
  /** Support for a jobless person (stipend + dividend) divided by the cost of living. Above 1 adds inflation. */
  supportRatio?: number;
};

export type DemandExtra = {
  /** Built-up gate effect, -1 to 1. Defaults to the full effect of the current gates. */
  gateRamp?: number;
  /** Residents who create jobs this year: settled people plus a part of the newcomers. */
  demandPop?: number;
  /** Protest blockades: share of output lost by sector. */
  cut?: Partial<Record<SectorId, number>>;
  /** Share of shop jobs closed by looting. */
  closed?: number;
  /** Years retraining has been in force, for the three-year ramp. */
  retrainYears?: number;
  /** Share of the open-gates hiring boost that has arrived: none in the first two open years. */
  jobRamp?: number;
  /** Years the wealthy have been taxed high: investors leave a little more each year. */
  richYears?: number;
  /** Newcomers in the first two open years: they look for work but no one hires them yet. */
  unhired?: number;
  /** Temporary construction jobs created by active utility/power builds. */
  constructionJobs?: number;
  /** Share of retraining and public-hiring pace lost to active protests (0 .. 0.45). */
  programSlowdown?: number;
  /** Prior year's crime index (0..100). High crime (>20) slows private job creation. */
  crime?: number;
  /** Culture & Leisure program and benefit ramp this year (stage 2 step 4). */
  culture?: { mode: CultureLeisure; ramp: number };
  /** Firm output adjustment planned for this year. Missing: no cutbacks. */
  cutback?: CutbackBook;
};

export type Demand = {
  slots: number[];
  /** Public jobs added to each sector by the public hiring lever. */
  sponge: number[];
  displaced: number;
  officeDisplaced: number;
  downshift: number;
  absorb: number;
};

export type TrailInput = Omit<
  Ledger,
  | "history"
  | "events"
  | "enacted"
  | "enactedTech"
  | "shadow"
  | "pace"
  | "ages"
  | "works"
  | "loans"
  | "debt"
  | "crime"
  | "protest"
  | "covers"
  | "inflation"
  | "wageScale"
  | "energy"
  | "ai"
  | "jobs"
  | "unrest"
  | "migration"
> &
  Partial<
    Pick<
      Ledger,
      | "history"
      | "events"
      | "enacted"
      | "enactedTech"
      | "shadow"
      | "pace"
      | "ages"
      | "works"
      | "loans"
      | "debt"
      | "crime"
      | "protest"
      | "covers"
      | "inflation"
      | "wageScale"
      | "energy"
      | "ai"
      | "jobs"
      | "unrest"
      | "migration"
    >
  >;
