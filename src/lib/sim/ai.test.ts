import assert from "node:assert/strict";
import test from "node:test";
import {
  advance,
  blankAdoption,
  jobsGap,
  jobsGapSeries,
  nextAdoption,
  openingState,
  publicHires,
  serviceOutlook,
  stagePower,
  stageService,
  type Ledger,
  type Policies,
  type YearMark,
} from "./engine.ts";
import { buildCityMap } from "./city-map.ts";
import { reviveLedger } from "./storage.ts";
import { jobsGapRows } from "./trends.ts";

function withPolicies(state: Ledger, patch: Partial<Policies>): Ledger {
  return { ...state, policies: { ...state.policies, ...patch } };
}

function years(start: Ledger, count: number, each: (s: Ledger) => Ledger = (s) => s): Ledger[] {
  const out: Ledger[] = [start];
  let state = start;
  for (let i = 0; i < count; i += 1) {
    state = advance(each(state));
    out.push(state);
  }
  return out;
}

function adoptFor(count: number, policies: Pick<Policies, "ownership" | "aiLevy">, u = 0.05) {
  let adoption = blankAdoption();
  for (let year = 1; year <= count; year += 1) adoption = nextAdoption(adoption, year, policies, u);
  return adoption;
}

test("firms adopt AI on their own: office work first, hands-on work slower, government never", () => {
  const firms = adoptFor(20, { ownership: "firms", aiLevy: false });
  assert.ok(firms.office > 0.25, `office ${firms.office}`);
  assert.ok(firms.office > firms.transport);
  assert.ok(firms.transport > firms.health);
  assert.ok(firms.health > 0 && firms.health < 0.1);
  assert.equal(firms.government, 0);
  assert.equal(firms.law, 0);
  // Early years are slow: the tools are not mature yet.
  const early = adoptFor(3, { ownership: "firms", aiLevy: false });
  assert.ok(early.office < 0.05, `early office ${early.office}`);
  // It never passes the ceiling.
  const late = adoptFor(200, { ownership: "firms", aiLevy: false });
  assert.ok(late.office <= 0.55 + 1e-9);
});

test("city or resident ownership and the AI levy slow firm adoption", () => {
  const firms = adoptFor(15, { ownership: "firms", aiLevy: false });
  const city = adoptFor(15, { ownership: "city", aiLevy: false });
  const citizens = adoptFor(15, { ownership: "citizens", aiLevy: false });
  const levy = adoptFor(15, { ownership: "firms", aiLevy: true });
  assert.ok(city.office < firms.office && city.office > 0);
  assert.ok(citizens.office < city.office && citizens.office > 0);
  assert.ok(levy.office < firms.office * 0.75);
  // A slack labor market slows firms down; a tight one speeds them up.
  const slack = adoptFor(15, { ownership: "firms", aiLevy: false }, 0.2);
  const tight = adoptFor(15, { ownership: "firms", aiLevy: false }, 0.02);
  assert.ok(slack.office < firms.office && firms.office < tight.office);
});

test("a do-nothing city sees firm AI take jobs without any player automation", () => {
  // With the default levy switched off, so firms adopt at full pace.
  const run = years(openingState(), 25, (s) => withPolicies(s, { aiLevy: false }));
  const end = run[run.length - 1]!;
  assert.ok(end.ai.adoption.office > 0.3);
  assert.ok(end.jobs.aiJobs > 1000, `ai jobs ${end.jobs.aiJobs}`);
  // Nobody switched anything on: the old toggles stay off unless firms began a deep rollout themselves,
  // which the industry book mirrors into the tech flags.
  for (const tech of Object.values(end.techs)) assert.equal(typeof tech.on, "boolean");
  assert.ok(Object.values(end.industry!.stance).every((mode) => mode === "neutral"));
  assert.ok(Object.values(end.industry!.civic).every((mode) => mode === "hold"));
  for (const state of run) {
    assert.ok(Number.isFinite(state.jobs.youthUnemployment));
    assert.ok(Number.isFinite(state.stability));
  }
});

/** Keeps the lights and water on so a run measures AI, not blackouts. */
function keepUp(state: Ledger): Ledger {
  let next = state;
  for (const id of ["power", "water", "waste"] as const) {
    if (serviceOutlook(next, id).nextCover >= 1.03) continue;
    next = id === "power" ? stagePower(next, "oil", "crew") : stageService(next, id, "crew");
  }
  return next;
}

