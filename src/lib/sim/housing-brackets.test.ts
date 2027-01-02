import assert from "node:assert/strict";
import test from "node:test";
import {
  advance,
  openingState,
  BRACKET_HEADCOUNT,
  BRACKET_LABEL,
  POOR_SHARE_MIN,
  POOR_SHARE_MAX,
  RICH_SHARE,
  bracketHeadcount,
  affordableShare,
  housingByBracket,
  housingShortageImpact,
  nextHousingShortYears,
  housingBracketsOf,
  housingBracketsOfMark,
  housingBracketSeries,
  crimeIndex,
  type Ledger,
  type YearMark,
} from "./engine.ts";
import { reviveLedger } from "./storage.ts";

const close = (a: number, b: number, eps = 1e-6) =>
  assert.ok(Math.abs(a - b) <= eps, `expected ${a} to be close to ${b}`);

function run(years: number, patch: Partial<Ledger["policies"]> = {}): Ledger {
  let s = openingState();
  for (let i = 0; i < years; i++) s = advance({ ...s, policies: { ...s.policies, ...patch } });
  return s;
}

test("headcount shares are 10% wealthy, 55% middle class, 35% poor and add up to 1", () => {
  assert.equal(BRACKET_HEADCOUNT.rich, 0.1);
  assert.equal(BRACKET_HEADCOUNT.middle, 0.55);
  assert.equal(BRACKET_HEADCOUNT.poor, 0.35);
  close(BRACKET_HEADCOUNT.rich + BRACKET_HEADCOUNT.middle + BRACKET_HEADCOUNT.poor, 1);
});

test("bracket demand splits the population and adds newcomers to the poor; demand and homes are conserved", () => {
  for (const years of [0, 3, 8, 20]) {
    const s = run(years, { gates: "open" });
    const h = housingBracketsOf(s);
    const pop = s.population;
    close(h.brackets.rich.demand, pop * h.headcount.rich);
    close(h.brackets.middle.demand, pop * h.headcount.middle);
    close(h.brackets.poor.demand, pop * h.headcount.poor + s.migration.newcomers);
    assert.ok(h.headcount.poor >= POOR_SHARE_MIN && h.headcount.poor <= POOR_SHARE_MAX);
    close(h.headcount.rich + h.headcount.middle + h.headcount.poor, 1);
    close(
      h.brackets.rich.demand + h.brackets.middle.demand + h.brackets.poor.demand,
      pop + s.migration.newcomers,
    );
    assert.equal(h.totalDemand, pop + s.migration.newcomers);
    assert.equal(h.stock, s.migration.housing);
    const housed = h.brackets.rich.housed + h.brackets.middle.housed + h.brackets.poor.housed;
    assert.ok(housed <= h.stock + 1e-6, "housed cannot exceed the stock");
    close(housed + h.vacant, h.stock, 1e-6);
    for (const b of ["rich", "middle", "poor"] as const) {
      assert.ok(h.brackets[b].available <= h.stock + 1e-6);
      assert.ok(h.brackets[b].housed <= h.brackets[b].demand + 1e-6);
    }
    close(h.pressure, pop / s.migration.housing);
  }
});

test("at the census price the poor can afford about 75% of homes, middle class and wealthy all of them", () => {
  close(affordableShare("poor", 100), 0.75);
  close(affordableShare("middle", 100), 1);
  close(affordableShare("rich", 100), 1);
  const h = housingBracketsOf(openingState());
  assert.equal(h.homePrice, 100);
  assert.ok(h.brackets.poor.availability >= 100, "opening city houses every bracket");
});

test("surplus: every bracket is above 100% when homes are plentiful and prices are at the census", () => {
  const h = housingByBracket({ population: 100_000, stock: 110_000, newcomers: 0, homePrice: 100 });
  for (const b of ["rich", "middle", "poor"] as const) {
    assert.ok(h.brackets[b].availability > 100, b);
    assert.equal(h.brackets[b].short, 0);
  }
});

test("strictly per bracket: price alone never moves households into another bracket's homes", () => {
  const tiers = { rich: 10_300, middle: 56_650, poor: 36_050 };
  const at = (price: number) =>
    housingByBracket({ population: 100_000, stock: 103_000, newcomers: 0, homePrice: price, tiers });
  for (const price of [100, 175, 260, 400]) {
    const h = at(price);
    for (const b of ["rich", "middle", "poor"] as const) {
      assert.equal(h.brackets[b].available, tiers[b], b + " only has its own homes");
      assert.equal(h.brackets[b].takenByRicher, 0);
    }
  }
});

