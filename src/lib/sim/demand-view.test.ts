import assert from "node:assert/strict";
import test from "node:test";
import { advance, openingState, SECTORS, type Ledger } from "./engine.ts";
import {
  demandBadge,
  demandChartRows,
  demandHint,
  demandOf,
  privateSoldShare,
  soldTone,
} from "./demand-view.ts";
import { robotAdvice, treasuryAdvice } from "./advisors.ts";

function forceDeep(state: Ledger, ids: readonly string[], share = 1): Ledger {
  const industry = state.industry!;
  const adoption = { ...industry.adoption };
  const deep = { ...industry.deep };
  const techs = { ...state.techs };
  for (const id of ids) {
    adoption[id as keyof typeof adoption] = Math.max(adoption[id as keyof typeof adoption] ?? 0, share);
    deep[id as keyof typeof deep] = Math.max(deep[id as keyof typeof deep] ?? 0, share);
    techs[id as keyof typeof techs] = { on: true, activeYears: 3 };
  }
  return { ...state, techs, industry: { ...industry, adoption, deep } };
}

test("opening demand badges read Sold 100% and city services read City service", () => {
  const open = advance(openingState());
  const book = demandOf(open);
  for (const sector of SECTORS) {
    const badge = demandBadge(book, sector.id);
    if (["government", "health", "education", "law"].includes(sector.id)) {
      assert.match(badge.text, /^City service/);
      assert.equal(badge.tone, "civic");
    } else {
      assert.match(badge.text, /^Sold \d+%$/);
      assert.equal(badge.tone, "ok");
    }
  }
  assert.equal(privateSoldShare(book), 1);
});

test("deep automation lowers the Sold badge and names unsold surplus", () => {
  let state = forceDeep(openingState(), ["transport", "office"], 0.6);
  for (let i = 0; i < 3; i += 1) state = advance(state);
  const book = demandOf(state);
  const office = demandBadge(book, "office");
  assert.ok(office.tone !== "ok", office.text);
  assert.match(office.text, /unsold surplus|discounted/);
  assert.ok(privateSoldShare(book) < 0.95);
  assert.match(demandHint(book), /unsold|discount/);
});

test("sold tone thresholds", () => {
  assert.equal(soldTone(1), "ok");
  assert.equal(soldTone(0.9), "warn");
  assert.equal(soldTone(0.5), "bad");
});

test("demand chart rows skip years saved before demand curves", () => {
  const rows = demandChartRows([
    { year: 1 },
    { year: 2, demand: [0.8, 0.7, 0.75, 0.9, 0.6, 0.9, 0.9, 0.8, 0.3, 0.4, 0.3, 0.5, 0.5] },
  ]);
  assert.equal(rows[0]!.power, null);
  assert.equal(rows[1]!.power, 80);
  assert.ok(rows[1]!.sold != null && rows[1]!.sold > 0 && rows[1]!.sold < 100);
});

test("Mara Quill and Bolt mention weak demand when surplus goes unsold", () => {
  let state = forceDeep(openingState(), ["transport", "food", "services", "office"], 0.6);
  for (let i = 0; i < 4; i += 1) state = advance(state);
  const mara = treasuryAdvice(state);
  const bolt = robotAdvice(state);
  assert.ok(mara.tips.length <= 2);
  assert.ok(bolt.tips.length <= 2);
  assert.ok(mara.tips.some((tip) => /spending power|sold/.test(tip)), mara.tips.join(" | "));
  assert.ok(bolt.tips.some((tip) => /buyers took|sold/.test(tip)), bolt.tips.join(" | "));
});
