import {
  DEMAND_MODEL,
  PRIVATE_INDUSTRY_IDS,
  PUBLIC_INDUSTRY_IDS,
  SECTORS,
  asDemand,
  type DemandBook,
  type Ledger,
  type SectorDemand,
  type SectorId,
} from "./engine.ts";
import { CUTBACK_SHOW_IDLE, CUTBACK_SHOW_JOBS } from "./engine/cutback.ts";
import type { CutbackBook } from "./engine.ts";

/** Demand book of a ledger; older saves without one read as normal (100% sold). */
export function demandOf(ledger: Pick<Ledger, "demand">): DemandBook {
  return asDemand(ledger.demand);
}

export function isCivicSector(id: SectorId): boolean {
  return DEMAND_MODEL[id].civic;
}

function rowOf(book: DemandBook, id: SectorId): SectorDemand | undefined {
  return book.sectors.find((row) => row.id === id);
}

/** Share of private output value that was earned (local sales after discounts + exports), 0..1. */
export function privateSoldShare(book: DemandBook): number {
  let supply = 0;
  let realized = 0;
  for (const id of PRIVATE_INDUSTRY_IDS) {
    const row = rowOf(book, id);
    if (!row) continue;
    supply += Math.max(0, row.supply);
    realized += Math.max(0, row.realized);
  }
  if (supply <= 0) return 1;
  return Math.min(1, Math.max(0, realized / supply));
}

/** Share of private output units that found a buyer locally or abroad, 0..1. */
export function privateUnitsSold(book: DemandBook): number {
  let supply = 0;
  let sold = 0;
  for (const id of PRIVATE_INDUSTRY_IDS) {
    const row = rowOf(book, id);
    if (!row) continue;
    supply += Math.max(0, row.supply);
    sold += Math.max(0, row.soldLocal) + Math.max(0, row.exported);
  }
  if (supply <= 0) return 1;
  return Math.min(1, Math.max(0, sold / supply));
}

export type SoldTone = "ok" | "warn" | "bad";

export function soldTone(share: number): SoldTone {
  if (share >= 0.95) return "ok";
  if (share >= 0.8) return "warn";
  return "bad";
}

export const pct = (share: number) => `${Math.round(Math.min(1.35, Math.max(0, share)) * 100)}%`;

export type DemandBadge = {
  text: string;
  tone: SoldTone | "civic";
  title: string;
};

/** Badge for one Auto card or industry chart. */
export function demandBadge(book: DemandBook, id: SectorId, cutback?: CutbackBook | null): DemandBadge {
  const badge = soldBadge(book, id);
  const plan = cutback && !isCivicSector(id) ? cutback[id] : undefined;
  if (!plan) return badge;
  const idle = plan.idle ?? 0;
  const jobCut = plan.jobCut ?? 0;
  if (idle < CUTBACK_SHOW_IDLE && jobCut < CUTBACK_SHOW_JOBS) return badge;
  const bits = [badge.title];
  bits.push(
    "Firms are cutting output: " + Math.round(idle * 100) + "% of this industry's capacity sits idle because buyers can't take what it could make.",
  );
  if (jobCut >= CUTBACK_SHOW_JOBS)
    bits.push("Hiring is down about " + Math.round(jobCut * 100) + "% from cutbacks.");
  else bits.push("Workers are kept on for now; machines take the cut first.");
  return {
    text: badge.text + " · cutting output · idle " + Math.round(idle * 100) + "%",
    tone: badge.tone === "ok" ? "warn" : badge.tone,
    title: bits.join(" "),
  };
}

