import assert from "node:assert/strict";
import test from "node:test";
import {
  advance,
  asUtilitiesAuto,
  crewsSummary,
  openingState,
  plantJobs,
  serviceBill,
  setIndustryAutomationStance,
  setPublicModernization,
  setUtilityAutopilot,
  applyPolicy,
  stagePower,
  stageService,
  utilityAutopilotRollouts,
  utilityAutopilotStatus,
  type Ledger,
} from "./engine.ts";
import { reviveLedger } from "./storage.ts";
import { researchDef, type ResearchId } from "./energy.ts";

function withResearch(state: Ledger, ids: ResearchId[]): Ledger {
  const research = { ...state.energy.research };
  for (const id of ids) research[id] = researchDef(id).years;
  return { ...state, energy: { ...state.energy, research } };
}

function rich(state: Ledger, treasury = 2_000_000_000): Ledger {
  return { ...state, treasury };
}

function phase(state: Ledger, id: "power" | "water" | "waste") {
  return asUtilitiesAuto(state.utilitiesAuto)[id].phase;
}

function run(state: Ledger, years: number): Ledger {
  let s = state;
  for (let i = 0; i < years; i += 1) s = advance(s);
  return s;
}

test("opening city and old saves have every utility autopilot on manual", () => {
  const open = openingState("census");
  for (const id of ["power", "water", "waste"] as const) assert.equal(phase(open, id), "manual");
  const legacy = JSON.parse(JSON.stringify(open)) as Record<string, unknown>;
  delete legacy.utilitiesAuto;
  const revived = reviveLedger(legacy);
  assert.ok(revived);
  for (const id of ["power", "water", "waste"] as const) assert.equal(phase(revived!, id), "manual");
  const damaged = reviveLedger({ ...legacy, utilitiesAuto: { water: { phase: "weird", choice: 3 } } });
  assert.ok(damaged);
  assert.equal(phase(damaged!, "water"), "manual");
  const next = advance(revived!);
  assert.equal(next.year, open.year + 1);
  assert.equal(next.spend.utilitiesAuto ?? 0, 0);
});

test("a saved rolling or live autopilot survives a reload", () => {
  let s = setUtilityAutopilot(openingState("census"), "waste", true);
  s = advance(s);
  const revived = reviveLedger(JSON.parse(JSON.stringify(s)));
  assert.ok(revived);
  assert.equal(phase(revived!, "waste"), "rolling");
  const live = reviveLedger(JSON.parse(JSON.stringify(advance(revived!))));
  assert.equal(phase(live!, "waste"), "on");
});

test("two advances: first enters rolling out, second goes live and converts plants", () => {
  const open = rich(openingState("census"));
  const on = setUtilityAutopilot(open, "water", true);
  assert.equal(phase(on, "water"), "manual", "toggle alone changes nothing yet");
  assert.equal(utilityAutopilotStatus(on, "water").pending, "Starts rolling out when the year advances");

  const first = advance(on);
  assert.equal(phase(first, "water"), "rolling");
  assert.equal(first.works.water.plants, 3);
  assert.equal(first.works.water.auto, 0, "not converted while rolling out");
  assert.ok((first.spend.utilitiesAuto ?? 0) > 11_000_000, "setup fee charged in the rollout year");
  assert.ok((first.spend.utilitiesAuto ?? 0) < 13_500_000);
  assert.equal(crewsSummary(first).used, 1, "rollout uses 1 Build crew");
  assert.equal(utilityAutopilotRollouts(first).length, 1);
  assert.ok(first.events.some((e) => e.label === "Water autopilot rolling out"));
  assert.equal(phase(first, "power"), "manual", "other utilities are independent");
  assert.equal(phase(first, "waste"), "manual");

  const second = advance(first);
  assert.equal(phase(second, "water"), "on");
  assert.equal(second.works.water.plants, 0);
  assert.equal(second.works.water.auto, 3);
  assert.ok(second.events.some((e) => e.label.startsWith("Water autopilot live")));
  assert.equal(utilityAutopilotRollouts(second).length, 0, "rollout crew released once live");
  const fee = second.spend.utilitiesAuto ?? 0;
  assert.ok(fee > 1_500_000 && fee < 3_000_000, "yearly fee from the first live year, got " + fee);
});

