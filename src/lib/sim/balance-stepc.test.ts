import assert from "node:assert/strict";
import test from "node:test";
import { civicSavingsKeep } from "./engine/projection.ts";

test("city-service savings stay available while the reserve is modest", () => {
  assert.equal(civicSavingsKeep(200_000_000, 100, 400_000_000), 1);
  assert.equal(civicSavingsKeep(-50_000_000, 100, 400_000_000), 1);
});

test("city-service savings fade once the real reserve is already large", () => {
  const modest = civicSavingsKeep(900_000_000, 100, 2_000_000_000);
  const rich = civicSavingsKeep(3_200_000_000, 100, 2_000_000_000);
  assert.ok(modest < 1 && modest > 0.8, `modest keep ${modest}`);
  assert.equal(rich, 0);
});

test("city-service savings also fade when the nominal reserve covers several years of services", () => {
  // High prices can make a large nominal pile look modest in real coins.
  const piled = civicSavingsKeep(4_000_000_000, 400, 700_000_000);
  assert.equal(piled, 0);
  const early = civicSavingsKeep(600_000_000, 400, 700_000_000);
  assert.equal(early, 1);
});
