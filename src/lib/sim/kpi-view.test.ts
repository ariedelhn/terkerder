import assert from "node:assert/strict";
import test from "node:test";
import {
  advance,
  applyPolicy,
  borrow,
  openingState,
  setUtilityAutopilot,
  stagePower,
  type Ledger,
  type StabilityBreakdown,
  type YearMark,
} from "./engine.ts";
import {
  CHART_GROUPS,
  SMALL_EFFECT,
  STABILITY_DRIVER_KEYS,
  STABILITY_DRIVER_LABEL,
  WHY_EMPTY_OLD,
  WHY_EMPTY_OPENING,
  WHY_EMPTY_YEAR,
  clampLineOf,
  debtServiceRatio,
  formatPoints1,
  groupOfChip,
  kpiDomain,
  kpiHistoryState,
  kpiRows,
  whyMoved,
} from "./kpi-view.ts";

/** Mid-game city: utilities autopilot, public works, retraining, stipend, a couple of oil plants, three loans. */
function midGame(until = 34): Ledger {
  let s: Ledger = openingState();
  for (const id of ["power", "water", "waste"] as const) s = setUtilityAutopilot(s, id, "auto");
  for (let y = 2; y <= until; y += 1) {
    if (y === 6) s = applyPolicy(s, "works", true);
    if (y === 8) s = applyPolicy(s, "retrain", true);
    if (y === 10) s = applyPolicy(s, "stipend", true);
    if (y === 12 || y === 16) s = stagePower(s, "oil", "crew");
    if (y === 24) {
      s = borrow(s);
      s = borrow(s);
      s = borrow(s);
    }
    s = advance(s);
  }
  return s;
}

function mark(year: number, extra: Partial<YearMark> = {}): YearMark {
  return {
    year,
    unemployment: 0.06,
    avgWage: 40000,
    taxRevenue: 100,
    spending: 90,
    stability: 80,
    population: 100000,
    treasury: 10,
    employed: 60000,
    ...extra,
  };
}

test("every stability driver has a plain-English label", () => {
  assert.equal(STABILITY_DRIVER_KEYS.length, 20);
  assert.equal(new Set(STABILITY_DRIVER_KEYS).size, 20);
  for (const key of STABILITY_DRIVER_KEYS) {
    assert.ok(STABILITY_DRIVER_LABEL[key] && STABILITY_DRIVER_LABEL[key].length > 2, key);
  }
  assert.equal(STABILITY_DRIVER_LABEL.goods, "Cheaper goods from automation");
  assert.equal(STABILITY_DRIVER_LABEL.youthDesk, "Youth & desk joblessness");
  assert.equal(STABILITY_DRIVER_LABEL.pollution, "Air pollution");
  assert.equal(STABILITY_DRIVER_LABEL.outages, "Utility shortages");
  assert.equal(Object.keys(STABILITY_DRIVER_LABEL).length, 20);
});

test("why it moved sorts helps and hurts and folds tiny parts", () => {
  const bd: StabilityBreakdown = {
    from: 80,
    to: 82,
    parts: [
      { key: "goods", value: 2.4 },
      { key: "programs", value: 4.9 },
      { key: "unemployment", value: -2.9 },
      { key: "youthDesk", value: -2.2 },
      { key: "pollution", value: -0.3 },
      { key: "recovery", value: 0.03 },
      { key: "taxes", value: -0.02 },
      { key: "gates", value: 0.01 },
    ],
    clamp: 0.09,
  };
  const view = whyMoved([mark(1), mark(12, { stabilityBreakdown: bd })], null);
  assert.equal(view.kind, "data");
  if (view.kind !== "data") return;
  assert.equal(view.year, 12);
  assert.equal(view.change, 2);
  assert.deepEqual(
    view.helps.map((row) => row.key),
    ["programs", "goods"],
  );
  assert.deepEqual(
    view.hurts.map((row) => row.key),
    ["unemployment", "youthDesk", "pollution"],
  );
  assert.ok(view.small);
  assert.equal(view.small?.label, "Other small effects");
  assert.equal(view.small?.value, 0.02);
  // Rounding only: within half a point and away from the bounds.
  assert.equal(view.clamp?.kind, "rounding");
  // Helps + hurts + small + clamp = change.
  const sum =
    [...view.helps, ...view.hurts].reduce((acc, row) => acc + row.value, 0) +
    (view.small?.value ?? 0) +
    (view.clamp?.value ?? 0);
  assert.ok(Math.abs(sum - view.change) < 0.02, `sum ${sum}`);
});

