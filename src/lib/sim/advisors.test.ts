import assert from "node:assert/strict";
import test from "node:test";
import { advance, openingState, waveFor, type Ledger } from "./engine.ts";
import { advisors, energyAdvice, nextProtestLine, robotAdvice, stabilityAdvice, treasuryAdvice, urbanPlannerAdvice } from "./advisors.ts";
import { housingBracketsOf } from "./engine.ts";

function closed(): Ledger {
  return advance(openingState());
}

test("six advisors, each with a status and one or two tips", () => {
  const list = advisors(closed());
  assert.deepEqual(list.map((a) => a.id), ["stability", "urban", "robot", "energy", "treasury", "historian"]);
  for (const advisor of list) {
    assert.ok(["calm", "watch", "alert"].includes(advisor.status));
    assert.ok(advisor.tips.length >= 1 && advisor.tips.length <= 2, advisor.id);
    for (const tip of advisor.tips) assert.ok(!/NaN|undefined|Infinity/.test(tip), tip);
  }
});

test("next protest line skips lines already crossed", () => {
  const city = closed();
  assert.equal(nextProtestLine({ ...city, stability: 72, unrest: { ...city.unrest, fired: [] } }), 70);
  assert.equal(nextProtestLine({ ...city, stability: 62, unrest: { ...city.unrest, fired: [70, 65] } }), 60);
  assert.equal(nextProtestLine({ ...city, stability: 4, unrest: { ...city.unrest, fired: [] } }), null);
});

test("stability chief warns about an active wave and offers strong police with its real cost", () => {
  const city = closed();
  const wave = waveFor(52, "normal", city.year, 55);
  const hot: Ledger = { ...city, stability: 52, unrest: { ...city.unrest, wave, fired: [70, 65, 60, 55] } };
  const advice = stabilityAdvice(hot);
  assert.equal(advice.status, "alert");
  assert.match(advice.tips[0], /line 55/);
  assert.match(advice.tips[1], /Strong police/);
  // Strong police with nothing to fight: go back to normal.
  const idle: Ledger = { ...city, stability: 80, policies: { ...city.policies, police: "strong" }, unrest: { ...city.unrest, wave: null } };
  const idleAdvice = stabilityAdvice(idle);
  assert.equal(idleAdvice.status, "calm");
  assert.match(idleAdvice.tips[0], /No wave is running/);
});

test("stability chief counts the points to the next line", () => {
  const city = closed();
  const near: Ledger = { ...city, stability: 72, unrest: { fired: [], cooldown: 0, wave: null, calmed: [] } };
  const advice = stabilityAdvice(near);
  assert.equal(advice.status, "alert");
  assert.ok(advice.tips.some((tip) => /next protest line is 70\. A fall of 2 points/.test(tip)));
});

test("above 75, Marisol stays Stable even if homes are a little tight", () => {
  const city = closed();
  const settled: Ledger = {
    ...city,
    stability: 100,
    unemployment: 0.062,
    unrest: { fired: [], cooldown: 0, wave: null, calmed: [] },
    migration: { ...(city.migration ?? { newcomers: 0, housing: city.population, gateRamp: 0 }), housing: Math.round(city.population / 1.01) },
  };
  const advice = stabilityAdvice(settled);
  assert.equal(advice.status, "calm");
  assert.ok(advice.tips.some((tip) => /comfortable, well clear of the next protest line at 70/.test(tip)));
  assert.ok(advice.tips.some((tip) => /Homes are a little tight: 101%/.test(tip)));
  assert.ok(!advice.tips.some((tip) => /fall of .* points sets off/.test(tip)));
});

test("Watch only at 75 or below and within 5 points of a protest line", () => {
  const city = closed();
  const watch: Ledger = { ...city, stability: 74, unrest: { fired: [], cooldown: 0, wave: null, calmed: [] } };
  assert.equal(stabilityAdvice(watch).status, "watch");
  assert.ok(stabilityAdvice(watch).tips.some((tip) => /A fall of 4 points/.test(tip)));
  const settled: Ledger = { ...city, stability: 80, unrest: { fired: [], cooldown: 0, wave: null, calmed: [] } };
  const settledAdvice = stabilityAdvice(settled);
  assert.equal(settledAdvice.status, "calm");
  assert.ok(settledAdvice.tips.some((tip) => /comfortable, well clear/.test(tip)));
});

test("droid reports the levy state and the biggest human workforce", () => {
  const city = closed();
  const on = robotAdvice({ ...city, policies: { ...city.policies, aiLevy: true } });
  assert.ok(on.tips.some((tip) => tip.startsWith("AI levy: ON")));
  const off = robotAdvice({ ...city, policies: { ...city.policies, aiLevy: false } });
  assert.ok(off.tips.some((tip) => tip.startsWith("AI levy: OFF")));
});

