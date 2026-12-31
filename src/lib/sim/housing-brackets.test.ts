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
  assert.equal(h.tightest, "poor");
});

test("rising prices squeeze the poor first, then the middle class, then the wealthy", () => {
  const at = (price: number) =>
    housingByBracket({ population: 100_000, stock: 103_000, newcomers: 0, homePrice: price });
  const base = at(100);
  const mid = at(175);
  const high = at(200);
  const dear = at(340);
  // The poor can afford fewer homes as soon as prices rise above the census.
  assert.ok(at(120).brackets.poor.affordableShare < base.brackets.poor.affordableShare);
  close(at(120).brackets.middle.affordableShare, 1);
  // Poor lose ground once prices push the homes they can afford below what is left for them.
  assert.ok(mid.brackets.poor.availability < base.brackets.poor.availability);
  assert.ok(mid.brackets.poor.availability < 100);
  // Middle class still has no shortage at 175, and the wealthy are untouched.
  assert.equal(mid.brackets.middle.short, 0);
  assert.ok(mid.brackets.middle.availability >= 100);
  close(mid.brackets.rich.affordableShare, 1);
  // At 200 the middle class can afford fewer homes, and slide down into cheaper ones.
  assert.ok(high.brackets.middle.affordableShare < 1);
  assert.ok(high.brackets.poor.availability < mid.brackets.poor.availability);
  // The wealthy can afford every home across the whole price range (50-400), so they are squeezed last.
  close(high.brackets.rich.affordableShare, 1);
  close(dear.brackets.rich.affordableShare, 1);
  close(at(400).brackets.rich.affordableShare, 1);
  assert.equal(dear.brackets.rich.short, 0);
  // Ordering holds: poor availability <= middle <= wealthy once prices bite.
  for (const h of [mid, high, dear]) {
    assert.ok(
      h.brackets.poor.availability <= h.brackets.middle.availability,
      `price ${h.homePrice}`,
    );
    assert.ok(
      h.brackets.middle.availability <= h.brackets.rich.availability,
      `price ${h.homePrice}`,
    );
    assert.equal(h.tightest, "poor");
  }
});

test("a tight stock squeezes the poor before the middle class", () => {
  const h = housingByBracket({ population: 100_000, stock: 90_000, newcomers: 0, homePrice: 100 });
  assert.ok(h.pressure > 1);
  assert.ok(h.brackets.rich.short === 0);
  assert.ok(h.brackets.middle.short === 0);
  assert.ok(h.brackets.poor.short > 0);
  assert.ok(h.brackets.poor.availability < 90);
  assert.equal(h.tightest, "poor");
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
  assert.ok(withoutSocial.brackets.poor.short > 0, "high prices create a low-income shortage without reserved units");
  assert.ok(
    withSocial.brackets.poor.short < withoutSocial.brackets.poor.short,
    "reserved socialHousing directly relieves low-income shortage even at high market prices",
  );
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
