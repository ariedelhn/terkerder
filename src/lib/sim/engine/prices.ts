import { INFLATION_TARGET, PRICE_CENSUS, WAGE_PASS_THROUGH } from "./constants.ts";
import { overpayInflation } from "./cost-of-living.ts";
import { clamp } from "./math.ts";
import type { PriceDrivers } from "./types.ts";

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

  // Paying a jobless person more than the cost of living adds demand and pushes prices up.
  const overpay = overpayInflation(input.supportRatio ?? 0);

  return clamp(
    expected + phillips + demand + supply + oil + abundanceLevel + abundanceDelta + overpay,
    -0.08,
    1.2,
  );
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