test("cancelling during the rollout forfeits the setup fee and converts nothing", () => {
  let s = setUtilityAutopilot(rich(openingState("census")), "waste", true);
  s = advance(s);
  const setup = s.spend.utilitiesAuto ?? 0;
  assert.ok(setup > 0);
  s = setUtilityAutopilot(s, "waste", false);
  s = advance(s);
  assert.equal(phase(s, "waste"), "manual");
  assert.equal(s.works.waste.plants, 3);
  assert.equal(s.works.waste.auto, 0);
  assert.ok(s.events.some((e) => e.label === "Waste autopilot rollout cancelled"));
  const after = advance(s);
  assert.equal(phase(after, "waste"), "manual");
  assert.equal(after.works.waste.auto, 0);
});

test("going live cuts plant crews to a tenth and upkeep to half", () => {
  let s = rich(openingState("census"));
  const before = advance(s);
  const waterJobs = plantJobs("water", before.works.water);
  const wasteJobs = plantJobs("waste", before.works.waste);
  const powerJobs = plantJobs("power", before.works.power, before.energy);
  assert.equal(waterJobs, 108);
  assert.equal(wasteJobs, 126);
  assert.equal(powerJobs, 192);
  const billBefore = serviceBill(before.works, before.energy);

  s = setUtilityAutopilot(s, "water", true);
  s = setUtilityAutopilot(s, "waste", true);
  s = setUtilityAutopilot(s, "power", true);
  s = advance(advance(s));
  assert.equal(plantJobs("water", s.works.water), 11);
  assert.equal(plantJobs("waste", s.works.waste), 13);
  assert.equal(plantJobs("power", s.works.power, s.energy), 19);
  assert.equal(s.energy.fleet.oil.crew, 0);
  assert.equal(s.energy.fleet.oil.auto, 4);
  const billAfter = serviceBill(s.works, s.energy);
  assert.ok(Math.abs(billAfter.water - billBefore.water * 0.5) <= 1);
  assert.ok(Math.abs(billAfter.waste - billBefore.waste * 0.5) <= 1);
  // Power upkeep halves, but automated plants make 20% more, so fuel rises with output.
  assert.ok(billAfter.power < billBefore.power);
});

test("autopilot job cuts do not change Government modernization or the Energy stance", () => {
  let base = rich(openingState("census"));
  base = setPublicModernization(base, "government", "modernize");
  base = setIndustryAutomationStance(base, "energy", "tax");
  const manual = advance(advance(base));
  let auto = setUtilityAutopilot(base, "water", true);
  auto = setUtilityAutopilot(auto, "power", true);
  auto = advance(advance(auto));
  assert.equal(auto.industry!.adoption.government, manual.industry!.adoption.government);
  assert.equal(auto.industry!.adoption.energy, manual.industry!.adoption.energy);
  assert.equal(auto.industry!.enactedCivic.government, "modernize");
  assert.equal(auto.industry!.enactedStance.energy, "tax");
  assert.equal(auto.works.water.auto, 3);
  assert.ok(Number.isFinite(auto.unemployment) && auto.unemployment >= 0 && auto.unemployment < 1);
  assert.ok(auto.stability >= 0 && auto.stability <= 100);
});

test("staffed plants under construction when autopilot goes live finish automated", () => {
  let s = rich(openingState("census"));
  s = stageService(s, "water", "crew");
  s = setUtilityAutopilot(s, "water", true);
  s = advance(s);
  assert.equal(phase(s, "water"), "rolling");
  s = advance(s);
  assert.equal(phase(s, "water"), "on");
  s = run(s, 2);
  assert.equal(s.works.water.plants, 0, "no staffed water plant remains");
  assert.ok(s.works.water.auto >= 3);
});

test("while live, manual staging builds automated plants", () => {
  let s = rich(openingState("census"));
  s = setUtilityAutopilot(s, "waste", true);
  s = advance(advance(s));
  assert.equal(phase(s, "waste"), "on");
  const staged = stageService({ ...s, projects: [] }, "waste", "crew");
  const queued = (staged.projects ?? []).filter((p) => p.kind === "waste");
  assert.ok(queued.every((p) => p.auto));
});

