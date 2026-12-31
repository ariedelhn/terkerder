import assert from "node:assert/strict";
import test from "node:test";
import {
  advance,
  applyPolicy,
  BASE_BUILD_CREWS,
  cancelProject,
  constructionJobs,
  crewsSummary,
  freshUnrest,
  homebuildCrews,
  incomeReplacement,
  openingState,
  projectSpec,
  serviceOutlook,
  siteMachinesActive,
  stagePower,
  stageService,
  setIndustryAutomationStance,
  worksOfficeCost,
  type Ledger,
} from "./engine.ts";
import { RESEARCH, researchDef, type ResearchId } from "./energy.ts";

function withResearch(state: Ledger, ids: ResearchId[]): Ledger {
  const research = { ...state.energy.research };
  for (const id of ids) research[id] = researchDef(id).years;
  return { ...state, energy: { ...state.energy, research } };
}


/** Test helper: put industries straight into deep automation, as the old player toggles did. */
function forceDeep(state: Ledger, ids: readonly string[], share?: number): Ledger {
  const industry = state.industry!;
  const adoption = { ...industry.adoption };
  const deep = { ...industry.deep };
  const techs = { ...state.techs };
  for (const id of ids) {
    const key = id as keyof typeof adoption;
    const level = share ?? 0.5;
    adoption[key] = Math.max(adoption[key] ?? 0, level);
    deep[key] = Math.max(deep[key] ?? 0, level);
    techs[key] = { on: true, activeYears: 3 };
  }
  return { ...state, techs, industry: { ...industry, adoption, deep } };
}

test("project build times, yearly cost split, and crew requirements match spec", () => {
  const s = withResearch(openingState(), ["solar", "upkeep", "tidal"]);
  assert.deepEqual(projectSpec("power", "solar", false, s.techs), {
    years: 1,
    totalCost: 28_000_000,
    crews: 1,
  });
  assert.deepEqual(projectSpec("water", undefined, false, s.techs), {
    years: 2,
    totalCost: 72_000_000,
    crews: 2,
  });
  assert.deepEqual(projectSpec("waste", undefined, false, s.techs), {
    years: 2,
    totalCost: 64_000_000,
    crews: 2,
  });
  assert.deepEqual(projectSpec("power", "oil", false, s.techs), {
    years: 3,
    totalCost: 96_000_000,
    crews: 3,
  });
  assert.deepEqual(projectSpec("power", "tidal", false, s.techs), {
    years: 3,
    totalCost: 170_000_000,
    crews: 3,
  });
  // Automated plants require +1 crew/yr, same years & cost.
  assert.equal(projectSpec("water", undefined, true, s.techs).crews, 3);
  assert.equal(projectSpec("power", "tidal", true, s.techs).crews, 4);

  // Solar finishes in 1 year; water finishes in 2 years; oil finishes in 3 years.
  const sSolar = advance(stagePower(s, "solar", "crew"));
  assert.equal(sSolar.energy.fleet.solar.crew, 1);
  assert.equal(sSolar.projects?.length, 0);

  let sWater = stageService(s, "water", "crew");
  sWater = advance(sWater);
  assert.equal(sWater.works.water.plants, 3, "water still building after 1 year");
  assert.equal(sWater.projects?.length, 1);
  assert.equal(sWater.projects?.[0]?.progress, 1);
  sWater = advance(sWater);
  assert.equal(sWater.works.water.plants, 4, "water opens after 2 years");
  assert.equal(sWater.projects?.length, 0);

  let sOil = stagePower(s, "oil", "crew");
  sOil = advance(sOil);
  sOil = advance(sOil);
  assert.equal(sOil.energy.fleet.oil.crew, 4, "oil still building after 2 years");
  sOil = advance(sOil);
  assert.equal(sOil.energy.fleet.oil.crew, 5, "oil opens after 3 years");
});

test("solar stacking: 3 solar farms take 3 crews and finish in 1 year when 3+ crews are free", () => {
  let s = withResearch(openingState(), ["solar"]);
  s = stagePower(stagePower(stagePower(s, "solar", "crew"), "solar", "crew"), "solar", "crew");
  const crews = crewsSummary(s);
  assert.equal(crews.available, BASE_BUILD_CREWS);
  assert.equal(crews.used, 3);
  assert.equal(crews.speed, 1);
  const next = advance(s);
  assert.equal(next.energy.fleet.solar.crew, 3);
  assert.equal(next.projects?.length, 0);
});

