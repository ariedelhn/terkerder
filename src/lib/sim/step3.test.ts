import test from "node:test";
import assert from "node:assert/strict";
import {
  advance,
  applyPolicy,
  openingState,
  housingBracketsOf,
  welfareTrap,
  retrainSetupCost,
  policeStaffFactor,
  vacancyPriceDrift,
  vacancyBuildFactor,
  STIPEND_DRAG_AT_STANDARD,
  DIVIDEND_DRAG_AT_STANDARD,
  type Ledger,
} from "./engine.ts";
import { housingHousedTableRows, housingVacancyNow, housingHousedRows } from "./housing-view.ts";
import { reviveLedger } from "./storage.ts";

const near = (a: number, b: number, eps = 1e-6) => Math.abs(a - b) <= eps;

test("welfare trap: design values at the Standard level, scaled by payment vs cost of living", () => {
  const std = welfareTrap({ stipend: 11_000, dividend: 0, basket: 16_000, train: 0 });
  assert.ok(near(std.stipendDrag, STIPEND_DRAG_AT_STANDARD), "standard stipend -3.5pp");
  const div = welfareTrap({ stipend: 0, dividend: 1_200, basket: 16_000, train: 0 });
  assert.ok(near(div.dividendDrag, DIVIDEND_DRAG_AT_STANDARD), "standard dividend -1.5pp");
  const half = welfareTrap({ stipend: 5_500, dividend: 0, basket: 16_000, train: 0 });
  assert.ok(near(half.stipendDrag, STIPEND_DRAG_AT_STANDARD / 2), "half stipend, half drag");
  const pricey = welfareTrap({ stipend: 11_000, dividend: 0, basket: 32_000, train: 0 });
  assert.ok(near(pricey.stipendDrag, STIPEND_DRAG_AT_STANDARD / 2), "costlier living, smaller drag");
  const trained = welfareTrap({ stipend: 11_000, dividend: 0, basket: 16_000, train: 1 });
  assert.ok(near(trained.stipendDrag, STIPEND_DRAG_AT_STANDARD * 0.25), "retraining offsets 75%");
  const both = welfareTrap({ stipend: 11_000, dividend: 1_200, basket: 16_000, train: 0 });
  assert.equal(both.stackDrag, 0, "standard stack is under 85% of the basket");
  const stacked = welfareTrap({ stipend: 16_000, dividend: 3_000, basket: 16_000, train: 0 });
  assert.ok(stacked.stackDrag > 0 && stacked.stackDrag <= 0.045);
  const trainedStack = welfareTrap({ stipend: 16_000, dividend: 3_000, basket: 16_000, train: 1 });
  assert.ok(near(trainedStack.stackDrag, stacked.stackDrag * 0.45), "retraining offsets 55% of stacking");
  const over = welfareTrap({ stipend: 22_000, dividend: 6_000, basket: 16_000, train: 0 });
  assert.ok(over.quitDrag > 0 && over.quitDrag <= 0.025, "quits above a full basket");
  assert.equal(welfareTrap({ stipend: 0, dividend: 0, basket: 16_000, train: 0 }).totalDrag, 0);
});

test("welfare trap in play: the stipend lowers participation, and the old +0.004 boost is gone", () => {
  let base: Ledger = openingState();
  let stip: Ledger = applyPolicy(openingState(), "stipend", true);
  for (let i = 0; i < 8; i += 1) {
    base = advance(base);
    stip = advance(stip);
  }
  const pBase = base.laborForce / base.population;
  const pStip = stip.laborForce / stip.population;
  assert.ok(pStip < pBase - 0.015, "stipend participation " + pStip + " vs " + pBase);
  assert.ok(pStip >= 0.48 - 1e-9, "floor 0.48");
});

