import assert from "node:assert/strict";
import test from "node:test";
import {
  advance,
  openingState,
  serviceOutlook,
  setIndustryAutomationStance,
  stagePower,
  stageService,
  type Ledger,
  type Policies,
} from "./engine.ts";

function setPol(state: Ledger, patch: Record<string, unknown>): Ledger {
  return { ...state, policies: { ...state.policies, ...patch } as Policies };
}

function keepUtilities(state: Ledger): Ledger {
  let next = state;
  for (const id of ["power", "water", "waste"] as const) {
    const outlook = serviceOutlook(next, id);
    const planned =
      outlook.nextDemand > 0
        ? (outlook.capacity + (outlook.pipelineCapacity ?? 0)) / outlook.nextDemand
        : 1;
    if (planned >= 1.05) continue;
    next = id === "power" ? stagePower(next, "oil", "crew") : stageService(next, id, "crew");
  }
  return next;
}

function raiseTaxesWhenIndebted(state: Ledger): Ledger {
  if (state.year < 18 || (state.debt <= 0 && state.treasury >= 40_000_000)) return state;
  const pol = { ...state.policies } as Record<string, unknown>;
  if (pol.taxRich !== "high") pol.taxRich = pol.taxRich === "low" ? "mid" : "high";
  else if (pol.tax !== "high") pol.tax = pol.tax === "low" ? "mid" : "high";
  return { ...state, policies: pol as Policies };
}

/** Alan's Year 22 AI-adopter chronicle, optionally keeping utilities up and raising taxes once debt appears. */
function alanAdopter(manage: boolean): Ledger[] {
  let state = openingState();
  const rows: Ledger[] = [];
  for (let year = 2; year <= 30; year += 1) {
    if (year === 3) state = stageService(state, "waste", "auto");
    if (year === 4) {
      state = setIndustryAutomationStance(state, "housing", "subsidize");
      state = setIndustryAutomationStance(state, "food", "subsidize");
      state = stageService(state, "water", "auto");
    }
    if (year === 10) state = setPol(state, { police: "strong" });
    if (year === 13) state = setPol(state, { stipend: true });
    if (year === 14) state = setPol(state, { homebuild: "some" });
    if (year === 15) state = setPol(state, { taxPoor: "low", gates: "open" });
    if (year === 17) state = setPol(state, { taxHeavy: "high", taxTech: "high" });
    if (year === 18) state = setPol(state, { works: true });
    if (manage && year >= 8) state = keepUtilities(state);
    if (manage) state = raiseTaxesWhenIndebted(state);
    state = advance(state);
    rows.push(state);
  }
  return rows;
}

test("a supported AI adopter that borrows is not driven to collapse by the loans themselves", () => {
  const rows = alanAdopter(true);
  const year18 = rows.find((row) => row.year === 18)!;
  const year22 = rows.find((row) => row.year === 22)!;
  const year30 = rows.find((row) => row.year === 30)!;
  assert.ok(year18.debt > 80_000_000, "year 18 debt " + year18.debt);
  assert.ok(year18.stability >= 60, "year 18 stability " + year18.stability);
  assert.ok(year22.stability >= 55, "year 22 stability " + year22.stability);
  assert.ok(year22.unemployment < 0.12, "year 22 unemployment " + year22.unemployment);
  assert.ok(year30.stability >= 60, "year 30 stability " + year30.stability);
});

test("the same adopter still slides if power, water, waste, and taxes are left unmanaged", () => {
  const rows = alanAdopter(false);
  const year22 = rows.find((row) => row.year === 22)!;
  // Step 3: strong police (year 10) now hire more officers, so this unmanaged run slides a little
  // slower (26 at year 22 instead of 16), and still collapses to 0 by year 24.
  assert.ok(year22.stability < 30, "unmanaged year 22 stability " + year22.stability);
  const year24 = rows.find((row) => row.year === 24)!;
  assert.equal(year24.stability, 0, "unmanaged year 24 stability " + year24.stability);
});
