import assert from "node:assert/strict";
import test from "node:test";
import {
  advance,
  applyPolicy,
  asUtilitiesAuto,
  openingState,
  setResearch,
  setIndustryAutomationStance,
  toggleTech,
  setUtilityAutopilot,
  stageService,
  type Ledger,
} from "./engine.ts";
import { loanLabels } from "./engine/loans.ts";
import { writeChronicle } from "./chronicle.ts";
import { energyAdvice, treasuryAdvice } from "./advisors.ts";
import { reviveLedger } from "./storage.ts";
import { researchDef, type ResearchId } from "./energy.ts";

function withResearch(state: Ledger, ids: ResearchId[]): Ledger {
  const research = { ...state.energy.research };
  for (const id of ids) research[id] = researchDef(id).years;
  return { ...state, energy: { ...state.energy, research } };
}

/** Alan's Year 47 run, as reconstructed from his chronicle. */
function alanRun(seed: number, until = 47): Ledger {
  const chain = (a: Ledger, ...fs: ((s: Ledger) => Ledger)[]) => fs.reduce((s, f) => f(s), a);
  const plan: Record<number, (s: Ledger) => Ledger> = {
    1: (s) => stageService(s, "waste"),
    2: (s) => stageService(s, "water"),
    3: (s) => setResearch(s, "upkeep"),
    5: (s) => setResearch(s, "large"),
    8: (s) => setResearch(s, "solar"),
    11: (s) =>
      chain(
        s,
        (x) => applyPolicy(x, "stipend", true),
        (x) => applyPolicy(x, "retrain", true),
      ),
    13: (s) => setIndustryAutomationStance(s, "food", "subsidize"),
    14: (s) => setResearch(s, "works"),
    17: (s) => setResearch(s, "tidal"),
    21: (s) => setUtilityAutopilot(s, "waste", "auto"),
    22: (s) => setUtilityAutopilot(s, "water", "auto"),
    23: (s) => setUtilityAutopilot(s, "power", "auto"),
    27: (s) => toggleTech(s, "office"),
    30: (s) =>
      chain(
        s,
        (x) => applyPolicy(x, "taxHeavy", "high"),
        (x) => applyPolicy(x, "police", "low"),
      ),
    37: (s) => toggleTech(s, "food"),
    38: (s) => toggleTech(s, "services"),
    39: (s) =>
      chain(
        s,
        (x) => applyPolicy(x, "taxRich", "high"),
        (x) => applyPolicy(x, "taxTech", "high"),
        (x) => applyPolicy(x, "gates", "tight"),
        (x) => applyPolicy(x, "firmDeal", "offramp"),
        (x) => toggleTech(x, "housing"),
        (x) => toggleTech(x, "transport"),
        (x) => toggleTech(x, "energy"),
        (x) => applyPolicy(x, "police", "normal"),
      ),
    41: (s) =>
      chain(
        s,
        (x) => setUtilityAutopilot(x, "power", "manual"),
        (x) => setUtilityAutopilot(x, "water", "manual"),
        (x) => setUtilityAutopilot(x, "waste", "manual"),
      ),
  };
  let s = openingState("census", { oilSeed: seed });
  while (s.year < until && s.stability > 0) {
    const f = plan[s.year];
    if (f) s = f(s);
    s = advance(s);
  }
  return s;
}

function chronicleText(s: Ledger): string {
  const c = writeChronicle(s) as unknown as { sections: { title: string; paragraphs: string[] }[] };
  return c.sections.map((sec) => `## ${sec.title}\n${sec.paragraphs.join("\n")}`).join("\n");
}

test("emergency loan labels group same-year loans and note the cap once", () => {
  const loan = (name: string, payment: number) => ({
    id: name,
    name,
    rate: 0.07,
    original: 80_000_000,
    balance: 80_000_000,
    paid: 0,
    term: 10,
    payment,
  });
  const one = loanLabels(
    { events: [], loans: [] },
    [loan("A", 11_400_000)],
    [loan("A", 11_400_000)],
    {
      interest: 0,
      principal: 0,
      taxRevenue: 500_000_000,
    },
  );
  assert.deepEqual(one, ["Emergency loan taken · 80.0m · repay 11.4m a year for 10 years"]);
  const two = loanLabels(
    { events: [], loans: [] },
    [loan("A", 11_400_000), loan("B", 12_200_000)],
    [loan("A", 11_400_000), loan("B", 12_200_000)],
    { interest: 0, principal: 0, taxRevenue: 500_000_000 },
  );
  assert.deepEqual(two, [
    "Emergency loans taken · 2 loans · 160.0m · repay 23.6m a year for 10 years",
  ]);
  const ten = Array.from({ length: 10 }, (_, i) => loan(String(i), 13_000_000));
  const capped = loanLabels({ events: [], loans: ten.slice(0, 9) }, [ten[9]!], ten, {
    interest: 0,
    principal: 0,
    taxRevenue: 1e9,
  });
  assert.ok(capped.includes("Emergency loan limit reached · 10 loans"));
  const again = loanLabels({ events: [], loans: ten }, [], ten, {
    interest: 0,
    principal: 0,
    taxRevenue: 1e9,
  });
  assert.ok(!again.some((l) => l.startsWith("Emergency loan limit")));
});

