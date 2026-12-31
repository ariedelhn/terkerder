import { DIVIDEND_PER, PRICE_CENSUS, SECTORS, STIPEND_PER } from "./constants.ts";
import { homePrice, pollutionIndex } from "./environment.ts";
import {
  housingBracketsOf,
  housingShortageImpact,
} from "./housing-brackets.ts";
import { displacedShare, machineOutput } from "./jobs.ts";
import { clamp } from "./math.ts";
import type {
  IndustryBook,
  Policies,
  SectorId,
  TechId,
  TechState,
  Ledger,
} from "./types.ts";

/** Cost of living for one person for one year, in census coins, at the opening census. */
export const LIVING_BASKET_BASE = 16_000;

/** Basket shares at the census: housing 40%, food 25%, transport 15%, recreation 10%, healthcare 10%. */
export const BASKET_SHARE = {
  housing: 0.4,
  food: 0.25,
  transport: 0.15,
  recreation: 0.1,
  healthcare: 0.1,
} as const;

/** Housing squeeze from bracket shortages: +min(20%, bracketPain * 0.8). */
export const HOUSING_SQUEEZE_MAX = 0.2;
export const HOUSING_SQUEEZE_PER_PAIN = 0.8;

/** Oil freight passed into food prices. */
export const FOOD_OIL_PASS = 0.06;
export const FOOD_OIL_MIN = -0.05;
export const FOOD_OIL_MAX = 0.15;

/** Oil passed into transport prices. */
export const TRANSPORT_OIL_PASS = 0.1;
export const TRANSPORT_OIL_MIN = -0.08;
export const TRANSPORT_OIL_MAX = 0.25;

/** Healthcare cost change per pollution point away from the census (100). */
export const HEALTH_POLLUTION_PER_POINT = 0.008;
export const HEALTH_POLLUTION_MIN = -0.1;
export const HEALTH_POLLUTION_MAX = 0.6;

/** City clinics and public health: standing services surcharge once pollution passes 105, capped at +12%. */
export const CITY_HEALTH_POLLUTION_START = 105;
export const CITY_HEALTH_POLLUTION_PER_POINT = 0.0018;
export const CITY_HEALTH_SURCHARGE_MAX = 0.12;

/** Extra inflation when stipend + dividend for a jobless person exceed the basket: 4% per 100% over, capped at +3.5%/yr. */
export const OVERPAY_INFLATION_PER_EXCESS = 0.04;
export const OVERPAY_INFLATION_MAX = 0.035;
/** Advisors flag overpaying once support passes this share of the basket. */
export const OVERPAY_WARN_RATIO = 1.15;

/** Stepper steps, in census coins a year. */
export const STIPEND_STEP = 1_000;
export const DIVIDEND_STEP = 500;
export const STIPEND_MAX = 40_000;
export const DIVIDEND_MAX = 20_000;

export type BasketPart = {
  key: keyof typeof BASKET_SHARE;
  label: string;
  amount: number;
};

export type LivingBasket = {
  total: number;
  parts: BasketPart[];
};

export type BasketInputs = {
  homePrice: number;
  /** Shortage squeeze driver (bracketPain), from last year's housing. */
  bracketPain: number;
  foodGoods: number;
  transportGoods: number;
  goods: number;
  oilPrice: number;
  pollution: number;
};

function safe(n: unknown, fallback: number): number {
  return typeof n === "number" && Number.isFinite(n) ? n : fallback;
}

