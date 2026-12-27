import assert from "node:assert/strict";
import test from "node:test";
import {
  advance,
  homePrice,
  homebuildCost,
  openingState,
  rentPain,
  taxBrackets,
  taxChange,
  type Ledger,
  type Policies,
} from "./engine.ts";
import { asPolicies } from "./storage.ts";

function withPolicies(state: Ledger, policies: Partial<Policies>): Ledger {
  return { ...state, policies: { ...state.policies, ...policies } };
}

const P = (policies: Partial<Policies>): Policies => ({ ...openingState().policies, ...policies });

function run(start: Ledger, years: number, each?: (state: Ledger) => Ledger): Ledger[] {
  const out: Ledger[] = [];
  let state = start;
  for (let i = 0; i < years; i += 1) {
    state = advance(each ? each(state) : state);
    out.push(state);
  }
  return out;
}

function withSiteMachines(state: Ledger): Ledger {
  // Item #7: Site machines are housing's deep rollout.
  const industry = state.industry!;
  return {
    ...state,
    techs: { ...state.techs, housing: { ...state.techs.housing, on: true, activeYears: 3 } },
    industry: {
      ...industry,
      adoption: { ...industry.adoption, housing: Math.max(industry.adoption.housing, 0.5) },
      deep: { ...industry.deep, housing: Math.max(industry.deep.housing, 0.5) },
    },
  };
}

test("tax anger: a middle-class raise costs stability at once, scaled by the hike, and fades over 2-3 years", () => {
  const base = openingState();
  const held = run(base, 4);
  const raised = run(withPolicies(base, { tax: "high" }), 4);
  // Year of the raise: a clear drop against holding rates.
  assert.ok(held[0]!.stability - raised[0]!.stability >= 4, `drop ${held[0]!.stability - raised[0]!.stability}`);
  // The anger itself fades: 3 points, then under half, then nearly gone.
  const anger = raised.map((state) => state.unrest.taxAnger ?? 0);
  assert.equal(anger[0], 3);
  assert.ok(anger[1]! < anger[0]! * 0.5 && anger[2]! < 1 && anger[3]! < 0.5, `anger ${anger.join(",")}`);
  // A two-step hike angers more than one step; the poor and middle class more than the wealthy.
  assert.ok(taxChange(P({ tax: "low" }), P({ tax: "high" })).anger > taxChange(P({ tax: "mid" }), P({ tax: "high" })).anger);
  assert.ok(
    taxChange(P({ tax: "mid", taxRich: "mid" }), P({ tax: "mid", taxRich: "high" })).anger <
      taxChange(P({ tax: "mid", taxRich: "mid" }), P({ tax: "high", taxRich: "mid" })).anger,
  );
});

test("tax cuts give only a small bump", () => {
  const base = openingState();
  const held = run(base, 1)[0]!;
  const cut = run(withPolicies(base, { tax: "low" }), 1)[0]!;
  assert.ok(cut.stability >= held.stability, "a cut does not hurt");
  assert.ok(cut.stability - held.stability <= 1.5, `bump ${cut.stability - held.stability}`);
  const all = taxChange(P({ tax: "high", taxRich: "high", taxPoor: "high" }), P({ tax: "low", taxRich: "low", taxPoor: "low" }));
  assert.equal(all.anger, 0);
  assert.ok(all.cut <= 1.5);
});

test("housing crunch: open gates without new homes push home prices up, and rent pain follows", () => {
  const base = openingState();
  const steady = run(base, 8).at(-1)!;
  const open = run(withPolicies(base, { gates: "open" }), 8).at(-1)!;
  assert.ok(homePrice(open) > 105, `open-gates price ${homePrice(open)}`);
  assert.ok(homePrice(open) > homePrice(steady) + 10);
  assert.equal(rentPain(100), 0);
  assert.ok(rentPain(120) > 1.5);
  assert.ok(open.history.at(-1)?.homePrice != null, "the year mark records the home price");
});

test("city home building slows the climb, and site machines make it cheaper and faster", () => {
  const base = withPolicies(openingState(), { gates: "open" });
  const none = run(base, 6).at(-1)!;
  const built = run(withPolicies(base, { homebuild: "big" }), 6).at(-1)!;
  assert.ok(homePrice(built) < homePrice(none) - 8, `built ${homePrice(built)} vs none ${homePrice(none)}`);
  const auto = run(withSiteMachines(withPolicies(base, { homebuild: "big" })), 6).at(-1)!;
  assert.ok(auto.migration.housing > built.migration.housing, "machines build more homes");
  const plain = homebuildCost({ homebuild: "big" }, 72_000, openingState().techs);
  const machine = homebuildCost({ homebuild: "big" }, 72_000, withSiteMachines(openingState()).techs);
  assert.ok(plain > 0 && machine < plain * 0.6, `cost ${machine} vs ${plain}`);
  assert.ok(built.spend.homes != null && built.spend.homes > 0, "home building is on the books");
});

test("old saves copy the single tax rate into all three brackets", () => {
  const legacy: Record<string, unknown> = { ...openingState().policies, tax: "high" };
  for (const key of ["taxRich", "taxPoor", "taxHeavy", "taxCommerce", "taxTech", "homebuild"]) delete legacy[key];
  const policies = asPolicies(legacy);
  assert.ok(policies);
  assert.deepEqual(taxBrackets(policies), { rich: "high", middle: "high", poor: "high" });
  assert.equal(policies.taxRich, "high");
  assert.equal(policies.taxPoor, "high");
  assert.equal(policies.taxHeavy, "mid");
  assert.equal(policies.taxCommerce, "mid");
  assert.equal(policies.taxTech, "mid");
  assert.equal(policies.homebuild, "off");
});

test("immigration: open gates raise unemployment in years 1-2; the jobs come after", () => {
  const base = openingState();
  const steady = run(base, 4);
  const open = run(withPolicies(base, { gates: "open" }), 4);
  // Open years 1 and 2.
  assert.ok(open[0]!.unemployment > steady[0]!.unemployment + 0.015, `y2 ${open[0]!.unemployment} vs ${steady[0]!.unemployment}`);
  assert.ok(open[1]!.unemployment > steady[1]!.unemployment + 0.015);
  assert.ok(open[0]!.employed <= steady[0]!.employed);
  // Open year 3: hiring arrives and the city has more jobs than with steady gates.
  assert.ok(open[2]!.employed > steady[2]!.employed, `y4 jobs ${open[2]!.employed} vs ${steady[2]!.employed}`);
  assert.ok(open[2]!.unemployment < open[1]!.unemployment);
  // Strain shows on stability too.
  assert.ok(open[0]!.stability < steady[0]!.stability);
});