test("energy chief flags a grid short next year", () => {
  const city = closed();
  const short: Ledger = { ...city, population: city.population * 3, employed: city.employed * 3 };
  const advice = energyAdvice(short);
  assert.equal(advice.status, "alert");
  assert.match(advice.tips[0]!, /short now|comes up short|come up short/);
});

test("treasurer reads deficits, overdrafts, and inflation from the books", () => {
  const city = closed();
  const broke: Ledger = { ...city, taxRevenue: 1_000_000, spending: 3_000_000, treasury: -500_000, inflation: 0.12 };
  const advice = treasuryAdvice(broke);
  assert.equal(advice.status, "alert");
  assert.match(advice.tips[0], /deficit of 2\.0m/);
  const flush: Ledger = { ...city, taxRevenue: 5_000_000, spending: 3_000_000, treasury: 9_000_000, debt: 0, loans: [], inflation: 0.02 };
  const calm = treasuryAdvice(flush);
  assert.equal(calm.status, "calm");
  assert.match(calm.tips[0], /surplus/);
});

test("Felix names lingering tax anger, then the costliest bracket", () => {
  const raised = advance({ ...openingState(), policies: { ...openingState().policies, tax: "high" } });
  const felix = treasuryAdvice(raised);
  assert.ok(felix.tips.some((tip) => /tax raise still stings: about 3\.0 stability/.test(tip)), felix.tips.join(" | "));
  const calmed = { ...raised, unrest: { ...raised.unrest, taxAnger: 0 } };
  assert.ok(treasuryAdvice(calmed).tips.some((tip) => /Middle-income earners pay the biggest share/.test(tip)));
  const poor = { ...calmed, policies: { ...calmed.policies, tax: "mid" as const, taxPoor: "high" as const } };
  const poorTip = treasuryAdvice(poor);
  assert.equal(poorTip.status === "calm", false);
  assert.ok(poorTip.tips.some((tip) => /Taxing low-income households high/.test(tip)));
  const rich = { ...calmed, policies: { ...calmed.policies, tax: "mid" as const, taxRich: "high" as const } };
  assert.ok(treasuryAdvice(rich).tips.some((tip) => /investors are leaving/.test(tip)));
});

test("Marisol warns about rent pain when home prices run ahead", () => {
  const city = closed();
  const dear = { ...city, stability: 70, migration: { ...city.migration, price: 125 } };
  const marisol = stabilityAdvice(dear);
  assert.ok(marisol.tips.some((tip) => /Home prices are at 125/.test(tip)), marisol.tips.join(" | "));
  assert.notEqual(marisol.status, "calm");
  // Above 75 she mentions it but keeps the Stable badge.
  const comfy = stabilityAdvice({ ...dear, stability: 90 });
  assert.equal(comfy.status, "calm");
});

test("Tomás warns when power is already under 100, not only when next year is short", () => {
  const city = closed();
  const blackout = energyAdvice({ ...city, covers: { ...city.covers, power: 0.74 } });
  assert.equal(blackout.status, "alert");
  assert.match(blackout.tips[0]!, /Blackouts now/);
});

test("Tomás and Marisol name water and waste shortfalls", () => {
  const city = closed();
  const dry: Ledger = { ...city, covers: { ...city.covers, water: 0.9 }, shortYears: { power: 0, water: 1, waste: 0 }, population: Math.round(city.population * 3), employed: city.employed };
  const tomas = energyAdvice(dry);
  assert.equal(tomas.status, "alert");
  assert.match(tomas.tips.join(" "), /water|Utilities/i);
  const marisol = stabilityAdvice({ ...city, stability: 70, covers: { power: 1, water: 0.9, waste: 0.85 }, shortYears: { power: 0, water: 1, waste: 1 } });
  assert.ok(marisol.tips.some((tip) => /rationing|garbage/i.test(tip)), marisol.tips.join(" | "));
  assert.notEqual(marisol.status, "calm");
  const comfy = stabilityAdvice({ ...city, stability: 90, covers: { power: 0.95, water: 1, waste: 1 }, shortYears: { power: 1, water: 0, waste: 0 } });
  assert.equal(comfy.status, "calm");
  assert.ok(comfy.tips.some((tip) => /blackout/i.test(tip)));
});

test("urban planner: Elena Vasquez sits right after the Stability chief", () => {
  const list = advisors(closed());
  assert.equal(list.length, 6);
  assert.equal(list[1]!.id, "urban");
  assert.equal(list[1]!.name, "Elena Vasquez");
  assert.equal(list[1]!.role, "Urban Planner");
  const elena = urbanPlannerAdvice(closed());
  assert.equal(elena.id, "urban");
  assert.equal(elena.name, "Elena Vasquez");
  assert.equal(elena.role, "Urban Planner");
});

test("urban planner is calm when every bracket has a home it can afford", () => {
  const elena = urbanPlannerAdvice(closed());
  assert.equal(elena.status, "calm");
  assert.equal(elena.tips.length, 1);
  assert.match(elena.tips[0]!, /^Every income bracket has a home it can afford\. Housed: low income \d+%, middle income \d+%, high income \d+%\. Empty homes: /);
  assert.doesNotMatch(elena.tips[0]!, /[2-9]\d\d%/);
});

