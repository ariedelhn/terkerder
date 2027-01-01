import {
  BAND_RANK,
  BRACKET_RATES,
  BRACKET_WEIGHT,
  TAX_CUT_BUMP,
  TAX_HIKE_ANGER,
} from "./constants.ts";
import { asSupportAmount, DIVIDEND_MAX, STIPEND_MAX } from "./cost-of-living.ts";
import { asCulture, asHomebuild, asOwnership, asPolice, asPublicHiring, asTaxBand, asWorksOffice } from "./normalize.ts";
import type { Bracket, FirmDeal, Policies, TaxBand } from "./types.ts";

export function taxBrackets(
  policies: Pick<Policies, "tax"> & Partial<Pick<Policies, "taxRich" | "taxPoor">>,
): Record<Bracket, TaxBand> {
  const middle = asTaxBand(policies.tax);
  return {
    rich: asTaxBand(policies.taxRich, middle),
    middle,
    poor: asTaxBand(policies.taxPoor, middle),
  };
}

/** Income tax on wages: the weighted mix of the three brackets. */
export function incomeRate(
  policies: Pick<Policies, "tax"> & Partial<Pick<Policies, "taxRich" | "taxPoor">>,
): number {
  const bands = taxBrackets(policies);
  return (Object.keys(BRACKET_WEIGHT) as Bracket[]).reduce(
    (sum, id) => sum + BRACKET_WEIGHT[id] * BRACKET_RATES[id][bands[id]],
    0,
  );
}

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

export function trainsNow(policies: Policies): boolean {
  return policies.retrain || dealOf(policies) === "offramp";
}

/** Policies from any save: missing or damaged new levers fall back to off. */
export function cleanPolicies(raw: Policies): Policies {
  const bands = taxBrackets(raw);
  const cleaned: Policies = {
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
    worksOffice: asWorksOffice(raw.worksOffice),
  };
  // Culture & Leisure (stage 2 step 4): only kept when set, so older policies stay exactly as they were.
  if (raw.culture !== undefined) cleaned.culture = asCulture(raw.culture);
  // Amounts are only kept when valid, so older policies stay exactly as they were.
  const stipendAmount = asSupportAmount(raw.stipendAmount, STIPEND_MAX);
  const dividendAmount = asSupportAmount(raw.dividendAmount, DIVIDEND_MAX);
  if (stipendAmount === undefined) delete cleaned.stipendAmount;
  else cleaned.stipendAmount = stipendAmount;
  if (dividendAmount === undefined) delete cleaned.dividendAmount;
  else cleaned.dividendAmount = dividendAmount;
  return cleaned;
}
