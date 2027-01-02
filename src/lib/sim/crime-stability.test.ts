import test from "node:test";
import assert from "node:assert/strict";
import { crimeStabilityCeiling } from "./engine.ts";
import { buildCitySnapshot } from "./advisor-ai.ts";
import { openingState } from "./engine.ts";

test("crime stability ceiling: none at or below 22, 81 at 60, floor 35", () => {
  assert.equal(crimeStabilityCeiling(22), null);
  assert.equal(crimeStabilityCeiling(10), null);
  assert.equal(crimeStabilityCeiling(23), 100);
  assert.equal(crimeStabilityCeiling(60), 81);
  assert.equal(crimeStabilityCeiling(100), 61);
  assert.ok((crimeStabilityCeiling(100) ?? 0) >= 35);
});

test("AI snapshot exposes the crime ceiling", () => {
  const l = { ...openingState(), crime: 60 };
  assert.equal(buildCitySnapshot(l).environmentAndOrder.crimeDetail.stabilityCeiling, 81);
  assert.equal(buildCitySnapshot({ ...openingState(), crime: 15 }).environmentAndOrder.crimeDetail.stabilityCeiling, null);
});