test("clamp line: 100 cap, 0 floor, yearly cap, rounding, none", () => {
  assert.equal(
    clampLineOf({ from: 99, to: 100, parts: [{ key: "programs", value: 4 }], clamp: -3 })?.label,
    "Held at the 100 cap",
  );
  assert.equal(
    clampLineOf({ from: 5, to: 0, parts: [{ key: "outages", value: -12 }], clamp: 7 })?.label,
    "Held at the 0 floor",
  );
  assert.equal(
    clampLineOf({ from: 60, to: 48, parts: [{ key: "outages", value: -15 }], clamp: 3 })?.label,
    "Limited by the yearly cap",
  );
  assert.equal(
    clampLineOf({ from: 60, to: 62, parts: [{ key: "programs", value: 2.3 }], clamp: -0.3 })?.kind,
    "rounding",
  );
  assert.equal(
    clampLineOf({ from: 60, to: 62, parts: [{ key: "programs", value: 2 }], clamp: 0 }),
    null,
  );
  // Sitting at 100 while the parts push upward: the cap absorbed them.
  assert.equal(
    clampLineOf({ from: 100, to: 100, parts: [{ key: "goods", value: 0.2 }], clamp: -0.2 })?.kind,
    "cap100",
  );
  // Sitting at 100 while the parts pull down: nothing was capped.
  assert.equal(
    clampLineOf({ from: 100, to: 100, parts: [{ key: "taxes", value: -0.2 }], clamp: 0.2 })?.kind,
    "rounding",
  );
});

test("why it moved empty states: opening year, old saves, older years in a mixed save", () => {
  const fresh = openingState();
  const opening = whyMoved(fresh.history, null);
  assert.equal(opening.kind, "empty");
  if (opening.kind === "empty") assert.equal(opening.message, WHY_EMPTY_OPENING);

  const old = [mark(1), mark(2), mark(3)];
  const oldView = whyMoved(old, null);
  assert.equal(oldView.kind, "empty");
  if (oldView.kind === "empty") assert.equal(oldView.message, WHY_EMPTY_OLD);

  const mixed = [
    mark(1),
    mark(2),
    mark(3, {
      stabilityBreakdown: { from: 70, to: 71, parts: [{ key: "goods", value: 1 }], clamp: 0 },
    }),
  ];
  const year2 = whyMoved(mixed, 2);
  assert.equal(year2.kind, "empty");
  if (year2.kind === "empty") assert.equal(year2.message, WHY_EMPTY_YEAR);
  assert.equal(whyMoved(mixed, 3).kind, "data");
  // Unknown year falls back to the latest.
  assert.equal(whyMoved(mixed, 99).kind, "data");
  assert.equal(whyMoved([], null).kind, "empty");
});

test("recorded breakdowns add up and the view keeps every part", () => {
  const s = midGame();
  let checked = 0;
  for (const m of s.history) {
    const bd = m.stabilityBreakdown;
    if (!bd) continue;
    checked += 1;
    const view = whyMoved(s.history, m.year);
    assert.equal(view.kind, "data", `year ${m.year}`);
    if (view.kind !== "data") continue;
    const shown = [...view.helps, ...view.hurts];
    for (let i = 1; i < view.helps.length; i += 1)
      assert.ok(view.helps[i - 1]!.value >= view.helps[i]!.value);
    for (let i = 1; i < view.hurts.length; i += 1)
      assert.ok(view.hurts[i - 1]!.value <= view.hurts[i]!.value);
    for (const row of shown) assert.ok(Math.abs(row.value) >= SMALL_EFFECT);
    const sum =
      shown.reduce((acc, row) => acc + row.value, 0) + (view.small?.value ?? 0) + bd.clamp;
    assert.ok(
      Math.abs(sum - (bd.to - bd.from)) < 0.02,
      `year ${m.year}: ${sum} vs ${bd.to - bd.from}`,
    );
  }
  assert.ok(checked >= 30, `checked ${checked}`);
});