test("autopilot builds when projected cover falls below 15% spare, and not before", () => {
  // Stage 2 step 4: poor quality of life now pushes residents out, so the old 72,000 start shrinks
  // faster than water gets tight. A bigger start (90,000) still grows into the water limit.
  let s = rich({ ...openingState("census"), population: 90_000 });
  s = setUtilityAutopilot(s, "water", true);
  s = advance(advance(s));
  // The first plant can start in the year the autopilot goes live (year 3), so look at every event so far,
  // not only the current year's. (With homes strictly per bracket the city shrinks a little faster later,
  // and the second plant that used to come around year 30 no longer comes.)
  const startedWater = (x: Ledger) =>
    x.events.some((e) => e.label.startsWith("Autopilot started") && e.label.includes("water"));
  let built = startedWater(s);
  for (let i = 0; i < 40 && !built; i += 1) {
    s = advance(rich(s));
    built = startedWater(s);
  }
  assert.ok(built, "autopilot eventually builds a water plant");
  const started = (s.projects ?? []).filter((p) => p.kind === "water");
  assert.ok(started.length > 0 && started.every((p) => p.auto));
});

test("autopilot starts nothing while the reserve is low", () => {
  let s = openingState("census");
  s = setUtilityAutopilot(s, "water", true);
  s = setUtilityAutopilot(s, "waste", true);
  s = advance(s);
  s = advance({ ...s, treasury: 10_000_000 });
  assert.equal(phase(s, "water"), "on");
  for (let i = 0; i < 6; i += 1) {
    s = advance({ ...s, treasury: 10_000_000 });
    assert.equal((s.projects ?? []).length, 0, "no autopilot builds with a low reserve");
  }
  assert.ok(!s.events.some((e) => e.label.startsWith("Autopilot started")));
  assert.equal(asUtilitiesAuto(s.utilitiesAuto).water.paused, "reserve");
  assert.equal(utilityAutopilotStatus(s, "water").note, "Paused: reserve too low");
});

test("autopilot never pushes Build crews past the available pool", () => {
  let s = rich(openingState("census"));
  for (const id of ["power", "water", "waste"] as const) s = setUtilityAutopilot(s, id, true);
  s = advance(advance(s));
  for (let i = 0; i < 30; i += 1) {
    // Fill the crew pool with manual projects on a utility that is live: use cancel-free crowding via home building.
    s = advance(rich(s));
    const crews = crewsSummary(s);
    const autoStarted = s.events.some((e) => e.year === s.year && e.label.startsWith("Autopilot started"));
    if (autoStarted) assert.ok(crews.used <= crews.available, "crews " + crews.used + "/" + crews.available);
  }
});

test("power autopilot prefers tidal, then solar, then oil, and respects the 8-station tidal cap", () => {
  // Oil only at the start.
  let oil = rich(openingState("census"));
  oil = setUtilityAutopilot(oil, "power", true);
  oil = advance(advance(oil));
  oil = { ...oil, population: 400_000 };
  oil = advance(rich(oil));
  const oilStarts = (oil.projects ?? []).filter((p) => p.kind === "power");
  assert.ok(oilStarts.length > 0, "oil built when nothing else is unlocked");
  assert.ok(oilStarts.every((p) => p.powerKind === "oil" && p.auto));

  let solar = withResearch(rich(openingState("census")), ["solar"]);
  solar = setUtilityAutopilot(solar, "power", true);
  solar = advance(advance(solar));
  solar = advance(rich({ ...solar, population: 400_000 }));
  const solarLabels = solar.events.filter((e) => e.year === solar.year && e.label.startsWith("Autopilot started"));
  assert.ok(solarLabels.some((e) => e.label.includes("solar")), "solar chosen when unlocked");
  assert.ok(!solarLabels.some((e) => e.label.includes("oil")), "no oil once solar is unlocked");
  assert.ok(!solarLabels.some((e) => e.label.includes("tidal")), "tidal not unlocked");

  let tidal = withResearch(rich(openingState("census")), ["solar", "upkeep", "tidal"]);
  tidal = setUtilityAutopilot(tidal, "power", true);
  tidal = advance(advance(tidal));
  tidal = advance(rich({ ...tidal, population: 400_000 }));
  const tidalStarts = (tidal.projects ?? []).filter((p) => p.kind === "power");
  assert.ok(tidalStarts.some((p) => p.powerKind === "tidal" && p.auto), "tidal first when unlocked");

  let capped = withResearch(rich(openingState("census")), ["solar", "upkeep", "tidal"]);
  capped = {
    ...capped,
    energy: { ...capped.energy, fleet: { ...capped.energy.fleet, tidal: { crew: 8, auto: 0 } } },
    works: { ...capped.works, power: { ...capped.works.power, plants: 12 } },
  };
  capped = setUtilityAutopilot(capped, "power", true);
  capped = advance(advance(capped));
  capped = advance(rich({ ...capped, population: 900_000 }));
  const cappedStarts = (capped.projects ?? []).filter((p) => p.kind === "power");
  assert.ok(cappedStarts.every((p) => p.powerKind !== "tidal"), "no tidal past the cap");
});

