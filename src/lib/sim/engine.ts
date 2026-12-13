import {
  formatInt,
  formatMarks,
  formatPct,
  stabilityWord,
} from "./format.ts";
import {
  asEnergy,
  buildCost as powerBuildCost,
  commitFleet,
  freshEnergy,
  fuelBill,
  kindUnlocked,
  nextOilPrice,
  oilInflation,
  oilShare,
  plantMw,
  retireFleet,
  retireTarget,
  powerCapacity,
  powerJobs,
  powerUpkeep,
  researchBill,
  researchDef,
  stageRoom,
  tickResearch,
  upkeepFactor,
  worksFactor,
  chooseResearch,
  POWER_TYPES,
  type EnergyState,
  type PowerKind,
  type ResearchId,
} from "./energy.ts";

export type { EnergyState, PowerKind, ResearchId } from "./energy.ts";

export const BASE_POP = 72_000;
export const PARTICIPATION = 0.6;
/** Standing services per resident, not counting police (330 at the normal level). */
export const STANDING_PER_CAPITA = 4_870;
export const STIPEND_PER = 11_000;
export const DIVIDEND_PER = 1_200;
export const WORKS_AT_BASE = 26_000_000;
export const RETRAIN_AT_BASE = 18_000_000;
export const OPEN_TREASURY = 84_000_000;
export const OPEN_STABILITY = 72;
/** Census inflation, and the rate a balanced city tends toward. */
export const INFLATION_TARGET = 0.02;
/** Opening price level. The index is cumulative and starts here. */
export const PRICE_CENSUS = 100;
/** Share of this year's inflation that shows up in nominal pay the same year.
 * Near the 2% target most of the rise is passed through; high inflation still erodes real pay. */
export const WAGE_PASS_THROUGH = 0.85;
/** One machine produces this many human-years of goods. */
export const AUTOMATON_OUTPUT = 10;
/**
 * AI that firms adopt on their own is a drop-in replacement for a worker, not a rebuilt line:
 * each job it takes makes about twice the goods, not ten times.
 */
export const FIRM_AI_OUTPUT = 2;
/** Tax collected on machine profits, by who owns them. */
export const PROFIT_TAKE = { firms: 0.12, city: 0.42, citizens: 0.55 } as const;
/** Share of machine profits paid to residents when they own the machines. */
export const CITIZEN_PAYOUT = 0.45;

export type Ownership = keyof typeof PROFIT_TAKE;

export const OWNERSHIP_IDS: readonly Ownership[] = ["firms", "city", "citizens"];

/** Missing or damaged ownership falls back to firms so the books stay numeric. */
export function asOwnership(value: unknown): Ownership {
  return value === "city" || value === "citizens" || value === "firms" ? value : "firms";
}

export const TAX_RATES = { low: 0.22, mid: 0.26, high: 0.31 } as const;

export type TaxBand = keyof typeof TAX_RATES;

export const TAX_IDS: readonly TaxBand[] = ["low", "mid", "high"];

export function asTaxBand(value: unknown, fallback: TaxBand = "mid"): TaxBand {
  return value === "low" || value === "mid" || value === "high" ? value : fallback;
}

/** Income-tax brackets. `tax` is the middle class, kept under its old name so older saves read as before. */
export type Bracket = "rich" | "middle" | "poor";
/** Share of the wage base each bracket earns. All three at the same band give the old single rate. */
export const BRACKET_WEIGHT: Record<Bracket, number> = { rich: 0.38, middle: 0.47, poor: 0.15 };
export const BRACKET_RATES: Record<Bracket, Record<TaxBand, number>> = {
  rich: { low: 0.21, mid: 0.26, high: 0.34 },
  middle: { low: 0.22, mid: 0.26, high: 0.31 },
  poor: { low: 0.2, mid: 0.26, high: 0.29 },
};
/** Stability points of anger per band step raised, in the year it bites. Fades by TAX_ANGER_FADE a year. */
export const TAX_HIKE_ANGER = {
  rich: 0.8,
  middle: 3,
  poor: 3.5,
  heavy: 0.5,
  commerce: 1,
  tech: 0.4,
} as const;
export const TAX_ANGER_FADE = 0.45;
/** Small one-time goodwill per band step cut. People punish hikes more than they reward cuts. */
export const TAX_CUT_BUMP = 0.4;
/** Industry surcharges on that industry's wage base (heavy, commerce) or on machine profit (tech). */
export const INDUSTRY_RATE: Record<TaxBand, number> = { low: -0.02, mid: 0, high: 0.04 };
export const TECH_TAKE: Record<TaxBand, number> = { low: -0.03, mid: 0, high: 0.04 };
/** Heavy industry: factories, freight yards, and power plants. */
export const HEAVY_SECTORS: ReadonlySet<string> = new Set(["food", "transport", "energy"]);

export type Homebuild = "off" | "some" | "big";
export const HOMEBUILD_IDS: readonly Homebuild[] = ["off", "some", "big"];
export function asHomebuild(value: unknown): Homebuild {
  return value === "some" || value === "big" ? value : "off";
}
/** Extra homes a year as a share of the stock, and yearly cost at census prices, before automation. */
export const HOMEBUILD: Record<Exclude<Homebuild, "off">, { build: number; cost: number; jobs: number }> = {
  some: { build: 0.007, cost: 20_000_000, jobs: 500 },
  big: { build: 0.014, cost: 42_000_000, jobs: 1000 },
};
/** Prefab and robot builders: faster and cheaper home building when site machines are on. */
export const AUTO_BUILD_SPEED = 1.5;
export const AUTO_BUILD_COST = 0.55;

export function taxBrackets(policies: Pick<Policies, "tax"> & Partial<Pick<Policies, "taxRich" | "taxPoor">>): Record<Bracket, TaxBand> {
  const middle = asTaxBand(policies.tax);
  return { rich: asTaxBand(policies.taxRich, middle), middle, poor: asTaxBand(policies.taxPoor, middle) };
}

/** Income tax on wages: the weighted mix of the three brackets. */
export function incomeRate(policies: Pick<Policies, "tax"> & Partial<Pick<Policies, "taxRich" | "taxPoor">>): number {
  const bands = taxBrackets(policies);
  return (Object.keys(BRACKET_WEIGHT) as Bracket[]).reduce(
    (sum, id) => sum + BRACKET_WEIGHT[id] * BRACKET_RATES[id][bands[id]],
    0,
  );
}

const BAND_RANK: Record<TaxBand, number> = { low: 0, mid: 1, high: 2 };

/** Anger points from this year's hikes, and goodwill from cuts, comparing the rules in force with the new ones. */
export function taxChange(prev: Policies, next: Policies): { anger: number; cut: number } {
  const a = taxBrackets(prev);
  const b = taxBrackets(next);
  let anger = 0;
  let cut = 0;
  const steps: [keyof typeof TAX_HIKE_ANGER, TaxBand, TaxBand][] = [
    ["rich", a.rich, b.rich],
    ["middle", a.middle, b.middle],
    ["poor", a.poor, b.poor],
    ["heavy", asTaxBand(prev.taxHeavy), asTaxBand(next.taxHeavy)],
    ["commerce", asTaxBand(prev.taxCommerce), asTaxBand(next.taxCommerce)],
    ["tech", asTaxBand(prev.taxTech), asTaxBand(next.taxTech)],
  ];
  for (const [id, from, to] of steps) {
    const move = BAND_RANK[to] - BAND_RANK[from];
    if (move > 0) anger += move * TAX_HIKE_ANGER[id];
    if (move < 0) cut += -move * TAX_CUT_BUMP;
  }
  return { anger, cut: Math.min(1.5, cut) };
}

/** Rent pain: stability lost a year once home prices run past 8% above the census. */
export function rentPain(price: number): number {
  return clamp((price - 106) * 0.15, 0, 5);
}

export function homePrice(state: { migration?: MigrationState }): number {
  return state.migration?.price ?? 100;
}

const HEAVY_CENSUS = 9_000;

/**
 * Pollution index, 100 at the census: heavy industry (crews, and machines at half weight) plus the oil share of the grid.
 * A high heavy-industry tax cleans it up; a low one lets it grow.
 */
export function pollutionIndex(state: {
  sectors: readonly { id: string; employed: number; automatons: number }[];
  energy?: EnergyState | null;
  policies: Partial<Pick<Policies, "taxHeavy">>;
  covers?: Partial<ServiceCover> | null;
}): number {
  let activity = 0;
  for (const row of state.sectors) {
    if (HEAVY_SECTORS.has(row.id)) activity += row.employed + row.automatons * 0.5;
  }
  const census = heavyCensus();
  const oil = state.energy ? oilShare(state.energy) : 1;
  const band = asTaxBand(state.policies.taxHeavy);
  const factor = band === "high" ? 0.8 : band === "low" ? 1.12 : 1;
  // Uncollected waste piles up and fouls the air: 80% cover raises pollution about 12%.
  const waste = state.covers?.waste ?? 1;
  const trash = waste < 1 ? 1 + (1 - waste) * 0.6 : 1;
  return Math.round(100 * (0.7 * (activity / census) + 0.3 * oil) * factor * trash);
}

let heavyCensusCache = 0;
function heavyCensus(): number {
  if (heavyCensusCache > 0) return heavyCensusCache;
  const total = SECTORS.filter((sector) => HEAVY_SECTORS.has(sector.id)).reduce((sum, sector) => sum + sector.baseSlots, 0);
  heavyCensusCache = total > 0 ? total : HEAVY_CENSUS;
  return heavyCensusCache;
}

/** Yearly stability from air quality: cleaner than the census helps a little, dirtier hurts. */
export function pollutionMood(pollution: number): number {
  return clamp((105 - pollution) * 0.03, -1.2, 1.2);
}

/** Yearly stability lost to newcomers still without work or a home, plus the first open years' strain. */
export function newcomerStrain(migration: MigrationState, population: number, gatesOpen: boolean): number {
  const share = migration.newcomers / Math.max(1, population);
  const early = gatesOpen && (migration.openYears ?? 0) <= 2 ? 1.5 : 0;
  return Math.min(3.5, share * 150) + early;
}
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

export const PUBLIC_HIRING_IDS: readonly PublicHiring[] = ["off", "some", "big"];

export function asPublicHiring(value: unknown): PublicHiring {
  return value === "some" || value === "big" ? value : "off";
}

export type Police = "low" | "normal" | "strong";

export const POLICE_IDS: readonly Police[] = ["low", "normal", "strong"];

export function asPolice(value: unknown): Police {
  return value === "low" || value === "strong" ? value : "normal";
}

/**
 * Police budget per resident (census pay), and how each level changes a protest wave.
 * Normal police are already part of the old standing-services cost, so a normal city pays the same as before.
 */
export const POLICE: Record<Police, { perCapita: number; damage: number; shorten: number; crime: number; stability: number }> = {
  low: { perCapita: 170, damage: 1.3, shorten: -1, crime: 1.2, stability: 0 },
  normal: { perCapita: 330, damage: 1, shorten: 0, crime: 1, stability: 0 },
  strong: { perCapita: 660, damage: 0.6, shorten: 1, crime: 0.85, stability: -0.4 },
};

/** Protest waves start each time stability falls past another of these lines. */
export const UNREST_START = 70;
export const UNREST_STEP = 5;
export const UNREST_LINES: readonly number[] = Array.from({ length: UNREST_START / UNREST_STEP }, (_, i) => UNREST_START - i * UNREST_STEP);
/** Years after a wave starts when no new wave can start. */
export const UNREST_COOLDOWN = 2;
/** One-time stability cost when a wave breaks out. */
export const UNREST_HIT = 2;
/** Shops and offices take the road blockades; so do freight and building sites. */
export const BLOCKADE_SECTORS: ReadonlySet<SectorId> = new Set<SectorId>(["services", "office", "food", "transport", "housing"]);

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
};

/** Share of recent arrivals who settle into work and a home each year. */
export const SETTLE_RATE = 0.5;
/** Unsettled newcomers spend and create jobs at 40% of a settled resident. */
export const NEWCOMER_DEMAND_GAP = 0.6;
/** How fast the gates' hiring effect builds or fades per year. */
export const GATE_RAMP_STEP = 0.5;
/** Births minus deaths: growth above this is people arriving. */
const NATURAL_GROWTH = 0.0035;
/** Homes for this share more people than live in the city at the census. */
const OPEN_HOUSING_SLACK = 1.025;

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
};

export type TechState = { on: boolean; activeYears: number };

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
};

export type ServiceId = "power" | "water" | "waste";

export type ServicePlant = {
  plants: number;
  auto: number;
  staged: number;
  stagedAuto: boolean;
};

export type Works = Record<ServiceId, ServicePlant>;

export type ServiceCover = Record<ServiceId, number>;

export const LOAN_SIZE = 80_000_000;
export const LOAN_RATE = 0.07;
export const LOAN_STEP = 0.005;
export const LOAN_TERM = 10;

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

/** Crew on one staffed plant. Automated plants keep a tenth of that. */
export const PLANT_CREW: Record<ServiceId, number> = {
  power: 48,
  water: 36,
  waste: 42,
};
export const AUTO_JOB_SHARE = 0.1;
export const AUTO_COST_SHARE = 0.5;

