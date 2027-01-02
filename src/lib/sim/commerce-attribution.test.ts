
import assert from "node:assert/strict";
import test from "node:test";
import { advance, openingState, setIndustryAutomationStance, type Ledger } from "./engine.ts";
import { SECTORS } from "./engine/constants.ts";
import { incomeBreakdown, incomeSeries, industryAttribution, SOURCE_LINES } from "./books-view.ts";

function play(years: number, patch: (s: Ledger) => Ledger = (s) => s): Ledger {
  let s = openingState();
  for (let y = 0; y < years; y += 1) s = advance(patch(s));
  return s;
}

const sum = (p: Record<string, number>) =>
  p.wage! + p.heavy! + p.commerce! + p.profitOwnership! + p.aiLevyTech! + p.automationTax!;

test("commerce at the Standard rate still shows the tax commerce and shops pay", () => {
  const s = play(40, (st) => ({ ...st, policies: { ...st.policies, taxCommerce: "mid" as const } }));
  for (const mark of s.history) {
    if (!mark.income || !mark.industries) continue;
    assert.equal(mark.income.commerce, 0, "stored commerce line is only the Standard surcharge");
    const a = industryAttribution(mark)!;
    const svc = mark.industries[SECTORS.findIndex((d) => d.id === "services")]!;
    if (svc[1] > 0 && mark.income.wage > 0) {
      assert.ok(a.commerce > 0, "year " + mark.year + ": commerce row is above zero while shops employ people");
    }
    assert.equal(sum(a as unknown as Record<string, number>), sum(mark.income as unknown as Record<string, number>));
  }
  const b = incomeBreakdown(s.history, "industry")!;
  const commerce = b.rows.find((r) => r.key === "commerce")!;
  assert.ok(commerce.amount > 0);
  assert.equal(b.rows.reduce((acc, r) => acc + r.amount, 0), b.total);
});

test("industry rows add the surcharge on top, and a low rate only trims them", () => {
  const base = play(30);
  const high = play(30, (st) => ({ ...st, policies: { ...st.policies, taxCommerce: "high" as const } }));
  const low = play(30, (st) => ({ ...st, policies: { ...st.policies, taxCommerce: "low" as const } }));
  const last = (s: Ledger) => industryAttribution(s.history[s.history.length - 1]!)!;
  const stored = (s: Ledger) => s.history[s.history.length - 1]!.income!;
  assert.equal(last(high).commerce - stored(high).commerce > 0, true);
  assert.ok(stored(high).commerce > 0 && stored(low).commerce < 0);
  // Same city, different commerce setting: High pays more than Standard, Low pays less, none is zero.
  const share = (s: Ledger) => last(s).commerce / s.taxRevenue;
  assert.ok(share(high) > share(base), "high commerce tax raises the commerce row");
  assert.ok(share(low) < share(base), "low commerce tax lowers the commerce row");
  assert.ok(last(low).commerce > 0, "low commerce tax does not wipe out commerce income");
});

test("heavy industry on High shows more than its 4% surcharge", () => {
  const s = play(30, (st) => ({ ...st, policies: { ...st.policies, taxHeavy: "high" as const } }));
  const mark = s.history[s.history.length - 1]!;
  const a = industryAttribution(mark)!;
  assert.ok(mark.income!.heavy > 0);
  assert.ok(a.heavy > mark.income!.heavy * 2, "heavy row includes its workers' income tax and profit share");
});

test("bracket view is unchanged by the industry attribution", () => {
  const s = play(30);
  const series = incomeSeries(s.history, "bracket");
  for (const row of series.rows) {
    const mark = s.history.find((m) => m.year === row.year)!;
    assert.equal(row.rich, mark.income!.rich);
    assert.equal(row.middle, mark.income!.middle);
    assert.equal(row.poor, mark.income!.poor);
  }
});

test("automated shops keep paying through their profit share", () => {
  const s = play(60, (st) => {
    let n = st;
    if (st.year === 3) n = setIndustryAutomationStance(n, "services", "subsidize");
    return n;
  });
  const mark = s.history[s.history.length - 1]!;
  const a = industryAttribution(mark)!;
  assert.ok(a.commerce > 0, "commerce row stays above zero late in the game");
  assert.equal(a.automationTax, mark.income!.automationTax, "automation tax stays on its own line");
  assert.equal(a.aiLevyTech, mark.income!.aiLevyTech, "AI levy stays on its own line");
});

test("older years without per-industry history keep the stored lines", () => {
  const s = play(10);
  const mark = { ...s.history[s.history.length - 1]! };
  delete mark.industries;
  assert.deepEqual(industryAttribution(mark), mark.income);
  assert.equal(SOURCE_LINES.length, 6);
});