test("debt warning fires once when repayments pass 15% of tax revenue", () => {
  const books = { interest: 60_000_000, principal: 80_000_000, taxRevenue: 800_000_000 };
  const first = loanLabels({ events: [], loans: [] }, [], [], books);
  assert.deepEqual(first, ["Loan repayments passed 15% of tax revenue · 18% of tax revenue"]);
  const later = loanLabels({ events: [{ year: 30, label: first[0]! }], loans: [] }, [], [], books);
  assert.deepEqual(later, []);
  const under = loanLabels({ events: [], loans: [] }, [], [], { ...books, interest: 10_000_000 });
  assert.deepEqual(under, []);
});

test("Alan's run: chronicle records loans, the cap, the debt warning and the autopilot hold", () => {
  const s = alanRun(171);
  const labels = s.events.map((e) => `${e.year}:${e.label}`);
  assert.ok(
    labels.some((l) => /Emergency loans? taken/.test(l)),
    labels.join(" | "),
  );
  // The cap is announced each time it is reached; with the cost of living (stage 2 step 2) this run
  // pays a loan off and hits the cap again later, so it is announced twice. With the Step 3
  // retraining setup cost and welfare trap, this run ends at year 42 before the cap is reached again.
  assert.equal(labels.filter((l) => /Emergency loan limit reached/.test(l)).length, 1);
  assert.equal(labels.filter((l) => /Loan repayments passed 15%/.test(l)).length, 1);
  const held = labels.filter((l) => /holding off clean builds/.test(l));
  assert.ok(held.length >= 1);
  // Not every year: the hold is announced when it starts, not repeated while it lasts.
  const years = held.map((l) => Number(l.split(":")[0]));
  for (let i = 1; i < years.length; i += 1) assert.ok(years[i]! > years[i - 1]! + 1);
  const text = chronicleText(s);
  assert.match(text, /emergency loans?/);
  assert.match(text, /limit of 10 loans/);
  assert.match(text, /loan repayments took \d+% of tax revenue/);
  assert.match(text, /power autopilot held off on clean plants/);
  // With the crime penalty and ceiling, this seed (police Low from year 30, crime around 40)
  // falls at year 40, the year the gates are tightened, so the chronicle has no gates line.
  // Before the crime change it bottomed out at stability 2 in year 39 and survived;
  // with the first, steeper version it fell at year 39.
  assert.equal(s.year, 40);
  assert.equal(s.stability, 0);
  assert.doesNotMatch(text, /The opened gates \(year 40\)/);
  assert.doesNotMatch(text, /Unemployment eased to 1[0-9]/);
});

test("power autopilot builds one cheap solar below the floor only when cash covers it", () => {
  // Seed 171 borrows in every low-reserve year, so cheap solar is skipped there; seed 75 has a year that does not borrow.
  // (Before the cost of living in stage 2 step 2, seed 14 was the one with such a year; before Step 3, seed 27;
  // before homes became strictly per bracket, seed 70.)
  const s = alanRun(75, 47);
  assert.ok(
    s.events.some(
      (e) => e.label === "Power autopilot started 1 cheap solar farm below the reserve floor",
    ),
    "cheap solar built",
  );
  assert.equal(
    s.energy.fleet.oil.auto + s.energy.fleet.oil.crew,
    4,
    "oil not retired for one small solar farm",
  );
});

test("treasurer and energy chief warn about debt payments and the held autopilot", () => {
  let s = alanRun(171, 31);
  const felix = treasuryAdvice(s);
  assert.ok(
    felix.tips.some((t) => /Loan repayments (are climbing:|now owed are) \d+m a year( now owed)?, \d+% of tax revenue/.test(t)),
    felix.tips.join(" | "),
  );
  s = alanRun(171, 25);
  assert.equal(asUtilitiesAuto(s.utilitiesAuto).power.cleanHeld, true);
  const tomas = energyAdvice(s);
  assert.ok(
    tomas.tips.some((t) => /holding off on clean plants/.test(t)),
    tomas.tips.join(" | "),
  );
});

test("old saves without cleanHeld or loan labels still load", () => {
  const s = openingState("census");
  const old = JSON.parse(JSON.stringify(s));
  delete old.utilitiesAuto;
  const revived = reviveLedger(old);
  assert.ok(revived);
  const withOldPilot = JSON.parse(JSON.stringify(alanRun(171, 26)));
  for (const id of ["power", "water", "waste"]) delete withOldPilot.utilitiesAuto[id].cleanHeld;
  const revived2 = reviveLedger(withOldPilot);
  assert.ok(revived2);
  assert.equal(asUtilitiesAuto(revived2!.utilitiesAuto).power.cleanHeld, undefined);
  void withResearch;
});