test("urban planner watches when the poor are a little short, and names the shortage", () => {
  const city = closed();
  const watch: Ledger = { ...city, migration: { ...city.migration, housing: city.population, price: 112 } };
  const h = housingBracketsOf(watch);
  assert.ok(h.brackets.poor.availability < 100 && h.brackets.poor.availability >= 90, String(h.brackets.poor.availability));
  const elena = urbanPlannerAdvice(watch);
  assert.equal(elena.status, "watch");
  assert.equal(elena.tightest, "poor");
  assert.equal(elena.tips.length, 2);
  assert.match(elena.tips[0]!, /^Low-income households have homes for \d+% of those who need one \(about [\d,]+ short\)\. Home prices are \d+\./);
  assert.ok(elena.tips[0]!.includes(`${Math.round(h.brackets.poor.availability)}%`));
});

test("urban planner alerts when a bracket is under 90% or the city is crowded past 105%", () => {
  const city = closed();
  const tight: Ledger = { ...city, migration: { ...city.migration, housing: Math.round(city.population * 0.9), price: 150 } };
  const elena = urbanPlannerAdvice(tight);
  assert.equal(elena.status, "alert");
  assert.match(elena.tips[0]!, /Low-income households have homes for/);

  // Crowded past 105% is an alert even if availability stays high.
  const crowded: Ledger = { ...city, population: city.population, migration: { ...city.migration, housing: Math.round(city.population / 1.06), price: 60 } };
  const hc = housingBracketsOf(crowded);
  assert.ok(hc.pressure > 1.05);
  assert.equal(urbanPlannerAdvice(crowded).status, "alert");
});

test("urban planner lever: suggests home building when off, stepping up from some, and machines or works when big", () => {
  const city = closed();
  const tightMig = { ...city.migration, housing: Math.round(city.population * 0.95), price: 120 };
  const off = urbanPlannerAdvice({ ...city, migration: tightMig, policies: { ...city.policies, homebuild: "off" } });
  assert.match(off.tips[1]!, /City home building is off\. "Some" adds 0\.7% homes a year \(half reserved for low-income households\) for .+ and 1 Build crew; "big" adds 1\.4%/);

  const some = urbanPlannerAdvice({ ...city, migration: tightMig, policies: { ...city.policies, homebuild: "some" } });
  assert.match(some.tips[1]!, /set to "some"\. Moving to "big"/);

  const big = urbanPlannerAdvice({
    ...city,
    migration: tightMig,
    policies: { ...city.policies, homebuild: "big", works: false },
    techs: { ...city.techs, housing: { ...city.techs.housing, on: false } },
  });
  assert.match(big.tips[1]!, /already on "big"\. Next: Site machines/);
  assert.match(big.tips[1]!, /public works/);
});

test("urban planner points at the bracket that is short while other brackets have empty homes", () => {
  const city = closed();
  const homes = Math.round(city.population * 1.1);
  const spare: Ledger = {
    ...city,
    migration: {
      ...city.migration,
      housing: homes,
      price: 190,
      // Low-income homes are short; high- and middle-income homes have plenty empty.
      housingTiers: { rich: Math.round(homes * 0.15), middle: Math.round(homes * 0.6), poor: homes - Math.round(homes * 0.15) - Math.round(homes * 0.6) - Math.round(city.population * 0.08) },
    },
  };
  const h = housingBracketsOf(spare);
  assert.ok(h.pressure < 1);
  assert.ok(h.brackets.poor.availability < 100, String(h.brackets.poor.availability));
  const elena = urbanPlannerAdvice(spare);
  assert.notEqual(elena.status, "calm");
  assert.match(elena.tips[1]!, /shortage is in low income homes/);
  assert.match(elena.tips[1]!, /only lives in its own kind of home/);
});

test("urban planner tips never contain broken numbers, and reading them changes nothing", () => {
  let s = openingState();
  for (let i = 0; i < 30; i++) {
    s = advance({ ...s, policies: { ...s.policies, gates: "open" } });
    const before = JSON.stringify(s);
    const elena = urbanPlannerAdvice(s);
    assert.equal(JSON.stringify(s), before);
    assert.ok(["calm", "watch", "alert"].includes(elena.status));
    assert.ok(elena.tips.length >= 1 && elena.tips.length <= 2);
    for (const tip of elena.tips) assert.ok(!/NaN|undefined|Infinity/.test(tip), tip);
  }
});

test("urban planner handles a legacy city without migration detail", () => {
  const city = closed();
  const legacy = { ...city, migration: undefined } as unknown as Ledger;
  const elena = urbanPlannerAdvice(legacy);
  assert.ok(["calm", "watch", "alert"].includes(elena.status));
  for (const tip of elena.tips) assert.ok(!/NaN|undefined|Infinity/.test(tip), tip);
});
