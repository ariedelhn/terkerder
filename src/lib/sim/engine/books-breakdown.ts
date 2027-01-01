import { spendTotal } from "./budget.ts";
import {
  BLOCKADE_SECTORS,
  BRACKET_RATES,
  BRACKET_WEIGHT,
  HEAVY_SECTORS,
  INDUSTRY_RATE,
  LEVY_TAKE,
  OFFRAMP_TAKE,
  PROFIT_TAKE,
  SECTORS,
  TECH_TAKE,
} from "./constants.ts";
import { yearForces } from "./jobs.ts";
import { asOwnership, asTaxBand } from "./normalize.ts";
import { dealOf, taxBrackets } from "./policies.ts";
import { waveDamage } from "./unrest.ts";
import type {
  IncomeParts,
  Ledger,
  Policies,
  SectorId,
  SectorSnap,
  SpendGroups,
  SpendParts,
} from "./types.ts";

/**
 * Income and expense breakdowns for the Books charts (roadmap #8).
 * Pure bookkeeping: nothing here feeds back into the simulation.
 */

/** Split `total` across `weights` (which may be negative) so the rounded pieces add up to exactly `total`. */
export function splitExact(total: number, weights: number[]): number[] {
  const sum = weights.reduce((acc, w) => acc + w, 0);
  if (weights.length === 0) return [];
  if (!Number.isFinite(sum) || Math.abs(sum) < 1e-9) {
    const even = weights.map(() => 0);
    even[0] = total;
    return even;
  }
  const raw = weights.map((w) => (total * w) / sum);
  const out = raw.map((v) => Math.round(v));
  let diff = total - out.reduce((acc, v) => acc + v, 0);
  // Hand rounding leftovers to the pieces with the largest rounding error first.
  const order = raw
    .map((v, i) => ({ i, err: v - Math.round(v) }))
    .sort((a, b) => (diff > 0 ? b.err - a.err : a.err - b.err));
  let k = 0;
  while (diff !== 0 && k < 1000) {
    const pick = order[k % order.length]!.i;
    out[pick] = out[pick]! + (diff > 0 ? 1 : -1);
    diff += diff > 0 ? -1 : 1;
    k += 1;
  }
  return out;
}

export type IncomeInputs = {
  sectors: readonly SectorSnap[];
  policies: Policies;
  profit: number;
  automationTax: number;
  taxRevenue: number;
  year: number;
  /** Built-up gate effect used for this year's books. */
  gateRamp: number;
  jobRamp: number;
  cut?: Partial<Record<SectorId, number>>;
};

