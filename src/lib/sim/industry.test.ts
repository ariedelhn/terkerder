import assert from "node:assert/strict";
import test from "node:test";
import {
  advance,
  industryMachineOutput,
  FIRM_AI_OUTPUT,
  crewsSummary,
  openingState,
  SECTORS,
  setIndustryAutomationStance,
  setPublicModernization,
  type Ledger,
  type SectorId,
} from "./engine.ts";
import { reviveLedger } from "./storage.ts";

const PRIVATE: SectorId[] = ["housing", "transport", "food", "energy", "services", "office"];
const PUBLIC: SectorId[] = ["government", "health", "education", "law"];

function run(start: Ledger, years: number, each: (s: Ledger) => Ledger = (s) => s): Ledger {
  let s = start;
  for (let i = 0; i < years; i += 1) s = advance(each(s));
  return s;
}

function adopt(s: Ledger, id: SectorId): number {
  return s.industry!.adoption[id];
}

test("private industries automate on their own even on Neutral; office work leads", () => {
  const end = run(openingState(), 30);
  for (const id of PRIVATE) {
    assert.equal(end.industry!.stance[id as never], "neutral");
    assert.ok(adopt(end, id) > 0.01, id + " adoption " + adopt(end, id));
  }
  assert.ok(adopt(end, "office") > adopt(end, "services"));
  assert.ok(adopt(end, "services") > adopt(end, "housing"));
  const late = run(openingState(), 90);
  // Deep phase: firms start the named rollout by themselves.
  assert.ok(late.industry!.deep.office > 0, "office deep " + late.industry!.deep.office);
});

test("public sectors stay held unless the city chooses Modernize", () => {
  const held = run(openingState(), 40);
  for (const id of PUBLIC) {
    assert.equal(held.industry!.civic[id as never], "hold");
    assert.equal(adopt(held, id), 0, id + " should stay held");
  }
  let modern = openingState();
  for (const id of PUBLIC) modern = setPublicModernization(modern, id as never, "modernize");
  modern = run(modern, 12);
  for (const id of PUBLIC) assert.ok(adopt(modern, id) > 0.05, id + " modernized " + adopt(modern, id));
  // Modernize uses Build crews while rolling out.
  let starting = openingState();
  starting = setPublicModernization(starting, "government", "modernize");
  assert.equal(crewsSummary(starting).bySource.rollouts, 1);
  // Wrong-kind calls are ignored.
  assert.equal(setPublicModernization(openingState(), "office" as never, "modernize").industry!.civic.government, "hold");
  assert.equal(setIndustryAutomationStance(openingState(), "health" as never, "tax").industry!.stance.office, "neutral");
});

test("tax slows private adoption and earns machine-profit revenue; subsidize speeds it and costs wage bill", () => {
  const neutral = run(openingState(), 25);
  const taxed = run(openingState(), 25, (s) => setIndustryAutomationStance(s, "office", "tax"));
  const subsidized = run(openingState(), 25, (s) => setIndustryAutomationStance(s, "office", "subsidize"));
  assert.ok(adopt(taxed, "office") < adopt(neutral, "office"), taxed.industry!.adoption.office + " vs " + neutral.industry!.adoption.office);
  assert.ok(adopt(subsidized, "office") > adopt(neutral, "office"), subsidized.industry!.adoption.office + " vs " + neutral.industry!.adoption.office);
  assert.ok((taxed.automationTax ?? 0) > 0, "tax revenue " + taxed.automationTax);
  assert.equal(neutral.automationTax ?? 0, 0);
  assert.ok((subsidized.spend.automationSubsidies ?? 0) > 0, "subsidy cost");
  assert.equal(neutral.spend.automationSubsidies ?? 0, 0);
  assert.ok(taxed.taxRevenue > neutral.taxRevenue, "taxed revenue higher");
  assert.ok((neutral.spend.automationSubsidies ?? 0) === 0 && (subsidized.spend.automationSubsidies ?? 0) > 1_000_000, "subsidy line");
  // Stance changes are logged when they take effect.
  const first = advance(setIndustryAutomationStance(openingState(), "office", "tax"));
  assert.ok(first.events.some((e) => e.label === "Office work automation taxed"), JSON.stringify(first.events));
});