test("retraining setup: one-time cost when switched on, smaller restart, shown in books and chronicle", () => {
  let s: Ledger = openingState();
  for (let i = 0; i < 3; i += 1) s = advance(s);
  s = applyPolicy(s, "retrain", true);
  s = advance(s);
  const setup = s.spend.retrainSetup ?? 0;
  assert.ok(setup > 0, "setup charged");
  assert.ok(setup > s.spend.retrain - setup, "setup is bigger than one year of upkeep");
  assert.ok(s.events.some((e) => e.label.startsWith("Retraining setup cost")));
  assert.equal(s.migration?.retrainBuilt, true);
  const yearly = s.spend.retrain - setup;
  s = advance(s);
  assert.equal(s.spend.retrainSetup ?? 0, 0, "no setup the next year");
  assert.ok(Math.abs(s.spend.retrain - yearly) < yearly * 0.5);
  s = applyPolicy(s, "retrain", false);
  s = advance(s);
  s = applyPolicy(s, "retrain", true);
  s = advance(s);
  const restart = s.spend.retrainSetup ?? 0;
  assert.ok(restart > 0 && restart < setup * 0.5, "restart cheaper than setup");
  assert.ok(s.events.some((e) => e.label.startsWith("Retraining restarted")));
  assert.ok(retrainSetupCost(72_000) === 36_000_000);
});

test("old saves that already run retraining are not charged a setup cost", () => {
  let s: Ledger = openingState();
  s = applyPolicy(s, "retrain", true);
  for (let i = 0; i < 3; i += 1) s = advance(s);
  const raw = JSON.parse(JSON.stringify(s));
  delete raw.migration.retrainBuilt;
  const revived = reviveLedger(raw);
  assert.ok(revived, "old save loads");
  const next = advance(revived!);
  assert.equal(next.spend.retrainSetup ?? 0, 0);
  assert.equal(next.events.filter((e) => e.label.startsWith("Retraining setup cost")).length, s.events.filter((e) => e.label.startsWith("Retraining setup cost")).length);
});

test("police staffing changes Law & police jobs: strong hires more, low fewer", () => {
  assert.ok(near(policeStaffFactor("strong"), 2));
  assert.ok(near(policeStaffFactor("low"), 170 / 330));
  const run = (police: string) => {
    let s: Ledger = openingState();
    s = { ...s, policies: { ...s.policies, police: police as Ledger["policies"]["police"] } };
    for (let i = 0; i < 6; i += 1) s = advance(s);
    return s;
  };
  const low = run("low");
  const normal = run("normal");
  const strong = run("strong");
  const law = (s: Ledger) => s.sectors.find((x) => x.id === "law")!.employed;
  assert.ok(law(strong) > law(normal) * 1.6, "strong " + law(strong) + " vs " + law(normal));
  assert.ok(law(low) < law(normal) * 0.7, "low " + law(low) + " vs " + law(normal));
  assert.ok(strong.unemployment < normal.unemployment, "strong police lowers unemployment");
  assert.ok(low.unemployment > normal.unemployment, "low police raises unemployment");
});

test("housing view: housed share never exceeds 100%, plus one city-wide vacancy", () => {
  let s: Ledger = openingState();
  for (let i = 0; i < 12; i += 1) s = advance(s);
  const rows = housingHousedTableRows(s);
  for (const row of rows) assert.ok(row.housedPct <= 100 && row.housedPct >= 0);
  const rich = rows.find((r) => r.bracket === "rich")!;
  assert.ok(rich.housedPct <= 100, "high income no longer shows 1000%");
  const v = housingVacancyNow(s);
  const hb = housingBracketsOf(s);
  assert.ok(near(v.vacancyPct, (hb.vacant / hb.stock) * 100, 1e-9));
  const series = housingHousedRows(s.history);
  assert.ok(series.length > 0 && series.every((r) => r.vacancy >= 0 && r.rich <= 100));
});

test("vacancy and the market: above 7% prices drift down and building slows; below 3% prices rise faster", () => {
  assert.equal(vacancyPriceDrift(0.05), 0);
  assert.ok(vacancyPriceDrift(0.1) < 0 && vacancyPriceDrift(0.1) >= -0.02);
  assert.ok(vacancyPriceDrift(0.01) > 0 && vacancyPriceDrift(0.01) <= 0.012);
  assert.equal(vacancyBuildFactor(0.05), 1);
  assert.ok(vacancyBuildFactor(0.12) < 1 && vacancyBuildFactor(0.12) >= 0.6);
});