test("the autopilot hold is noted once in the chronicle, even if it resumes after a cheap solar farm", () => {
  for (const seed of [55, 70, 171]) {
    const s = alanRun(seed, 47);
    const held = s.events.filter(
      (e) => e.label === "Power autopilot holding off clean builds: reserve too low",
    );
    assert.equal(held.length, 1, `seed ${seed}: ${held.map((e) => e.year).join(",")}`);
  }
});

test("cheap solar below the floor needs cash plus a cushion, and stays off in austerity", async () => {
  const { planAutopilotBuilds } = await import("./engine/utilities-autopilot.ts");
  const s = alanRun(171, 25);
  const base = {
    works: s.works,
    energy: s.energy,
    projects: s.projects ?? [],
    live: ["power"] as const,
    population: s.population,
    employed: s.employed,
    year: s.year,
    machines: 0,
    nextPopulation: s.population,
    techs: s.techs,
    treasury: 20_000_000,
    cola: 1,
    crewsAvailable: 6,
    crewsUsed: 0,
    buildsPausedLastYear: false,
  };
  const solarStarts = (plan: { started: { id: string; powerKind?: string }[] }) =>
    plan.started
      .filter((x) => x.id === "power" && x.powerKind === "solar")
      .reduce((n, x: any) => n + x.count, 0);
  const rich = planAutopilotBuilds({ ...base, cashOnHand: 60_000_000 });
  assert.equal(solarStarts(rich), 1);
  assert.equal(rich.cheapSolar, true);
  assert.equal(rich.cleanHeld, false);
  const poor = planAutopilotBuilds({ ...base, cashOnHand: 40_000_000 });
  assert.equal(solarStarts(poor), 0);
  assert.equal(poor.cleanHeld, true);
  const austere = planAutopilotBuilds({ ...base, cashOnHand: 60_000_000, austerityLastYear: true });
  assert.equal(solarStarts(austere), 0);
  assert.equal(austere.cleanHeld, true);
  const broke = planAutopilotBuilds({ ...base, cashOnHand: -5_000_000 });
  assert.equal(solarStarts(broke), 0);
});

test("early debt warning comes at the second loan, uses repayments now owed, and skips a single loan", () => {
  const early = (seed: number) =>
    alanRun(seed, 47).events.filter((e) => e.label.startsWith("Loan repayments building up"));
  for (const seed of [55, 70, 171]) {
    const notes = early(seed);
    assert.equal(notes.length, 1, `seed ${seed}`);
    assert.ok(notes[0]!.year <= 25, `seed ${seed} year ${notes[0]!.year}`);
  }
  // Step 3 (retraining setup cost, welfare trap) moves this run's first loan from year 22 to year 20,
  // so the single-loan and second-loan checks move two years earlier.
  const s23 = alanRun(171, 21);
  assert.equal(s23.loans.length, 1);
  assert.equal(
    early(171).some((e) => e.year <= 21),
    false,
    "single loan stays quiet",
  );
  assert.ok(
    !treasuryAdvice(s23).tips.some((t) => /Early warning|Loan repayments/.test(t)),
    treasuryAdvice(s23).tips.join(" | "),
  );
  const s25 = alanRun(171, 23);
  assert.equal(s25.loans.length, 2);
  const felix = treasuryAdvice(s25);
  assert.ok(
    felix.tips.some((t) => /Early warning: we hold 2 loans/.test(t) && /jobless stipend/.test(t)),
    felix.tips.join(" | "),
  );
  const text = chronicleText(alanRun(171, 47));
  assert.match(text, /the repayments now owed came to/);
});

test("cheap solar never starts in a year with an emergency loan or an overdrawn reserve", () => {
  let starts = 0;
  for (let seed = 1; seed <= 120; seed += 1) {
    const s = alanRun(seed, 60);
    for (const e of s.events) {
      if (e.label !== "Power autopilot started 1 cheap solar farm below the reserve floor")
        continue;
      starts += 1;
      const loan = s.events.some(
        (x) => x.year === e.year && /^Emergency loans? taken/.test(x.label),
      );
      const mark = s.history.find((h) => h.year === e.year);
      assert.equal(loan, false, `seed ${seed} year ${e.year} borrowed`);
      assert.ok(!mark || mark.treasury >= 0, `seed ${seed} year ${e.year} overdrawn`);
    }
  }
  assert.ok(starts > 0, "some seed still builds cheap solar");
  // Seed 171 borrowed in the year it used to build cheap solar, and the hold notice shows instead.
  // With the cost of living (stage 2 step 2) it builds cheap solar in year 30, a year it does not borrow
  // (checked for every seed above), so the hold notice is what must still show.
  const s171 = alanRun(171, 47);
  assert.ok(
    s171.events.some(
      (e) => e.label === "Power autopilot holding off clean builds: reserve too low",
    ),
  );
});