test("subsidized private industries use Build crews; neutral and taxed ones do not", () => {
  const base = openingState();
  assert.equal(crewsSummary(base).bySource.rollouts, 0);
  assert.equal(crewsSummary(setIndustryAutomationStance(base, "energy", "tax")).bySource.rollouts, 0);
  const sub = setIndustryAutomationStance(setIndustryAutomationStance(base, "energy", "subsidize"), "office", "subsidize");
  assert.equal(crewsSummary(sub).bySource.rollouts, 2);
});

test("machines already installed never roll back when the stance changes", () => {
  let s = run(openingState(), 30, (x) => setIndustryAutomationStance(x, "office", "subsidize"));
  const peak = adopt(s, "office");
  s = setIndustryAutomationStance(s, "office", "tax");
  let last = peak;
  for (let i = 0; i < 10; i += 1) {
    s = advance(s);
    assert.ok(adopt(s, "office") >= last - 1e-12, "adoption fell");
    last = adopt(s, "office");
  }
  assert.ok(last >= peak);
  // Public: holding after modernizing keeps what was installed.
  let g = run(setPublicModernization(openingState(), "government", "modernize"), 5);
  const gp = adopt(g, "government");
  g = run(setPublicModernization(g, "government", "hold"), 5);
  assert.ok(adopt(g, "government") >= gp);
  assert.equal(adopt(g, "government"), gp);
});

test("per-industry history records expected jobs, actual jobs, output and automation for all 10 categories every year", () => {
  let s = openingState();
  assert.equal(s.history[0]!.industries?.length, 10);
  for (let i = 0; i < 40; i += 1) {
    s = advance(s);
    const rows = s.history[s.history.length - 1]!.industries;
    assert.ok(rows && rows.length === 10, "year " + s.year);
    rows!.forEach((row, index) => {
      assert.equal(row.length, 4);
      for (const v of row) assert.ok(Number.isFinite(v), SECTORS[index]!.id);
      assert.ok(row[3] >= 0 && row[3] <= 1);
      const snap = s.sectors.find((x) => x.id === SECTORS[index]!.id)!;
      assert.equal(row[1], Math.round(snap.employed));
    });
  }
  assert.equal(s.history.length, 41);
  // As automation rises, expected jobs exceed actual jobs while output holds up.
  const officeIndex = SECTORS.findIndex((x) => x.id === "office");
  const first = s.history[0]!.industries![officeIndex]!;
  const last = s.history[s.history.length - 1]!.industries![officeIndex]!;
  assert.ok(last[3] > first[3]);
  assert.ok(last[0] > last[1], "expected " + last[0] + " actual " + last[1]);
  assert.ok(last[2] > first[2] * 0.6, "office output " + last[2] + " vs opening " + first[2]);
  // Compact: 10 x 4 numbers per year.
  const bytes = JSON.stringify(s.history.map((m) => m.industries)).length;
  assert.ok(bytes / s.history.length < 600, "bytes per year " + bytes / s.history.length);
});

test("old vesper-ledger-v1 saves migrate cleanly: rollouts carry over, stances default sensibly", () => {
  // Build an "old" save: year 12 with player rollouts live, no industry field, no per-industry history.
  let old: any = openingState();
  old = run(old, 11);
  old = JSON.parse(JSON.stringify(old));
  delete old.industry;
  for (const mark of old.history) delete mark.industries;
  old.techs.transport = { on: true, activeYears: 3 };
  old.techs.government = { on: true, activeYears: 2 };
  old.techs.health = { on: true, activeYears: 0 };
  old.enactedTech = { ...old.enactedTech, transport: true, government: true };
  const revived = reviveLedger(JSON.parse(JSON.stringify(old)));
  assert.ok(revived, "old save loads");
  const book = revived!.industry!;
  const transportExposure = SECTORS.find((x) => x.id === "transport")!.exposure;
  assert.ok(book.adoption.transport >= transportExposure - 1e-9, "transport rollout carried " + book.adoption.transport);
  assert.ok(book.deep.transport >= transportExposure - 1e-9);
  const govShare = SECTORS.find((x) => x.id === "government")!.exposure * 0.72;
  assert.ok(book.adoption.government >= govShare - 1e-9, "government rollout carried");
  assert.equal(book.civic.government, "modernize");
  assert.equal(book.civic.health, "modernize", "staged public rollout keeps modernizing");
  assert.equal(book.civic.education, "hold");
  assert.equal(book.civic.law, "hold");
  for (const id of PRIVATE) assert.equal(book.stance[id as never], "neutral");
  // Load does not change the books.
  assert.equal(revived!.employed, old.employed);
  assert.equal(revived!.treasury, old.treasury);
  assert.equal(revived!.stability, old.stability);
  // Per-industry history starts at the loaded year; older years stay without it.
  const hist = revived!.history;
  assert.equal(hist[hist.length - 1]!.industries?.length, 10);
  assert.equal(hist[0]!.industries, undefined);
  const next = advance(revived!);
  assert.ok(Number.isFinite(next.unemployment) && Number.isFinite(next.treasury));
  assert.equal(next.history[next.history.length - 1]!.industries?.length, 10);
  // Carried rollouts never roll back.
  assert.ok(next.industry!.adoption.transport >= transportExposure - 1e-9);
  assert.ok(next.industry!.adoption.government >= govShare - 1e-9);
  // Round trip of a new save keeps the industry book.
  const again = reviveLedger(JSON.parse(JSON.stringify(next)));
  assert.deepEqual(again!.industry!.adoption, next.industry!.adoption);
});

