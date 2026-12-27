import {
  asIndustry,
  INDUSTRY_MODEL,
  INDUSTRY_SUBSIDY_SHARE,
  INDUSTRY_TAX_SHARE,
  industryMachineOutput,
  isPrivateIndustry,
  isPublicIndustry,
  PUBLIC_MODERNIZE_COST,
  SECTORS,
  type IndustryBook,
  type Ledger,
  type PrivateIndustryId,
  type PublicIndustryId,
  type SectorId,
} from "@/lib/sim/engine";

export type IndustryPoint = {
  year: number;
  expected: number;
  actual: number;
  output: number;
  /** Automation share, 0–1. */
  automation: number;
};

const finite = (n: unknown): n is number => typeof n === "number" && Number.isFinite(n);

/** Yearly expected / actual / output / automation for one industry. Skips years without industry data. */
export function industrySeries(ledger: Ledger, id: SectorId): IndustryPoint[] {
  const index = SECTORS.findIndex((sector) => sector.id === id);
  const out: IndustryPoint[] = [];
  for (const mark of ledger.history ?? []) {
    const row = mark.industries?.[index];
    if (!row || !finite(mark.year)) continue;
    const [expected, actual, output, automation] = row;
    if (!finite(expected) || !finite(actual)) continue;
    out.push({
      year: mark.year,
      expected: Math.max(0, expected),
      actual: Math.max(0, actual),
      output: finite(output) ? Math.max(0, output) : 0,
      automation: finite(automation) ? Math.max(0, Math.min(1, automation)) : 0,
    });
  }
  return out;
}

export function industryBookOf(ledger: Ledger): IndustryBook {
  return asIndustry(ledger.industry, ledger.techs, ledger.ai?.adoption);
}

export type IndustryLineMoney = { tax: number; subsidy: number; modernization: number; crew: boolean };

/** Per-industry yearly money and crew use for the stance chosen now (applies at the next close). */
export function industryLineMoney(ledger: Ledger, id: SectorId): IndustryLineMoney {
  const book = industryBookOf(ledger);
  const snap = ledger.sectors.find((item) => item.id === id);
  const adoption = book.adoption[id] ?? 0;
  const rolling = adoption < INDUSTRY_MODEL[id].deep - 0.005;
  const none = { tax: 0, subsidy: 0, modernization: 0, crew: false };
  if (!snap) return none;
  if (isPrivateIndustry(id)) {
    const mode = book.stance[id] ?? "neutral";
    if (mode === "tax") {
      const each = industryMachineOutput(adoption, book.deep[id] ?? 0, id);
      const machineProfit = Math.max(0, snap.automatons) * Math.min(3, each) * snap.wage;
      return { ...none, tax: Math.round(machineProfit * INDUSTRY_TAX_SHARE) };
    }
    if (mode === "subsidize") {
      return {
        ...none,
        subsidy: Math.round(Math.max(0, snap.employed) * snap.wage * INDUSTRY_SUBSIDY_SHARE),
        crew: rolling,
      };
    }
    return none;
  }
  if (isPublicIndustry(id) && book.civic[id] === "modernize" && rolling) {
    return {
      ...none,
      modernization: Math.round(
        PUBLIC_MODERNIZE_COST[id] * Math.max(0.2, Math.max(0, ledger.population) / 72_000),
      ),
      crew: true,
    };
  }
  return none;
}

export type IndustryStatus = { text: string; pending: string | null; done: boolean };

export function industryStatus(ledger: Ledger, id: SectorId): IndustryStatus {
  const book = industryBookOf(ledger);
  const adoption = book.adoption[id] ?? 0;
  const model = INDUSTRY_MODEL[id];
  const deepDone = adoption >= model.deep - 0.005;
  const dropDone = adoption >= model.dropIn - 0.005;
  if (isPrivateIndustry(id)) {
    const chosen = book.stance[id] ?? "neutral";
    const live = book.enactedStance[id] ?? "neutral";
    let text: string;
    if (deepDone) text = "Fully rolled out";
    else if (live === "tax") text = dropDone ? "Deep rollout slowed by tax" : "Slowing down · taxed";
    else if (live === "subsidize") text = "Speeding up · subsidized";
    else if (adoption <= 0.001) text = "Not started yet";
    else if (dropDone) text = "Drop-in AI in place · deeper rollout later";
    else text = "Spreading on its own";
    const pending =
      chosen !== live
        ? `Next year: ${chosen === "tax" ? "Tax" : chosen === "subsidize" ? "Subsidize" : "Neutral"}`
        : null;
    return { text, pending, done: deepDone };
  }
  const chosen = book.civic[id as PublicIndustryId] ?? "hold";
  const live = book.enactedCivic[id as PublicIndustryId] ?? "hold";
  let text: string;
  if (deepDone) text = "Modernized";
  else if (live === "modernize") text = "Modernizing · city program";
  else if (adoption > 0.001) text = "On hold · stays where it is";
  else text = "On hold · staffed by people";
  const pending = chosen !== live ? `Next year: ${chosen === "modernize" ? "Modernize" : "Hold"}` : null;
  return { text, pending, done: deepDone };
}

export const PRIVATE_STANCE_LABEL: Record<string, string> = {
  tax: "Tax",
  neutral: "Neutral",
  subsidize: "Subsidize",
};

export type { PrivateIndustryId, PublicIndustryId };