test("attrition: unemployment rises gradually and youth unemployment runs above the total", () => {
  const run = years(openingState(), 30, keepUp);
  for (let i = 1; i < run.length; i += 1) {
    const jump = run[i]!.unemployment - run[i - 1]!.unemployment;
    assert.ok(jump < 0.03, `year ${run[i]!.year} unemployment jumped ${jump}`);
  }
  for (const state of run.slice(1)) {
    assert.ok(state.jobs.youthUnemployment >= state.unemployment, `year ${state.year}`);
    assert.ok(state.jobs.youthUnemployment <= 1);
  }
  const end = run[run.length - 1]!;
  assert.ok(end.jobs.frozen > 0, "firms leave openings unfilled");
  assert.ok(end.jobs.youthUnemployment > end.unemployment * 1.5);
  assert.equal(typeof end.history[end.history.length - 1]!.youthUnemployment, "number");
});

test("public hiring soaks up displaced workers but costs the budget every year", () => {
  assert.equal(publicHires("off", 5000, 100_000), 0);
  const some = publicHires("some", 5000, 100_000);
  const big = publicHires("big", 5000, 100_000);
  assert.ok(some > 0 && big > some);
  assert.ok(publicHires("some", 0, 100_000) > 0, "a small floor even before displacement");

  const plain = years(openingState(), 22, keepUp);
  const hired = years(openingState(), 22, (s) => keepUp(s.year === 2 ? withPolicies(s, { publicHiring: "big" }) : s));
  const a = plain[plain.length - 1]!;
  const b = hired[hired.length - 1]!;
  assert.equal(a.spend.publicJobs, 0);
  assert.ok(b.spend.publicJobs > 10_000_000, `cost ${b.spend.publicJobs}`);
  assert.ok(b.jobs.publicJobs > 0);
  assert.ok(b.unemployment < a.unemployment - 0.01, `${b.unemployment} vs ${a.unemployment}`);
  const health = (s: Ledger) => s.sectors.find((x) => x.id === "health")!.employed;
  assert.ok(health(b) > health(a));
});

test("missing-jobs gap: expected jobs follow output growth and cap at full employment", () => {
  const mark = (year: number, output: number, employed: number, aiJobs = 0): YearMark =>
    ({
      year,
      unemployment: 0.05,
      avgWage: 40_000,
      taxRevenue: 0,
      spending: 0,
      stability: 60,
      population: 100_000,
      treasury: 0,
      employed,
      laborForce: 50_000,
      output,
      aiJobs,
    }) as YearMark;
  const history = [
    mark(1, 100, 40_000),
    mark(2, 105, 42_000),
    mark(3, 110, 44_000),
    mark(4, 115, 46_000),
    mark(5, 140, 44_000, 5000),
  ];
  const series = jobsGapSeries(history);
  assert.equal(series.length, 5);
  assert.ok(Math.abs(series[0]!.elasticity - 1) < 0.05);
  const last = jobsGap(history)!;
  assert.equal(last.expected, 48_500, "40% more output would promise 56k jobs, capped at 97% of 50k");
  assert.equal(last.gap, 4_500);
  assert.equal(jobsGapSeries([]).length, 0);
  // Years saved before output was tracked are skipped.
  const old = [{ ...history[0]!, output: undefined }, ...history.slice(1)];
  assert.equal(jobsGapSeries(old)[0]!.year, 2);
  assert.equal(jobsGapRows(history).length, 5);
});

test("the gap opens as firms adopt AI and is reported in the year summary", () => {
  const run = years(openingState(), 30);
  const end = run[run.length - 1]!;
  const gap = jobsGap(end.history)!;
  assert.ok(gap.gap > 0.03 * (end.history[end.history.length - 1]!.laborForce ?? 1), `gap ${gap.gap}`);
  assert.ok(run.some((s) => s.bulletin.includes("unfilled")));
});

test("downward displacement: office workers crowd into services and push service pay down", () => {
  const base = openingState();
  const quiet = years(base, 20, (s) => withPolicies(s, { aiLevy: true, ownership: "citizens" }));
  // Levy off: firms adopt at full pace.
  const fast = years(base, 20, (s) => withPolicies(s, { aiLevy: false }));
  const q = quiet[quiet.length - 1]!;
  const f = fast[fast.length - 1]!;
  assert.ok(f.jobs.downshift > q.jobs.downshift);
  const jobless = (f.history[f.history.length - 1]!.laborForce ?? 0) - f.employed;
  assert.ok(f.jobs.officeJobless > 0 && f.jobs.officeJobless <= jobless * 0.5 + 1);
  const servicesPay = (s: Ledger) => s.sectors.find((x) => x.id === "services")!.wage / s.wageScale;
  assert.ok(servicesPay(f) < servicesPay(q), `${servicesPay(f)} vs ${servicesPay(q)}`);
});