export const SERVICES: readonly {
  id: ServiceId;
  name: string;
  unit: string;
  perResident: number;
  perJob: number;
  plant: number;
  opening: number;
  buildCost: number;
  yearlyCost: number;
  detail: string;
}[] = [
  {
    id: "power",
    name: "Power",
    unit: "MW",
    perResident: 0.00155,
    perJob: 0.00105,
    plant: 55,
    opening: 4,
    buildCost: 96_000_000,
    yearlyCost: 4_200_000,
    detail: "A shortfall cuts shifts. A staffed plant hires a crew. An automated one hires about a tenth of that.",
  },
  {
    id: "water",
    name: "Water",
    unit: "ML",
    perResident: 0.00018,
    perJob: 0.00004,
    plant: 5.5,
    opening: 3,
    buildCost: 72_000_000,
    yearlyCost: 3_000_000,
    detail: "A shortfall slows arrivals. A staffed works hires a crew. Automation keeps a tenth of those jobs.",
  },
  {
    id: "waste",
    name: "Waste",
    unit: "t",
    perResident: 0.00105,
    perJob: 0.00032,
    plant: 32,
    opening: 3,
    buildCost: 64_000_000,
    yearlyCost: 2_600_000,
    detail: "Overflow brings protests. A staffed plant hires a crew. An automated plant costs half as much to run.",
  },
];

export function openingWorks(): Works {
  return {
    power: { plants: 4, auto: 0, staged: 0, stagedAuto: false },
    water: { plants: 3, auto: 0, staged: 0, stagedAuto: false },
    waste: { plants: 3, auto: 0, staged: 0, stagedAuto: false },
  };
}

export function asPlant(raw: Partial<ServicePlant> | undefined, fallback?: ServicePlant): ServicePlant {
  const base = fallback ?? { plants: 0, auto: 0, staged: 0, stagedAuto: false };
  return {
    plants: typeof raw?.plants === "number" ? raw.plants : base.plants,
    auto: typeof raw?.auto === "number" ? raw.auto : 0,
    staged: typeof raw?.staged === "number" ? raw.staged : 0,
    stagedAuto: raw?.stagedAuto === true,
  };
}

export function plantUnits(plant: ServicePlant): number {
  return plant.plants + plant.auto;
}

export function plantJobs(id: ServiceId, plant: ServicePlant, energy?: EnergyState | null): number {
  if (id === "power" && energy) return powerJobs(energy);
  const crew = PLANT_CREW[id];
  return Math.round(plant.plants * crew + plant.auto * crew * AUTO_JOB_SHARE);
}

export function utilityJobs(works: Works, energy?: EnergyState | null): number {
  return SERVICES.reduce((sum, def) => sum + plantJobs(def.id, asPlant(works[def.id]), energy), 0);
}

/** Fixed yearly payment on a fully amortizing loan. */
export function loanPayment(principal: number, rate: number, years: number): number {
  if (principal <= 0 || years <= 0) return 0;
  if (rate <= 0) return Math.round(principal / years);
  const growth = (1 + rate) ** years;
  return Math.round((principal * rate * growth) / (growth - 1));
}

export function nextLoanRate(openLoans: number): number {
  const raw = LOAN_RATE + Math.max(0, openLoans) * LOAN_STEP;
  return Math.round(raw * 10000) / 10000;
}

/** A, B, … Z, then AA, AB, and so on, so names never collide. */
export function loanLetters(index: number): string {
  let n = index;
  let name = "";
  do {
    name = String.fromCharCode(65 + (n % 26)) + name;
    n = Math.floor(n / 26) - 1;
  } while (n >= 0);
  return name;
}

function loanName(loans: CityLoan[]): string {
  const used = new Set(loans.map((loan) => loan.name));
  let index = 0;
  while (used.has(loanLetters(index))) index += 1;
  return loanLetters(index);
}

export function makeLoan(loans: CityLoan[], principal = LOAN_SIZE): CityLoan {
  const rate = nextLoanRate(loans.length);
  return {
    id: `loan-${Date.now()}-${loans.length}`,
    name: loanName(loans),
    rate,
    original: principal,
    balance: principal,
    paid: 0,
    term: LOAN_TERM,
    payment: loanPayment(principal, rate, LOAN_TERM),
  };
}

export function debtOf(loans: CityLoan[]): number {
  return loans.reduce((sum, loan) => sum + loan.balance, 0);
}

/** This year's bill. The last year clears whatever rounding is left. */
export function dueThisYear(loan: CityLoan): { interest: number; principal: number } {
  const yearsLeft = loan.term - loan.paid;
  if (yearsLeft <= 0 || loan.balance <= 0) return { interest: 0, principal: 0 };
  const interest = Math.round(loan.balance * loan.rate);
  if (yearsLeft === 1) return { interest, principal: loan.balance };
  const principal = Math.min(loan.balance, Math.max(0, loan.payment - interest));
  return { interest, principal };
}

export function interestRemaining(loan: CityLoan): number {
  let balance = loan.balance;
  let left = loan.term - loan.paid;
  let interest = 0;
  while (left > 0 && balance > 0) {
    const due =
      left === 1
        ? { interest: Math.round(balance * loan.rate), principal: balance }
        : {
            interest: Math.round(balance * loan.rate),
            principal: Math.min(balance, Math.max(0, loan.payment - Math.round(balance * loan.rate))),
          };
    interest += due.interest;
    balance -= due.principal;
    left -= 1;
  }
  return interest;
}

export function serviceLoans(loans: CityLoan[]): { interest: number; principal: number; loans: CityLoan[] } {
  let interest = 0;
  let principal = 0;
  const next: CityLoan[] = [];
  for (const loan of loans) {
    const due = dueThisYear(loan);
    interest += due.interest;
    principal += due.principal;
    const balance = loan.balance - due.principal;
    if (balance > 1 && loan.paid + 1 < loan.term) {
      next.push({ ...loan, balance, paid: loan.paid + 1 });
    }
  }
  return { interest, principal, loans: next };
}

export function serviceDemand(id: ServiceId, pop: number, jobs: number, year = 1, machines = 0): number {
  const def = SERVICES.find((item) => item.id === id)!;
  const appetite = 1 + Math.max(0, year - 1) * 0.012;
  const machine =
    id === "power" ? machines * 0.014 : id === "water" ? machines * 0.00028 : machines * 0.0015;
  return (def.perResident * pop + def.perJob * jobs + machine) * appetite;
}

export function serviceCapacity(id: ServiceId, plants: number): number {
  const def = SERVICES.find((item) => item.id === id)!;
  return def.plant * plants;
}

/** Built capacity. Power depends on the plant mix and research; water and waste on research. */
export function capacityOf(id: ServiceId, works: Works, energy?: EnergyState | null): number {
  if (id === "power" && energy) return powerCapacity(energy);
  return serviceCapacity(id, plantUnits(asPlant(works[id]))) * (id === "power" ? 1 : worksFactor(energy));
}

/** Capacity one staged plant (or batch) adds next year. */
export function stagedCapacity(id: ServiceId, works: Works, energy?: EnergyState | null): number {
  const plant = asPlant(works[id]);
  if (id === "power" && energy) {
    const target = energy.retire > 0 ? retireTarget(energy) : null;
    const lost = target ? plantMw(energy, "oil", target.auto) : 0;
    const added = plant.staged > 0 ? plant.staged * plantMw(energy, energy.stagedKind, plant.stagedAuto) : 0;
    return added - lost;
  }
  if (plant.staged <= 0) return 0;
  return serviceCapacity(id, 1) * (id === "power" ? 1 : worksFactor(energy));
}

export function serviceCover(id: ServiceId, pop: number, jobs: number, plants: number, year = 1, machines = 0): number {
  const demand = serviceDemand(id, pop, jobs, year, machines);
  if (demand <= 0) return 1;
  return serviceCapacity(id, plants) / demand;
}

function coverFrom(id: ServiceId, capacity: number, pop: number, jobs: number, year: number, machines: number): number {
  const demand = serviceDemand(id, pop, jobs, year, machines);
  if (demand <= 0) return 1;
  return capacity / demand;
}

export function coverOf(
  pop: number,
  jobs: number,
  works: Works,
  year = 1,
  machines = 0,
  energy?: EnergyState | null,
): ServiceCover {
  return {
    power: coverFrom("power", capacityOf("power", works, energy), pop, jobs, year, machines),
    water: coverFrom("water", capacityOf("water", works, energy), pop, jobs, year, machines),
    waste: coverFrom("waste", capacityOf("waste", works, energy), pop, jobs, year, machines),
  };
}

export type ServiceOutlook = {
  demand: number;
  capacity: number;
  cover: number;
  nextDemand: number;
  nextCover: number;
};

/** This year's use, and next year's coverage if no new plant opens. */
export function serviceOutlook(state: Ledger, id: ServiceId): ServiceOutlook {
  const machines = machineCount(state);
  const demand = serviceDemand(id, state.population, state.employed, state.year, machines);
  const energy = state.energy ?? null;
  const capacity = capacityOf(id, state.works, energy);
  const cover = demand <= 0 ? 1 : capacity / demand;
  const nextPop = nextPopulation(state);
  const nextJobs = Math.round(state.employed * (nextPop / Math.max(1, state.population)));
  const nextDemand = serviceDemand(id, nextPop, nextJobs, state.year + 1, machines + stagedMachines(state));
  const nextCapacity = capacity + stagedCapacity(id, state.works, energy);
  const nextCover = nextDemand <= 0 ? 1 : nextCapacity / nextDemand;
  return { demand, capacity, cover, nextDemand, nextCover };
}

export function crimeIndex(unemployment: number, worstCover: number, needsMet = true): number {
  const fromJobs = Math.max(0, unemployment - 0.04) * 220;
  const fromShortage = Math.max(0, 1 - worstCover) * 55;
  const fromNeed = !needsMet && unemployment > 0.07 ? (unemployment - 0.07) * 90 : 0;
  return clamp(Math.round(fromJobs + fromShortage + fromNeed), 0, 100);
}

export function willProtest(
  covers: ServiceCover,
  unemployment: number,
  stability: number,
  needsMet = false,
): boolean {
  // Low stability now brings protest waves (see nextUnrest); this is the overflow kind, from a deep shortfall.
  void unemployment;
  void stability;
  void needsMet;
  return covers.waste < 0.9 || covers.power < 0.9 || covers.water < 0.9;
}

/** Years each utility has been under 100% cover, counting this short year. Missing on older saves. */
export type ShortYears = Record<ServiceId, number>;

export function emptyShortYears(): ShortYears {
  return { power: 0, water: 0, waste: 0 };
}

export function asShortYears(raw: unknown): ShortYears {
  const empty = emptyShortYears();
  if (!raw || typeof raw !== "object") return empty;
  const value = raw as Partial<Record<ServiceId, unknown>>;
  const n = (item: unknown) => {
    const num = typeof item === "number" && Number.isFinite(item) ? item : 0;
    return Math.max(0, Math.min(12, Math.round(num)));
  };
  return { power: n(value.power), water: n(value.water), waste: n(value.waste) };
}

export function nextShortYears(covers: ServiceCover, prev?: Partial<ShortYears> | null): ShortYears {
  const prior = asShortYears(prev);
  const tick = (id: ServiceId) => ((covers[id] ?? 1) < 1 ? Math.min(12, prior[id] + 1) : 0);
  return { power: tick("power"), water: tick("water"), waste: tick("waste") };
}

/** A lasting shortfall multiplies the pain: 1× in the first year, up to 2× from year 5. */
export function shortBuild(years: number): number {
  return 1 + 0.25 * Math.min(Math.max(0, years - 1), 4);
}

/**
 * Yearly stability lost when a utility runs under 100% cover.
 * Noticeable at 95% (about 3 points in the first year), harsh at 80% (about 12). None at 100 or above.
 */
export function shortfallPain(cover: number, years = 1): number {
  if (cover >= 1) return 0;
  return clamp((1 - cover) * 60 * shortBuild(years), 0, 20);
}

/** Combined outage, rationing, and waste-backlog pain, capped so three shortfalls cannot stack past 20. */
export function utilityShortPain(
  covers: ServiceCover,
  years: ShortYears = emptyShortYears(),
): { total: number; power: number; water: number; waste: number } {
  const power = shortfallPain(covers.power ?? 1, years.power || 1);
  const water = shortfallPain(covers.water ?? 1, years.water || 1);
  const waste = shortfallPain(covers.waste ?? 1, years.waste || 1);
  return { power, water, waste, total: clamp(power + water + waste, 0, 20) };
}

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

/**
 * How far and how fast firms hand each sector's work to AI on their own, at full maturity.
 * Desk work goes first and furthest; hands-on and public work much later or never.
 * Government and police are city jobs: only the player automates those.
 */
