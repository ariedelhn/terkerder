import type {
  AgeId,
  Bracket,
  CharterId,
  Homebuild,
  Ownership,
  Police,
  Policies,
  PublicHiring,
  SectorDef,
  SectorId,
  ServiceId,
  TaxBand,
  TechId,
  WorksOffice,
} from "./types.ts";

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

export const OWNERSHIP_IDS: readonly Ownership[] = ["firms", "city", "citizens"];

export const TAX_RATES = { low: 0.22, mid: 0.26, high: 0.31 } as const;

export const TAX_IDS: readonly TaxBand[] = ["low", "mid", "high"];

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

export const HOMEBUILD_IDS: readonly Homebuild[] = ["off", "some", "big"];

/** Extra homes a year as a share of the stock, and yearly cost at census prices, before automation. */
export const HOMEBUILD: Record<
  Exclude<Homebuild, "off">,
  { build: number; cost: number; jobs: number }
> = {
  some: { build: 0.007, cost: 20_000_000, jobs: 500 },
  big: { build: 0.014, cost: 42_000_000, jobs: 1000 },
};

/** Prefab and robot builders: faster and cheaper home building when site machines are on. */
export const AUTO_BUILD_SPEED = 1.5;

export const AUTO_BUILD_COST = 0.55;

/** Site machines also speed up and halve the cost of city utility builds. */
export const SITE_MACHINES_BUILD_TIME = 0.5;
export const SITE_MACHINES_BUILD_COST = 0.5;

/** Shared yearly Build crews (public works department). */
export const BASE_BUILD_CREWS = 6;
export const CREWS_POP_STEP = 18_000;
export const OVERLOAD_COST_STEP = 0.15;
export const OVERLOAD_COST_MAX = 1.9;
export const OVERLOAD_CAP_MULT = 2;
export const CONSTRUCTION_JOBS_PER_CREW = 80;
export const ROLLOUT_CREWS = 1;
export const ROLLOUT_YEARS = 3;

export const WORKS_OFFICE_IDS: readonly WorksOffice[] = ["standard", "expanded", "major"];

/** Extra Build crews and yearly cost (census coins, scaled by pop) for the Public works office. */
export const WORKS_OFFICE: Record<WorksOffice, { crews: number; cost: number }> = {
  standard: { crews: 0, cost: 0 },
  expanded: { crews: 3, cost: 18_000_000 },
  major: { crews: 6, cost: 42_000_000 },
};

export const BAND_RANK: Record<TaxBand, number> = { low: 0, mid: 1, high: 2 };

export const HEAVY_CENSUS = 9_000;

export const PUBLIC_HIRING_IDS: readonly PublicHiring[] = ["off", "some", "big"];

export const POLICE_IDS: readonly Police[] = ["low", "normal", "strong"];

/**
 * Police budget per resident (census pay), and how each level changes a protest wave.
 * Normal police are already part of the old standing-services cost, so a normal city pays the same as before.
 */
export const POLICE: Record<
  Police,
  { perCapita: number; damage: number; shorten: number; crime: number; stability: number }
> = {
  low: { perCapita: 170, damage: 1.3, shorten: -1, crime: 1.2, stability: 0 },
  normal: { perCapita: 330, damage: 1, shorten: 0, crime: 1, stability: 0 },
  strong: { perCapita: 660, damage: 0.6, shorten: 1, crime: 0.85, stability: -0.4 },
};

/** Protest waves start each time stability falls past another of these lines. */
export const UNREST_START = 70;

export const UNREST_STEP = 5;

export const UNREST_LINES: readonly number[] = Array.from(
  { length: UNREST_START / UNREST_STEP },
  (_, i) => UNREST_START - i * UNREST_STEP,
);

/** Years after a wave starts when no new wave can start. */
export const UNREST_COOLDOWN = 2;

/** One-time stability cost when a wave breaks out. */
export const UNREST_HIT = 2;

/** Shops and offices take the road blockades; so do freight and building sites. */
export const BLOCKADE_SECTORS: ReadonlySet<SectorId> = new Set<SectorId>([
  "services",
  "office",
  "food",
  "transport",
  "housing",
]);

/** Share of recent arrivals who settle into work and a home each year. */
export const SETTLE_RATE = 0.5;