/** The five-item cost-of-living basket, in census coins per person-year. */
export function livingBasket(input: Partial<BasketInputs>): LivingBasket {
  const hp = Math.max(1, safe(input.homePrice, 100));
  const pain = Math.max(0, safe(input.bracketPain, 0));
  const oil = Math.max(0, safe(input.oilPrice, 1));
  const pollution = Math.max(0, safe(input.pollution, 100));
  const food = Math.max(0.1, safe(input.foodGoods, 1));
  const transport = Math.max(0.1, safe(input.transportGoods, 1));
  const goods = Math.max(0.1, safe(input.goods, 1));

  const squeeze = Math.min(HOUSING_SQUEEZE_MAX, pain * HOUSING_SQUEEZE_PER_PAIN);
  const housing = LIVING_BASKET_BASE * BASKET_SHARE.housing * (hp / 100) * (1 + squeeze);
  const foodCost =
    LIVING_BASKET_BASE *
    BASKET_SHARE.food *
    food *
    (1 + clamp((oil - 1) * FOOD_OIL_PASS, FOOD_OIL_MIN, FOOD_OIL_MAX));
  const transportCost =
    LIVING_BASKET_BASE *
    BASKET_SHARE.transport *
    transport *
    (1 + clamp((oil - 1) * TRANSPORT_OIL_PASS, TRANSPORT_OIL_MIN, TRANSPORT_OIL_MAX));
  const recreation = LIVING_BASKET_BASE * BASKET_SHARE.recreation * goods;
  const healthcare =
    LIVING_BASKET_BASE *
    BASKET_SHARE.healthcare *
    (1 +
      clamp(
        (pollution - 100) * HEALTH_POLLUTION_PER_POINT,
        HEALTH_POLLUTION_MIN,
        HEALTH_POLLUTION_MAX,
      ));
  const parts: BasketPart[] = [
    { key: "housing", label: "Housing", amount: housing },
    { key: "food", label: "Food", amount: foodCost },
    { key: "transport", label: "Transport", amount: transportCost },
    { key: "recreation", label: "Recreation & basics", amount: recreation },
    { key: "healthcare", label: "Healthcare", amount: healthcare },
  ];
  const total = parts.reduce((sum, p) => sum + p.amount, 0);
  return { total, parts };
}

/** Goods price ratio for one sector, same formula as the city-wide priceRatio. */
export function sectorGoodsRatio(
  id: SectorId,
  techs: Record<TechId, TechState>,
  adoption?: Record<SectorId, number> | null,
  industry?: IndustryBook | null,
): number {
  const sector = SECTORS.find((s) => s.id === id);
  if (!sector || sector.baseSlots <= 0) return 1;
  const gone = displacedShare(sector, techs, adoption, industry);
  const humans = sector.baseSlots * (1 - gone);
  const machines = gone > 0 && gone < 0.98 ? sector.baseSlots * gone : 0;
  const output = humans + machines * machineOutput(sector, techs, adoption, industry);
  return clamp(1 / Math.pow(output / sector.baseSlots, 0.35), 0.55, 1.08);
}

