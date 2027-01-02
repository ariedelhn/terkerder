import test from "node:test";
import assert from "node:assert/strict";
import { crimeStabilityCeiling } from "./engine.ts";
import { buildCitySnapshot } from "./advisor-ai.ts";
import { openingState } from "./engine.ts";

test("crime stability ceiling: none at or below 22, about 75 at 60, floor 30", () => {
  assert.equal(crimeStabilityCeiling(22), null);
  assert.equal(crimeStabilityCeiling(10), null);
  assert.equal(crimeStabilityCeiling(23), 99);
  assert.equal(crimeStabilityCeiling(60), 75);
  assert.equal(crimeStabilityCeiling(100), 49);
  assert.ok((crimeStabilityCeiling(100) ?? 0) >= 30);
});

test("AI snapshot exposes the crime ceiling", () => {
  const l = { ...openingState(), crime: 60 };
  assert.equal(buildCitySnapshot(l).environmentAndOrder.crimeDetail.stabilityCeiling, 75);
  assert.equal(buildCitySnapshot({ ...openingState(), crime: 15 }).environmentAndOrder.crimeDetail.stabilityCeiling, null);
});