test("debt-service ratio is debt payments over tax revenue", () => {
  const groups = { staff: 0, utilities: 0, support: 0, jobs: 0, building: 0, debt: 30 };
  assert.equal(debtServiceRatio({ spendGroups: groups, taxRevenue: 100 }), 30);
  assert.equal(debtServiceRatio({ spendGroups: { ...groups, debt: 0 }, taxRevenue: 100 }), 0);
  assert.equal(debtServiceRatio({ spendGroups: groups, taxRevenue: 0 }), 100);
  assert.equal(debtServiceRatio({ spendGroups: { ...groups, debt: 0 }, taxRevenue: 0 }), 0);
  assert.equal(debtServiceRatio({ taxRevenue: 100 }), null);

  const s = midGame();
  const rows = kpiRows(s.history, "debtService");
  assert.ok(
    rows.some((row) => (row.debtService ?? 0) > 0),
    "loans should show debt payments",
  );
  for (const row of rows) {
    const m = s.history.find((item) => item.year === row.year)!;
    assert.ok(Math.abs((row.debtService ?? 0) - (m.spendGroups!.debt / m.taxRevenue) * 100) < 1e-9);
  }
});

test("KPI rows read the saved history and skip years without data", () => {
  const s = midGame();
  for (const id of [
    "pollution",
    "realWage",
    "crime",
    "utilityCover",
    "incomeReplacement",
    "debtService",
  ] as const) {
    const rows = kpiRows(s.history, id);
    assert.ok(rows.length > 0, id);
    const state = kpiHistoryState(s.history, id);
    assert.equal(state.none, false, id);
  }
  const cover = kpiRows(s.history, "utilityCover");
  const lastCover = cover[cover.length - 1]!;
  const lastMark = s.history[s.history.length - 1]!;
  assert.ok(Math.abs((lastCover.power ?? 0) - lastMark.covers!.power * 100) < 1e-9);
  const income = kpiRows(s.history, "incomeReplacement");
  assert.ok(
    (income[income.length - 1]!.incomeReplacement ?? 0) > 0,
    "stipend should replace some income",
  );

  // Old save: strip the #10 fields and spending groups.
  const legacy = s.history.map((m) => {
    const copy: YearMark = { ...m };
    delete copy.pollution;
    delete copy.crime;
    delete copy.incomeReplacement;
    delete copy.spendGroups;
    return copy;
  });
  for (const id of ["pollution", "crime", "incomeReplacement", "debtService"] as const) {
    assert.equal(kpiRows(legacy, id).length, 0, id);
    assert.equal(kpiHistoryState(legacy, id).none, true, id);
  }
  // Mixed save: only the last 3 years recorded.
  const mixed = s.history.map((m, i) =>
    i < s.history.length - 3 ? { ...m, pollution: undefined } : m,
  );
  const mixedState = kpiHistoryState(mixed, "pollution");
  assert.equal(mixedState.recorded, 3);
  assert.equal(mixedState.skippedEarlier, true);
});

test("KPI domains include the reference line", () => {
  const [lo, hi] = kpiDomain([{ year: 2, pollution: 101 }], "pollution");
  assert.ok(lo < 101 && lo > 80 && hi > 105, `pollution domain ${lo}..${hi}`);
  const [dlo, dhi] = kpiDomain([{ year: 2, debtService: 5 }], "debtService");
  assert.ok(dlo <= 0 && dhi > 30);
  assert.equal(formatPoints1(6.48), "+6.5");
  assert.equal(formatPoints1(-2.93), "−2.9");
  assert.equal(formatPoints1(0.001), "0.0");
});

test("chart chips are grouped into four groups, each chart once", () => {
  assert.deepEqual(
    CHART_GROUPS.map((group) => group.label),
    ["Jobs & people", "Money", "Prices & homes", "City health"],
  );
  const all = CHART_GROUPS.flatMap((group) => group.chips.map((chip) => chip.id));
  assert.equal(all.length, 24);
  assert.equal(new Set(all).size, 24);
  for (const id of [
    "books",
    "demand",
    "industryJobs",
    "housingBracket",
    "stability",
    "pollution",
  ] as const) {
    assert.ok(all.includes(id), id);
  }
  assert.equal(groupOfChip("stability"), "health");
  assert.equal(groupOfChip("debtService"), "money");
  assert.equal(groupOfChip("realWage"), "jobs");
  assert.equal(groupOfChip("housingBracket"), "prices");
  for (const group of CHART_GROUPS) assert.ok(group.chips.length <= 8, group.label);
});