/** Unsettled newcomers spend and create jobs at 40% of a settled resident. */
export const NEWCOMER_DEMAND_GAP = 0.6;

/** How fast the gates' hiring effect builds or fades per year. */
export const GATE_RAMP_STEP = 0.5;

/** Births minus deaths: growth above this is people arriving. */
export const NATURAL_GROWTH = 0.0035;

/** Homes for this share more people than live in the city at the census. */
export const OPEN_HOUSING_SLACK = 1.025;

export const LOAN_SIZE = 80_000_000;

export const LOAN_RATE = 0.07;

export const LOAN_STEP = 0.005;

export const LOAN_TERM = 10;

/** Crew on one staffed plant. Automated plants keep a tenth of that. */
export const PLANT_CREW: Record<ServiceId, number> = {
  power: 48,
  water: 36,
  waste: 42,
};

export const AUTO_JOB_SHARE = 0.1;

export const AUTO_COST_SHARE = 0.5;

/** Utilities autopilot setup fee per utility, paid in the rollout year (census coins, scaled by city size). */
export const UTILITY_AUTOPILOT_SETUP = 12_000_000;
/** Utilities autopilot yearly fee per live utility (census coins, scaled by city size). */
export const UTILITY_AUTOPILOT_FEE = 2_000_000;
/** Projected cover the autopilot keeps: capacity including builds under way, over next year's demand. */
export const UTILITY_AUTOPILOT_HEADROOM = 1.15;
/** The autopilot starts no build while the reserve is below this (census coins, scaled by prices). */
export const UTILITY_AUTOPILOT_RESERVE_FLOOR = 100_000_000;
/**
 * Cash cushion the power autopilot keeps when it builds one cheap solar farm below the reserve
 * floor. The farm's full cost plus this cushion must be covered by cash on hand.
 */
export const AUTOPILOT_CHEAP_SOLAR_CUSHION = 20_000_000;
/** Loan repayments above this share of tax revenue trigger the treasurer's warning. */
export const DEBT_SERVICE_WARN_SHARE = 0.15;
/**
 * Early treasurer warning: repayments now owed (including loans just taken) at or above this
 * share of tax revenue, or a second open loan, whichever comes first.
 */
export const DEBT_SERVICE_EARLY_SHARE = 0.05;
/** Middle step of the treasurer's debt warning. */
export const DEBT_SERVICE_RISING_SHARE = 0.1;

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
    detail:
      "A shortfall cuts shifts. A staffed plant hires a crew. An automated one hires about a tenth of that.",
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
    detail:
      "A shortfall slows arrivals. A staffed works hires a crew. Automation keeps a tenth of those jobs.",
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
    detail:
      "Overflow brings protests. A staffed plant hires a crew. An automated plant costs half as much to run.",
  },
];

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

export const OFFRAMP_TRAIN_SPLIT = 0.55;

/** Share of unfilled positions that would have gone to young entrants. */
export const ENTRY_SHARE = 0.55;

/** Share of last year's shut-out youth who are still young and still shut out. */
export const YOUTH_GAP_FADE = 0.7;

/** Share of looking adults who are in their early twenties. */
export const YOUNG_ADULT_SHARE = 0.11;

/** Share of displaced office workers who go after service and shop jobs. */
export const DOWNSHIFT_SHARE = 0.4;

/** Public hiring: share of displaced workers absorbed, a floor, and a cap as a share of the labor force. */
export const PUBLIC_HIRING: Record<
  Exclude<PublicHiring, "off">,
  { share: number; floor: number; cap: number }
> = {
  some: { share: 0.3, floor: 350, cap: 0.035 },
  big: { share: 0.6, floor: 800, cap: 0.075 },
};

export const PUBLIC_SPLIT: Partial<Record<SectorId, number>> = {
  health: 0.45,
  education: 0.35,
  government: 0.2,
};

/** Benefits and supervision on top of each public wage. */
export const PUBLIC_JOB_OVERHEAD = 1.1;

/** Measured real output counts one machine as this many worker-years: what it makes keeps getting cheaper. */
export const AI_GDP_WEIGHT = 3;

/** Jobs per unit of output growth when there is too little pre-AI history to measure it. */
export const OKUN_ELASTICITY = 1;

export const PRIVATE_SECTORS: ReadonlySet<SectorId> = new Set<SectorId>([
  "housing",
  "transport",
  "food",
  "energy",
  "services",
  "office",
]);