/** City-wide goods ratio, same formula as jobs.priceRatio (kept local to avoid import cycles). */
export function overallGoodsRatio(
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

/** Pollution surcharge on standing services (city clinics and public health), 0 .. 0.12. */
export function healthSurcharge(pollution: number): number {
  const p = safe(pollution, 100);
  return clamp(
    (p - CITY_HEALTH_POLLUTION_START) * CITY_HEALTH_POLLUTION_PER_POINT,
    0,
    CITY_HEALTH_SURCHARGE_MAX,
  );
}

/** Yearly stipend per unemployed person, census coins. Off means 0; on without an amount means the old 11,000. */
export function stipendAmountOf(policies: Partial<Policies> | null | undefined): number {
  if (!policies?.stipend) return 0;
  const raw = policies.stipendAmount;
  if (typeof raw === "number" && Number.isFinite(raw)) return clamp(raw, 0, STIPEND_MAX);
  return STIPEND_PER;
}

/** Yearly dividend per resident, census coins. Off means 0; on without an amount means the old 1,200. */
export function dividendAmountOf(policies: Partial<Policies> | null | undefined): number {
  if (!policies?.dividend) return 0;
  const raw = policies.dividendAmount;
  if (typeof raw === "number" && Number.isFinite(raw)) return clamp(raw, 0, DIVIDEND_MAX);
  return DIVIDEND_PER;
}

/** Clean a saved amount: keep a finite non-negative number, otherwise drop it (old default applies). */
export function asSupportAmount(raw: unknown, max: number): number | undefined {
  if (typeof raw !== "number" || !Number.isFinite(raw) || raw < 0) return undefined;
  return Math.min(max, Math.round(raw));
}

/**
 * Real city-paid dividend per resident's share, total census coins (not per person): the dividend line
 * minus profit shares from citizen ownership, capped at the amount the player set.
 */
export function policyDividendPaid(
  spendDividend: number,
  policies: Partial<Policies> | null | undefined,
  pop: number,
  cola: number,
): number {
  const promised = dividendAmountOf(policies) * Math.max(0, pop) * Math.max(0.1, cola);
  return Math.max(0, Math.min(spendDividend, promised)) / Math.max(0.1, cola);
}

/** Extra yearly inflation from paying a jobless person more than the basket. */
export function overpayInflation(supportRatio: number): number {
  if (!Number.isFinite(supportRatio)) return 0;
  return Math.min(OVERPAY_INFLATION_MAX, Math.max(0, supportRatio - 1) * OVERPAY_INFLATION_PER_EXCESS);
}

/** Share of the default program bonus kept: scales with the amount up to the old default, never above 1. */
export function supportLevel(amount: number, standard: number): number {
  if (!(standard > 0)) return 0;
  return clamp(amount / standard, 0, 1);
}

export type SupportView = {
  basket: LivingBasket;
  /** Real stipend per unemployed person, census coins a year. */
  stipend: number;
  /** Real dividend per resident, census coins a year (city dividend plus firm-paid dividend). */
  dividend: number;
  /** stipend + dividend for a jobless person. */
  joblessSupport: number;
  /** joblessSupport / basket. */
  ratio: number;
  /** Extra inflation from overpaying, yearly rate. */
  overpayInflation: number;
  pollution: number;
  healthSurcharge: number;
};

type LivingSource = Pick<Ledger, "population" | "policies" | "techs" | "sectors"> &
  Partial<Pick<Ledger, "migration" | "energy" | "ai" | "industry" | "covers" | "priceIndex" | "spend" | "firmPaid" | "unemployment" | "incomeReplacement" | "realWage" | "laborForce" | "employed">>;

/** Shortage pain from the latest closed year, used for the housing squeeze. */
export function bracketPainOf(state: LivingSource): number {
  try {
    const housing = housingBracketsOf(state as Parameters<typeof housingBracketsOf>[0]);
    const years = state.migration?.housingShortYears ?? { poor: 0, middle: 0, rich: 0 };
    return housingShortageImpact(housing, years).bracketPain;
  } catch {
    return 0;
  }
}

export function basketInputsOf(state: LivingSource): BasketInputs {
  const adoption = state.ai?.adoption ?? null;
  return {
    homePrice: homePrice(state),
    bracketPain: bracketPainOf(state),
    foodGoods: sectorGoodsRatio("food", state.techs, adoption, state.industry),
    transportGoods: sectorGoodsRatio("transport", state.techs, adoption, state.industry),
    goods: overallGoodsRatio(state.techs, adoption, state.industry),
    oilPrice: state.energy?.oilPrice ?? 1,
    pollution: pollutionIndex({
      sectors: state.sectors,
      energy: state.energy,
      policies: state.policies,
      covers: state.covers,
      population: state.population,
    }),
  };
}

/** Cost of living and support for the current city, from the rules now set (policies) and the latest books. */
export function supportViewOf(state: LivingSource): SupportView {
  const inputs = basketInputsOf(state);
  const basket = livingBasket(inputs);
  const cola = Math.max(0.1, safe(state.priceIndex, PRICE_CENSUS) / PRICE_CENSUS);
  const unemployed = Math.max(0, (state.laborForce ?? 0) - (state.employed ?? 0));
  // Promised amounts at today's prices, in real census coins. Policy edits show at once.
  const stipend = stipendAmountOf(state.policies);
  // City-paid dividend only: citizen-ownership profit shares are earnings, not a set payout.
  const dividend = dividendAmountOf(state.policies);
  void unemployed;
  const joblessSupport = stipend + dividend;
  const ratio = basket.total > 0 ? joblessSupport / basket.total : 0;
  return {
    basket,
    stipend,
    dividend,
    joblessSupport,
    ratio,
    overpayInflation: overpayInflation(ratio),
    pollution: inputs.pollution,
    healthSurcharge: healthSurcharge(inputs.pollution),
  };
}

export type SupportPreset = { id: string; label: string; amount: number };

/** Stipend presets, census coins per unemployed person a year. Standard is the old fixed 11,000. */
export const STIPEND_PRESETS: readonly SupportPreset[] = [
  { id: "off", label: "Off", amount: 0 },
  { id: "basic", label: "Basic", amount: 6_000 },
  { id: "standard", label: "Standard", amount: STIPEND_PER },
  { id: "full", label: "Full", amount: 16_000 },
  { id: "generous", label: "Generous", amount: 22_000 },
];

/** Dividend presets, census coins per resident a year. Standard is the old fixed 1,200. */
export const DIVIDEND_PRESETS: readonly SupportPreset[] = [
  { id: "off", label: "Off", amount: 0 },
  { id: "basic", label: "Basic", amount: 600 },
  { id: "standard", label: "Standard", amount: DIVIDEND_PER },
  { id: "full", label: "Full", amount: 3_000 },
  { id: "generous", label: "Generous", amount: 6_000 },
];
