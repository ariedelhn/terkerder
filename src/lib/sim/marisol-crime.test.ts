import test from "node:test";
import assert from "node:assert/strict";
import { openingState, advance } from "./engine.ts";
import { buildAdvisorSystemPrompt, buildCitySnapshot, crimeDetailOf } from "./advisor-ai.ts";
import { crimeWarningTip, stabilityAdvice } from "./advisors.ts";
import { linkifyAdvisorTip } from "./advisor-tip-links.ts";

function cityWithCrimeSpike() {
  let l = openingState();
  for (let i = 0; i < 24; i++) l = advance(l);
  const history = l.history.map((m, i) => ({ ...m, crime: 8 + (i % 5) * 3 }));
  return { ...l, history, crime: 60 };
}

test("snapshot carries current crime, recent trend, earlier record, and police", () => {
  const l = cityWithCrimeSpike();
  const snap = buildCitySnapshot(l);
  const d = snap.environmentAndOrder.crimeDetail;
  assert.equal(snap.environmentAndOrder.crime, 60);
  assert.equal(d.now, 60);
  assert.ok(d.recent.length >= 3);
  assert.ok((d.earlierMax ?? 99) <= 21);
  assert.equal(d.spike, true);
  assert.equal(d.hurtingStability, true);
  assert.ok(["low", "normal", "strong"].includes(snap.environmentAndOrder.police));
  assert.ok(snap.environmentAndOrder.stabilityRecent.length > 0);
  assert.equal(crimeDetailOf(openingState()).spike, false);
});

test("Marisol is told to open with alarming changes in her lane; others may flag a cross-lane alarm", () => {
  const l = cityWithCrimeSpike();
  const m = buildAdvisorSystemPrompt("stability", l);
  assert.match(m, /MARISOL'S WATCH/);
  assert.match(m, /OPEN your reply/);
  assert.match(m, /crimeDetail/);
  const f = buildAdvisorSystemPrompt("treasury", l);
  assert.doesNotMatch(f, /MARISOL'S WATCH/);
  assert.match(f, /CRITICAL ALARMS/);
  assert.match(f, /Ask Marisol/);
});

test("rule-based Marisol warns about a crime spike and links police and the crime chart", () => {
  const l = cityWithCrimeSpike();
  const tip = crimeWarningTip(l);
  assert.ok(tip);
  assert.match(tip!.text, /Crime is at 60/);
  const a = stabilityAdvice(l);
  assert.match(a.tips[0]!, /Crime is at 60/);
  assert.ok(a.tips.length <= 2);
  assert.notEqual(a.status, "calm");
  const linked = linkifyAdvisorTip(a.tips[0]!);
  assert.match(linked, /go:charts\.crime/);
  if (/Police/.test(a.tips[0]!)) assert.match(linked, /go:policy\.police/);
});

test("rule-based Marisol stays quiet about crime when it is low", () => {
  const l = { ...cityWithCrimeSpike(), crime: 12 };
  assert.equal(crimeWarningTip(l), null);
});