test("office towers go dark on the map as firms adopt AI", () => {
  const start = buildCityMap(openingState()).counts;
  assert.ok(start.offices > 0);
  assert.equal(start.emptyOffices, 0);
  const run = years(openingState(), 30);
  const later = buildCityMap(run[run.length - 1]!).counts;
  assert.ok(later.emptyOffices > 0);
});

test("an old save without the office sector or new policies loads without NaN", () => {
  const base = openingState();
  const raw = JSON.parse(JSON.stringify(base)) as Record<string, unknown>;
  const sectors = raw.sectors as { id: string; employed: number }[];
  const office = sectors.find((s) => s.id === "office")!;
  const services = sectors.find((s) => s.id === "services")!;
  services.employed += office.employed;
  raw.sectors = sectors.filter((s) => s.id !== "office");
  for (const key of ["techs", "enactedTech"]) {
    const map = raw[key] as Record<string, unknown> | undefined;
    if (map) delete map.office;
  }
  const policies = { ...(raw.policies as Record<string, unknown>) };
  delete policies.publicHiring;
  delete policies.aiLevy;
  delete policies.firmDeal;
  raw.policies = policies;
  delete raw.ai;
  delete raw.jobs;
  raw.history = (raw.history as Record<string, unknown>[]).map((m) => {
    const copy = { ...m };
    delete copy.output;
    delete copy.youthUnemployment;
    delete copy.aiJobs;
    delete copy.publicJobs;
    return copy;
  });

  const revived = reviveLedger(raw);
  assert.ok(revived);
  assert.ok(revived.sectors.some((s) => s.id === "office"));
  assert.equal(revived.sectors.reduce((sum, s) => sum + s.employed, 0), revived.employed);
  assert.equal(revived.policies.publicHiring, "off");
  assert.equal(revived.policies.aiLevy, false);
  const run = years(revived, 5);
  for (const state of run) {
    assert.ok(Number.isFinite(state.unemployment));
    assert.ok(Number.isFinite(state.treasury));
    assert.ok(Number.isFinite(state.jobs.youthUnemployment));
    assert.ok(Number.isFinite(state.ai.adoption.office));
  }
});

test("new games open with the AI levy on, in force from the start, and it can be switched off", () => {
  for (const charter of ["census", "safety", "docks"] as const) {
    const fresh = openingState(charter);
    assert.equal(fresh.policies.aiLevy, true, charter);
    assert.equal(fresh.enacted.aiLevy, true, charter);
  }
  const fresh = openingState();
  const year2 = advance(fresh);
  // Not logged as a new statute: it was the opening rule.
  assert.ok(!year2.events.some((e) => e.label.startsWith("AI levy")));
  assert.equal(year2.policies.aiLevy, true);
  // Opting out takes effect at the next close and is logged.
  const off = advance(withPolicies(year2, { aiLevy: false }));
  assert.equal(off.policies.aiLevy, false);
  assert.ok(off.events.some((e) => e.label === "AI levy ended"));
  // The levy halves firms' own adoption pace.
  const withLevy = years(fresh, 15);
  const without = years(fresh, 15, (s) => withPolicies(s, { aiLevy: false }));
  assert.ok(withLevy[15]!.ai.adoption.office < without[15]!.ai.adoption.office * 0.75);
});

test("saves keep their levy setting; saves from before the levy load with it off", () => {
  const base = advance(openingState());
  const off = JSON.parse(JSON.stringify(withPolicies(base, { aiLevy: false }))) as Record<string, unknown>;
  assert.equal(reviveLedger(off)?.policies.aiLevy, false);
  const on = JSON.parse(JSON.stringify(base)) as Record<string, unknown>;
  assert.equal(reviveLedger(on)?.policies.aiLevy, true);
  const old = JSON.parse(JSON.stringify(base)) as Record<string, unknown>;
  const policies = { ...(old.policies as Record<string, unknown>) };
  delete policies.aiLevy;
  delete policies.firmDeal;
  old.policies = policies;
  const enacted = { ...(old.enacted as Record<string, unknown>) };
  delete enacted.aiLevy;
  delete enacted.firmDeal;
  old.enacted = enacted;
  const revived = reviveLedger(old);
  assert.equal(revived?.policies.aiLevy, false);
  assert.equal(revived?.policies.firmDeal, "handsOff");
  assert.equal(revived?.enacted.aiLevy, false);
  assert.equal(revived?.enacted.firmDeal, "handsOff");
});

