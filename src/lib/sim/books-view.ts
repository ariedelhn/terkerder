import type { IncomeParts, SpendGroups, YearMark } from "./engine/types.ts";
import { businessTaxes, splitExact } from "./engine/books-breakdown.ts";
import { HEAVY_SECTORS, SECTORS } from "./engine/constants.ts";

/**
 * View helpers for the Books tab (roadmap #8): year-on-year income and spending lines,
 * current-year breakdown lists with shares. Nominal coins, like the header and the books.
 */

export type BooksLine = {
  key: string;
  label: string;
  color: string;
  /** Dashed lines are totals of other lines (Business & automation taxes). */
  dashed?: boolean;
};

export type BooksRow = { year: number } & Record<string, number>;

export type BooksSeries = {
  rows: BooksRow[];
  lines: BooksLine[];
  /** First year drawn, or null when no year has a breakdown. */
  startYear: number | null;
  /** True when earlier saved years have no breakdown (older saves). */
  skippedEarlier: boolean;
  /** True when any drawn value is below zero (a low tax acting as a subsidy). */
  hasNegative: boolean;
};

export const BRACKET_LINES: BooksLine[] = [
  { key: "rich", label: "High income", color: "var(--color-gold)" },
  { key: "middle", label: "Middle income", color: "var(--color-water)" },
  { key: "poor", label: "Low income", color: "var(--color-ok)" },
  {
    key: "business",
    label: "Business & automation taxes",
    color: "var(--color-violet)",
    dashed: true,
  },
];

export const SOURCE_LINES: BooksLine[] = [
  { key: "wage", label: "Wage income tax (other sectors)", color: "var(--color-gold)" },
  { key: "heavy", label: "Heavy industry", color: "var(--color-waste)" },
  { key: "commerce", label: "Commerce & shops", color: "var(--color-water)" },
  { key: "profitOwnership", label: "Ownership profit tax (other sectors)", color: "var(--color-ok)" },
  { key: "aiLevyTech", label: "AI levy & tech firms", color: "var(--color-violet)" },
  { key: "automationTax", label: "Automation tax", color: "var(--color-coral)" },
];

export const EXPENSE_LINES: BooksLine[] = [
  { key: "staff", label: "City staff & services", color: "var(--color-water)" },
  { key: "utilities", label: "Utilities", color: "var(--color-waste)" },
  { key: "support", label: "Income support", color: "var(--color-gold)" },
  { key: "jobs", label: "Jobs & programs", color: "var(--color-violet)" },
  { key: "building", label: "Building & research", color: "var(--color-ok)" },
  { key: "debt", label: "Debt payments", color: "var(--color-danger)" },
];

export type IncomeView = "bracket" | "industry";

function incomeValue(parts: IncomeParts, key: string): number {
  if (key === "business") return businessTaxes(parts);
  return parts[key as keyof IncomeParts] ?? 0;
}

function buildSeries(
  history: readonly YearMark[],
  lines: BooksLine[],
  pick: (mark: YearMark) => Record<string, number> | null,
  /** Marks that never carry a breakdown by design (the opening census for spending). */
  expectedGap: (mark: YearMark) => boolean = () => false,
): BooksSeries {
  const rows: BooksRow[] = [];
  let skippedEarlier = false;
  let hasNegative = false;
  let seen = false;
  for (const mark of history) {
    const values = pick(mark);
    if (!values) {
      if (!seen && !expectedGap(mark)) skippedEarlier = true;
      continue;
    }
    seen = true;
    const row: BooksRow = { year: mark.year };
    for (const line of lines) {
      const v = values[line.key] ?? 0;
      row[line.key] = v;
      if (v < 0) hasNegative = true;
    }
    rows.push(row);
  }
  return {
    rows,
    lines,
    startYear: rows.length > 0 ? rows[0]!.year : null,
    skippedEarlier: skippedEarlier && rows.length > 0,
    hasNegative,
  };
}

function incomeRecord(
  parts: IncomeParts | undefined,
  lines: BooksLine[],
): Record<string, number> | null {
  if (!parts) return null;
  const out: Record<string, number> = {};
  for (const line of lines) out[line.key] = incomeValue(parts, line.key);
  return out;
}


/**
 * Industry view attribution.
 * The stored "heavy" and "commerce" lines hold only the industry-tax surcharge or subsidy
 * (Standard = 0, High = +4% of pay, Low = -2% of pay). For the industry view, each industry
 * row instead shows the full tax that industry pays: its workers' wage income tax, its share
 * of the ownership profit tax, plus its own surcharge or subsidy. The moved amounts leave the
 * wage and ownership rows, so the rows still add up to the year's tax income.
 * Bracket view and the stored breakdown are unchanged.
 */