export const FIRM_AI: Record<SectorId, { ceiling: number; speed: number }> = {
  office: { ceiling: 0.55, speed: 0.05 },
  services: { ceiling: 0.3, speed: 0.018 },
  transport: { ceiling: 0.3, speed: 0.015 },
  food: { ceiling: 0.28, speed: 0.013 },
  energy: { ceiling: 0.22, speed: 0.01 },
  housing: { ceiling: 0.14, speed: 0.006 },
  health: { ceiling: 0.1, speed: 0.004 },
  education: { ceiling: 0.08, speed: 0.003 },
  government: { ceiling: 0, speed: 0 },
  law: { ceiling: 0, speed: 0 },
};
/** Firms adopt slower when they keep less of the profit. */
export const OWNER_AI_PACE: Record<Ownership, number> = { firms: 1, city: 0.75, citizens: 0.65 };
/** The AI levy halves firm adoption and taxes a further slice of machine profit. */
export const LEVY_PACE = 0.5;
export const LEVY_TAKE = 0.06;
/**
 * Firms fund the off-ramp: they keep full adoption speed, and this share of
 * machine profit is paid out as retraining and a dividend. It never hits the reserve.
 */
export const OFFRAMP_TAKE = 0.4;
const OFFRAMP_TRAIN_SPLIT = 0.55;

export type FirmDeal = "handsOff" | "levy" | "offramp";

export type FirmPaid = { retrain: number; dividend: number };

/** Hands off if the save never chose. An explicit off-ramp wins unless a levy was forced back on. */
export function dealOf(raw: { firmDeal?: unknown; aiLevy?: unknown } | null | undefined): FirmDeal {
  const firmDeal = raw?.firmDeal;
  const aiLevy = raw?.aiLevy;
  if (firmDeal === "offramp" && aiLevy !== true) return "offramp";
  if (aiLevy === true) return "levy";
  if (aiLevy === false) return "handsOff";
  if (firmDeal === "levy" || firmDeal === "handsOff" || firmDeal === "offramp") return firmDeal;
  return "handsOff";
}

function trainsNow(policies: Policies): boolean {
  return policies.retrain || dealOf(policies) === "offramp";
}
/** Share of unfilled positions that would have gone to young entrants. */
export const ENTRY_SHARE = 0.55;
/** Share of last year's shut-out youth who are still young and still shut out. */
export const YOUTH_GAP_FADE = 0.7;
/** Share of looking adults who are in their early twenties. */
const YOUNG_ADULT_SHARE = 0.11;
/** Share of displaced office workers who go after service and shop jobs. */
export const DOWNSHIFT_SHARE = 0.4;
/** Public hiring: share of displaced workers absorbed, a floor, and a cap as a share of the labor force. */
export const PUBLIC_HIRING: Record<Exclude<PublicHiring, "off">, { share: number; floor: number; cap: number }> = {
  some: { share: 0.3, floor: 350, cap: 0.035 },
  big: { share: 0.6, floor: 800, cap: 0.075 },
};
const PUBLIC_SPLIT: Partial<Record<SectorId, number>> = { health: 0.45, education: 0.35, government: 0.2 };
/** Benefits and supervision on top of each public wage. */
export const PUBLIC_JOB_OVERHEAD = 1.1;
/** Measured real output counts one machine as this many worker-years: what it makes keeps getting cheaper. */
export const AI_GDP_WEIGHT = 3;
/** Jobs per unit of output growth when there is too little pre-AI history to measure it. */
export const OKUN_ELASTICITY = 1;
const PRIVATE_SECTORS: ReadonlySet<SectorId> = new Set<SectorId>(["housing", "transport", "food", "energy", "services", "office"]);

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
  const rawAdoption = typeof record.adoption === "object" && record.adoption !== null ? (record.adoption as Record<string, unknown>) : {};
  for (const id of Object.keys(adoption) as SectorId[]) {
    const value = rawAdoption[id];
    adoption[id] = typeof value === "number" && Number.isFinite(value) ? clampNum(value, 0, FIRM_AI[id].ceiling) : 0;
  }
  const gap = record.youthGap;
  return { adoption, youthGap: typeof gap === "number" && Number.isFinite(gap) && gap > 0 ? gap : 0 };
}

function clampNum(n: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, n));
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
  const levy = (dealOf(policies) === "levy" ? LEVY_PACE : 1) * (tech === "high" ? 0.8 : tech === "low" ? 1.15 : 1);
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
  return Math.round(Math.min(cap, Math.max(rule.floor * scale, Math.max(0, displaced) * rule.share)));
}

export type JobsGap = { expected: number; actual: number; gap: number; elasticity: number };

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
  const early = marks.filter((mark) => (mark.aiJobs ?? 0) < mark.employed * 0.01 && mark.year > anchor.year);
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
    return { year: mark.year, expected, actual: mark.employed, gap: expected - mark.employed, elasticity };
  });
}

/** Latest missing-jobs gap, or null when there is no output history yet. */
export function jobsGap(history: readonly YearMark[]): JobsGap | null {
  const series = jobsGapSeries(history);
  return series.length > 0 ? series[series.length - 1]! : null;
}

export type AgeId = "children" | "teens" | "adults" | "seniors";

export type Ages = Record<AgeId, number> & {
  looking: Record<AgeId, number>;
};

/** Headcount shares. They sum to 1 and, with the looking rates, to a 60% labor force. */
const AGE_SHARE: Record<AgeId, number> = {
  children: 0.18,
  teens: 0.08,
  adults: 0.6,
  seniors: 0.14,
};

const TEEN_LOOK = 0.4;
const SENIOR_LOOK = 0.1;
const ADULT_LOOK =
  (PARTICIPATION - AGE_SHARE.teens * TEEN_LOOK - AGE_SHARE.seniors * SENIOR_LOOK) / AGE_SHARE.adults;

export const AGE_BANDS: readonly { id: AgeId; label: string; detail: string }[] = [
  { id: "children", label: "Children", detail: "Under 15. Not counted." },
  { id: "teens", label: "Teens", detail: "15–19. Some are looking." },
  { id: "adults", label: "Adults", detail: "20–64. Most are looking." },
  { id: "seniors", label: "Seniors", detail: "65 and older. A few still work." },
];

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
  /** Power plant mix, energy research, and the oil price. */
  energy: EnergyState;
  /** AI that firms adopt on their own, and the young people it shuts out. */
  ai: AiState;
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

type SectorDef = {
  id: SectorId;
  name: string;
  detail: string;
  baseSlots: number;
  baseWage: number;
  exposure: number;
  tech: TechId;
};

export const SECTORS: readonly SectorDef[] = [
  {
    id: "housing",
    name: "Housing",
    detail: "Construction and real estate.",
    baseSlots: 4200,
    baseWage: 42_800,
    exposure: 0.55,
    tech: "housing",
  },
  {
    id: "transport",
    name: "Transportation",
    detail: "Public transit, private carriers, and logistics.",
    baseSlots: 4800,
    baseWage: 46_200,
    exposure: 0.8,
    tech: "transport",
  },
  {
    id: "food",
    name: "Food chain",
    detail: "Agriculture, food factories, and grocery stores.",
    baseSlots: 6000,
    baseWage: 31_200,
    exposure: 0.48,
    tech: "food",
  },
  {
    id: "energy",
    name: "Energy",
    detail: "Fossil fuels and renewables.",
    baseSlots: 2800,
    baseWage: 52_000,
    exposure: 0.7,
    tech: "energy",
  },
  {
    id: "services",
    name: "Services",
    detail: "Shops, repairs, and private services.",
    baseSlots: 5000,
    baseWage: 36_400,
    exposure: 0.4,
    tech: "services",
  },
  {
    id: "government",
    name: "Government",
    detail: "Permits, the tax desk, and city administration.",
    baseSlots: 3200,
    baseWage: 44_600,
    exposure: 0.35,
    tech: "government",
  },
  {
    id: "health",
    name: "Health",
    detail: "Clinics, care, and public health.",
    baseSlots: 4800,
    baseWage: 40_200,
    exposure: 0.22,
    tech: "health",
  },
  {
    id: "education",
    name: "Education",
    detail: "Schools and training.",
    baseSlots: 3400,
    baseWage: 38_800,
    exposure: 0.28,
    tech: "education",
  },
  {
    id: "law",
    name: "Law enforcement",
    detail: "Police and the courts.",
    baseSlots: 2400,
    baseWage: 41_000,
    exposure: 0.18,
    tech: "law",
  },
  {
    id: "office",
    name: "Office work",
    detail: "Professional and business services, finance, and tech. The desk jobs.",
    baseSlots: 3800,
    baseWage: 52_000,
    exposure: 0.62,
    tech: "office",
  },
];

export const TECHS: readonly {
  id: TechId;
  name: string;
  sectorId: SectorId;
  detail: string;
}[] = [
  {
    id: "housing",
    name: "Site machines",
    sectorId: "housing",
    detail: "Machines take heavy construction. Each one makes ten times the goods. Homes get cheaper. Crews are fired, and the profit goes to whoever owns the machines.",
  },
  {
    id: "transport",
    name: "Auto freight",
    sectorId: "transport",
    detail: "Yards and routes run with far fewer crews. Freight gets cheaper, and the profit is real. The people who lost the shift need a way to buy it.",
  },
  {
    id: "food",
    name: "Food lines",
    sectorId: "food",
    detail: "Factories and packing lines replace crews. Food gets cheaper for everyone else. The laid-off adults do not eat the surplus unless someone pays them.",
  },
  {
    id: "energy",
    name: "Plant controls",
    sectorId: "energy",
    detail: "Controls run the plants. Output jumps. The wage bill collapses, and so does most of the tax from this industry.",
  },
  {
    id: "services",
    name: "Service desks",
    sectorId: "services",
    detail: "Routine service moves to machines. Customers pay less. Workers in the industry lose the shift.",
  },
  {
    id: "government",
    name: "Clerk models",
    sectorId: "government",
    detail: "Filing and routine permits move to models. The tax desk keeps some people. The rest of the city gets faster service.",
  },
  {
    id: "health",
    name: "Care assistants",
    sectorId: "health",
    detail: "Notes and routing are automated. Hands-on care mostly stays. A mild cut, and cheaper basic care.",
  },
  {
    id: "education",
    name: "School tutors",
    sectorId: "education",
    detail: "Drills and grading move to tutors. Classrooms keep teachers. Fees and class sizes ease.",
  },
  {
    id: "law",
    name: "Case systems",
    sectorId: "law",
    detail: "Paperwork is automated. Patrols stay. The smallest job loss, and a little more capacity on the street.",
  },
  {
    id: "office",
    name: "Office models",
    sectorId: "office",
    detail: "AI drafts, codes, books, and answers. Firms stop replacing the people who leave, and the newest hires are the first not taken on.",
  },
];

export const CHARTERS: readonly {
  id: CharterId;
  name: string;
  detail: string;
}[] = [
  {
    id: "census",
    name: "Opening census",
    detail: "Mid tax, steady gates, AI levy on, no programs, no automation.",
  },
  {
    id: "safety",
    name: "Safety first",
    detail: "High tax, a jobless stipend, public works, and the AI levy. No automation.",
  },
  {
    id: "docks",
    name: "Dock statute",
    detail: "Low tax, open gates, AI levy on, freight automation staged. No stipend.",
  },
];

const NEUTRAL: Policies = {
  tax: "mid",
  taxRich: "mid",
  taxPoor: "mid",
  taxHeavy: "mid",
  taxCommerce: "mid",
  taxTech: "mid",
  homebuild: "off",
  gates: "steady",
  stipend: false,
  dividend: false,
  works: false,
  retrain: false,
  wageFloor: false,
  ownership: "firms",
  publicHiring: "off",
  aiLevy: false,
  firmDeal: "handsOff",
  police: "normal",
};

/**
 * Rules a new game opens with: the neutral rules plus the AI levy, which players switch off to opt out.
 * NEUTRAL stays levy-free because older saves that never had the field fall back to it.
 */
const OPENING_POLICIES: Policies = { ...NEUTRAL, aiLevy: true, firmDeal: "levy" };

const OPEN_EMPLOYED = SECTORS.reduce((sum, sector) => sum + sector.baseSlots, 0);
const OPEN_LF = Math.round(BASE_POP * PARTICIPATION);
const OPEN_TIGHTNESS = OPEN_EMPLOYED / OPEN_LF;
const OPEN_WAGE_FACTOR = 0.74 + OPEN_TIGHTNESS * 0.34;

function clamp(n: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, n));
}

function emptySpend(): SpendParts {
  return {
    standing: 0,
    stipend: 0,
    dividend: 0,
    works: 0,
    retrain: 0,
    services: 0,
    interest: 0,
    construction: 0,
    principal: 0,
    research: 0,
    publicJobs: 0,
    police: 0,
    homes: 0,
  };
}

export function freshTechs(): Record<TechId, TechState> {
  const techs = {} as Record<TechId, TechState>;
  for (const tech of TECHS) techs[tech.id] = { on: false, activeYears: 0 };
  return techs;
}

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

function ramp(years: number): number {
  if (years <= 0) return 0;
  if (years === 1) return 0.4;
  if (years === 2) return 0.72;
  return 1;
}

function intensityOf(sector: SectorDef, techs: Record<TechId, TechState>): number {
  const tech = techs[sector.tech];
  if (!tech.on || tech.activeYears <= 0) return 0;
  return sector.exposure * ramp(tech.activeYears);
}

function scaleOf(pop: number): number {
  return pop / BASE_POP;
}

