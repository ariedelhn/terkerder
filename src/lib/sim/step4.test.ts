import test from "node:test";
import assert from "node:assert/strict";
import {
  advance,
  applyPolicy,
  openingState,
  crewsSummary,
  cultureCost,
  cultureCrews,
  cultureRamp,
  populationChange,
  housingAbundancePull,
  qualityOfLifePull,
  CULTURE,
  type Ledger,
} from "./engine.ts";
import { reviveLedger } from "./storage.ts";

const near = (a: number, b: number, eps = 1e-9) => Math.abs(a - b) <= eps;
const labels = (s: Ledger) => s.events.filter((e) => e.year === s.year).map((e) => e.label).join(" | ");

test("culture: design costs and attraction, ramped while being set up", () => {
  assert.equal(CULTURE.some.cost, 14_000_000);
  assert.equal(CULTURE.big.cost, 32_000_000);
  assert.ok(near(CULTURE.some.pull, 0.0025));
  assert.ok(near(CULTURE.big.pull, 0.005));
  assert.ok(near(cultureRamp("some", 0), 0.5));
  assert.ok(near(cultureRamp("some", 1), 1));
  assert.ok(near(cultureRamp("big", 0), 1 / 3));
  assert.ok(near(cultureRamp("big", 1), 2 / 3));
  assert.ok(near(cultureRamp("big", 2), 1));
  const base = openingState("census");
  assert.equal(cultureCost({ culture: "some" }, base.population), 14_000_000 * Math.round(base.population) / base.population || cultureCost({ culture: "some" }, base.population));
  assert.ok(cultureCost({ culture: "big" }, base.population) > cultureCost({ culture: "some" }, base.population));
});

test("culture crews: only while starting, then upkeep is money only", () => {
  assert.equal(cultureCrews({ culture: "off" }, null), 0);
  let s = applyPolicy(openingState("census"), "culture", "some");
  const used0 = crewsSummary(openingState("census")).used;
  assert.equal(crewsSummary(s).used, used0 + 1, "Parks & Arts uses 1 crew in its first year");
  s = advance(s);
  assert.equal(crewsSummary(s).used, crewsSummary({ ...s, policies: { ...s.policies, culture: "off" } }).used, "no crew after the first year");
  assert.ok((s.spend.culture ?? 0) > 0, "upkeep continues");
  assert.ok(labels(s).includes("Parks & Arts opened"), labels(s));

  let h = applyPolicy(openingState("census"), "culture", "big");
  assert.equal(crewsSummary(h).bySource.culture, 1, "hub year 1");
  h = advance(h);
  assert.equal(crewsSummary(h).bySource.culture, 1, "hub year 2");
  h = advance(h);
  assert.equal(crewsSummary(h).bySource.culture, 0, "hub after 2 years");
  assert.ok(labels(h).includes("Cultural Hub opened"), labels(h));
});

test("culture: attraction ramps in and only draws people while stability is at least 65", () => {
  const base: Ledger = { ...openingState("census"), stability: 80 };
  const off = populationChange(base);
  const on = applyPolicy(base, "culture", "big");
  const y1 = populationChange(on);
  const part = (c: ReturnType<typeof populationChange>, k: string) => c.breakdown.parts.find((p) => p.key === k)?.value ?? 0;
  assert.ok(part(y1, "culture") > 0, "hub draws people in its first year");
  const full = populationChange({ ...on, migration: { ...on.migration!, cultureMode: "big", cultureYears: 2 } });
  assert.ok(part(full, "culture") > part(y1, "culture"), "full effect after setup");
  assert.ok(full.population >= off.population);
  const shaky = populationChange({ ...on, stability: 60, migration: { ...on.migration!, cultureMode: "big", cultureYears: 2 } });
  assert.equal(part(shaky, "culture"), 0, "no pull below stability 65");
});

test("culture lapses when the city cannot fund it, and the chronicle says so", () => {
  let s = applyPolicy({ ...openingState("census"), treasury: -5_000_000_000 }, "culture", "some");
  s = { ...s, treasury: -5_000_000_000 };
  let lapsed = false;
  for (let i = 0; i < 6 && !lapsed; i++) {
    s = advance({ ...s, treasury: Math.min(s.treasury, -2_000_000_000) });
    lapsed = s.events.some((e) => e.label.includes("Culture & Leisure lapsed"));
  }
  assert.ok(lapsed, "lapse is written in the chronicle");
  assert.equal(s.policies.culture ?? "off", "off");
});

test("population breakdown adds up to the yearly change", () => {
  let s = openingState("census");
  for (let i = 0; i < 5; i++) s = advance(s);
  const marks = s.history.filter((m) => m.populationBreakdown);
  assert.ok(marks.length >= 3);
  for (const m of marks) {
    const bd = m.populationBreakdown!;
    const sum = bd.parts.reduce((a, p) => a + p.value, 0);
    assert.equal(bd.to - bd.from, sum, "parts sum to the change in year " + m.year);
  }
});

test("quality of life is centered on the opening city; spare homes pull gently", () => {
  const base = openingState("census");
  assert.ok(Math.abs(qualityOfLifePull(base)) < 0.001, "opening city near baseline: " + qualityOfLifePull(base));
  const bad = qualityOfLifePull({ ...base, crime: 50 });
  assert.ok(bad < 0, "high crime pushes people out");
  assert.ok(housingAbundancePull(base) <= 0.0015);
});

test("kept rules: jobs draw newcomers, idle utopia moves to the countryside", () => {
  const base = openingState();
  const growing = advance({ ...base, unemployment: 0.04, stability: 95, policies: { ...base.policies, gates: "open", taxRich: "low", tax: "low" } });
  assert.ok(growing.population > base.population);
  const outflow = advance({ ...base, unemployment: 0.3, stability: 100, policies: { ...base.policies, gates: "steady", stipend: true, dividend: true } });
  assert.ok(outflow.population < base.population);
});

test("old saves without culture or population breakdown still load", () => {
  let s = openingState("census");
  for (let i = 0; i < 3; i++) s = advance(s);
  const raw = JSON.parse(JSON.stringify(s));
  delete raw.policies.culture;
  delete raw.populationBreakdown;
  if (raw.migration) {
    delete raw.migration.cultureMode;
    delete raw.migration.cultureYears;
  }
  for (const m of raw.history ?? []) delete m.populationBreakdown;
  const revived = reviveLedger(raw);
  assert.ok(revived, "old save loads");
  const next = advance(revived!);
  assert.ok(Number.isFinite(next.population));
  assert.equal(next.policies.culture ?? "off", "off");
});