test("a tight stock split by demand leaves every bracket short, with no spillover from richer brackets", () => {
  const h = housingByBracket({ population: 100_000, stock: 90_000, newcomers: 0, homePrice: 100 });
  assert.ok(h.pressure > 1);
  for (const b of ["rich", "middle", "poor"] as const) {
    assert.ok(h.brackets[b].short > 0, b);
    assert.ok(h.brackets[b].availability < 100, b);
  }
  assert.equal(h.tiers.rich + h.tiers.middle + h.tiers.poor, h.stock);
});

test("newcomers still settling add to poor demand", () => {
  const without = housingByBracket({
    population: 80_000,
    stock: 80_000,
    newcomers: 0,
    homePrice: 100,
  });
  const withNew = housingByBracket({
    population: 80_000,
    stock: 80_000,
    newcomers: 2_000,
    homePrice: 100,
  });
  close(withNew.brackets.poor.demand - without.brackets.poor.demand, 2_000);
  close(withNew.brackets.middle.demand, without.brackets.middle.demand);
  assert.ok(withNew.brackets.poor.availability < without.brackets.poor.availability);
});

test("yearly history records the housing stock and newcomers", () => {
  const s = run(6, { gates: "open" });
  assert.equal(s.history.length, 7);
  for (const mark of s.history) {
    assert.equal(typeof mark.housing, "number");
    assert.equal(typeof mark.newcomers, "number");
  }
  const last = s.history[s.history.length - 1]!;
  assert.equal(last.year, s.year);
  assert.equal(last.housing, s.migration.housing);
  assert.equal(last.newcomers, s.migration.newcomers);
  const fromMark = housingBracketsOfMark(last);
  assert.ok(fromMark);
  assert.deepEqual(fromMark, housingBracketsOf(s));
  assert.equal(housingBracketSeries(s.history).length, s.history.length);
});

test("legacy saves without the new history fields load and simply have no bracket history", () => {
  const s = run(5);
  const raw = JSON.parse(JSON.stringify(s)) as Record<string, unknown>;
  raw.history = (raw.history as Record<string, unknown>[]).map((mark) => {
    const copy = { ...mark };
    delete copy.housing;
    delete copy.newcomers;
    return copy;
  });
  const revived = reviveLedger(raw);
  assert.ok(revived, "legacy save should load");
  assert.equal(revived.history.length, s.history.length);
  for (const mark of revived.history) assert.equal(housingBracketsOfMark(mark), null);
  assert.deepEqual(housingBracketSeries(revived.history), []);
  // The current year still works from the live ledger.
  assert.ok(housingBracketsOf(revived).brackets.poor.demand > 0);
  // Playing on records the stock again from the next closed year.
  const next = advance(revived);
  assert.equal(typeof next.history[next.history.length - 1]!.housing, "number");
  assert.equal(housingBracketSeries(next.history).length, 1);
});

test("a mixed history keeps only the years recorded after the update", () => {
  const s = run(4);
  const history: YearMark[] = s.history.map((mark, i) => {
    if (i >= 2) return mark;
    const copy = { ...mark };
    delete copy.housing;
    delete copy.newcomers;
    return copy;
  });
  assert.deepEqual(
    housingBracketSeries(history).map((r) => r.year),
    s.history.slice(2).map((m) => m.year),
  );
});

test("bad inputs do not produce NaN", () => {
  const h = housingByBracket({
    population: Number.NaN,
    stock: Number.NaN,
    newcomers: Number.NaN,
    homePrice: Number.NaN,
  });
  for (const b of ["rich", "middle", "poor"] as const) {
    assert.ok(Number.isFinite(h.brackets[b].availability), b);
  }
  const zero = housingByBracket({ population: 0, stock: 0, newcomers: 0, homePrice: 0 });
  for (const b of ["rich", "middle", "poor"] as const)
    assert.ok(Number.isFinite(zero.brackets[b].availability), b);
});

test("indicator only: reading housing by bracket never changes the ledger", () => {
  const s = run(10, { gates: "open" });
  const before = JSON.stringify(s);
  housingBracketsOf(s);
  housingBracketSeries(s.history);
  assert.equal(JSON.stringify(s), before);
});


test("bracket labels use High income / Middle income / Low income while keeping internal ids", () => {
  assert.equal(BRACKET_LABEL.rich, "High income");
  assert.equal(BRACKET_LABEL.middle, "Middle income");
  assert.equal(BRACKET_LABEL.poor, "Low income");
});