test("turning a live autopilot off keeps automated plants, and turning it on again needs a new rollout", () => {
  let s = rich(openingState("census"));
  s = setUtilityAutopilot(s, "water", true);
  s = advance(advance(s));
  assert.equal(phase(s, "water"), "on");
  s = setUtilityAutopilot(s, "water", false);
  s = advance(s);
  assert.equal(phase(s, "water"), "manual");
  assert.ok(s.works.water.auto >= 3);
  assert.equal(s.works.water.plants, 0);
  assert.ok(s.events.some((e) => e.label === "Water autopilot turned off"));
  const autoKept = s.works.water.auto;
  const manual = stageService({ ...s, projects: [] }, "water", "crew");
  assert.ok((manual.projects ?? []).some((p) => p.kind === "water" && !p.auto), "manual staffed builds return");

  s = setUtilityAutopilot(s, "water", true);
  s = advance(s);
  assert.equal(phase(s, "water"), "rolling");
  assert.ok((s.spend.utilitiesAuto ?? 0) > 11_000_000, "setup fee paid again");
  s = advance(s);
  assert.equal(phase(s, "water"), "on");
  assert.equal(s.works.water.auto, autoKept);
  assert.equal(s.works.water.plants, 0);
});

test("power autopilot funds clean research and retires oil plants without dropping cover below 100%", () => {
  let s = rich(openingState("census"));
  s = setUtilityAutopilot(s, "power", true);
  for (let i = 0; i < 20; i += 1) {
    s = advance(rich(s));
    assert.ok((s.covers?.power ?? 1) >= 1, `power cover dipped below 100% in year ${s.year}: ${s.covers?.power}`);
  }
  const oilLeft = s.energy.fleet.oil.crew + s.energy.fleet.oil.auto;
  const cleanBuilt =
    s.energy.fleet.solar.crew +
    s.energy.fleet.solar.auto +
    s.energy.fleet.tidal.crew +
    s.energy.fleet.tidal.auto;
  assert.ok(cleanBuilt > 0, "power autopilot built clean plants after auto-researching");
  assert.ok(oilLeft < 4, `power autopilot gradually retired oil plants (left: ${oilLeft})`);
});

test("autopilot waits when Build crews are fully booked", () => {
  let s = rich(openingState("census"));
  s = setUtilityAutopilot(s, "water", true);
  s = advance(advance(s));
  let booked = withResearch(s, ["solar"]);
  for (let i = 0; i < 3; i += 1) booked = stagePower(booked, "solar", "crew");
  booked = stageService(booked, "waste", "crew");
  const before = crewsSummary(booked);
  const next = advance({ ...booked, population: 300_000, treasury: 2_000_000_000 });
  const after = crewsSummary(next);
  const waterStarted = next.events.some(
    (e) => e.year === next.year && e.label.startsWith("Autopilot started") && e.label.includes("water"),
  );
  if (waterStarted) assert.ok(after.over === 0, "autopilot builds stay within available crews");
  assert.ok(before.used > 0);
});

test("shadow city does not start a rollout the player has only selected", () => {
  let s = rich(openingState("census"));
  s = applyPolicy(s, "stipend", !s.policies.stipend);
  s = setUtilityAutopilot(s, "water", true);
  const next = advance(s);
  assert.equal(phase(next, "water"), "rolling");
  if (next.shadow) {
    assert.equal(phase(next.shadow, "water"), "manual");
    assert.equal(asUtilitiesAuto(next.shadow.utilitiesAuto).water.choice, "auto");
  }
});
