import assert from "node:assert/strict";
import test from "node:test";
import { advance, openingState, type Ledger, type YearMark } from "./engine.ts";
import {
  HOUSING_AVAIL_CAP,
  HOUSING_BRACKET_COLOR,
  availabilityAxisTop,
  capAvailability,
  formatAvailability,
  formatAvailabilityActual,
  housingAvailabilityRows,
  housingHistoryState,
  housingSupplyRows,
  housingTableRows,
} from "./housing-view.ts";

function run(years: number): Ledger {
  let s = openingState();
  for (let y = 0; y < years; y += 1) s = advance(s);
  return s;
}

test("housing chart colors match the Books brackets", () => {
  assert.equal(HOUSING_BRACKET_COLOR.rich, "var(--color-gold)");
  assert.equal(HOUSING_BRACKET_COLOR.middle, "var(--color-water)");
  assert.equal(HOUSING_BRACKET_COLOR.poor, "var(--color-ok)");
});

test("availability rows cap the plotted value but keep the real figure", () => {
  const rows = housingAvailabilityRows(run(12).history);
  assert.ok(rows.length >= 10);
  for (const row of rows) {
    for (const b of ["rich", "middle", "poor"] as const) {
      const plotted = row[b];
      const actual = row[`${b}Actual` as const];
      assert.ok(plotted <= HOUSING_AVAIL_CAP, `${b} plotted ${plotted}`);
      assert.equal(plotted, Math.min(actual, HOUSING_AVAIL_CAP));
    }
  }
  // Strictly per bracket, high-income homes are only the high-income tier, so the old ~1000% is gone.
  assert.ok(rows.every((row) => row.richActual < HOUSING_AVAIL_CAP));
  assert.equal(capAvailability(1026), HOUSING_AVAIL_CAP);
  assert.equal(capAvailability(96.4), 96.4);
  assert.equal(capAvailability(Number.NaN), 0);
});

test("availability labels show the cap with a plus, and tooltips show the real number", () => {
  assert.equal(formatAvailability(96.4), "96%");
  assert.equal(formatAvailability(250), `${HOUSING_AVAIL_CAP}%+`);
  assert.equal(formatAvailabilityActual(1026.2), "1,026%");
  const top = availabilityAxisTop(housingAvailabilityRows(run(12).history));
  assert.ok(top >= 120 && top <= HOUSING_AVAIL_CAP);
});

test("supply vs demand rows follow the chosen bracket", () => {
  const ledger = run(10);
  for (const b of ["rich", "middle", "poor"] as const) {
    const rows = housingSupplyRows(ledger.history, b);
    assert.equal(rows.length, housingAvailabilityRows(ledger.history).length);
    for (const row of rows) {
      assert.ok(row.available >= 0 && row.demand >= 0);
    }
  }
});

test("current-year table lists Wealthy, Middle class, Poor and matches the indicator", () => {
  const rows = housingTableRows(run(8));
  assert.deepEqual(
    rows.map((r) => r.label),
    ["High income", "Middle income", "Low income"],
  );
  for (const row of rows) {
    assert.equal(Math.round(row.short), Math.round(Math.max(0, row.demand - row.available)));
    assert.ok(Number.isFinite(row.availability));
  }
});

test("legacy saves without housing history report an empty chart but still have a table", () => {
  const ledger = run(6);
  const legacyHistory: YearMark[] = ledger.history.map((mark) => {
    const copy = { ...mark };
    delete copy.housing;
    delete copy.newcomers;
    return copy;
  });
  const none = housingHistoryState(legacyHistory);
  assert.equal(none.none, true);
  assert.equal(none.recorded, 0);
  assert.equal(housingAvailabilityRows(legacyHistory).length, 0);
  assert.equal(housingTableRows(ledger).length, 3);

  const partial = housingHistoryState([...legacyHistory.slice(0, 3), ...ledger.history.slice(3)]);
  assert.equal(partial.none, false);
  assert.equal(partial.skippedEarlier, true);
  assert.equal(partial.startYear, ledger.history[3]!.year);

  const fresh = housingHistoryState(ledger.history);
  assert.equal(fresh.none, false);
  assert.equal(fresh.skippedEarlier, false);
  assert.equal(housingHistoryState(undefined).none, true);
});