test("dynamic poor/middle headcount split responds to unsupported unemployment and high real wages within bounds", () => {
  assert.equal(RICH_SHARE, 0.1);
  assert.equal(POOR_SHARE_MIN, 0.28);
  assert.equal(POOR_SHARE_MAX, 0.55);

  const highU = bracketHeadcount({ unemployment: 0.3, incomeReplacement: 0, realWage: 40_000 });
  const supported = bracketHeadcount({ unemployment: 0.3, incomeReplacement: 0.9, realWage: 40_000 });
  const utopia = bracketHeadcount({ unemployment: 0.04, incomeReplacement: 0.8, realWage: 75_000 });
  const extremeU = bracketHeadcount({ unemployment: 0.6, incomeReplacement: 0, realWage: 30_000 });

  assert.ok(highU.poor > 0.45, "unsupported mass unemployment swells low-income share");
  assert.ok(supported.poor < highU.poor, "income replacement cushions the low-income share");
  assert.equal(utopia.poor, POOR_SHARE_MIN, "high real wages bring low-income share down to floor");
  assert.equal(extremeU.poor, POOR_SHARE_MAX, "extreme unemployment caps at POOR_SHARE_MAX");
  for (const h of [highU, supported, utopia, extremeU]) {
    close(h.rich + h.middle + h.poor, 1);
    assert.equal(h.rich, RICH_SHARE);
  }
});

test("real wage and income support improve low-income housing affordability", () => {
  const base = affordableShare("poor", 150, { realWage: 42_000, incomeReplacement: 0 });
  const withStipend = affordableShare("poor", 150, { realWage: 42_000, incomeReplacement: 0.8 });
  const higherWage = affordableShare("poor", 150, { realWage: 52_000, incomeReplacement: 0 });
  assert.ok(withStipend > base, "income support lifts low-income affordable share");
  assert.ok(higherWage > base, "higher real wages lift low-income affordable share");
});

test("city home building reserves 50% of new homes for low-income households and relieves high-price shortages", () => {
  let s = openingState();
  s = advance({ ...s, policies: { ...s.policies, homebuild: "big" } });
  assert.ok((s.migration.socialHousing ?? 0) > 0, "homebuild accumulates reserved socialHousing");

  const withoutSocial = housingByBracket({
    population: 100_000,
    stock: 105_000,
    socialHousing: 0,
    newcomers: 0,
    homePrice: 260,
  });
  const withSocial = housingByBracket({
    population: 100_000,
    stock: 105_000,
    socialHousing: 10_000,
    newcomers: 0,
    homePrice: 260,
  });
  // Same stock, but reserved affordable homes are Low-income homes, so Low income gets more of it.
  assert.ok(
    withSocial.brackets.poor.homes > withoutSocial.brackets.poor.homes,
    "reserved socialHousing adds low-income homes",
  );
  assert.ok(withSocial.brackets.rich.homes < withoutSocial.brackets.rich.homes);
  close(
    withSocial.brackets.rich.housed +
      withSocial.brackets.middle.housed +
      withSocial.brackets.poor.housed +
      withSocial.vacant,
    withSocial.stock,
    1e-6,
  );
});

test("shortage consequences grow with size and duration, cap cleanly, raise crime, and record Housing shortage in breakdown", () => {
  const hb = housingByBracket({ population: 100_000, stock: 98_500, newcomers: 1_000, homePrice: 115 });
  const y1 = nextHousingShortYears(hb, undefined);
  assert.equal(y1.poor, 1);
  const y5 = nextHousingShortYears(hb, { rich: 0, middle: 0, poor: 4 });
  assert.equal(y5.poor, 5);

  const imp1 = housingShortageImpact(hb, y1);
  const imp5 = housingShortageImpact(hb, y5);
  assert.ok(imp5.stabilityHit > imp1.stabilityHit, "longer shortage hurts stability more");
  assert.ok(imp5.crimeAdd > imp1.crimeAdd, "longer shortage lifts crime more");
  assert.ok(imp5.popOutflow > imp1.popOutflow, "longer shortage increases outflow");
  assert.ok(imp5.stabilityHit <= 4.5, "stability hit capped at 4.5/yr");
  assert.ok(imp5.crimeAdd <= 12, "crime add capped at +12");
  assert.ok(imp5.popOutflow <= 0.01, "pop outflow capped at 1%/yr");

  assert.ok(crimeIndex(0.06, 1, true, imp5.crimeAdd) > crimeIndex(0.06, 1, true, 0));

  let s = openingState();
  s = {
    ...s,
    migration: { ...s.migration, housing: Math.round(s.population * 0.96), price: 118 },
  };
  const next = advance(s);
  const parts = next.stabilityBreakdown?.parts ?? [];
  const hs = parts.find((p) => p.key === "housingShortage");
  assert.ok(hs && hs.value < 0, "housingShortage appears in stabilityBreakdown when short");
  const totalHousingHit =
    Math.abs(hs?.value ?? 0) + Math.abs(parts.find((p) => p.key === "crowdingRent")?.value ?? 0);
  assert.ok(totalHousingHit <= 7.01, "combined housing stability hit stays capped at -7/yr");
});