test("a damaged industry book is sanitized instead of breaking the books", () => {
  const s: any = JSON.parse(JSON.stringify(run(openingState(), 3)));
  s.industry = { adoption: { office: "bad", food: 7 }, stance: { office: "maybe" }, civic: { law: 3 } };
  const revived = reviveLedger(s);
  assert.ok(revived);
  assert.equal(revived!.industry!.adoption.office, 0);
  assert.equal(revived!.industry!.adoption.food, 1);
  assert.equal(revived!.industry!.stance.office, "neutral");
  assert.equal(revived!.industry!.civic.law, "hold");
  const next = advance(revived!);
  assert.ok(Number.isFinite(next.treasury));
});

test("Step C: machine output per machine rises gradually with the deep rollout, no jump at deep start", () => {
  // Drop-in AI alone: about two workers' worth. Fully deep: ten.
  assert.equal(industryMachineOutput(0.3, 0, "office"), FIRM_AI_OUTPUT);
  const full = industryMachineOutput(0.7, 0.7, "office");
  assert.ok(full > 9, `full deep ${full}`);
  // A subsidized early deep start used to count deep/adoption (~1) and jump to ~10 at once.
  const early = industryMachineOutput(0.1, 0.09, "office");
  assert.ok(early < 3.5, `early subsidized deep ${early}`);
  let prev = FIRM_AI_OUTPUT;
  for (let d = 0.02; d <= 0.7; d += 0.02) {
    const now = industryMachineOutput(Math.max(d, 0.1), d, "office");
    assert.ok(now >= prev - 1e-9 && now - prev < 0.3, `step at deep ${d}: ${prev} -> ${now}`);
    prev = now;
  }
});

test("Step C: subsidized office output does not triple in the first decades", () => {
  let s = setIndustryAutomationStance(openingState(), "office", "subsidize");
  const idx = SECTORS.findIndex((x) => x.id === "office");
  const first = s.history[0]?.industries?.[idx]?.[2] ?? 0;
  for (let y = 0; y < 24; y += 1) s = advance(s);
  const row = s.history[s.history.length - 1]!.industries![idx]!;
  const base = first || 200_000_000;
  assert.ok(row[2] < base * 1.6, `office output ${row[2]} vs opening ${base}`);
});

test("Step C: tax, neutral and subsidize reach the deep rollout in that order", () => {
  const deepYear = (mode: "tax" | "neutral" | "subsidize") => {
    let s = setIndustryAutomationStance(openingState(), "office", mode);
    for (let y = 0; y < 120; y += 1) {
      s = advance(s);
      if ((s.industry!.deep.office ?? 0) > 0.005) return s.year;
    }
    return 999;
  };
  const tax = deepYear("tax");
  const neutral = deepYear("neutral");
  const sub = deepYear("subsidize");
  assert.ok(sub < neutral && neutral < tax, `sub ${sub} neutral ${neutral} tax ${tax}`);
  assert.ok(sub >= 12, `subsidized deep should not start in the first years: ${sub}`);
  assert.ok(neutral <= 50, `neutral office deep by year 50: ${neutral}`);
});