/** The unrounded tax pieces, in the same order the engine adds them. */
function incomeWeights(input: IncomeInputs): IncomeParts {
  const forces = yearForces(input.year);
  const gateRamp = input.gateRamp;
  const jobGate = gateRamp > 0 ? gateRamp * input.jobRamp : gateRamp;
  const cutOf = (id: SectorId) => input.cut?.[id] ?? 0;
  let humanBase = 0;
  let heavyBase = 0;
  let commerceBase = 0;
  for (let index = 0; index < SECTORS.length; index += 1) {
    const sector = SECTORS[index]!;
    const snap = input.sectors[index];
    if (!snap) continue;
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
  const bands = taxBrackets(input.policies);
  const band = bands.rich === "high" ? 1.12 : bands.rich === "low" ? 0.88 : 1;
  const ownership = asOwnership(input.policies.ownership);
  const deal = dealOf(input.policies);
  const levy = deal === "levy" ? LEVY_TAKE : 0;
  const offrampFund = deal === "offramp" ? Math.round(input.profit * OFFRAMP_TAKE) : 0;
  const taxableProfit = Math.max(0, input.profit - offrampFund);
  const techTake = TECH_TAKE[asTaxBand(input.policies.taxTech)];
  const profitTax = Math.max(
    0,
    Math.round(taxableProfit * (PROFIT_TAKE[ownership] + levy + techTake) * band),
  );
  const wage = Math.round(humanBase * wageRate(input.policies));
  const heavy = Math.round(heavyBase * INDUSTRY_RATE[asTaxBand(input.policies.taxHeavy)]);
  const commerce = Math.round(commerceBase * INDUSTRY_RATE[asTaxBand(input.policies.taxCommerce)]);
  const automationTax = Math.round(input.automationTax);
  // Ownership profit tax and the AI levy / tech tax share one rounded profit tax in the engine.
  const ownRaw = taxableProfit * PROFIT_TAKE[ownership] * band;
  const levyRaw = taxableProfit * (levy + techTake) * band;
  const [profitOwnership, aiLevyTech] =
    profitTax === 0 ? [0, 0] : splitExact(profitTax, [ownRaw, levyRaw]);
  const richW = BRACKET_WEIGHT.rich * BRACKET_RATES.rich[bands.rich];
  const middleW = BRACKET_WEIGHT.middle * BRACKET_RATES.middle[bands.middle];
  const poorW = BRACKET_WEIGHT.poor * BRACKET_RATES.poor[bands.poor];
  const [rich, middle, poor] = splitExact(wage, [richW, middleW, poorW]);
  return {
    rich: rich!,
    middle: middle!,
    poor: poor!,
    wage,
    heavy,
    commerce,
    profitOwnership: profitOwnership!,
    aiLevyTech: aiLevyTech!,
    automationTax,
  };
}

function wageRate(policies: Policies): number {
  const bands = taxBrackets(policies);
  return (Object.keys(BRACKET_WEIGHT) as (keyof typeof BRACKET_WEIGHT)[]).reduce(
    (sum, id) => sum + BRACKET_WEIGHT[id] * BRACKET_RATES[id][bands[id]],
    0,
  );
}

export function incomeSourceTotal(parts: IncomeParts): number {
  return (
    parts.wage +
    parts.heavy +
    parts.commerce +
    parts.profitOwnership +
    parts.aiLevyTech +
    parts.automationTax
  );
}

export function incomeBracketTotal(parts: IncomeParts): number {
  return parts.rich + parts.middle + parts.poor + businessTaxes(parts);
}

/** Everything that is not wage income tax: the dashed line in the bracket view. */
export function businessTaxes(parts: IncomeParts): number {
  return parts.heavy + parts.commerce + parts.profitOwnership + parts.aiLevyTech + parts.automationTax;
}

/**
 * Income breakdown for a closed year, reconciled to `taxRevenue`.
 * Capital flight scales the whole total, so the pieces are scaled to match the booked total.
 */
export function incomeParts(input: IncomeInputs): IncomeParts {
  const pieces = incomeWeights(input);
  const raw = incomeSourceTotal(pieces);
  const target = Math.round(input.taxRevenue);
  if (raw === target) return pieces;
  const keys: (keyof IncomeParts)[] = [
    "wage",
    "heavy",
    "commerce",
    "profitOwnership",
    "aiLevyTech",
    "automationTax",
  ];
  const scaled = splitExact(
    target,
    keys.map((k) => pieces[k]),
  );
  const out: IncomeParts = { ...pieces };
  keys.forEach((k, i) => {
    out[k] = scaled[i]!;
  });
  const [rich, middle, poor] = splitExact(out.wage, [pieces.rich, pieces.middle, pieces.poor]);
  out.rich = rich!;
  out.middle = middle!;
  out.poor = poor!;
  return out;
}

export function spendGroups(spend: SpendParts): SpendGroups {
  return {
    staff: spend.standing + (spend.police ?? 0) + (spend.worksOffice ?? 0),
    utilities: spend.services + (spend.utilitiesAuto ?? 0) + (spend.megaUpkeep ?? 0) - (spend.civicSavings ?? 0),
    support: spend.stipend + spend.dividend,
    jobs: spend.works + spend.retrain + (spend.publicJobs ?? 0) + (spend.automationSubsidies ?? 0),
    building: spend.construction + (spend.homes ?? 0) + (spend.research ?? 0) + (spend.culture ?? 0),
    debt: spend.interest + spend.principal,
  };
}

export function spendGroupsTotal(groups: SpendGroups): number {
  return groups.staff + groups.utilities + groups.support + groups.jobs + groups.building + groups.debt;
}

export function spendGroupsMatch(spend: SpendParts): boolean {
  return spendGroupsTotal(spendGroups(spend)) === spendTotal(spend);
}

const INCOME_KEYS: (keyof IncomeParts)[] = [
  "rich",
  "middle",
  "poor",
  "wage",
  "heavy",
  "commerce",
  "profitOwnership",
  "aiLevyTech",
  "automationTax",
];

const GROUP_KEYS: (keyof SpendGroups)[] = ["staff", "utilities", "support", "jobs", "building", "debt"];

export function asIncomeParts(value: unknown): IncomeParts | undefined {
  if (!value || typeof value !== "object") return undefined;
  const raw = value as Record<string, unknown>;
  const out = {} as IncomeParts;
  for (const key of INCOME_KEYS) {
    const v = raw[key];
    if (typeof v !== "number" || !Number.isFinite(v)) return undefined;
    out[key] = v;
  }
  return out;
}

export function asSpendGroups(value: unknown): SpendGroups | undefined {
  if (!value || typeof value !== "object") return undefined;
  const raw = value as Record<string, unknown>;
  const out = {} as SpendGroups;
  for (const key of GROUP_KEYS) {
    const v = raw[key];
    if (typeof v !== "number" || !Number.isFinite(v)) return undefined;
    out[key] = v;
  }
  return out;
}


/**
 * Best-effort income breakdown for the latest closed year of a city saved before roadmap #8.
 * Rebuilds the gate effect and protest cuts from the saved city, then scales the pieces to the
 * booked taxRevenue, so both views still add up exactly. Returns undefined before any year closed.
 */
export function rebuildLatestIncome(state: Ledger): IncomeParts | undefined {
  if (!state.hasClosedYear || !Array.isArray(state.sectors)) return undefined;
  const policies = state.enacted ?? state.policies;
  const migration = state.migration;
  const gates = policies.gates;
  const gateRamp =
    migration?.gateRamp ?? (gates === "open" ? 1 : gates === "tight" ? -1 : 0);
  const jobRamp = gates === "open" ? clampNum((migration?.openYears ?? 3) - 2, 0, 1) : 1;
  // A wave that broke out at this close did its blockade damage only from the next year,
  // so it did not touch this year's tax base.
  const wave = state.unrest?.wave ?? null;
  const running = wave && wave.started < state.year ? wave : null;
  const damage = waveDamage(running, policies.police);
  const cut: Partial<Record<SectorId, number>> = {};
  for (const id of BLOCKADE_SECTORS) {
    const v = damage.cut[id];
    if (typeof v === "number") cut[id] = v;
  }
  return incomeParts({
    sectors: state.sectors,
    policies,
    profit: state.profit ?? 0,
    automationTax: state.automationTax ?? 0,
    taxRevenue: state.taxRevenue,
    year: state.year,
    gateRamp,
    jobRamp,
    cut,
  });
}

function clampNum(v: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, v));
}
