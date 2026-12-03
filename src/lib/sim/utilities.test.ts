import assert from "node:assert/strict";
import test from "node:test";
import {
  advance,
  openingState,
  pollutionIndex,
  shortBuild,
  shortfallPain,
  utilityShortPain,
  type Ledger,
  type Works,
} from "./engine.ts";

test("no shortfall pain at 100% cover or above", () => {
  assert.equal(shortfallPain(1), 0);
  assert.equal(shortfallPain(1.2), 0);
  assert.equal(utilityShortPain({ power: 1, water: 1.1, waste: 1 }).total, 0);
});

test("shortfall pain is noticeable at 95% and harsh at 80%, scaled by the size of the gap", () => {
  const mild = shortfallPain(0.95);
  const mid = shortfallPain(0.9);
  const harsh = shortfallPain(0.8);
  assert.ok(mild >= 2.5 && mild <= 4, `95% should cost about 3 points, got ${mild}`);
  assert.ok(harsh >= 10 && harsh <= 14, `80% should cost about 12 points, got ${harsh}`);
  assert.ok(mid > mild, "a bigger shortfall costs more");
  assert.ok(harsh > mid);
  assert.ok(shortfallPain(0.7) > harsh);
});

test("a lasting shortfall builds: year 5 costs more than year 1, then the multiplier caps", () => {
  const first = shortfallPain(0.95, 1);
  const fifth = shortfallPain(0.95, 5);
  const later = shortfallPain(0.95, 8);
  assert.ok(fifth > first * 1.7, `year 5 ${fifth} vs year 1 ${first}`);
  assert.equal(shortBuild(5), 2);
  assert.equal(shortBuild(8), 2);
  assert.equal(later, fifth);
  assert.equal(shortfallPain(1, 5), 0);
});

function cutUtility(state: Ledger, id: "power" | "water" | "waste", plants: number): Ledger {
  const works: Works = { ...state.works, [id]: { ...state.works[id], plants, auto: 0 } };
  if (id !== "power") return { ...state, works };
  return {
    ...state,
    works,
    energy: { ...state.energy, fleet: { ...state.energy.fleet, oil: { crew: plants, auto: 0 }, solar: { crew: 0, auto: 0 }, tidal: { crew: 0, auto: 0 } } },
  };
}

test("a power shortfall cuts stability, and a second year costs more", () => {
  const base = openingState();
  const held = advance(base);
  const short = advance(cutUtility(base, "power", 1));
  assert.ok(short.covers.power < 1, `power cover ${short.covers.power}`);
  assert.ok(short.covers.power < 0.97);
  assert.ok(held.covers.power >= 1);
  assert.ok(short.stability < held.stability - 2, `short ${short.stability} vs held ${held.stability}`);
  assert.equal(short.shortYears?.power, 1);
  assert.ok(/blackout/i.test(short.bulletin), short.bulletin);
  const year2 = advance(cutUtility(short, "power", 1));
  assert.equal(year2.shortYears?.power, 2);
  assert.ok(/blackout/i.test(year2.bulletin), year2.bulletin);
  assert.ok(year2.covers.power < 1);
});

test("a water shortfall costs stability (rationing and health) and is named in the bulletin", () => {
  const held = advance(openingState());
  const short = advance(cutUtility(openingState(), "water", 1));
  assert.ok(short.covers.water < 1, `water cover ${short.covers.water}`);
  assert.ok(short.stability < held.stability - 1, `short ${short.stability} vs held ${held.stability}`);
  assert.equal(short.shortYears?.water, 1);
  assert.ok(/ration/i.test(short.bulletin), short.bulletin);
});

test("a waste shortfall costs stability, raises pollution, and is named in the bulletin", () => {
  const held = advance(openingState());
  const short = advance(cutUtility(openingState(), "waste", 1));
  assert.ok(short.covers.waste < 1, `waste cover ${short.covers.waste}`);
  assert.ok(short.stability < held.stability - 1, `short ${short.stability} vs held ${held.stability}`);
  assert.equal(short.shortYears?.waste, 1);
  assert.ok(/garbage/i.test(short.bulletin), short.bulletin);
  assert.ok(
    pollutionIndex(short) > pollutionIndex({ ...short, covers: { ...short.covers, waste: 1 } }),
    "piled-up waste fouls the air",
  );
});