export function industryAttribution(mark: YearMark): IncomeParts | null {
  const parts = mark.income;
  if (!parts) return null;
  const ind = mark.industries;
  if (!ind || ind.length < SECTORS.length) return parts;
  const wageW = SECTORS.map((sector, i) => Math.max(0, ind[i]?.[1] ?? 0) * sector.baseWage);
  const profitW = SECTORS.map((sector, i) => {
    const out = ind[i]?.[2] ?? 0;
    return out > 0 ? out : wageW[i]!;
  });
  const wageSum = wageW.reduce((a, b) => a + b, 0);
  const profitSum = profitW.reduce((a, b) => a + b, 0);
  if (wageSum <= 0 && profitSum <= 0) return parts;
  const wageSplit = wageSum > 0 ? splitExact(parts.wage, wageW) : SECTORS.map(() => 0);
  const profitSplit =
    profitSum > 0 ? splitExact(parts.profitOwnership, profitW) : SECTORS.map(() => 0);
  let commerceWage = 0;
  let heavyWage = 0;
  let commerceProfit = 0;
  let heavyProfit = 0;
  SECTORS.forEach((sector, i) => {
    if (sector.id === "services") {
      commerceWage += wageSplit[i]!;
      commerceProfit += profitSplit[i]!;
    } else if (HEAVY_SECTORS.has(sector.id)) {
      heavyWage += wageSplit[i]!;
      heavyProfit += profitSplit[i]!;
    }
  });
  return {
    ...parts,
    wage: parts.wage - commerceWage - heavyWage,
    heavy: parts.heavy + heavyWage + heavyProfit,
    commerce: parts.commerce + commerceWage + commerceProfit,
    profitOwnership: parts.profitOwnership - commerceProfit - heavyProfit,
  };
}

/** Income lines by wealth bracket or by industry / tax source, starting at the first year with a breakdown. */
export function incomeSeries(history: readonly YearMark[], view: IncomeView): BooksSeries {
  const lines = view === "bracket" ? BRACKET_LINES : SOURCE_LINES;
  return buildSeries(history, lines, (mark) =>
    incomeRecord(view === "bracket" ? mark.income : (industryAttribution(mark) ?? undefined), lines),
  );
}

/** The six spending groups, starting at the first closed year with a breakdown. */
export function expenseSeries(history: readonly YearMark[]): BooksSeries {
  return buildSeries(
    history,
    EXPENSE_LINES,
    (mark) => {
      if (!mark.spendGroups || mark.spending <= 0) return null;
      const g: SpendGroups = mark.spendGroups;
      return {
        staff: g.staff,
        utilities: g.utilities,
        support: g.support,
        jobs: g.jobs,
        building: g.building,
        debt: g.debt,
      };
    },
    // The opening census has no spending yet, so it is not an "older save" gap.
    (mark) => mark.spending <= 0 && mark.year === history[0]?.year,
  );
}

export type BreakdownRow = BooksLine & {
  amount: number;
  /** Share of the total, 0..1 (negative for a subsidy line). Null when the total is zero. */
  share: number | null;
};

export type Breakdown = {
  year: number;
  rows: BreakdownRow[];
  total: number;
};

function latestWith<T>(
  history: readonly YearMark[],
  pick: (mark: YearMark) => T | undefined,
): { mark: YearMark; value: T } | null {
  for (let i = history.length - 1; i >= 0; i -= 1) {
    const mark = history[i]!;
    const value = pick(mark);
    if (value !== undefined) return { mark, value };
  }
  return null;
}

function withShares(
  lines: BooksLine[],
  values: Record<string, number>,
  total: number,
): BreakdownRow[] {
  return lines.map((line) => {
    const amount = values[line.key] ?? 0;
    return { ...line, amount, share: total !== 0 ? amount / total : null };
  });
}

/** Latest year's income breakdown. Shares are of total tax income, so they add up to 100%. */
export function incomeBreakdown(history: readonly YearMark[], view: IncomeView): Breakdown | null {
  const found = latestWith(history, (mark) => mark.income);
  if (!found) return null;
  const lines = view === "bracket" ? BRACKET_LINES : SOURCE_LINES;
  const parts = view === "bracket" ? found.value : (industryAttribution(found.mark) ?? found.value);
  const values = incomeRecord(parts, lines)!;
  return {
    year: found.mark.year,
    rows: withShares(lines, values, found.mark.taxRevenue),
    total: found.mark.taxRevenue,
  };
}

/** Latest closed year's spending groups. Shares are of total spending. */
export function expenseBreakdown(history: readonly YearMark[]): Breakdown | null {
  for (let i = history.length - 1; i >= 0; i -= 1) {
    const mark = history[i]!;
    if (!mark.spendGroups || mark.spending <= 0) continue;
    const g = mark.spendGroups;
    return {
      year: mark.year,
      rows: withShares(
        EXPENSE_LINES,
        {
          staff: g.staff,
          utilities: g.utilities,
          support: g.support,
          jobs: g.jobs,
          building: g.building,
          debt: g.debt,
        },
        mark.spending,
      ),
      total: mark.spending,
    };
  }
  return null;
}

/** "38%" / "4.5%" / "−2%"; an em dash when there is no total. */
export function formatShare(share: number | null): string {
  if (share == null || !Number.isFinite(share)) return "—";
  const pct = share * 100;
  const abs = Math.abs(pct);
  const digits = abs >= 10 || abs === 0 ? 0 : 1;
  const text = abs.toFixed(digits);
  if (Number(text) === 0) return "0%";
  return (pct < 0 ? "−" : "") + text + "%";
}

/** Sum of the breakdown rows, for reconciliation checks in the UI and tests. */
export function breakdownSum(rows: readonly BreakdownRow[]): number {
  return rows.reduce((sum, row) => sum + row.amount, 0);
}
