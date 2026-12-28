import assert from "node:assert/strict";
import test from "node:test";
import {
  advance,
  openingState,
  setIndustryAutomationStance,
  type Ledger,
  type Policies,
} from "./engine.ts";
import { spendTotal } from "./engine/budget.ts";
import {
  businessTaxes,
  incomeBracketTotal,
  incomeSourceTotal,
  spendGroups,
  spendGroupsTotal,
} from "./engine/books-breakdown.ts";
import { reviveLedger } from "./storage.ts";

type Patch = Partial<Record<keyof Policies | string, unknown>>;

function setPol(state: Ledger, patch: Patch): Ledger {
  return { ...state, policies: { ...state.policies, ...patch } as Policies };
}

type Plan = (state: Ledger, year: number) => Ledger;

function run(plan: Plan, years: number): Ledger[] {
  let state = openingState();
  const rows: Ledger[] = [];
  for (let year = 2; year <= years + 1; year += 1) {
    state = plan(state, year);
    state = advance(state);
    rows.push(state);
  }
  return rows;
}

const plans: Record<string, Plan> = {
  "do nothing": (s) => s,
  "low industry and tech taxes (subsidies)": (s) =>
    setPol(s, { taxHeavy: "low", taxCommerce: "low", taxTech: "low", taxRich: "low" }),
  "AI levy with high taxes on the wealthy": (s) =>
    setPol(s, { aiLevy: true, firmDeal: "levy", taxRich: "high", tax: "high", taxTech: "high" }),
  "taxed private automation, city ownership": (s) => {
    let n = s;
    for (const id of ["housing", "transport", "food", "energy", "services", "office"] as const)
      n = setIndustryAutomationStance(n, id, "tax");
    return setPol(n, { ownership: "city" });
  },
  "off-ramp, citizen ownership, low tech tax": (s) =>
    setPol(s, { firmDeal: "offramp", aiLevy: false, ownership: "citizens", taxTech: "low" }),
  "early dividend and stipend on low taxes (austerity)": (s, y) =>
    y >= 3 ? setPol(s, { dividend: true, stipend: true, tax: "low", taxRich: "low" }) : s,
  "different brackets": (s) => setPol(s, { taxRich: "high", tax: "mid", taxPoor: "low" }),
};

function checkYear(state: Ledger, label: string) {
  const mark = state.history[state.history.length - 1]!;
  assert.equal(mark.year, state.year, label + ": latest mark is this year");
  const income = state.income;
  assert.ok(income, label + " year " + state.year + ": ledger has an income breakdown");
  assert.deepEqual(mark.income, income, label + " year " + state.year + ": history row matches ledger");
  assert.equal(
    incomeSourceTotal(income),
    state.taxRevenue,
    label + " year " + state.year + ": income by source adds up to tax income",
  );
  assert.equal(
    incomeBracketTotal(income),
    state.taxRevenue,
    label + " year " + state.year + ": income by bracket adds up to tax income",
  );
  assert.equal(income.rich + income.middle + income.poor, income.wage);
  assert.equal(
    businessTaxes(income),
    income.heavy + income.commerce + income.profitOwnership + income.aiLevyTech + income.automationTax,
  );
  assert.ok(mark.spendGroups, label + " year " + state.year + ": history row has spending groups");
  assert.equal(
    spendGroupsTotal(mark.spendGroups),
    state.spending,
    label + " year " + state.year + ": spending groups add up to spending",
  );
  assert.equal(state.spending, spendTotal(state.spend));
  assert.deepEqual(mark.spendGroups, spendGroups(state.spend));
}

test("opening census records income but no spending", () => {
  const open = openingState();
  const mark = open.history[0]!;
  assert.ok(open.income);
  assert.equal(incomeSourceTotal(open.income), open.taxRevenue);
  assert.equal(incomeBracketTotal(open.income), open.taxRevenue);
  assert.deepEqual(mark.income, open.income);
  assert.equal(spendGroupsTotal(mark.spendGroups!), 0);
});

for (const [label, plan] of Object.entries(plans)) {
  test("income and spending breakdowns reconcile every year: " + label, () => {
    for (const state of run(plan, 80)) checkYear(state, label);
  });
}

test("negative industry and tech taxes show as negative income lines", () => {
  const rows = run(plans["low industry and tech taxes (subsidies)"]!, 40);
  assert.ok(rows.some((s) => (s.income?.heavy ?? 0) < 0), "heavy industry subsidy shows below zero");
  assert.ok(rows.some((s) => (s.income?.commerce ?? 0) < 0), "commerce subsidy shows below zero");
});