/** Headcount shares. They sum to 1 and, with the looking rates, to a 60% labor force. */
export const AGE_SHARE: Record<AgeId, number> = {
  children: 0.18,
  teens: 0.08,
  adults: 0.6,
  seniors: 0.14,
};

export const TEEN_LOOK = 0.4;

export const SENIOR_LOOK = 0.1;

export const ADULT_LOOK =
  (PARTICIPATION - AGE_SHARE.teens * TEEN_LOOK - AGE_SHARE.seniors * SENIOR_LOOK) /
  AGE_SHARE.adults;

export const AGE_BANDS: readonly { id: AgeId; label: string; detail: string }[] = [
  { id: "children", label: "Children", detail: "Under 15. Not counted." },
  { id: "teens", label: "Teens", detail: "15–19. Some are looking." },
  { id: "adults", label: "Adults", detail: "20–64. Most are looking." },
  { id: "seniors", label: "Seniors", detail: "65 and older. A few still work." },
];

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
    detail:
      "Machines take heavy construction. Each one makes ten times the goods. Homes get cheaper. Crews are fired, and the profit goes to whoever owns the machines.",
  },
  {
    id: "transport",
    name: "Auto freight",
    sectorId: "transport",
    detail:
      "Yards and routes run with far fewer crews. Freight gets cheaper, and the profit is real. The people who lost the shift need a way to buy it.",
  },
  {
    id: "food",
    name: "Food lines",
    sectorId: "food",
    detail:
      "Factories and packing lines replace crews. Food gets cheaper for everyone else. The laid-off adults do not eat the surplus unless someone pays them.",
  },
  {
    id: "energy",
    name: "Plant controls",
    sectorId: "energy",
    detail:
      "Controls run the plants. Output jumps. The wage bill collapses, and so does most of the tax from this industry.",
  },
  {
    id: "services",
    name: "Service desks",
    sectorId: "services",
    detail:
      "Routine service moves to machines. Customers pay less. Workers in the industry lose the shift.",
  },
  {
    id: "government",
    name: "Clerk models",
    sectorId: "government",
    detail:
      "Filing and routine permits move to models. The tax desk keeps some people. The rest of the city gets faster service.",
  },
  {
    id: "health",
    name: "Care assistants",
    sectorId: "health",
    detail:
      "Notes and routing are automated. Hands-on care mostly stays. A mild cut, and cheaper basic care.",
  },
  {
    id: "education",
    name: "School tutors",
    sectorId: "education",
    detail:
      "Drills and grading move to tutors. Classrooms keep teachers. Fees and class sizes ease.",
  },
  {
    id: "law",
    name: "Case systems",
    sectorId: "law",
    detail:
      "Paperwork is automated. Patrols stay. The smallest job loss, and a little more capacity on the street.",
  },
  {
    id: "office",
    name: "Office models",
    sectorId: "office",
    detail:
      "AI drafts, codes, books, and answers. Firms stop replacing the people who leave, and the newest hires are the first not taken on.",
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

export const NEUTRAL: Policies = {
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
  worksOffice: "standard",
};

/**
 * Rules a new game opens with: the neutral rules plus the AI levy, which players switch off to opt out.
 * NEUTRAL stays levy-free because older saves that never had the field fall back to it.
 */
export const OPENING_POLICIES: Policies = { ...NEUTRAL, aiLevy: true, firmDeal: "levy" };

const OPEN_EMPLOYED = SECTORS.reduce((sum, sector) => sum + sector.baseSlots, 0);

const OPEN_LF = Math.round(BASE_POP * PARTICIPATION);

const OPEN_TIGHTNESS = OPEN_EMPLOYED / OPEN_LF;

export const OPEN_WAGE_FACTOR = 0.74 + OPEN_TIGHTNESS * 0.34;

/** Jobs do not all scale with headcount. The port has limited berths. */
export const JOB_ELASTICITY: Record<SectorId, number> = {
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

export const SECTOR_SHORT: Record<SectorId, string> = {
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

export const MAX_EMERGENCY_LOANS_PER_YEAR = 8;

export const MAX_AUTO_LOANS = 10;

/**
 * Industry automation model (roadmap item #7, Step A starting numbers; Step C tunes them).
 * dropIn: ceiling of drop-in AI. deep: ceiling once firms start the named deep rollout.
 * speed: drop-in pace per year at full maturity. deepSpeed: deep-rollout pace.
 * deepStart: year the deep phase can begin on Neutral. late: extra yearly climb in years 40-120.
 */
export const INDUSTRY_MODEL: Record<
  SectorId,
  { dropIn: number; deep: number; speed: number; deepSpeed: number; deepStart: number; late: number }
> = {
  office: { dropIn: 0.55, deep: 0.7, speed: 0.05, deepSpeed: 0.035, deepStart: 12, late: 0 },
  services: { dropIn: 0.3, deep: 0.45, speed: 0.018, deepSpeed: 0.02, deepStart: 16, late: 0.002 },
  transport: { dropIn: 0.3, deep: 0.75, speed: 0.015, deepSpeed: 0.03, deepStart: 18, late: 0.002 },
  food: { dropIn: 0.28, deep: 0.5, speed: 0.013, deepSpeed: 0.02, deepStart: 18, late: 0.002 },
  energy: { dropIn: 0.22, deep: 0.65, speed: 0.01, deepSpeed: 0.022, deepStart: 20, late: 0.003 },
  housing: { dropIn: 0.14, deep: 0.5, speed: 0.006, deepSpeed: 0.018, deepStart: 28, late: 0.004 },
  health: { dropIn: 0.1, deep: 0.22, speed: 0.004, deepSpeed: 0.01, deepStart: 30, late: 0 },
  education: { dropIn: 0.08, deep: 0.25, speed: 0.003, deepSpeed: 0.01, deepStart: 32, late: 0 },
  government: { dropIn: 0.1, deep: 0.35, speed: 0, deepSpeed: 0.01, deepStart: 99, late: 0 },
  law: { dropIn: 0.05, deep: 0.18, speed: 0, deepSpeed: 0.008, deepStart: 99, late: 0 },
};

/** Deep rollout pace multiplier (was 3 in Steps A/B; eased so the deep phase arrives gradually). */
export const DEEP_ROLLOUT_MULT = 2;

/** Share of the drop-in ceiling an industry must reach before firms start the deep rollout. */
export const DEEP_OPEN_SHARE = 0.5;

/** Years earlier a subsidized private industry may start its deep rollout. */
export const SUBSIDY_DEEP_LEAD = 4;

/** Years later a taxed private industry starts its deep rollout. */
export const TAX_DEEP_DELAY = 4;

export const PRIVATE_STANCE_PACE = { tax: 0.65, neutral: 1, subsidize: 1.4 } as const;

/** Share of an industry's machine profit collected when its automation is taxed. */
export const INDUSTRY_TAX_SHARE = 0.08;

/** Share of an industry's wage bill paid each year while its automation is subsidized. */
export const INDUSTRY_SUBSIDY_SHARE = 0.03;

/** Years for a public modernization program to reach about 98% of its deep ceiling. */
export const PUBLIC_MODERNIZE_YEARS = 6;

/** Yearly census cost of a public modernization program while it rolls out, at the opening city size. */
export const PUBLIC_MODERNIZE_COST: Record<"government" | "health" | "education" | "law", number> = {
  government: 6_000_000,
  health: 5_000_000,
  education: 4_000_000,
  law: 2_000_000,
};

/**
 * Stage 2 step 3: empty homes and the housing market. Vacancy is the share of homes nobody lives in.
 * Healthy vacancy is about 3-7%. Above 7%, prices drift down (up to -2%/yr) and private building slows
 * (up to -40%). Below 3%, prices rise faster (up to +1.2%/yr).
 */
export const VACANCY_SOFT = 0.07;
export const VACANCY_TIGHT = 0.03;
/** Price drift per vacancy point (1% = 0.01) above 7%. */
export const VACANCY_PRICE_DOWN_PER_POINT = 0.2;
export const VACANCY_PRICE_DOWN_MAX = 0.02;
/** Extra price rise per vacancy point below 3%. */
export const VACANCY_PRICE_UP_PER_POINT = 0.4;
export const VACANCY_PRICE_UP_MAX = 0.012;
/** Private building slowdown per vacancy point above 7%. */
export const VACANCY_BUILD_SLOW_PER_POINT = 4;
export const VACANCY_BUILD_SLOW_MAX = 0.4;
