import assert from "node:assert/strict";
import test from "node:test";
import { advance, openingState, setIndustryAutomationStance, type Ledger } from "./engine.ts";
import {
  BRACKET_LINES,
  EXPENSE_LINES,
  SOURCE_LINES,
  breakdownSum,
  expenseBreakdown,
  expenseSeries,
  formatShare,
  incomeBreakdown,
  incomeSeries,
} from "./books-view.ts";

function play(years: number, patch: (s: Ledger, y: number) => Ledger = (s) => s): Ledger {
  let s = openingState();
  for (let y = 2; y <= years + 1; y += 1) s = advance(patch(s, y));
  return s;
}

const lowTaxes = (s: Ledger) => ({
  ...s,
  policies: { ...s.policies, taxHeavy: "low" as const, taxCommerce: "low" as const, taxTech: "low" as const },
});

test("income series by bracket has four lines and reconciles to tax income each year", () => {
  const s = play(30);
  const series = incomeSeries(s.history, "bracket");
  assert.deepEqual(series.lines.map((l) => l.key), BRACKET_LINES.map((l) => l.key));
  assert.equal(series.lines.length, 4);
  assert.equal(series.lines[3]!.dashed, true);
  assert.equal(series.startYear, s.history[0]!.year);
  assert.equal(series.skippedEarlier, false);
  for (const row of series.rows) {
    const mark = s.history.find((m) => m.year === row.year)!;
    assert.equal(row.rich! + row.middle! + row.poor! + row.business!, mark.taxRevenue);
  }
});

test("income series by industry has six lines and reconciles to tax income each year", () => {
  const s = play(30, (st, y) => {
    let n = st;
    if (y === 4) for (const id of ["housing", "food", "services"] as const) n = setIndustryAutomationStance(n, id, "tax");
    return n;
  });
  const series = incomeSeries(s.history, "industry");
  assert.equal(series.lines.length, 6);
  assert.deepEqual(series.lines.map((l) => l.label), SOURCE_LINES.map((l) => l.label));
  assert.equal(new Set(series.lines.map((l) => l.color)).size, 6, "each line has its own color");
  for (const row of series.rows) {
    const mark = s.history.find((m) => m.year === row.year)!;
    const sum = SOURCE_LINES.reduce((acc, l) => acc + row[l.key]!, 0);
    assert.equal(sum, mark.taxRevenue);
  }
  assert.ok(series.rows.some((r) => r.automationTax! > 0));
});

test("low industry taxes pay out a subsidy, shown as a smaller industry line", () => {
  const s = play(30, lowTaxes);
  const series = incomeSeries(s.history, "industry");
  const normal = incomeSeries(play(30).history, "industry");
  // The industry rows now carry the industry's full tax, so a 2% subsidy shrinks the row instead of pushing it below zero.
  const stored = s.history.filter((m) => m.income);
  assert.ok(stored.some((m) => m.income!.heavy < 0), "stored heavy line records the subsidy");
  const last = series.rows[series.rows.length - 1]!;
  assert.ok(last.heavy! > 0, "heavy industry still pays tax overall at the low rate");
  assert.equal(normal.hasNegative, false);
});

test("expense series has six groups that add up to spending, skipping the opening census", () => {
  const s = play(30);
  const series = expenseSeries(s.history);
  assert.equal(series.lines.length, 6);
  assert.deepEqual(series.lines.map((l) => l.key), EXPENSE_LINES.map((l) => l.key));
  assert.equal(series.startYear, s.history[1]!.year);
  assert.equal(series.skippedEarlier, false, "the opening census is not an older-save gap");
  for (const row of series.rows) {
    const mark = s.history.find((m) => m.year === row.year)!;
    assert.equal(EXPENSE_LINES.reduce((acc, l) => acc + row[l.key]!, 0), mark.spending);
  }
});

test("older saves start the chart at the first year that has a breakdown", () => {
  const s = play(30);
  const history = s.history.map((m, i) => {
    if (i >= s.history.length - 6) return m;
    const copy = { ...m };
    delete copy.income;
    delete copy.spendGroups;
    return copy;
  });
  const income = incomeSeries(history, "bracket");
  const spend = expenseSeries(history);
  const firstKept = s.history[s.history.length - 6]!.year;
  assert.equal(income.startYear, firstKept);
  assert.equal(income.skippedEarlier, true);
  assert.equal(income.rows.length, 6);
  assert.equal(spend.startYear, firstKept);
  assert.equal(spend.skippedEarlier, true);
  const none = incomeSeries(history.map((m) => ({ ...m, income: undefined })), "industry");
  assert.equal(none.rows.length, 0);
  assert.equal(none.startYear, null);
});

test("breakdown lists show the latest year with amounts and shares adding to 100%", () => {
  const s = play(30);
  for (const view of ["bracket", "industry"] as const) {
    const b = incomeBreakdown(s.history, view)!;
    assert.equal(b.year, s.year);
    assert.equal(b.total, s.taxRevenue);
    assert.equal(breakdownSum(b.rows), s.taxRevenue);
    const shares = b.rows.reduce((acc, r) => acc + (r.share ?? 0), 0);
    assert.ok(Math.abs(shares - 1) < 1e-9, view + " shares add to 1");
  }
  const e = expenseBreakdown(s.history)!;
  assert.equal(e.year, s.year);
  assert.equal(e.total, s.spending);
  assert.equal(breakdownSum(e.rows), s.spending);
});

test("share formatting", () => {
  assert.equal(formatShare(0.32), "32%");
  assert.equal(formatShare(0.075), "7.5%");
  assert.equal(formatShare(-0.11), "−11%");
  assert.equal(formatShare(-0.027), "−2.7%");
  assert.equal(formatShare(0), "0%");
  assert.equal(formatShare(null), "—");
});