test("automation tax and the AI levy appear on their own lines", () => {
  const rows = run(plans["taxed private automation, city ownership"]!, 60);
  assert.ok(rows.some((s) => (s.income?.automationTax ?? 0) > 0), "automation tax recorded");
  for (const s of rows) {
    if ((s.automationTax ?? 0) > 0) assert.ok((s.income?.automationTax ?? 0) > 0);
  }
  const levy = run(plans["AI levy with high taxes on the wealthy"]!, 60);
  const noLevy = run((s) => s, 60);
  const share = (s: Ledger) => {
    const i = s.income!;
    const profit = i.profitOwnership + i.aiLevyTech;
    return profit > 0 ? i.aiLevyTech / profit : 0;
  };
  assert.ok(
    share(levy[40]!) > share(noLevy[40]!),
    "levy raises the AI levy & tech line (" + share(levy[40]!) + " vs " + share(noLevy[40]!) + ")",
  );
});

test("capital flight years still reconcile to the booked tax income", () => {
  const rows = run(plans["AI levy with high taxes on the wealthy"]!, 150);
  const flight = rows.filter((s) => s.enacted.taxRich === "high" && s.treasury > 400_000_000);
  assert.ok(flight.length > 0, "scenario reaches a large reserve with the wealthy taxed high");
  for (const s of flight) checkYear(s, "flight");
});

test("austerity years record the spending after the cuts", () => {
  const rows = run(plans["early dividend and stipend on low taxes (austerity)"]!, 30);
  const cut = rows.filter((s) => s.spend.dividend === 0 && s.spend.stipend === 0 && s.treasury < 0);
  assert.ok(cut.length > 0, "scenario hits austerity");
  for (const s of cut) {
    assert.equal(s.history[s.history.length - 1]!.spendGroups!.support, 0);
    checkYear(s, "austerity");
  }
});

test("different brackets split wage income tax by their own rates", () => {
  const rows = run(plans["different brackets"]!, 10);
  const i = rows[5]!.income!;
  // Rich on high (34% x 0.38) pays more per weight than poor on low (20% x 0.15).
  assert.ok(i.rich / 0.38 > i.poor / 0.15);
  assert.ok(i.middle > 0 && i.poor > 0);
});

function stripBreakdowns(state: Ledger): Record<string, unknown> {
  const raw = JSON.parse(JSON.stringify(state)) as Record<string, unknown>;
  delete raw.income;
  for (const key of ["history", "pace"]) {
    const list = raw[key];
    if (Array.isArray(list))
      for (const mark of list as Record<string, unknown>[]) {
        delete mark.income;
        delete mark.spendGroups;
      }
  }
  if (raw.shadow && typeof raw.shadow === "object") {
    const shadow = raw.shadow as Record<string, unknown>;
    delete shadow.income;
    if (Array.isArray(shadow.history))
      for (const mark of shadow.history as Record<string, unknown>[]) {
        delete mark.income;
        delete mark.spendGroups;
      }
  }
  return raw;
}

test("an older vesper-ledger-v1 save loads and backfills the latest year's breakdowns", () => {
  const rows = run(plans["different brackets"]!, 25);
  const saved = rows[rows.length - 1]!;
  const revived = reviveLedger(stripBreakdowns(saved));
  assert.ok(revived, "legacy save loads");
  assert.equal(revived.year, saved.year);
  assert.equal(revived.treasury, saved.treasury);
  assert.equal(revived.stability, saved.stability);
  const last = revived.history[revived.history.length - 1]!;
  assert.ok(last.spendGroups, "latest year spending groups backfilled");
  assert.deepEqual(last.spendGroups, saved.history[saved.history.length - 1]!.spendGroups);
  assert.ok(revived.income, "latest year income backfilled");
  assert.equal(incomeSourceTotal(revived.income), revived.taxRevenue);
  assert.equal(incomeBracketTotal(revived.income), revived.taxRevenue);
  assert.deepEqual(revived.income, saved.income, "backfill matches the recorded breakdown");
  assert.equal(revived.history[2]!.income, undefined, "older years stay without a breakdown");
  assert.equal(revived.history[2]!.spendGroups, undefined);
});

test("a legacy save keeps playing and records breakdowns from the next close", () => {
  const rows = run((s) => s, 10);
  const revived = reviveLedger(stripBreakdowns(rows[rows.length - 1]!));
  assert.ok(revived);
  const next = advance(revived);
  checkYear(next, "legacy continued");
  assert.equal(next.history[3]!.income, undefined);
});

test("damaged breakdown fields are ignored instead of breaking the load", () => {
  const rows = run((s) => s, 5);
  const raw = JSON.parse(JSON.stringify(rows[rows.length - 1]!)) as Record<string, unknown>;
  raw.income = { rich: "x" };
  const history = raw.history as Record<string, unknown>[];
  history[history.length - 1]!.spendGroups = { staff: null };
  history[history.length - 1]!.income = 42;
  const revived = reviveLedger(raw);
  assert.ok(revived);
  const last = revived.history[revived.history.length - 1]!;
  assert.ok(last.spendGroups && Number.isFinite(last.spendGroups.staff));
  assert.ok(revived.income && Number.isFinite(revived.income.wage));
});