/** Jobs do not all scale with headcount. The port has limited berths. */
const JOB_ELASTICITY: Record<SectorId, number> = {
  housing: 0.84,
  transport: 0.74,
  food: 0.95,
  energy: 0.7,
  services: 0.96,
  government: 0.9,
  health: 1.04,
  education: 1.02,
  law: 0.88,
  office: 1,
};

function peopleScale(pop: number, elasticity: number): number {
  const ratio = Math.max(0.2, pop / BASE_POP);
  return Math.pow(ratio, elasticity);
}

function wave(year: number, salt: number): number {
  const s =
    Math.sin(year * 0.62 + salt) * 0.55 +
    Math.sin(year * 0.27 + salt * 1.9) * 0.32 +
    Math.sin(year * 1.11 + salt * 0.47) * 0.16;
  return clamp(s / 0.78, -1, 1);
}

type YearForces = {
  slot: Record<SectorId, number>;
  participation: number;
  friction: number;
  migration: number;
  trade: number;
  pay: number;
};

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

function yearForces(year: number): YearForces {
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

export function programCosts(pop: number, unemployed: number): SpendParts {
  const scale = scaleOf(pop);
  return {
    standing: Math.round(pop * STANDING_PER_CAPITA),
    stipend: Math.round(unemployed * STIPEND_PER),
    dividend: Math.round(pop * DIVIDEND_PER),
    works: Math.round(WORKS_AT_BASE * scale),
    retrain: Math.round(RETRAIN_AT_BASE * scale),
    services: 0,
    interest: 0,
    construction: 0,
    principal: 0,
    research: 0,
    publicJobs: 0,
    police: Math.round(pop * POLICE.normal.perCapita),
  };
}

export function worksJobCount(pop: number): number {
  const scale = scaleOf(pop);
  return Math.round(1500 * scale) + Math.round(700 * scale);
}

type Project = {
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
  realWage: number;
  firmPaid: FirmPaid;
  transition: Transition;
  jobs: JobsView;
  youthGap: number;
};

/** Share of a sector's work done by machines: the player's automation or firms' own AI, whichever is further along. */
function displacedShare(
  sector: SectorDef,
  techs: Record<TechId, TechState>,
  adoption?: Record<SectorId, number> | null,
): number {
  return Math.max(intensityOf(sector, techs), adoption?.[sector.id] ?? 0);
}

/** Goods per machine in a sector: the player's rebuilt lines make ten workers' worth, firms' drop-in AI about two. */
function machineOutput(
  sector: SectorDef,
  techs: Record<TechId, TechState>,
  adoption?: Record<SectorId, number> | null,
): number {
  const gone = displacedShare(sector, techs, adoption);
  if (gone <= 0) return AUTOMATON_OUTPUT;
  const firm = firmOnlyShare(sector, techs, adoption) / gone;
  return firm * FIRM_AI_OUTPUT + (1 - firm) * AUTOMATON_OUTPUT;
}

/** Share of a sector's jobs firms took on their own, beyond what the player automated. */
function firmOnlyShare(
  sector: SectorDef,
  techs: Record<TechId, TechState>,
  adoption?: Record<SectorId, number> | null,
): number {
  return Math.max(0, (adoption?.[sector.id] ?? 0) - intensityOf(sector, techs));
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

function trainingTenure(state: Pick<Ledger, "events" | "enacted">, policies: Policies, year: number): number {
  const city = policies.retrain ? retrainTenure(state, policies, year) : 0;
  const firm = dealOf(policies) === "offramp" ? offrampTenure(state, year) : 0;
  return Math.max(city, firm);
}

/**
 * Years the wealthy have been taxed at the high band, counting the first year. Older saves and charters
 * without a "raised" event count as three years in.
 */
export function richTenure(state: Pick<Ledger, "events">, policies: Pick<Policies, "tax"> & Partial<Pick<Policies, "taxRich">>, year: number): number {
  if (taxBrackets(policies).rich !== "high") return 0;
  let raised = 0;
  let left = 0;
  for (const event of state.events ?? []) {
    if (event.label === "Tax on the wealthy raised to high") raised = event.year;
    if (event.label.startsWith("Tax on the wealthy cut")) left = event.year;
  }
  if (raised > left && raised > 0) return Math.max(1, year - raised + 1);
  return raised === 0 ? 3 : 1;
}

/** Retraining slots and absorption build up over three years. */
export function retrainRamp(years: number): number {
  return clamp(years / 3, 0, 1);
}

/** Share of displaced workers who have a new job. Grows over several years of retraining or a firm off-ramp. */
function absorption(techs: Record<TechId, TechState>, policies: Policies, tenure = 99): number {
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
export function priceRatio(techs: Record<TechId, TechState>, adoption?: Record<SectorId, number> | null): number {
  let base = 0;
  let output = 0;
  for (const sector of SECTORS) {
    const gone = displacedShare(sector, techs, adoption);
    const humans = sector.baseSlots * (1 - gone);
    const machines = gone > 0 && gone < 0.98 ? sector.baseSlots * gone : 0;
    base += sector.baseSlots;
    output += humans + machines * machineOutput(sector, techs, adoption);
  }
  if (base <= 0) return 1;
  return clamp(1 / Math.pow(output / base, 0.35), 0.55, 1.08);
}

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
};

/** This year's inflation rate. A balanced city stays near the 2% target. */
export function yearInflation(input: PriceDrivers): number {
  const prev = Number.isFinite(input.prevInflation) ? input.prevInflation : INFLATION_TARGET;
  const inertia = clamp(0.55 + clamp((prev - 0.04) * 2, 0, 0.3), 0.45, 0.85);
  const expected = inertia * prev + (1 - inertia) * INFLATION_TARGET;

  const u = input.unemployment;
  const nairu = 0.05;
  let phillips = 0.25 * (nairu - u);
  if (u < 0.03) phillips += (0.03 - u) * 0.6;
  phillips = clamp(phillips, -0.015, 0.025);

  const gdp = Math.max(input.gdp, 1);
  const deficitRatio = input.deficit / gdp;
  const transferRatio = Math.max(0, input.transfers) / gdp;
  const moneyRatio = Math.max(0, input.moneyFinancing) / gdp;
  let demand = 0.14 * deficitRatio + 0.22 * moneyRatio + 0.07 * transferRatio;
  if (deficitRatio > 0.15) demand += 0.35 * (deficitRatio - 0.15);
  if (moneyRatio > 0.1) demand += 0.3 * (moneyRatio - 0.1);

  const covers = input.covers;
  const shortfall =
    Math.max(0, 1 - (covers.power ?? 1)) +
    Math.max(0, 1 - (covers.water ?? 1)) +
    Math.max(0, 1 - (covers.waste ?? 1));
  const supply = 0.07 * shortfall;

  const abundanceLevel = (input.goodsRatio - 1) * 0.02;
  const abundanceDelta = Math.min(0, input.goodsRatio - input.prevGoodsRatio) * 0.1;

  const oil = Number.isFinite(input.oilShock) ? (input.oilShock ?? 0) : 0;

  return clamp(expected + phillips + demand + supply + oil + abundanceLevel + abundanceDelta, -0.08, 1.2);
}

export function nextPriceIndex(prev: number, inflation: number): number {
  const base = Number.isFinite(prev) && prev > 0 ? prev : PRICE_CENSUS;
  return clamp(base * (1 + inflation), 20, 1_000_000);
}

export function wagePassThrough(inflation: number): number {
  if (inflation > 0.05) return 0.5;
  if (inflation > 0.035) return 0.65;
  return WAGE_PASS_THROUGH;
}

export function nextWageScale(prev: number, inflation: number): number {
  const base = Number.isFinite(prev) && prev > 0 ? prev : 1;
  return Math.max(0.2, base * (1 + wagePassThrough(inflation) * inflation));
}


function machineCount(state: Pick<Ledger, "sectors">): number {
  return state.sectors.reduce((sum, sector) => sum + (sector.automatons ?? 0), 0);
}

function stagedMachines(state: Pick<Ledger, "techs">): number {
  let extra = 0;
  for (const sector of SECTORS) {
    const tech = state.techs[sector.tech];
    if (tech?.on && tech.activeYears <= 0) extra += Math.round(sector.baseSlots * sector.exposure * 0.4);
  }
  return extra;
}

type DemandExtra = {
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
};

type Demand = {
  slots: number[];
  /** Public jobs added to each sector by the public hiring lever. */
  sponge: number[];
  displaced: number;
  officeDisplaced: number;
  downshift: number;
  absorb: number;
};

function desiredSlots(
  pop: number,
  policies: Policies,
  techs: Record<TechId, TechState>,
  year: number,
  climate?: number,
  works?: Works,
  energy?: EnergyState | null,
  adoption?: Record<SectorId, number> | null,
  extra?: DemandExtra,
): Demand {
  const forces = yearForces(year);
  const gateRamp0 = extra?.gateRamp ?? (policies.gates === "open" ? 1 : policies.gates === "tight" ? -1 : 0);
  // Open gates bring strain first: the hiring newcomers create only arrives from the third open year.
  const gateRamp = gateRamp0 > 0 ? gateRamp0 * (extra?.jobRamp ?? 1) : gateRamp0;
  // Newcomers still settling in spend less, so the jobs they bring lag them.
  const demandPop = Math.max(1, extra?.demandPop ?? pop);
  const cheap = clamp(1 - priceRatio(techs, adoption), 0, 0.45);
  const tenure = extra?.retrainYears ?? 99;
  const absorb = absorption(techs, policies, tenure);
  const trainRamp = retrainRamp(tenure);
  let displacedJobs = 0;
  let machineTotal = 0;
  let officeDisplaced = 0;
  const ownMachines = SECTORS.map((sector) => {
    const scale = peopleScale(demandPop, JOB_ELASTICITY[sector.id]);
    const gone = displacedShare(sector, techs, adoption);
    const machines = sector.baseSlots * scale * gone;
    displacedJobs += sector.baseSlots * scale * gone;
    if (sector.id === "office") officeDisplaced = sector.baseSlots * scale * gone;
    machineTotal += machines;
    return machines;
  });
  // Displaced desk workers go after shop and service jobs; some get them.
  const downshift = officeDisplaced * DOWNSHIFT_SHARE * (1 - absorb);
  const hires = publicHires(asPublicHiring(policies.publicHiring), displacedJobs, pop);
  const sponge = SECTORS.map((sector) => hires * (PUBLIC_SPLIT[sector.id] ?? 0));
  const people0 = scaleOf(pop);
  const worksJobs = policies.works ? (1500 + 400 + 300) * people0 : 0;
  // Public works compete with private hiring; public hiring of displaced workers crowds out less.
  const crowdOut = clamp((worksJobs * 0.45 + hires * 0.15) / Math.max(1, demandPop * PARTICIPATION), 0, 0.12);
  // Each bracket's tax trims hiring a little: investment (wealthy), spending (middle), and demand (poor).
  const bands = taxBrackets(policies);
  const bandDrag = (band: TaxBand, up: number) => (band === "high" ? 0.985 : band === "low" ? up : 1);
  const taxDrag = bandDrag(bands.rich, 1.006) * bandDrag(bands.middle, 1.005) * bandDrag(bands.poor, 1.004);
  // Investors pull out slowly while the wealthy stay taxed high: up to 2.5% of private hiring after four years.
  const investorFlight = 1 - Math.min(0.025, 0.006 * (extra?.richYears ?? 0));
  const heavyTax = asTaxBand(policies.taxHeavy);
  const commerceTax = asTaxBand(policies.taxCommerce);
  const program = asHomebuild(policies.homebuild);
  const slots = SECTORS.map((sector, index) => {
    const gone = displacedShare(sector, techs, adoption);
    let slots = sector.baseSlots * peopleScale(demandPop, JOB_ELASTICITY[sector.id]) * forces.slot[sector.id];
    slots *= 1 - gone;
    slots *= taxDrag;
    if (HEAVY_SECTORS.has(sector.id)) slots *= heavyTax === "high" ? 0.94 : heavyTax === "low" ? 1.02 : 1;
    if (sector.id === "services") slots *= commerceTax === "high" ? 0.95 : commerceTax === "low" ? 1.02 : 1;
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
    if (sector.id === "housing" && program !== "off") slots += HOMEBUILD[program].jobs * people * (techs.housing?.on ? 0.4 : 1);
    if (sector.id === "health" && policies.works) slots += 400 * people;
    if (sector.id === "education" && policies.works) slots += 300 * people;
    if (sector.id === "government" && trainsNow(policies)) slots += 420 * people * trainRamp;
    if (PRIVATE_SECTORS.has(sector.id) && crowdOut > 0) slots *= 1 - crowdOut;
    if (PRIVATE_SECTORS.has(sector.id)) slots *= investorFlight;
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

function sumOf(values: readonly number[]): number {
  return values.reduce((sum, n) => sum + n, 0);
}

/** Largest-remainder split so the parts add up to `total`. */
function scaleTo(weights: readonly number[], total: number): number[] {
  const safeTotal = Math.max(0, Math.round(total));
  const weight = sumOf(weights);
  if (safeTotal === 0 || weight <= 0) return weights.map(() => 0);
  const raw = weights.map((n) => (n * safeTotal) / weight);
  const floors = raw.map((n) => Math.floor(n));
  let left = safeTotal - sumOf(floors);
  const order = raw
    .map((n, index) => ({ index, frac: n - Math.floor(n) }))
    .sort((a, b) => b.frac - a.frac);
  for (const item of order) {
    if (left <= 0) break;
    floors[item.index] = (floors[item.index] ?? 0) + 1;
    left -= 1;
  }
  return floors;
}

function project(args: {
  pop: number;
  policies: Policies;
  techs: Record<TechId, TechState>;
  year: number;
  prevEmployed: Map<SectorId, number> | null;
  prevUnemployment: number | null;
  /** When false, unemployment may jump. Statutes and new automation steps use that. */
  gentle: boolean;
  climate: number;
  serviceSpend: { services: number; interest: number; principal: number; construction: number; research?: number };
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
}): Project {
  const gateRamp =
    args.extra?.gateRamp ?? (args.policies.gates === "open" ? 1 : args.policies.gates === "tight" ? -1 : 0);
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
  if (args.policies.stipend && (priorU ?? 0) > 0.08) participation += 0.004;
  participation += gateRamp > 0 ? 0.004 * gateRamp : 0.006 * gateRamp;
  const shock = priceRatio(args.techs, args.adoption);
  if (shock < 0.97) participation -= (0.97 - shock) * 0.03;
  if (trainsNow(args.policies) && shock < 0.98) participation += 0.006 * retrainRamp(args.extra?.retrainYears ?? 99);
  participation = clamp(participation, 0.55, 0.68);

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
  );
  const wantedRaw = demand.slots;
  const wanted = Math.round(sumOf(wantedRaw));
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
  if (unhired > 0) employedTarget = clamp(Math.min(employedTarget, structuralTotal) - unhired, 0, laborForce);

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
    const gone = displacedShare(sector, args.techs, args.adoption);
    const humans = employedCounts[index] ?? 0;
    const automatons = gone <= 0 || gone >= 0.98 ? 0 : Math.round((humans * gone) / (1 - gone));
    const premium = 1 + intensityOf(sector, args.techs) * 0.28;
    const squeeze = sector.id === "services" ? downPay : 1;
    const wage =
      Math.round((sector.baseWage * relative * premium * squeeze * forces.pay * (args.wageScale ?? 1)) / 100) * 100;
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
  const goodsRatio = priceRatio(args.techs, args.adoption);
  const spongeFilled = SECTORS.map((_, index) => {
    const want = wantedRaw[index] ?? 0;
    const sponge = demand.sponge[index] ?? 0;
    if (sponge <= 0 || want <= 0) return 0;
    return sponge * Math.min(1, (employedCounts[index] ?? 0) / want);
  });
  const publicJobs = Math.round(sumOf(spongeFilled));
  const automatons = sectors.reduce((sum, sector) => sum + sector.automatons, 0);
  const outputUnits = sectors.reduce(
    (sum, sector, index) =>
      sum +
      (sector.employed + sector.automatons * machineOutput(SECTORS[index]!, args.techs, args.adoption)) *
        (1 - cutOf(sector.id)),
    0,
  );
  const prevPrice = args.priceLevel ?? PRICE_CENSUS;
  const prevWageScale = args.wageScale ?? 1;
  const priceLevel0 = prevPrice;
  function booksFor(
    wageSectors: SectorSnap[],
    wageScale: number,
    priceIndex: number,
  ): { avgWage: number; profit: number; taxRevenue: number; spend: SpendParts; spending: number; firmPaid: FirmPaid } {
    const wageBill = wageSectors.reduce((sum, sector) => sum + sector.employed * sector.wage, 0);
    const avgWage = employed > 0 ? wageBill / employed : 0;
    const goods =
      outputUnits * avgWage * (priceIndex / (PRICE_CENSUS * Math.max(wageScale, 0.2)));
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
    const profitTax = Math.max(0, Math.round(taxableProfit * (PROFIT_TAKE[ownership] + levy + techTake) * band));
    let taxRevenue =
      Math.round(humanBase * incomeRate(args.policies)) +
      Math.round(heavyBase * INDUSTRY_RATE[asTaxBand(args.policies.taxHeavy)]) +
      Math.round(commerceBase * INDUSTRY_RATE[asTaxBand(args.policies.taxCommerce)]) +
      profitTax;
    // Capital flight: a fat reserve while the wealthy are taxed hard means some of the base has already left.
    if (bands.rich === "high" && (args.treasury ?? 0) > 400_000_000) {
      const flight = (args.treasury ?? 0) > 800_000_000 ? 0.9 : 0.94;
      taxRevenue = Math.round(taxRevenue * flight);
    }
    const unemployed = Math.max(0, laborForce - employed);
    const cola = priceIndex / PRICE_CENSUS;
    const costs = programCosts(args.pop, unemployed);
    let dividend = args.policies.dividend ? Math.round(costs.dividend * cola) : 0;
    if (ownership === "citizens") dividend += Math.round(taxableProfit * CITIZEN_PAYOUT);
    const trainPay = Math.round(offrampFund * OFFRAMP_TRAIN_SPLIT);
    const firmPaid: FirmPaid = { retrain: trainPay, dividend: offrampFund - trainPay };
    const spend: SpendParts = {
      // Standing services are mostly public pay, so they rise with wages rather than with every price.
      standing: Math.round(costs.standing * Math.max(wageScale, 0.2)),
      stipend: args.policies.stipend ? Math.round(costs.stipend * cola) : 0,
      dividend,
      works: args.policies.works ? Math.round(costs.works * cola) : 0,
      retrain: args.policies.retrain ? Math.round(costs.retrain * cola) : 0,
      services: Math.round(args.serviceSpend.services * cola),
      interest: args.serviceSpend.interest,
      construction: Math.round(args.serviceSpend.construction * cola),
      principal: args.serviceSpend.principal,
      research: Math.round((args.serviceSpend.research ?? 0) * cola),
      publicJobs: Math.round(
        wageSectors.reduce((sum, sector, index) => sum + (spongeFilled[index] ?? 0) * sector.wage, 0) * PUBLIC_JOB_OVERHEAD,
      ),
      // Police are public pay too.
      police: Math.round(args.pop * POLICE[asPolice(args.policies.police)].perCapita * Math.max(wageScale, 0.2)),
      homes: Math.round(homebuildCost(args.policies, args.pop, args.techs) * cola),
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
      prevGoodsRatio: priceRatio(args.prevTechs ?? args.techs, args.prevAdoption ?? args.adoption),
      gdp: wageBill0 + first.profit,
      deficit: first.spending - first.taxRevenue,
      transfers: first.spend.stipend + first.spend.dividend + first.spend.works,
      moneyFinancing,
      oilShock: args.oilShock,
    });
    priceIndex = nextPriceIndex(priceLevel0, inflation);
    wageScale = nextWageScale(prevWageScale, inflation);
    const wageLift = wageScale / Math.max(prevWageScale, 1e-9);
    pricedSectors = sectors.map((sector) => ({
      ...sector,
      wage: Math.round((sector.wage * wageLift) / 100) * 100,
    }));
    priced = booksFor(pricedSectors, wageScale, priceIndex);
  }

  // Firms stop refilling the jobs AI now does. Most of those openings would have gone to young entrants.
  const scaleNow = (sector: SectorDef) => sector.baseSlots * peopleScale(args.pop, JOB_ELASTICITY[sector.id]);
  let frozen = 0;
  let aiJobs = 0;
  for (const sector of SECTORS) {
    const now = firmOnlyShare(sector, args.techs, args.adoption);
    const before = Math.max(0, (args.prevAdoption?.[sector.id] ?? args.adoption?.[sector.id] ?? 0) - intensityOf(sector, args.techs));
    aiJobs += scaleNow(sector) * now;
    frozen += scaleNow(sector) * Math.max(0, now - before);
  }
  const youthLooking = ages.looking.teens + Math.round(ages.looking.adults * YOUNG_ADULT_SHARE);
  const youthGap = Math.min(
    youthLooking * 0.6,
    Math.max(0, (args.prevYouthGap ?? 0) * YOUTH_GAP_FADE + frozen * ENTRY_SHARE),
  );
  const youthBase = youthLooking * clamp(unemployment * 1.8 + 0.015, 0, 0.9);
  const youthUnemployed = Math.round(Math.min(unemployed, youthLooking * 0.95, youthBase + youthGap));
  const officeShare = demand.displaced > 0 ? demand.officeDisplaced / demand.displaced : 0;
  const officeJobless = Math.round(
    clamp(
      demand.officeDisplaced * (1 - demand.absorb) - demand.downshift * 0.5 - publicJobs * officeShare,
      0,
      unemployed * 0.5,
    ),
  );
  const output = Math.round(
    sectors.reduce((sum, sector, index) => {
      const def = SECTORS[index]!;
      const each = Math.min(AI_GDP_WEIGHT, machineOutput(def, args.techs, args.adoption));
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
    spend: priced.spend,
    wanted,
    automatons,
    priceIndex,
    inflation,
    wageScale,
    goodsRatio,
    profit: priced.profit,
    realWage: priceIndex > 0 ? priced.avgWage / (priceIndex / PRICE_CENSUS) : priced.avgWage,
    firmPaid: priced.firmPaid,
    transition: {
      laidOff: Math.round(automatons * (trainsNow(args.policies) ? 0.45 : 0.82)),
      retraining: trainsNow(args.policies)
        ? Math.round(automatons * absorption(args.techs, args.policies, args.extra?.retrainYears ?? 99))
        : 0,
      tenders: Math.round(automatons * 0.08),
    },
  };
}

/** Move job counts toward this year's demand, without inventing a sector mix. */
function blendEmployment(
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

export function openingState(charter: CharterId = "census"): Ledger {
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
  const openingEnergy = freshEnergy(openingWorksState.power.plants, openingWorksState.power.auto);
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
    energy: openingEnergy,
    ai: freshAi(),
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

function nextPopulation(state: Ledger): number {
  const u = state.unemployment;
  let growth = 0.0035;
  growth += (state.stability - OPEN_STABILITY) * 0.00009;
  growth -= Math.max(0, u - 0.08) * 0.05;
  if (u < 0.07) growth += 0.002;
  // Open gates draw people looking for work; word of a jobless city travels and the flow dries up.
  if (state.policies.gates === "open") growth += 0.008 * clamp(1 - (u - 0.08) / 0.1, 0, 1);
  if (state.policies.gates === "tight") growth -= 0.005;
  // A high tax on the wealthy pushes some firms and high earners out; open gates make leaving easy.
  if (taxBrackets(state.policies).rich === "high") {
    growth -= 0.003;
    if (state.policies.gates === "open") growth -= 0.003;
  }
  if (state.realWage > 43_000) growth += 0.001;
  growth += yearForces(state.year + 1).migration;
  const water = state.covers?.water ?? 1;
  if (water < 1) growth -= (1 - water) * 0.015;
  // Crowded homes keep newcomers away and push some residents out.
  growth -= Math.max(0, housingPressure(state) - 1) * 0.1;
  growth = clamp(growth, -0.02, 0.022);
  return clamp(Math.round(state.population * (1 + growth)), 12_000, 5_000_000);
}

function tickTechs(techs: Record<TechId, TechState>): Record<TechId, TechState> {
  const next = { ...techs };
  for (const tech of TECHS) {
    const current = techs[tech.id];
    if (current?.on) next[tech.id] = { on: true, activeYears: current.activeYears + 1 };
  }
  return next;
}

const SECTOR_SHORT: Record<SectorId, string> = {
  housing: "Housing",
  transport: "Transport",
  food: "Food",
  energy: "Energy",
  services: "Services",
  government: "Government",
  health: "Health",
  education: "Education",
  law: "Law enforcement",
  office: "Office",
};

function blankTechFlags(): Record<TechId, boolean> {
  const flags = {} as Record<TechId, boolean>;
  for (const tech of TECHS) flags[tech.id] = false;
  return flags;
}

function enactedTechMap(techs: Record<TechId, TechState>): Record<TechId, boolean> {
  const flags = {} as Record<TechId, boolean>;
  for (const tech of TECHS) flags[tech.id] = (techs[tech.id]?.activeYears ?? 0) > 0;
  return flags;
}

/** Yearly running cost of each utility at census prices. Power includes imported fuel. */
export function serviceBill(works: Works, energy?: EnergyState | null): Record<ServiceId, number> {
  const bill: Record<ServiceId, number> = { power: 0, water: 0, waste: 0 };
  const upkeep = upkeepFactor(energy);
  for (const def of SERVICES) {
    if (def.id === "power" && energy) {
      bill.power = powerUpkeep(energy) + fuelBill(energy);
      continue;
    }
    const plant = asPlant(works[def.id]);
    bill[def.id] = Math.round(
      (def.yearlyCost * plant.plants + def.yearlyCost * AUTO_COST_SHARE * plant.auto) * (def.id === "power" ? 1 : upkeep),
    );
  }
  return bill;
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
  };
}

type TrailInput = Omit<
  Ledger,
  "history" | "events" | "enacted" | "enactedTech" | "shadow" | "pace" | "ages" | "works" | "loans" | "debt" | "crime" | "protest" | "covers" | "inflation" | "wageScale" | "energy" | "ai" | "jobs" | "unrest" | "migration"
> &
  Partial<
    Pick<
      Ledger,
      "history" | "events" | "enacted" | "enactedTech" | "shadow" | "pace" | "ages" | "works" | "loans" | "debt" | "crime" | "protest" | "covers" | "inflation" | "wageScale" | "energy" | "ai" | "jobs" | "unrest" | "migration"
    >
  >;

/** Policies from any save: missing or damaged new levers fall back to off. */
export function cleanPolicies(raw: Policies): Policies {
  const bands = taxBrackets(raw);
  return {
    ...raw,
    tax: bands.middle,
    taxRich: bands.rich,
    taxPoor: bands.poor,
    taxHeavy: asTaxBand(raw.taxHeavy),
    taxCommerce: asTaxBand(raw.taxCommerce),
    taxTech: asTaxBand(raw.taxTech),
    homebuild: asHomebuild(raw.homebuild),
    ownership: asOwnership(raw.ownership),
    publicHiring: asPublicHiring(raw.publicHiring),
    aiLevy: dealOf(raw) === "levy",
    firmDeal: dealOf(raw),
    police: asPolice(raw.police),
  };
}

export function freshUnrest(): UnrestState {
  return { fired: [], cooldown: 0, wave: null, calmed: [], taxAnger: 0, flare: null };
}

function finiteOr(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

/** Unrest from any save: older cities start calm, with every line armed below their current stability. */
export function asUnrest(raw: unknown, stability: number): UnrestState {
  const lines = (value: unknown) =>
    Array.isArray(value) ? UNREST_LINES.filter((line) => value.includes(line)) : [];
  if (!raw || typeof raw !== "object") {
    // An old save already below a line should not erupt for lines it crossed long ago.
    return { ...freshUnrest(), fired: UNREST_LINES.filter((line) => stability < line) };
  }
  const value = raw as Partial<UnrestState>;
  const w = value.wave as Partial<UnrestWave> | null | undefined;
  const wave: UnrestWave | null =
    w && typeof w === "object" && finiteOr(w.yearsLeft, 0) > 0
      ? {
          started: finiteOr(w.started, 0),
          yearsLeft: clamp(Math.round(finiteOr(w.yearsLeft, 1)), 1, 3),
          length: clamp(Math.round(finiteOr(w.length, 1)), 1, 3),
          cut: clamp(finiteOr(w.cut, 0.05), 0, 0.25),
          closed: clamp(finiteOr(w.closed, 0), 0, 0.12),
          line: finiteOr(w.line, UNREST_START),
        }
      : null;
  return {
    fired: lines(value.fired),
    cooldown: clamp(Math.round(finiteOr(value.cooldown, 0)), 0, UNREST_COOLDOWN),
    wave,
    calmed: lines(value.calmed),
    taxAnger: clamp(finiteOr(value.taxAnger, 0), 0, 20),
    flare: asFlare(value.flare),
  };
}

function asFlare(raw: unknown): UnrestFlare | null {
  if (!raw || typeof raw !== "object") return null;
  const value = raw as Partial<UnrestFlare>;
  const line = finiteOr(value.line, 0);
  const year = finiteOr(value.year, 0);
  if (!UNREST_LINES.includes(line) || year <= 0) return null;
  return {
    year: Math.round(year),
    line,
    punished: value.punished !== false,
    seen: value.seen === true ? true : undefined,
  };
}

export function openingMigration(pop: number): MigrationState {
  return { newcomers: 0, housing: Math.round(pop * OPEN_HOUSING_SLACK), gateRamp: 0, price: 100, openYears: 0 };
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
  return {
    newcomers: Math.max(0, Math.round(finiteOr(value.newcomers, 0))),
    housing: Math.max(1, Math.round(finiteOr(value.housing, pop * OPEN_HOUSING_SLACK))),
    gateRamp: clamp(finiteOr(value.gateRamp, 0), -1, 1),
    price: clamp(finiteOr(value.price, 100), 50, 400),
    // Older saves that already had open gates count as settled: their jobs have arrived.
    openYears: Math.max(0, Math.round(finiteOr(value.openYears, gates === "open" ? 3 : 0))),
  };
}

/** People per home slot. Above 1 the city is crowded: rents climb and tempers fray. */
export function housingPressure(state: Pick<Ledger, "population"> & { migration?: MigrationState }): number {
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
export function nextHousing(
  housing: number,
  pressure: number,
  policies: Pick<Policies, "works"> & Partial<Pick<Policies, "homebuild">>,
  techs: Record<TechId, TechState>,
): number {
  // Private builders answer crowding slowly: homes take years to plan and build.
  let build = 0.003 + clamp((pressure - 0.97) * 0.12, 0, 0.005);
  if (techs.housing?.on) build += 0.006;
  if (policies.works) build += 0.004;
  const program = asHomebuild(policies.homebuild);
  if (program !== "off") build += HOMEBUILD[program].build * (techs.housing?.on ? AUTO_BUILD_SPEED : 1);
  return Math.round(housing * (1 + build));
}

/** Yearly cost of the home building program at census prices. Site machines make it cheaper. */
export function homebuildCost(policies: Partial<Pick<Policies, "homebuild">>, pop: number, techs: Record<TechId, TechState>): number {
  const program = asHomebuild(policies.homebuild);
  if (program === "off") return 0;
  return Math.round(HOMEBUILD[program].cost * scaleOf(pop) * (techs.housing?.on ? AUTO_BUILD_COST : 1));
}

/**
 * Next year's home price index: arrivals beyond the homes built push it up; spare homes let it drift down.
 */
export function nextHomePrice(price: number, prevPop: number, pop: number, built: number, pressure: number): number {
  const gap = (pop - prevPop - built) / Math.max(1, prevPop);
  const change = clamp(gap * 6 + (pressure - 1) * 0.8, -0.03, 0.12);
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
  const housing = nextHousing(prev.housing, pressure, policies, techs);
  return {
    newcomers: Math.round(prev.newcomers * (1 - SETTLE_RATE) + arrivals),
    housing,
    gateRamp: clamp(prev.gateRamp + step, -1, 1),
    price: nextHomePrice(prev.price ?? 100, prevPop, pop, housing - prev.housing, pop / Math.max(1, housing)),
    openYears: policies.gates === "open" ? (prev.openYears ?? 0) + 1 : 0,
  };
}

/**
 * How a new wave plays out, from how far stability has fallen. `cut` and `closed` are for normal police;
 * the police budget in force each year scales them (see waveDamage). The budget at the start sets the length.
 */
export function waveFor(stability: number, police: Police, year: number, line: number): UnrestWave {
  const rule = POLICE[asPolice(police)];
  const severity = clamp((UNREST_START - stability) / 50, 0, 1);
  const length = clamp((severity >= 0.3 ? 2 : 1) - rule.shorten, 1, 2);
  return {
    started: year,
    yearsLeft: length,
    length,
    cut: clamp(0.05 + 0.1 * severity, 0.05, 0.15),
    closed: clamp(0.02 + 0.04 * severity, 0.02, 0.06),
    line,
  };
}

/**
 * Close the unrest books for a year that ended at `stability`.
 * A line fires once on the way down; it re-arms only after stability climbs back above it.
 * After a wave starts, lines crossed during the cooldown pass without a new wave
 * (and without a second stability hit), but they still light a flare for the cutscene.
 */
export function nextUnrest(
  prev: UnrestState,
  stability: number,
  police: Police,
  year: number,
): { unrest: UnrestState; started: UnrestWave | null } {
  // Strong police brought in mid-wave clear the roads a year early.
  const extra = asPolice(police) === "strong" ? 1 : 0;
  let wave = prev.wave ? { ...prev.wave, yearsLeft: prev.wave.yearsLeft - 1 - extra } : null;
  if (wave && wave.yearsLeft <= 0) wave = null;
  // The cooldown covers the years the wave's damage plays out, so it blocks before it ticks down.
  const blocked = prev.cooldown > 0;
  const cooldown = Math.max(0, prev.cooldown - 1);
  const fired = prev.fired.filter((line) => stability <= line);
  const calmedBefore = prev.calmed.filter((line) => stability <= line);
  const crossed = UNREST_LINES.filter((line) => stability < line && !fired.includes(line));
  if (crossed.length === 0) {
    return { unrest: { fired, cooldown, wave, calmed: calmedBefore, flare: null }, started: null };
  }
  const nowFired = [...fired, ...crossed].sort((a, b) => b - a);
  // One scene per year, at the lowest line crossed: a drop past 70 and 60 shows the strike, not the march.
  const flare: UnrestFlare = { year, line: Math.min(...crossed), punished: !blocked };
  if (blocked) {
    return {
      unrest: { fired: nowFired, cooldown, wave, calmed: [...calmedBefore, ...crossed].sort((a, b) => b - a), flare },
      started: null,
    };
  }
  const started = waveFor(stability, police, year, flare.line);
  return { unrest: { fired: nowFired, cooldown: UNREST_COOLDOWN, wave: started, calmed: calmedBefore, flare }, started };
}

/** Business lost to the current wave this year: blockade cut by sector, and looted shops still shut. */
export function waveDamage(
  wave: UnrestWave | null,
  police: Police = "normal",
): { cut: Partial<Record<SectorId, number>>; closed: number; share: number } {
  if (!wave || wave.yearsLeft <= 0) return { cut: {}, closed: 0, share: 0 };
  const damage = POLICE[asPolice(police)].damage;
  const share = clamp(wave.cut * damage, 0.03, 0.15);
  const cut: Partial<Record<SectorId, number>> = {};
  for (const id of BLOCKADE_SECTORS) cut[id] = share;
  // Looted shops reopen as the wave winds down.
  const closed = clamp(wave.closed * damage, 0.01, 0.08) * (wave.yearsLeft / Math.max(1, wave.length));
  return { cut, closed, share };
}

/** Labor detail for a city saved before AI adoption existed: youth from the usual ratio, nothing frozen. */
function asJobs(raw: Partial<JobsView> | undefined, state: Pick<Ledger, "unemployment" | "laborForce" | "employed" | "sectors"> & { ages?: Ages }): JobsView {
  const num = (value: unknown, fallback: number) =>
    typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : fallback;
  const u = Number.isFinite(state.unemployment) ? state.unemployment : 0;
  const looking = state.ages?.looking;
  const youthLooking = looking
    ? looking.teens + Math.round(looking.adults * YOUNG_ADULT_SHARE)
    : Math.round((state.laborForce || 0) * 0.15);
  const unemployed = Math.max(0, (state.laborForce || 0) - (state.employed || 0));
  const youthUnemployed = Math.round(Math.min(unemployed, youthLooking * clamp(u * 1.8 + 0.015, 0, 0.9)));
  const output = (state.sectors ?? []).reduce((sum, sector) => {
    const def = SECTORS.find((item) => item.id === sector.id);
    return sum + ((sector.employed || 0) + (sector.automatons || 0) * AI_GDP_WEIGHT) * (def?.baseWage ?? 40_000);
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
  const enacted = cleanPolicies({ ...enactedRaw, ownership: enactedRaw.ownership ?? policies.ownership });
  const enactedTech =
    state.enactedTech ?? (state.hasClosedYear ? enactedTechMap(state.techs) : blankTechFlags());
  const ages =
    state.ages ??
    cityAges(state.population, state.laborForce / Math.max(1, state.population));
  const works = {
    power: asPlant(state.works?.power, openingWorks().power),
    water: asPlant(state.works?.water, openingWorks().water),
    waste: asPlant(state.works?.waste, openingWorks().waste),
  };
  const energy = asEnergy(state.energy, works.power);
  const loans = state.loans ?? loansFromBalance(state.debt ?? 0);
  const debt = debtOf(loans);
  const covers = state.covers ?? coverOf(state.population, state.employed, works, state.year, 0, energy);
  const history = (state.history?.length ? state.history : []).map((mark, index, all) => {
    const isCurrent = index === all.length - 1 && mark.year === state.year;
    const laborForce =
      typeof mark.laborForce === "number"
        ? mark.laborForce
        : isCurrent
          ? state.laborForce
          : Math.round(mark.population * PARTICIPATION);
    return {
      ...mark,
      laborForce,
      inflation: mark.inflation ?? INFLATION_TARGET,
      priceIndex: mark.priceIndex ?? PRICE_CENSUS,
    };
  });
  const shadowLoans = state.shadow ? (state.shadow.loans ?? loansFromBalance(state.shadow.debt ?? 0)) : [];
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
    works,
    energy,
    ai: asAi(state.ai),
    jobs: asJobs(state.jobs, state),
    unrest: asUnrest(state.unrest, state.stability),
    migration: asMigration(state.migration, state.population, policies.gates),
    loans,
    debt,
    crime: state.crime ?? crimeIndex(state.unemployment, worstCover(covers), state.policies.stipend || state.policies.dividend),
    protest: state.protest ?? false,
    covers,
    shortYears: asShortYears(state.shortYears),
    spend: { ...emptySpend(), ...state.spend },
    shadow: state.shadow
      ? {
          ...state.shadow,
          policies: cleanPolicies(state.shadow.policies),
          ai: asAi(state.shadow.ai),
          jobs: asJobs(state.shadow.jobs, state.shadow),
          unrest: asUnrest(state.shadow.unrest, state.shadow.stability),
          migration: asMigration(state.shadow.migration, state.shadow.population, cleanPolicies(state.shadow.policies).gates),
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
    ["Middle-class tax", before.middle, after.middle],
    ["Tax on the wealthy", before.rich, after.rich],
    ["Tax on the poor", before.poor, after.poor],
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
    labels.push(mode === "off" ? "Home building ended" : mode === "big" ? "Big home building began" : "Home building began");
  }
  if (prev.gates !== next.gates) {
    const word = next.gates === "open" ? "opened" : next.gates === "tight" ? "tightened" : "steadied";
    labels.push(`Gates ${word}`);
  }
  if (prev.ownership !== next.ownership) {
    const who = next.ownership === "city" ? "the city" : next.ownership === "citizens" ? "residents" : "firms";
    labels.push(`Machine profits to ${who}`);
  }
  if (asPublicHiring(prev.publicHiring) !== asPublicHiring(next.publicHiring)) {
    const mode = asPublicHiring(next.publicHiring);
    labels.push(mode === "off" ? "Public hiring ended" : mode === "big" ? "Big public hiring began" : "Public hiring began");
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

function worstCover(covers: ServiceCover): number {
  return Math.min(covers.power, covers.water, covers.waste);
}

function businessClimate(covers: ServiceCover, protest: boolean): number {
  let factor = 1;
  // Rolling blackouts shut factories and shops for part of the week: 5% short costs about 2.5% of output, 20% short about 10%.
  if (covers.power < 1) factor *= 1 - clamp((1 - covers.power) * 0.5, 0, 0.4);
  // Water rationing slows wet industry and shops a little.
  if (covers.water < 1) factor *= 1 - clamp((1 - covers.water) * 0.25, 0, 0.2);
  // Garbage in the streets keeps some customers away.
  if (covers.waste < 1) factor *= 1 - clamp((1 - covers.waste) * 0.1, 0, 0.1);
  if (protest) factor *= 0.96;
  return factor;
}

function serviceOpex(works: Works, energy: EnergyState): number {
  const bill = serviceBill(works, energy);
  return bill.power + bill.water + bill.waste;
}

function serviceCapex(works: Works, energy: EnergyState): number {
  return SERVICES.reduce((sum, def) => {
    const staged = asPlant(works[def.id]).staged;
    if (def.id === "power") return sum + powerBuildCost(energy.stagedKind, staged);
    return sum + def.buildCost * Math.min(1, staged);
  }, 0);
}

function commitWorks(works: Works, energy: EnergyState): { works: Works; energy: EnergyState } {
  const next = {} as Works;
  const retired = retireFleet(energy);
  let fleet = retired.energy;
  const closed = retired.closed;
  for (const def of SERVICES) {
    const plant = asPlant(works[def.id]);
    const count = def.id === "power" ? plant.staged : Math.min(1, plant.staged);
    const lostCrew = def.id === "power" && closed && !closed.auto ? 1 : 0;
    const lostAuto = def.id === "power" && closed && closed.auto ? 1 : 0;
    next[def.id] = {
      plants: Math.max(0, plant.plants - lostCrew) + (count > 0 && !plant.stagedAuto ? count : 0),
      auto: Math.max(0, plant.auto - lostAuto) + (count > 0 && plant.stagedAuto ? count : 0),
      staged: plant.staged,
      stagedAuto: plant.stagedAuto,
    };
    if (def.id === "power" && count > 0) fleet = commitFleet(fleet, energy.stagedKind, count, plant.stagedAuto);
  }
  return { works: next, energy: fleet };
}

function clearStaged(works: Works): Works {
  const next = {} as Works;
  for (const def of SERVICES) {
    const plant = asPlant(works[def.id]);
    next[def.id] = { plants: plant.plants, auto: plant.auto, staged: 0, stagedAuto: false };
  }
  return next;
}

function plantLabels(works: Works, energy?: EnergyState | null): string[] {
  const labels: string[] = [];
  if (energy && energy.retire > 0 && retireTarget(energy)) labels.push("Oil plant closed");
  for (const def of SERVICES) {
    const plant = asPlant(works[def.id]);
    if (plant.staged <= 0) continue;
    if (def.id === "power" && energy) {
      const type = POWER_TYPES[energy.stagedKind];
      const what = plant.staged > 1 ? `${plant.staged} ${type.plural}` : type.name.toLowerCase();
      const label = plant.stagedAuto ? `Automated ${what}` : what.charAt(0).toUpperCase() + what.slice(1);
      labels.push(`${label} opened`);
      continue;
    }
    labels.push(plant.stagedAuto ? `Automated ${def.name.toLowerCase()} plant opened` : `${def.name} plant opened`);
  }
  return labels;
}

export function stageService(state: Ledger, id: ServiceId, kind: "crew" | "auto" = "crew"): Ledger {
  if (id === "power" && state.energy) return stagePower(state, state.energy.stagedKind ?? "oil", kind);
  const current = asPlant(state.works[id]);
  const wantAuto = kind === "auto";
  const same = current.staged > 0 && current.stagedAuto === wantAuto;
  return {
    ...state,
    works: {
      ...state.works,
      [id]: {
        plants: current.plants,
        auto: current.auto,
        staged: same ? 0 : 1,
        stagedAuto: same ? false : wantAuto,
      },
    },
  };
}

/**
 * Stage a power plant of one type. Tapping the same choice again adds another
 * (solar allows three a year) and then cancels. Locked types are ignored.
 */
export function stagePower(state: Ledger, kind: PowerKind, mode: "crew" | "auto" = "crew"): Ledger {
  const energy = asEnergy(state.energy, asPlant(state.works.power));
  const room = stageRoom(energy, kind);
  const current = asPlant(state.works.power);
  const wantAuto = mode === "auto";
  const same = current.staged > 0 && current.stagedAuto === wantAuto && energy.stagedKind === kind;
  if (!same && (room <= 0 || !kindUnlocked(energy, kind))) return state;
  const staged = same ? (current.staged < room ? current.staged + 1 : 0) : 1;
  return {
    ...state,
    energy: { ...energy, stagedKind: staged > 0 ? kind : energy.stagedKind },
    works: {
      ...state.works,
      power: {
        plants: current.plants,
        auto: current.auto,
        staged,
        stagedAuto: staged > 0 ? wantAuto : false,
      },
    },
  };
}

/** Stage (or cancel) closing one oil plant at the next year close. */
export function retireOil(state: Ledger): Ledger {
  const energy = asEnergy(state.energy, asPlant(state.works.power));
  if (energy.retire > 0) return { ...state, energy: { ...energy, retire: 0 } };
  if (!retireTarget(energy)) return state;
  return { ...state, energy: { ...energy, retire: 1 } };
}

/** Fund an energy research project at the next year close, or stop funding with null. */
export function setResearch(state: Ledger, id: ResearchId | null): Ledger {
  const energy = asEnergy(state.energy, asPlant(state.works.power));
  return { ...state, energy: chooseResearch(energy, id) };
}

export function borrow(state: Ledger): Ledger {
  const loans = [...state.loans, makeLoan(state.loans)];
  return { ...state, loans, debt: debtOf(loans), treasury: state.treasury + LOAN_SIZE };
}

export function prepay(state: Ledger, id: string, amount: number): Ledger {
  const loan = state.loans.find((item) => item.id === id);
  if (!loan) return state;
  const cash = Math.max(0, state.treasury);
  const pay = Math.min(amount, loan.balance, cash);
  if (pay < 1_000_000 && pay < loan.balance) return state;
  const balance = loan.balance - pay;
  const yearsLeft = Math.max(1, loan.term - loan.paid);
  const loans =
    balance <= 1
      ? state.loans.filter((item) => item.id !== id)
      : state.loans.map((item) =>
          item.id === id ? { ...item, balance, payment: loanPayment(balance, item.rate, yearsLeft) } : item,
        );
  return { ...state, loans, debt: debtOf(loans), treasury: state.treasury - pay };
}

const MAX_EMERGENCY_LOANS_PER_YEAR = 8;
const MAX_AUTO_LOANS = 10;

function coverOverdraft(
  treasury: number,
  loans: CityLoan[],
): { treasury: number; loans: CityLoan[]; taken: CityLoan[] } {
  const taken: CityLoan[] = [];
  let cash = treasury;
  let book = loans;
  // Borrow enough to close a normal hole, but do not silently pile on unlimited debt.
  while (cash < 0 && taken.length < MAX_EMERGENCY_LOANS_PER_YEAR && book.length < MAX_AUTO_LOANS) {
    const loan = makeLoan(book);
    book = [...book, loan];
    cash += LOAN_SIZE;
    taken.push(loan);
  }
  return { treasury: cash, loans: book, taken };
}

function spendTotal(spend: SpendParts): number {
  return (
    spend.standing +
    spend.stipend +
    spend.dividend +
    spend.works +
    spend.retrain +
    spend.services +
    spend.interest +
    spend.principal +
    spend.construction +
    (spend.research ?? 0) +
    (spend.publicJobs ?? 0) +
    (spend.police ?? 0) +
    (spend.homes ?? 0)
  );
}

/** Cut optional outlays when even emergency loans cannot close the books. */
function trimDiscretionary(spend: SpendParts, need: number): { spend: SpendParts; cut: string[] } {
  const next = { ...spend };
  const cut: string[] = [];
  let left = Math.max(0, need);
  const order: readonly { key: keyof SpendParts; label: string }[] = [
    { key: "research", label: "Research paused" },
    { key: "homes", label: "Home building paused" },
    { key: "construction", label: "Plant construction halted" },
    { key: "dividend", label: "Dividend suspended" },
    { key: "works", label: "Public works suspended" },
    { key: "publicJobs", label: "Public hiring frozen" },
    { key: "stipend", label: "Stipend suspended" },
    { key: "retrain", label: "Retraining suspended" },
  ];
  for (const item of order) {
    if (left <= 0) break;
    const have = next[item.key] ?? 0;
    if (have <= 0) continue;
    const take = Math.min(have, left);
    next[item.key] = have - take;
    left -= take;
    cut.push(item.label);
  }
  return { spend: next, cut };
}

function loansFromBalance(debt: number): CityLoan[] {
  const loans: CityLoan[] = [];
  let left = Math.max(0, debt);
  while (left > 1_000) {
    const principal = Math.min(LOAN_SIZE, left);
    loans.push(makeLoan(loans, principal));
    left -= principal;
  }
  return loans;
}

function settle(
  state: Ledger,
  policies: Policies,
  techs: Record<TechId, TechState>,
  book: boolean,
): Ledger {
  const population = nextPopulation({ ...state, policies });
  const newTechNames = TECHS.filter(
    (tech) => state.techs[tech.id].activeYears === 0 && techs[tech.id].activeYears === 1,
  ).map((tech) => tech.name);
  const deepening = TECHS.some(
    (tech) => ramp(techs[tech.id].activeYears) > ramp(state.techs[tech.id].activeYears),
  );
  const energy0 = asEnergy(state.energy, asPlant(state.works.power));
  const committed = book ? commitWorks(state.works, energy0) : { works: state.works, energy: energy0 };
  const builtWorks = committed.works;
  const opened = book ? plantLabels(state.works, energy0) : [];
  const oilPrice = nextOilPrice(energy0.oilPrice, state.year + 1);
  const oilShock = oilInflation(committed.energy, oilPrice);
  const researchCost = book ? researchBill(energy0) : 0;
  // Research finishes at this close; its effects count from the new year.
  const priced = { ...committed.energy, oilPrice };
  const jobsForDemand = state.employed;
  const billed = serviceLoans(state.loans ?? []);
  const machines = machineCount(state) + stagedMachines({ techs });
  const covers = coverOf(population, jobsForDemand, builtWorks, state.year + 1, machines, priced);
  const needsMet =
    policies.stipend || policies.dividend || policies.ownership === "citizens" || dealOf(policies) === "offramp";
  const protest = willProtest(covers, state.unemployment, state.stability, needsMet);
  const unrest0 = asUnrest(state.unrest, state.stability);
  const damage = waveDamage(unrest0.wave, asPolice(policies.police));
  const migration = nextMigration(
    asMigration(state.migration, state.population, state.policies.gates),
    state.population,
    population,
    policies,
    techs,
  );
  // In the first two open years newcomers create no jobs at all yet: they only add to the people looking.
  const earlyGates = policies.gates === "open" && (migration.openYears ?? 3) <= 2;
  const demandPop = population - (earlyGates ? 1 : NEWCOMER_DEMAND_GAP) * migration.newcomers;
  // Hiring stays capped unless new automation, a protest, or a utility short forces a jump.
  // Retraining and other programs keep the cap: people cannot be placed all in one year.
  // The year the newcomers' hiring arrives (third open year), firms take on the waiting arrivals at once.
  const hiringWave = policies.gates === "open" && (migration.openYears ?? 0) === 3;
  const gentle =
    !deepening && !protest && !hiringWave && worstCover(covers) >= 0.95;
  const prevEmployed = new Map(state.sectors.map((sector) => [sector.id, sector.employed]));
  const ai0 = asAi(state.ai);
  const adoption = nextAdoption(ai0.adoption, state.year + 1, policies, state.unemployment);
  const econ = project({
    pop: population,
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
      construction: book ? serviceCapex(state.works, energy0) : 0,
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
    },
  });
  let withCrews = econ;
  let treasury = state.treasury + withCrews.taxRevenue - withCrews.spending;
  let loans = billed.loans;
  const rescue = coverOverdraft(treasury, loans);
  treasury = rescue.treasury;
  loans = rescue.loans;
  let openedPlants = opened;
  let finalWorks = builtWorks;
  let finalEnergy = priced;
  let researchFunded = researchCost > 0;
  let austerity: string[] = [];
  if (treasury < 0) {
    const trimmed = trimDiscretionary(withCrews.spend, -treasury);
    austerity = trimmed.cut;
    const cancelledBuild = withCrews.spend.construction > 0 && trimmed.spend.construction < withCrews.spend.construction;
    if (cancelledBuild) {
      finalWorks = state.works;
      finalEnergy = { ...energy0, oilPrice, retire: 0 };
      openedPlants = [];
    }
    if (withCrews.spend.research > 0 && trimmed.spend.research < withCrews.spend.research) researchFunded = false;
    withCrews = { ...withCrews, spend: trimmed.spend, spending: spendTotal(trimmed.spend) };
    treasury = state.treasury + withCrews.taxRevenue - withCrews.spending + rescue.taken.length * LOAN_SIZE;
  }
  const researched = book ? tickResearch(finalEnergy, researchFunded) : { energy: finalEnergy, finished: null };
  finalEnergy = researched.energy;
  const researchLabels = researched.finished ? [`Research done · ${researchDef(researched.finished).name}`] : [];
  const police = POLICE[asPolice(policies.police)];
  const crime = clamp(Math.round(crimeIndex(withCrews.unemployment, worstCover(covers), needsMet) * police.crime), 0, 100);
  const pressure = population / Math.max(1, migration.housing);
  // Tax hikes sting in the year they bite and fade over two or three years; cuts earn a small bump.
  const taxStep = taxChange(cleanPolicies(state.enacted ?? state.policies), policies);
  const taxAnger = Math.round(((unrest0.taxAnger ?? 0) * TAX_ANGER_FADE + taxStep.anger) * 10) / 10;
  const strain = newcomerStrain(migration, population, policies.gates === "open");
  const rent = rentPain(homePrice({ migration }));
  const shortYears = nextShortYears(covers, state.shortYears);
  const air = pollutionMood(pollutionIndex({ sectors: withCrews.sectors, energy: finalEnergy, policies, covers }));
  const calmStability = nextStability(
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
      social: police.stability - crowdingPenalty(pressure) - taxAnger + taxStep.cut - strain - rent + air,
    },
  );
  const year = state.year + 1;
  const unrestStep = nextUnrest(unrest0, calmStability, asPolice(policies.police), year);
  const stability = unrestStep.started ? clamp(calmStability - UNREST_HIT, 0, 100) : calmStability;
  const newlyCalmed = unrestStep.unrest.calmed.filter((line) => !unrest0.calmed.includes(line));
  const nextView = { ...withCrews, stability, treasury };
  const labels = book
    ? [
        ...statuteLabels(state, techs),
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
    works: clearStaged(finalWorks),
    energy: finalEnergy,
    ai: { adoption, youthGap: withCrews.youthGap },
    jobs: withCrews.jobs,
    unrest: { ...unrestStep.unrest, taxAnger },
    migration,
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
    bulletin: book
      ? writeBulletin(state, nextView, newTechNames, {
          protest,
          covers,
          shorts: utilityShortPain(covers, shortYears),
          opened: openedPlants,
          loans: rescue.taken.map((loan) => `Loan ${loan.name} at ${(loan.rate * 100).toFixed(1)}%`),
          austerity,
          research: researched.finished ? researchDef(researched.finished).name : null,
          wave: unrestStep.started,
          ongoing: unrest0.wave ? { ...unrest0.wave, cut: damage.share } : null,
          police: asPolice(policies.police),
          calmed: newlyCalmed.length > 0 ? Math.min(...newlyCalmed) : null,
          crowded: Math.max(0, Math.round(population - migration.housing)),
          newcomers: migration.newcomers,
          oil: { from: energy0.oilPrice, to: oilPrice, share: oilShock !== 0 || energy0.fleet.oil.crew + energy0.fleet.oil.auto > 0 },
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

export function advance(input: Ledger): Ledger {
  const state = ensureTrail(input);
  const techs = tickTechs(state.techs);
  const labels = statuteLabels(state, techs);
  const closed = settle(state, state.policies, techs, true);
  if (labels.length > 0) {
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

  const cause =
    newTechNames.length > 0 && du >= 0.004 ? "" : yearCause(prev, next, worst);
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
      line.startsWith("Spending") ||
      line.startsWith("Tax") ||
      line.startsWith("The reserve"),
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
    cityLines.push(`Stability slipped below ${city.calmed}, but people are waiting to see if the last protests changed anything.`);
  }
  if (city?.crowded && city.crowded > next.laborForce * 0.008) {
    cityLines.push(`Homes are short by about ${formatInt(city.crowded)} places. Rents are climbing and tempers with them.`);
  }
  if (city?.opened.length) cityLines.push(`${listNames(city.opened.map((line) => line.replace(" opened", "")))} opened.`);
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
  const picked = [...cityLines, lead, jobless, aiLine, firmLine, priceLine, money, loanLine, gapLine, stable].filter(
    (line, index, all) => line && all.indexOf(line) === index,
  );
  return picked.slice(0, 7).join(" ");
}

function nextStability(
  prev: Ledger,
  econ: Project,
  treasury: number,
  newTechCount: number,
  techs: Record<TechId, TechState>,
  fiscal: { rescued: boolean; taken: number; debt: number; austerity?: boolean; social?: number } = {
    rescued: false,
    taken: 0,
    debt: 0,
  },
): number {
  const u = econ.unemployment;
  const price = econ.goodsRatio;
  let delta = 0;
  const deal = dealOf(prev.policies);
  const needs =
    prev.policies.stipend || prev.policies.dividend || prev.policies.ownership === "citizens" || deal === "offramp";
  if (u > 0.09) delta += (0.09 - u) * (needs ? 28 : 64);
  else if (u < 0.045) delta += 0.4;

  // Cheaper goods help people who can still buy them. Without a stipend,
  // dividend, or resident ownership, the unemployed do not get that bonus.
  const priceGain = clamp(Math.max(0, 1 - price) * 26, 0, 11);
  // A stipend pays the bills, not for a reason to get up. With many people idle, cheap goods count for less.
  if (needs) delta += priceGain * (1 - clamp((u - 0.1) * 1.5, 0, 0.25));
  else {
    delta += priceGain * clamp(1 - u, 0, 1);
    if (u > 0.08 && price < 0.98) delta -= (0.98 - price) * (u - 0.08) * 28;
  }

  // Young people shut out of first jobs, and displaced desk workers, are loud and organized.
  const jobs = econ.jobs;
  if (jobs) {
    const yu = jobs.youthUnemployment;
    if (yu > 0.18) delta -= Math.min(needs ? 2.5 : 5, (yu - 0.18) * (needs ? 6 : 14));
    const desk = jobs.officeJobless / Math.max(1, econ.laborForce);
    delta -= Math.min(needs ? 1.5 : 3.5, desk * (needs ? 24 : 45));
  }
  if (prev.policies.stipend) delta += 4.2 + (u > 0.08 ? Math.min(3.2, (u - 0.08) * 24) : 0);
  if (prev.policies.dividend) delta += 3.6;
  if (deal === "offramp" && !prev.policies.dividend && (econ.firmPaid?.dividend ?? 0) > 0) {
    const full = Math.max(1, programCosts(prev.population, econ.unemployed).dividend);
    delta += 3.6 * clamp((econ.firmPaid?.dividend ?? 0) / full, 0, 1);
  }
  if (prev.policies.ownership === "citizens" && econ.profit > 0) delta += 2.4;
  if (prev.policies.works) delta += 1.1;
  const anyLive = TECHS.some((tech) => techs[tech.id].activeYears > 0);
  if (prev.policies.retrain && anyLive) delta += 1.6;
  if (deal === "offramp" && !prev.policies.retrain) delta += 1.2;
  if (prev.policies.wageFloor && u < 0.1) delta += 0.6;
  if (prev.policies.wageFloor && u > 0.16) delta -= 1.2;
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
  if (stack >= 5) delta -= 3.5;
  else if (stack >= 4) delta -= 2.4;
  else if (stack >= 3) delta -= 0.4;
  // Brackets: the middle class and the poor feel a high tax every year; the wealthy grumble but leave instead.
  const bands = taxBrackets(prev.policies);
  if (bands.middle === "high") delta -= 1.2;
  if (bands.poor === "high") delta -= 1.6;
  if (bands.poor === "low") delta += 0.4;
  if (bands.rich === "high") delta -= 0.5;
  // A heavy overall tax burden wears on everyone year after year once two or more brackets sit high.
  const burden = incomeRate(prev.policies);
  if (burden > 0.3) delta -= Math.min(2.5, (burden - 0.3) * 90);
  if (bands.rich === "high" || bands.middle === "high" || bands.poor === "high") {
    // Sitting on a huge surplus under a high tax looks like over-collection.
    if (treasury > 400_000_000) delta -= 1.4;
    if (treasury > 800_000_000) delta -= 1.2;
  }
  if (bands.middle === "low" && !prev.policies.works && !prev.policies.stipend) delta -= 0.4;
  // Shops closing under a heavy commerce tax are noticed.
  if (asTaxBand(prev.policies.taxCommerce) === "high") delta -= 0.4;
  if (prev.policies.gates === "open" && u > 0.15) delta -= 1.7;
  if (prev.policies.gates === "tight" && u > 0.11) delta += 0.8;
  const goods = (econ.automatons * AUTOMATON_OUTPUT) / Math.max(1, econ.laborForce);
  if (price >= 0.98) delta += clamp(goods * 1.2, 0, 2);
  if (newTechCount > 0) {
    if (needs) delta -= Math.min(2, newTechCount * 0.2);
    else delta -= Math.min(7, newTechCount * 0.7 + Math.max(0, u - 0.07) * 20);
  }
  if (fiscal.rescued) delta -= 2 + Math.min(10, fiscal.taken * 2);
  if (fiscal.austerity) delta -= 6;
  if (fiscal.debt > LOAN_SIZE) {
    delta -= Math.min(18, (fiscal.debt - LOAN_SIZE) / 50_000_000);
  }
  if (treasury < 0) delta -= 4 + Math.min(12, -treasury / 8_000_000);
  const prevReal = prev.realWage || prev.avgWage;
  if (econ.realWage < prevReal * 0.97) delta -= 1;
  if (econ.realWage > prevReal * 1.04 && u < 0.12) delta += 0.4;
  const infl = econ.inflation;
  if (infl > 0.035) {
    const excess = infl - 0.035;
    delta -= excess * 70 + excess * excess * 350;
  }
  if (infl < -0.01) {
    const gap = -0.01 - infl;
    delta -= gap * 35 + (u > 0.08 ? gap * 25 : 0);
  }
  // Utilities under 100% mean outages, rationing, or garbage in the streets. The pain grows if it lasts.
  const outages = utilityShortPain(prev.covers ?? { power: 1, water: 1, waste: 1 }, asShortYears(prev.shortYears));
  delta -= outages.total;
  if (prev.crime > 22) delta -= (prev.crime - 22) * 0.09;
  if (prev.protest) delta -= 5;
  // Crowding and a heavy police hand.
  delta += fiscal.social ?? 0;
  const shock =
    newTechCount >= 3 ||
    fiscal.rescued ||
    fiscal.taken >= 2 ||
    fiscal.austerity ||
    fiscal.debt > 400_000_000 ||
    treasury < 0 ||
    infl > 0.1;
  delta = clamp(delta, shock ? -20 : -12, 8);
  return clamp(Math.round(prev.stability + delta), 0, 100);
}

export function toggleTech(state: Ledger, id: TechId): Ledger {
  const current = state.techs[id];
  if (current.activeYears > 0) return state;
  return {
    ...state,
    techs: {
      ...state.techs,
      [id]: { on: !current.on, activeYears: 0 },
    },
  };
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
  if (status === "off") return firm >= 0.005 ? firmText : FIRM_AI[sectorId].ceiling > 0 ? "No AI yet" : "No automation";
  if (status === "staged") return firm >= 0.005 ? `${firmText} · automation staged` : "Staged for next year";
  const share = intensityOf(sector, techs);
  if (share < 0.22) return `Automated · year ${tech.activeYears} · light`;
  if (share < 0.45) return `Automated · year ${tech.activeYears} · partial`;
  return `Automated · year ${tech.activeYears} · heavy`;
}

export function formatBalance(tax: number, spending: number): string {
  return formatMarks(tax - spending);
}
