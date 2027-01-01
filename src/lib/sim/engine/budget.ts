import { formatMarks } from "../format.ts";
import {
  DIVIDEND_PER,
  POLICE,
  RETRAIN_AT_BASE,
  STANDING_PER_CAPITA,
  STIPEND_PER,
  WORKS_AT_BASE,
} from "./constants.ts";
import { dividendAmountOf, stipendAmountOf } from "./cost-of-living.ts";
import type { Policies } from "./types.ts";
import { scaleOf } from "./math.ts";
import type { SpendParts } from "./types.ts";

export function emptySpend(): SpendParts {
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
    worksOffice: 0,
  };
}

export function programCosts(
  pop: number,
  unemployed: number,
  policies?: Partial<Policies> | null,
): SpendParts {
  const scale = scaleOf(pop);
  return {
    standing: Math.round(pop * STANDING_PER_CAPITA),
    // With policies, use the amounts the player set; without, the standard 11,000 / 1,200.
    stipend: Math.round(unemployed * (policies ? stipendAmountOf({ ...policies, stipend: true }) : STIPEND_PER)),
    dividend: Math.round(pop * (policies ? dividendAmountOf({ ...policies, dividend: true }) : DIVIDEND_PER)),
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

export function spendTotal(spend: SpendParts): number {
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
    (spend.homes ?? 0) +
    (spend.worksOffice ?? 0) +
    (spend.culture ?? 0) +
    (spend.automationSubsidies ?? 0) +
    (spend.utilitiesAuto ?? 0) +
    (spend.megaUpkeep ?? 0) -
    (spend.civicSavings ?? 0)
  );
}

/** Cut optional outlays when even emergency loans cannot close the books. */
export function trimDiscretionary(
  spend: SpendParts,
  need: number,
): { spend: SpendParts; cut: string[] } {
  const next = { ...spend };
  const cut: string[] = [];
  let left = Math.max(0, need);
  const order: readonly { key: keyof SpendParts; label: string }[] = [
    { key: "research", label: "Research paused" },
    { key: "culture", label: "Culture & Leisure lapsed: the city could not fund it" },
    { key: "homes", label: "Home building paused" },
    { key: "construction", label: "Plant construction paused" },
    { key: "dividend", label: "Dividend suspended" },
    { key: "works", label: "Public works suspended" },
    { key: "worksOffice", label: "Public works office scaled back" },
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

export function formatBalance(tax: number, spending: number): string {
  return formatMarks(tax - spending);
}