test("the off-ramp keeps full adoption pace and pays retraining without the reserve", () => {
  const patch = (deal: "handsOff" | "levy" | "offramp") => (s: Ledger) =>
    withPolicies(s, { aiLevy: deal === "levy", firmDeal: deal });
  const hands = years(openingState(), 16, patch("handsOff"));
  const ramp = years(openingState(), 16, patch("offramp"));
  const levy = years(openingState(), 16, patch("levy"));
  const at = (run: Ledger[], year: number) => run.find((state) => state.year === year)!;
  const h = at(hands, 16);
  const r = at(ramp, 16);
  const l = at(levy, 16);
  assert.ok(r.ai.adoption.office > l.ai.adoption.office * 1.15, `pace ramp ${r.ai.adoption.office} levy ${l.ai.adoption.office}`);
  assert.ok(r.ai.adoption.office >= h.ai.adoption.office * 0.9, `pace ramp ${r.ai.adoption.office} hands ${h.ai.adoption.office}`);
  const paid = (r.firmPaid?.retrain ?? 0) + (r.firmPaid?.dividend ?? 0);
  assert.ok(paid > 0, `paid ${paid}`);
  assert.equal(r.spend.retrain, 0);
  assert.ok(r.unemployment < h.unemployment, `u ramp ${r.unemployment} hands ${h.unemployment}`);
  assert.ok(at(ramp, 8).stability > at(hands, 8).stability, `stab ramp ${at(ramp, 8).stability} hands ${at(hands, 8).stability}`);
  assert.ok(r.events.some((event) => event.label === "Firms fund the off-ramp"));
});

test("the year note tells what firms paid under the off-ramp, and says nothing when they paid nothing", () => {
  const set = (deal: "handsOff" | "levy" | "offramp") => (s: Ledger) =>
    withPolicies(s, { aiLevy: deal === "levy", firmDeal: deal });
  let ramp = advance(openingState());
  for (let i = 0; i < 4; i += 1) {
    ramp = advance(set("offramp")(ramp));
    const paid = (ramp.firmPaid?.retrain ?? 0) + (ramp.firmPaid?.dividend ?? 0);
    assert.ok(paid > 0, `year ${ramp.year} paid ${paid}`);
    assert.ok(ramp.bulletin.includes("Firms paid "), `year ${ramp.year}: ${ramp.bulletin}`);
    assert.ok(ramp.bulletin.includes("of machine profit into retraining and a dividend. Their adoption did not slow."));
    // Told right after the AI jobs line, before prices.
    const at = ramp.bulletin.indexOf("Firms paid ");
    const prices = ramp.bulletin.search(/Prices (rose|fell|held)/);
    if (prices >= 0) assert.ok(at < prices, ramp.bulletin);
  }
  let levy = openingState();
  for (let i = 0; i < 5; i += 1) {
    levy = advance(levy);
    assert.ok(!levy.bulletin.includes("Firms paid "), levy.bulletin);
  }
});

test("firm deal changes log clean events: no misleading AI levy line between the levy and the off-ramp", () => {
  const set = (deal: "handsOff" | "levy" | "offramp") => (s: Ledger) =>
    withPolicies(s, { aiLevy: deal === "levy", firmDeal: deal });
  const labelsAt = (s: Ledger) => s.events.filter((e) => e.year === s.year).map((e) => e.label);
  const step = (s: Ledger, deal: "handsOff" | "levy" | "offramp") => advance(set(deal)(s));

  // New games open on the levy.
  const levy = advance(openingState());
  assert.deepEqual(labelsAt(step(levy, "offramp")), ["Firms fund the off-ramp"]);
  assert.deepEqual(labelsAt(step(levy, "handsOff")), ["AI levy ended"]);

  const ramp = step(levy, "offramp");
  assert.deepEqual(labelsAt(step(ramp, "levy")), ["Firms stopped funding the off-ramp", "AI levy began"]);
  assert.deepEqual(labelsAt(step(ramp, "handsOff")), ["Firms stopped funding the off-ramp"]);
  assert.deepEqual(labelsAt(step(ramp, "offramp")), []);

  const hands = step(levy, "handsOff");
  assert.deepEqual(labelsAt(step(hands, "levy")), ["AI levy began"]);
  assert.deepEqual(labelsAt(step(hands, "offramp")), ["Firms fund the off-ramp"]);
});