test("overload raises construction cost (+15% per extra crew) and slows project progress", () => {
  let s = { ...withResearch(openingState(), ["solar"]), treasury: 500_000_000 };
  // Queue oil (3) + water (2) + waste (2) + 2 solar (2) = 9 crews on 6 available (3 over).
  s = stagePower(s, "oil", "crew");
  s = stageService(s, "water", "crew");
  s = stageService(s, "waste", "crew");
  const midCrews = crewsSummary(s);
  assert.equal(midCrews.available, 6);
  assert.equal(midCrews.used, 7);
  assert.equal(midCrews.over, 1);
  assert.ok(Math.abs(midCrews.costMultiplier - 1.15) < 1e-6);
  assert.ok(Math.abs(midCrews.speed - 6 / 7) < 1e-6);

  // Add big homebuilding (+2 crews -> 9 used on 6 available -> +45% cost, 0.667x speed).
  s = applyPolicy(s, "homebuild", "big");
  const overCrews = crewsSummary(s);
  assert.equal(overCrews.used, 9);
  assert.equal(overCrews.over, 3);
  assert.ok(Math.abs(overCrews.costMultiplier - 1.45) < 1e-6);
  assert.ok(Math.abs(overCrews.speed - 6 / 9) < 1e-6);

  // After 2 years at 0.667x speed, water (2 yrs) is only at ~1.333 progress — NOT finished yet!
  const y1 = advance(s);
  const y2 = advance(y1);
  assert.equal(y2.works.water.plants, 3, "overloaded 2-year water plant stretches past 2 years");
  const y3 = advance(y2);
  assert.equal(y3.works.water.plants, 4, "overloaded water plant finishes in year 3");
});

test("Site machines halves utility build time (min 1 yr) and build cost once active", () => {
  let s = withResearch(openingState(), ["solar", "upkeep", "tidal"]);
  assert.equal(siteMachinesActive(s.techs), false);
  // Item #7: Site machines arrive when housing's deep rollout (Site machines) spreads.
  s = forceDeep(s, ["housing"], 0.2);
  s = advance(s);
  assert.equal(siteMachinesActive(s.techs), true);

  assert.deepEqual(projectSpec("water", undefined, false, s.techs), {
    years: 1,
    totalCost: 36_000_000,
    crews: 2,
  });
  assert.deepEqual(projectSpec("waste", undefined, false, s.techs), {
    years: 1,
    totalCost: 32_000_000,
    crews: 2,
  });
  assert.deepEqual(projectSpec("power", "oil", false, s.techs), {
    years: 1.5,
    totalCost: 48_000_000,
    crews: 3,
  });
  assert.deepEqual(projectSpec("power", "tidal", false, s.techs), {
    years: 1.5,
    totalCost: 85_000_000,
    crews: 3,
  });
  assert.deepEqual(projectSpec("power", "solar", false, s.techs), {
    years: 1,
    totalCost: 14_000_000,
    crews: 1,
  });

  // Water plant now opens in just 1 year!
  const built = advance(stageService(s, "water", "crew"));
  assert.equal(built.works.water.plants, 4);
  assert.ok(built.spend.construction < 45_000_000, `halved cost ~36M, got ${built.spend.construction}`);
});

test("subsidized private automation reserves 1 crew per industry; neutral adoption uses none", () => {
  const base = openingState();
  // Natural private adoption on Neutral uses no city Build crews.
  const neutral = advance(base);
  assert.equal(crewsSummary(neutral).bySource.rollouts, 0);

  let s = setIndustryAutomationStance(setIndustryAutomationStance(base, "transport", "subsidize"), "food", "subsidize");
  assert.equal(crewsSummary(s).bySource.rollouts, 2);

  s = advance(s);
  assert.equal(s.spend.construction, 0, "subsidized automation costs no construction coins");
  assert.equal(crewsSummary(s).bySource.rollouts, 2);
  assert.ok((s.spend.automationSubsidies ?? 0) > 0, "subsidies are on the books");
});

