/**
 * Stage 2 Step 3: welfare trap vs. retraining, the retraining setup cost, and police staffing.
 *
 * Jobless stipend and citizen dividend each pull a few people out of the workforce. The drag grows
 * with each payment's size relative to the cost of living; the design values apply at the Standard
 * level (stipend 11,000, dividend 1,200) when the basket is at its census 16,000. Retraining offsets
 * most of the drag. Stacking both payments adds a little more drag and, above a full basket, some quits.
 */
import { DIVIDEND_PER, POLICE, RETRAIN_AT_BASE, STIPEND_PER } from "./constants.ts";
import { clamp, scaleOf } from "./math.ts";
import { asPolice } from "./normalize.ts";
import type { MigrationState, Police, Policies } from "./types.ts";

/** Participation lost at the Standard stipend (11,000, about 69% of the census basket). */
export const STIPEND_DRAG_AT_STANDARD = 0.035;
/** Participation lost at the Standard dividend (1,200, about 7.5% of the census basket). */
export const DIVIDEND_DRAG_AT_STANDARD = 0.015;
/** Retraining removes this share of the stipend and dividend drag once fully ramped. */
export const RETRAIN_DRAG_OFFSET = 0.75;
/** Extra drag when stipend and dividend are stacked and together pass this share of the basket. */
export const STACK_START_RATIO = 0.85;
export const STACK_DRAG_MAX = 0.045;
/** Retraining removes this share of the stacking drag. */
export const RETRAIN_STACK_OFFSET = 0.55;
/** Stacked payments above a full basket: some lower-paid workers quit, up to this share of the workforce. */
export const QUIT_START_RATIO = 1.0;
export const QUIT_PER_EXCESS = 0.025;
export const QUIT_MAX = 0.025;
export const RETRAIN_QUIT_OFFSET = 0.5;
/** Stipend without retraining slows job finding a little (design: up to 12%). */
export const STIPEND_JOB_FINDING_PER_RATIO = 0.1;
export const STIPEND_JOB_FINDING_MAX = 0.12;
/** Retraining lifts participation whenever it runs, not only during tech shocks. */
export const RETRAIN_PARTICIPATION_LIFT = 0.008;
/** Participation floor, widened from 0.55 so an unmitigated welfare trap shows. */
export const PARTICIPATION_FLOOR = 0.48;
export const PARTICIPATION_CEILING = 0.68;

/** Standard levels as a share of the census basket. */
/** Census cost of living, same as LIVING_BASKET_BASE (kept local to avoid an import cycle). */
const BASKET_BASE = 16_000;
export const STIPEND_STANDARD_RATIO = STIPEND_PER / BASKET_BASE;
export const DIVIDEND_STANDARD_RATIO = DIVIDEND_PER / BASKET_BASE;

export type WelfareTrap = {
  /** Stipend and dividend as a share of the basket. */
  stipendRatio: number;
  dividendRatio: number;
  stipendDrag: number;
  dividendDrag: number;
  stackDrag: number;
  quitDrag: number;
  /** Total participation lost (positive number). */
  totalDrag: number;
  /** Multiplier on job finding from the stipend (1 = no change). */
  jobFinding: number;
};

export function welfareTrap(input: {
  stipend: number;
  dividend: number;
  basket: number;
  /** Retraining strength 0..1 (ramp). */
  train: number;
}): WelfareTrap {
  const basket = input.basket > 0 && Number.isFinite(input.basket) ? input.basket : BASKET_BASE;
  const s = Math.max(0, Number.isFinite(input.stipend) ? input.stipend : 0) / basket;
  const d = Math.max(0, Number.isFinite(input.dividend) ? input.dividend : 0) / basket;
  const train = clamp(Number.isFinite(input.train) ? input.train : 0, 0, 1);
  const stipendDrag = (s / STIPEND_STANDARD_RATIO) * STIPEND_DRAG_AT_STANDARD * (1 - RETRAIN_DRAG_OFFSET * train);
  const dividendDrag = (d / DIVIDEND_STANDARD_RATIO) * DIVIDEND_DRAG_AT_STANDARD * (1 - RETRAIN_DRAG_OFFSET * train);
  const both = s > 0 && d > 0;
  const sum = s + d;
  const stackDrag =
    both && sum > STACK_START_RATIO
      ? Math.min(STACK_DRAG_MAX, (sum - STACK_START_RATIO) * 0.045) * (1 - RETRAIN_STACK_OFFSET * train)
      : 0;
  const quitDrag =
    both && sum > QUIT_START_RATIO
      ? clamp((sum - QUIT_START_RATIO) * QUIT_PER_EXCESS, 0, QUIT_MAX) * (1 - RETRAIN_QUIT_OFFSET * train)
      : 0;
  const jobFinding = 1 - Math.min(STIPEND_JOB_FINDING_MAX, s * STIPEND_JOB_FINDING_PER_RATIO * (1 - train));
  return {
    stipendRatio: s,
    dividendRatio: d,
    stipendDrag,
    dividendDrag,
    stackDrag,
    quitDrag,
    totalDrag: stipendDrag + dividendDrag + stackDrag + quitDrag,
    jobFinding,
  };
}

/** Setup cost when retraining is switched on for the first time: two years of its yearly upkeep. */
export const RETRAIN_SETUP_YEARS = 2;

export function retrainSetupCost(pop: number): number {
  return Math.round(RETRAIN_AT_BASE * RETRAIN_SETUP_YEARS * scaleOf(pop));
}

/** Restarting a program that was set up before costs a quarter of a new setup (reopening centers). */
export const RETRAIN_RESTART_SHARE = 0.25;

export function retrainRestartCost(pop: number): number {
  return Math.round(retrainSetupCost(pop) * RETRAIN_RESTART_SHARE);
}

/**
 * Whether the city has already paid to set up retraining. Older saves without the flag: a city that
 * already runs retraining is treated as set up, so loading never charges it.
 */
export function retrainWasBuilt(
  migration: Partial<MigrationState> | null | undefined,
  enacted: Partial<Policies> | null | undefined,
): boolean {
  if (typeof migration?.retrainBuilt === "boolean") return migration.retrainBuilt;
  return Boolean(enacted?.retrain);
}

/** One-time bill for turning retraining on this year, census coins. 0 if it stays off or was already on. */
export function retrainSetupBill(
  wasOn: boolean,
  nowOn: boolean,
  built: boolean,
  pop: number,
): { cost: number; kind: "setup" | "restart" | null } {
  if (!nowOn || wasOn) return { cost: 0, kind: null };
  return built ? { cost: retrainRestartCost(pop), kind: "restart" } : { cost: retrainSetupCost(pop), kind: "setup" };
}

/**
 * Police staffing: the Law & police sector grows or shrinks with the police budget.
 * Low 170/330 = 0.52x officers, Strong 660/330 = 2x.
 */
export const POLICE_STAFF_FACTOR: Record<Police, number> = {
  low: POLICE.low.perCapita / POLICE.normal.perCapita,
  normal: 1,
  strong: POLICE.strong.perCapita / POLICE.normal.perCapita,
};

export function policeStaffFactor(police: unknown): number {
  return POLICE_STAFF_FACTOR[asPolice(police)];
}