test("high crime (>20) slows private job creation", () => {
  // Run 5 years with high crime vs low crime so the gentle yearly hiring cap does not mask the structural drop.
  let calm = openingState();
  let high = openingState();
  for (let i = 0; i < 5; i++) {
    calm = advance({ ...calm, crime: 10 });
    high = advance({ ...high, crime: 65 });
  }
  assert.ok(
    high.employed < calm.employed,
    `high crime should reduce private jobs (${high.employed} vs ${calm.employed})`,
  );
});

test("old saves without socialHousing or housingShortYears load and advance cleanly", () => {
  const s = openingState();
  const raw = JSON.parse(JSON.stringify(s));
  delete raw.migration.socialHousing;
  delete raw.migration.housingShortYears;
  const revived = reviveLedger(raw);
  assert.ok(revived, "old save revives");
  const next = advance(revived!);
  assert.ok(Number.isFinite(next.stability));
  assert.equal(next.migration.socialHousing, 0);
});

test("strict tiers: Housed % drops below 100% when a bracket's own homes are short, and stays 100% when supply is ample", () => {
  const ample = housingByBracket({
    population: 100_000,
    stock: 110_000,
    newcomers: 0,
    homePrice: 100,
    tiers: { rich: 11_000, middle: 60_500, poor: 38_500 },
  });
  for (const b of ["rich", "middle", "poor"] as const) {
    assert.equal(ample.brackets[b].housed, ample.brackets[b].demand, b);
    assert.equal(ample.brackets[b].short, 0, b);
  }
  // Low-income homes short while middle-income homes stand empty: no spillover either way.
  const short = housingByBracket({
    population: 100_000,
    stock: 110_000,
    newcomers: 0,
    homePrice: 100,
    tiers: { rich: 12_000, middle: 68_000, poor: 30_000 },
  });
  assert.ok(short.brackets.poor.housed / short.brackets.poor.demand < 0.9);
  assert.ok(short.brackets.poor.short > 0);
  assert.equal(short.brackets.middle.short, 0);
  assert.ok(short.brackets.middle.vacant > 5_000, "middle-income homes stay empty");
  assert.ok(short.brackets.rich.vacant > 0);
});

test("strict tiers: a played open-gates city shows Low income under 100% housed in the chart history", () => {
  const s = run(12, { gates: "open" });
  const lows = s.history.map((m) => housingBracketsOfMark(m)).filter((h) => h !== null);
  assert.ok(
    lows.some((h) => h!.brackets.poor.housed < h!.brackets.poor.demand * 0.99),
    "low income dips below 100%",
  );
  for (const m of s.history) {
    assert.ok(m.housingTiers, "year " + m.year + " records tiers");
    const t = m.housingTiers!;
    assert.equal(t.rich + t.middle + t.poor, m.housing);
  }
});

test("strict tiers: old saves without tiers load, get tiers that add up to the stock, and advance", () => {
  const s = run(8, { gates: "open" });
  const old = JSON.parse(JSON.stringify(s));
  delete old.migration.housingTiers;
  for (const m of old.history) delete m.housingTiers;
  const revived = reviveLedger(old);
  assert.ok(revived);
  const tiers = revived!.migration.housingTiers!;
  assert.ok(tiers);
  assert.equal(tiers.rich + tiers.middle + tiers.poor, revived!.migration.housing);
  const next = advance(revived!);
  const after = next.migration.housingTiers!;
  assert.equal(after.rich + after.middle + after.poor, next.migration.housing);
  // Old history years without tiers still chart, using tiers derived from that year's stock.
  assert.equal(housingBracketSeries(revived!.history).length, revived!.history.filter((m) => typeof m.housing === "number").length);
});

test("strict tiers: reserved affordable homes from city building go to Low income", () => {
  const plain = run(6);
  const built = run(6, { homebuild: "big" });
  const share = (s: Ledger) => s.migration.housingTiers!.poor / s.migration.housing;
  assert.ok((built.migration.socialHousing ?? 0) > 0);
  assert.ok(share(built) > share(plain), `${share(built)} vs ${share(plain)}`);
});
