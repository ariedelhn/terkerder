import assert from "node:assert/strict";
import test from "node:test";
import {
  advance,
  openingState,
  stepCutback,
  asCutback,
  cutbackAiPace,
  cutbackSupply,
  cutbackNote,
  cuttingSectors,
  CUTBACK_MIN_USE,
  type Ledger,
  type DemandBook,
} from "./engine.ts";
import { demandBadge } from "./demand-view.ts";
import { reviveLedger } from "./storage.ts";

function run(state: Ledger, years: number): Ledger {
  let next = state;
  for (let i = 0; i < years; i += 1) next = advance(next);
  return next;
}

/** Automated private industry with weak buyers: firms' machines make more than sells. */
function glutCity(years = 40): Ledger {
  let s = openingState();
  const industry = s.industry!;
  const adoption = { ...industry.adoption };
  const deep = { ...industry.deep };
  for (const id of ["services", "office", "transport", "food"] as const) {
    adoption[id] = 0.5;
    deep[id] = 0.3;
  }
  s = { ...s, industry: { ...industry, adoption, deep } };
  return run(s, years);
}

function bookWith(sold: number, unsoldShare: number): DemandBook {
  const base = openingState().demand!;
  return {
    ...base,
    sectors: base.sectors.map((row) => ({
      ...row,
      supply: 100,
      demand: 100 * sold,
      soldLocal: 100 * (1 - unsoldShare) * (sold < 1 ? 1 : 1),
      exported: 0,
      unsold: 100 * unsoldShare,
      realized: 100 * sold,
      soldShare: sold,
    })),
  };
}

test("no cutbacks in the opening years while everything sells", () => {
  const s = run(openingState(), 5);
  for (const row of Object.values(s.cutback ?? {})) {
    assert.equal(row!.use, 1);
    assert.equal(row!.jobs, 1);
  }
  assert.equal(cuttingSectors(s.cutback).length, 0);
});

test("a lasting glut makes firms cut output over a few years, machines first", () => {
  const glut = bookWith(0.5, 0.4);
  let book = asCutback(undefined);
  const uses: number[] = [];
  const jobs: number[] = [];
  for (let y = 0; y < 6; y += 1) {
    book = stepCutback(book, glut, true);
    uses.push(book.services!.use);
    jobs.push(book.services!.jobs);
  }
  // First planned year reacts to the first glut year: output starts falling.
  assert.ok(uses[0]! < 1, "cuts after a glut year");
  assert.equal(jobs[0], 1, "first glut year: hiring freeze only, no job cut yet");
  assert.ok(uses[2]! < uses[0]!, "keeps cutting while the glut lasts");
  assert.ok(jobs[2]! < 1, "layoffs once the glut lasts");
  assert.ok(jobs[5]! >= 1 - 0.35 - 1e-9, "job cut capped");
  assert.ok(uses[5]! >= CUTBACK_MIN_USE - 1e-9, "capacity use floored");
  // Gentle: not all the way in one year.
  assert.ok(uses[0]! > 0.6, "first cut is partial, got " + uses[0]);
});

test("when buyers return, output and hiring recover with a lag and never above full", () => {
  const glut = bookWith(0.5, 0.4);
  let book = asCutback(undefined);
  for (let y = 0; y < 6; y += 1) book = stepCutback(book, glut, true);
  const lowUse = book.services!.use;
  const lowJobs = book.services!.jobs;
  const full = bookWith(1, 0);
  book = stepCutback(book, full, true);
  assert.ok(book.services!.use > lowUse, "starts recovering");
  assert.ok(book.services!.use < 1, "recovery lags");
  assert.ok(book.services!.jobs >= lowJobs);
  for (let y = 0; y < 12; y += 1) book = stepCutback(book, full, true);
  assert.ok(book.services!.use > 0.99);
  assert.ok(book.services!.jobs > 0.99);
  assert.ok(book.services!.use <= 1 && book.services!.jobs <= 1);
});

test("city services never cut back, and weak orders slow firm AI", () => {
  const glut = bookWith(0.5, 0.4);
  let book = asCutback(undefined);
  for (let y = 0; y < 4; y += 1) book = stepCutback(book, glut, true);
  assert.equal(book.government, undefined);
  assert.equal(book.law, undefined);
  assert.ok(cutbackAiPace(book, "services") < 1);
  assert.equal(cutbackAiPace(book, "health"), 1);
  assert.equal(cutbackAiPace(undefined, "services"), 1);
});

test("idle machines keep their installed count and stop counting as supply", () => {
  const glut = bookWith(0.5, 0.4);
  let book = asCutback(undefined);
  for (let y = 0; y < 6; y += 1) book = stepCutback(book, glut, true);
  const out = cutbackSupply(book, [
    { id: "services", employed: 800, automatons: 400, machineEach: 3, protestCut: 0 },
    { id: "health", employed: 500, automatons: 100, machineEach: 3, protestCut: 0 },
  ]);
  const services = out.supply.find((r) => r.id === "services")!;
  const jobs = book.services!.jobs;
  assert.ok(Math.abs(services.machines - 400 / jobs) < 1e-6, "installed machines restored");
  assert.ok(services.supply < 800 + (400 / jobs) * 3, "idle machines lower supply");
  assert.ok(services.supply >= 800 - 1e-9, "workers still produce");
  assert.ok(out.book.services!.idle > 0.02);
  const health = out.supply.find((r) => r.id === "health")!;
  assert.equal(health.supply, 500 + 300);
});

test("a glut city cuts output, shows it on the sector card, and explains it", () => {
  const s = glutCity(45);
  const cutting = cuttingSectors(s.cutback);
  assert.ok(cutting.length > 0, "some private industry is cutting output");
  const badge = demandBadge(s.demand!, cutting[0]!.id, s.cutback);
  assert.match(badge.text, /cutting output · idle \d+%/);
  const note = cutbackNote(s.cutback);
  assert.ok(note && /cutting output because people can't afford/.test(note));
  assert.ok(!/\b(he|she|his|her)\b/i.test(note!));
  const civic = demandBadge(s.demand!, "health", s.cutback);
  assert.doesNotMatch(civic.text, /cutting/);
});

test("old saves without cutback load and continue at full output", () => {
  const s = run(openingState(), 3);
  const saved = JSON.parse(JSON.stringify(s)) as Record<string, unknown>;
  delete saved.cutback;
  const revived = reviveLedger(saved);
  assert.ok(revived);
  const next = advance(revived!);
  assert.ok(Number.isFinite(next.treasury));
  assert.ok(next.cutback);
  const damaged = reviveLedger({ ...saved, cutback: { services: { use: "x", jobs: -4 } } });
  assert.ok(damaged);
  assert.ok(Number.isFinite(advance(damaged!).unemployment));
});