test("Public works office grows Build crews and adds budget cost; homebuilding uses 1 or 2 crews; research uses 0", () => {
  let s = openingState();
  assert.equal(crewsSummary(s).available, 6);
  assert.equal(worksOfficeCost(s.policies, s.population), 0);

  s = applyPolicy(s, "worksOffice", "expanded");
  assert.equal(crewsSummary(s).available, 9);
  assert.equal(worksOfficeCost(s.policies, s.population), 18_000_000);
  const expandedNext = advance(s);
  assert.ok((expandedNext.spend.worksOffice ?? 0) > 15_000_000);
  assert.ok(expandedNext.events.some((e) => e.label === "Public works office expanded"));

  s = applyPolicy(s, "worksOffice", "major");
  assert.equal(crewsSummary(s).available, 12);
  assert.equal(worksOfficeCost(s.policies, s.population), 42_000_000);

  // Homebuilding crews: off = 0, some = 1, big = 2.
  assert.equal(homebuildCrews({ homebuild: "off" }), 0);
  assert.equal(homebuildCrews({ homebuild: "some" }), 1);
  assert.equal(homebuildCrews({ homebuild: "big" }), 2);
  s = applyPolicy(s, "homebuild", "big");
  assert.equal(crewsSummary(s).bySource.homebuild, 2);

  // Energy research stays separate (0 Build crews).
  const withRes: Ledger = { ...s, energy: { ...s.energy, active: RESEARCH[0]!.id } };
  assert.equal(crewsSummary(withRes).used, crewsSummary(s).used);
});

test("cash shortfall pauses in-progress builds without losing prior progress", () => {
  // Start a 2-year water plant and finish Year 1 normally.
  let s = stageService(openingState(), "water", "crew");
  s = advance(s);
  assert.equal(s.projects?.length, 1);
  assert.equal(s.projects?.[0]?.progress, 1);

  // Force severe insolvency (max out loans so rescue cannot cover and treasury < 0).
  const broke: Ledger = {
    ...s,
    treasury: -900_000_000,
    loans: Array.from({ length: 10 }, (_, i) => ({
      id: `L${i}`,
      name: String.fromCharCode(65 + i),
      rate: 0.1,
      original: 80_000_000,
      balance: 80_000_000,
      paid: 0,
      term: 10,
      payment: 13_000_000,
    })),
    debt: 800_000_000,
  };
  const paused = advance(broke);
  assert.equal(paused.works.water.plants, 3, "paused water plant did not complete");
  assert.equal(paused.spend.construction, 0, "paused year spent 0 on construction");
  assert.equal(paused.projects?.length, 1, "in-progress project was preserved, not deleted");
  assert.equal(paused.projects?.[0]?.progress, 1, "prior year of progress was kept");

  // Once funded again, it finishes on the very next year.
  const recovered = advance({ ...paused, treasury: 500_000_000, loans: [], debt: 0, unrest: freshUnrest() });
  assert.equal(recovered.works.water.plants, 4);
  assert.equal(recovered.projects?.length, 0);
});

test("cancelProject frees crews and constructionJobs adds temporary housing jobs while building", () => {
  const s = stageService(openingState(), "water", "crew");
  assert.equal(s.projects?.length, 1);
  assert.ok(constructionJobs(s.projects!, s.techs) > 0);

  const look = serviceOutlook(s, "water");
  assert.equal(look.inProgress, 1);
  assert.ok((look.pipelineCapacity ?? 0) > 0);

  const cancelled = cancelProject(s, s.projects![0]!.id);
  assert.equal(cancelled.projects?.length, 0);
  assert.equal(cancelled.works.water.staged, 0);
  assert.equal(crewsSummary(cancelled).used, 0);
});