function soldBadge(book: DemandBook, id: SectorId): DemandBadge {
  const row = rowOf(book, id);
  if (isCivicSector(id)) {
    const surplus = row && row.supply > 0 ? Math.max(0, row.unsold) / row.supply : 0;
    if (surplus >= 0.02) {
      return {
        text: `City service · cost saver`,
        tone: "civic",
        title: `City services are not sold. ${Math.round(surplus * 100)}% of this service's machine output is surplus, and that surplus saves cost instead of earning profit.`,
      };
    }
    return {
      text: "City service",
      tone: "civic",
      title: "City services are paid by taxes, not sold. When machines make more than the service needs, the surplus saves cost.",
    };
  }
  const share = row ? row.soldShare : 1;
  const tone = soldTone(share);
  const exported = row && row.supply > 0 ? row.exported / row.supply : 0;
  const unsold = row && row.supply > 0 ? row.unsold / row.supply : 0;
  const bits = [`${pct(share)} of this industry's output value was earned.`];
  if (exported >= 0.005) bits.push(`${Math.round(exported * 100)}% was exported at a discount.`);
  if (unsold >= 0.005) bits.push(`${Math.round(unsold * 100)}% went unsold.`);
  return {
    text: tone === "ok" ? `Sold ${pct(share)}` : `Sold ${pct(share)} · ${unsold >= 0.005 ? "unsold surplus" : "discounted"}`,
    tone,
    title: bits.join(" "),
  };
}

/** Private industry with the lowest sold share, if any private industry is below the threshold. */
export function weakestPrivate(book: DemandBook, below = 0.95): { id: SectorId; name: string; soldShare: number } | null {
  let worst: { id: SectorId; name: string; soldShare: number } | null = null;
  for (const id of PRIVATE_INDUSTRY_IDS) {
    const row = rowOf(book, id);
    if (!row || row.supply <= 0) continue;
    if (row.soldShare < below && (!worst || row.soldShare < worst.soldShare)) {
      worst = { id, name: SECTORS.find((s) => s.id === id)?.name ?? id, soldShare: row.soldShare };
    }
  }
  return worst;
}

/** Share of civic machine output that is surplus (not counted as output, saves cost). */
export function civicSurplusShare(book: DemandBook): number {
  let supply = 0;
  let unsold = 0;
  for (const id of PUBLIC_INDUSTRY_IDS) {
    const row = rowOf(book, id);
    if (!row) continue;
    supply += Math.max(0, row.supply);
    unsold += Math.max(0, row.unsold);
  }
  return supply > 0 ? unsold / supply : 0;
}

export type DemandChartRow = {
  year: number;
  /** Spending power, percent of the census. */
  power: number | null;
  /** Private output value earned, percent. */
  sold: number | null;
};

/**
 * Yearly demand lines from history. Years saved before demand curves have no record and stay empty.
 * History stores sold share per sector, so the private line is the average of the six private industries.
 */
export function demandChartRows(history: readonly { year: number; demand?: readonly number[] }[]): DemandChartRow[] {
  const privateIndex = PRIVATE_INDUSTRY_IDS.map((id) => SECTORS.findIndex((s) => s.id === id)).filter((i) => i >= 0);
  return history.map((mark) => {
    const d = mark.demand;
    if (!d || d.length < 3) return { year: mark.year, power: null, sold: null };
    const shares = privateIndex
      .map((i) => d[3 + i])
      .filter((v): v is number => typeof v === "number" && Number.isFinite(v));
    const sold = shares.length > 0 ? shares.reduce((a, b) => a + b, 0) / shares.length : d[1];
    const power = typeof d[0] === "number" && Number.isFinite(d[0]) ? d[0] : 1;
    return {
      year: mark.year,
      power: Math.round(power * 1000) / 10,
      sold: Math.round(Math.min(1, Math.max(0, sold ?? 1)) * 1000) / 10,
    };
  });
}

/** Short hint for the Policy Demand row. */
export function demandHint(book: DemandBook): string {
  const sold = privateSoldShare(book);
  const weak = weakestPrivate(book);
  if (sold >= 0.98 && !weak) {
    return book.spendPower < 0.9
      ? "Households have less to spend than at the founding, but firms still sell what they make."
      : "Firms are selling what they make.";
  }
  const where = weak ? ` ${weak.name} is weakest at ${pct(weak.soldShare)}.` : "";
  if (book.spendPower < 0.9) {
    return `Household spending is weak, so part of what firms make goes unsold or sells at a discount.${where}`;
  }
  return `Machines are making more than buyers take, so part of the surplus goes unsold or sells abroad at a discount.${where}`;
}