test("income decides protest risk: job loss with income replaced hurts stability far less than job loss without support", () => {
  // Automate 4 big sectors quickly in Year 1.
  const automate = (s: Ledger) => forceDeep(s, ["transport", "food", "services", "office"], 0.6);

  let noSupport = automate(openingState());
  let withSupport = applyPolicy(
    applyPolicy(applyPolicy(automate(openingState()), "stipend", true), "dividend", true),
    "ownership",
    "citizens",
  );

  let bestGap = -Infinity;
  let bestPowerGap = -Infinity;
  for (let i = 0; i < 6; i += 1) {
    noSupport = advance(noSupport);
    withSupport = advance(withSupport);
    bestGap = Math.max(bestGap, withSupport.stability - noSupport.stability);
    bestPowerGap = Math.max(
      bestPowerGap,
      (withSupport.demand?.spendPower ?? 0) - (noSupport.demand?.spendPower ?? 1),
    );
  }
  // Demand curves: deep automation of four sectors leaves much of the output unsold, so both cities
  // eventually fall to stability 0. Income support still opens a wide stability gap before that,
  // and it keeps spending power and profit well above the unsupported city.
  assert.ok(
    bestGap > 15,
    `income-supported stability should be far higher than unsupported (best gap ${bestGap})`,
  );
  // Step 3 welfare trap: with stipend and dividend stacked, fewer people work, so by the sixth year,
  // when both cities have fallen to stability 0, spending power ends level. Support still lifts it
  // well above the unsupported city in the earlier years.
  assert.ok(
    bestPowerGap > 0.1,
    `supported spending power ${withSupport.demand?.spendPower} vs ${noSupport.demand?.spendPower}`,
  );
  assert.ok(withSupport.profit > noSupport.profit, `supported profit ${withSupport.profit} vs ${noSupport.profit}`);
  // Direct unit check on incomeReplacement helper
  const zeroSupport = incomeReplacement(openingState(), {
    spend: { ...openingState().spend, stipend: 0, dividend: 0, retrain: 0 },
    firmPaid: { retrain: 0, dividend: 0 },
    avgWage: 40_000,
    unemployed: 5_000,
    jobs: { ...openingState().jobs, publicJobs: 0 },
  });
  const fullSupport = incomeReplacement(openingState(), {
    spend: { ...openingState().spend, stipend: 11_000 * 5_000, dividend: 9_000 * 72_000, retrain: 0 },
    firmPaid: { retrain: 0, dividend: 0 },
    avgWage: 40_000,
    unemployed: 5_000,
    jobs: { ...openingState().jobs, publicJobs: 0 },
  });
  assert.equal(zeroSupport, 0);
  assert.equal(fullSupport, 1);
});

test("protests delay construction crews and utility builds without forcing policy changes", () => {
  const wave = { started: 2, yearsLeft: 2, length: 2, cut: 0.12, closed: 0.04, line: 65 };
  const base = stageService(openingState(), "water", "crew");
  const normalWave: Ledger = { ...base, unrest: { ...base.unrest, wave } };
  const strongPoliceWave: Ledger = applyPolicy(normalWave, "police", "strong");
  const lowPoliceWave: Ledger = applyPolicy(normalWave, "police", "low");

  const calmCrews = crewsSummary(base);
  const normalCrews = crewsSummary(normalWave);
  const strongCrews = crewsSummary(strongPoliceWave);
  const lowCrews = crewsSummary(lowPoliceWave);

  assert.equal(calmCrews.protestSlowdown, 0);
  assert.ok(normalCrews.protestSlowdown > 0, "active protest wave slows Build crews");
  assert.ok(normalCrews.speed < calmCrews.speed, "build speed drops during protests");
  assert.ok(strongCrews.protestSlowdown < normalCrews.protestSlowdown, "strong police reduces slowdown");
  assert.ok(lowCrews.protestSlowdown >= normalCrews.protestSlowdown, "low police worsens or equals slowdown");

  // Advancing 2 years during a protest wave stretches a 2-year water plant past 2 years and never alters policies.
  const policiesBefore = { ...normalWave.policies };
  const y1 = advance(normalWave);
  const y2 = advance(y1);
  assert.equal(y2.works.water.plants, 3, "protest slowdown delayed 2-year water plant past 2 years");
  assert.deepEqual(y2.policies, policiesBefore, "protests never force policy changes");
});

test("endgame migration: job openings attract residents while high-unemployment utopia sees countryside outflow", () => {
  const base = openingState();
  // Low-unemployment city with open gates attracts people.
  const growing = advance({
    ...base,
    unemployment: 0.04,
    stability: 95,
    policies: { ...base.policies, gates: "open", taxRich: "low", tax: "low" },
  });
  assert.ok(growing.population > base.population, "low unemployment + open gates grows population");

  // High-unemployment utopia (stability 100, 30% jobless) sees people move out to the countryside.
  const outflow = advance({
    ...base,
    unemployment: 0.3,
    stability: 100,
    policies: { ...base.policies, gates: "steady", stipend: true, dividend: true },
  });
  assert.ok(outflow.population < base.population, "idle utopia sees residents move out to the countryside");
});
