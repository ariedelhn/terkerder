import test from "node:test";
import assert from "node:assert/strict";
import {
  advance,
  applyPolicy,
  dividendAmountOf,
  healthSurcharge,
  livingBasket,
  openingState,
  overpayInflation,
  stipendAmountOf,
  supportViewOf,
  yearInflation,
  type Ledger,
} from "./engine.ts";
import { loadLedger, saveLedger } from "./storage.ts";

const close = (a: number, b: number, tol = 1) =>
  assert.ok(Math.abs(a - b) <= tol, `${a} is not within ${tol} of ${b}`);

test("cost-of-living basket is 16,000 at the census, split 40/25/15/10/10", () => {
  const b = livingBasket({});
  close(b.total, 16_000, 0.01);
  const by = Object.fromEntries(b.parts.map((p) => [p.key, p.amount]));
  close(by.housing!, 6_400, 0.01);
  close(by.food!, 4_000, 0.01);
  close(by.transport!, 2_400, 0.01);
  close(by.recreation!, 1_600, 0.01);
  close(by.healthcare!, 1_600, 0.01);
  const open = openingState();
  close(supportViewOf(open).basket.total, 16_000, 50);
  assert.ok(open.history[0]!.livingBasket! > 15_900 && open.history[0]!.livingBasket! < 16_100);
});

test("basket follows home prices, shortages, oil, goods and pollution", () => {
  assert.ok(livingBasket({ homePrice: 150 }).total > 16_000 + 3_000);
  assert.ok(livingBasket({ bracketPain: 0.1 }).total > livingBasket({}).total);
  // Shortage squeeze is capped at +20% of housing.
  close(livingBasket({ bracketPain: 5 }).parts[0]!.amount, 6_400 * 1.2, 0.01);
  assert.ok(livingBasket({ oilPrice: 2 }).parts[1]!.amount > 4_000);
  close(livingBasket({ oilPrice: 10 }).parts[2]!.amount, 2_400 * 1.25, 0.01);
  assert.ok(livingBasket({ goods: 0.7 }).parts[3]!.amount < 1_600);
  // Pollution 155: healthcare +44%; clean air 72: -10%.
  close(livingBasket({ pollution: 155 }).parts[4]!.amount, 2_304, 0.01);
  close(livingBasket({ pollution: 72 }).parts[4]!.amount, 1_440, 0.01);
});

test("pollution adds up to 12% to city clinic and public health costs", () => {
  assert.equal(healthSurcharge(100), 0);
  assert.equal(healthSurcharge(105), 0);
  close(healthSurcharge(155), 0.09, 1e-9);
  assert.equal(healthSurcharge(400), 0.12);
  let dirty: Ledger = openingState();
  let clean: Ledger = openingState();
  for (let y = 0; y < 3; y++) {
    dirty = advance(dirty);
    clean = advance(clean);
  }
  assert.ok(dirty.spend.standing > 0 && clean.spend.standing > 0);
});

test("overpaying adds inflation in proportion, capped at +3.5% a year", () => {
  assert.equal(overpayInflation(0.8), 0);
  assert.equal(overpayInflation(1), 0);
  close(overpayInflation(1.5), 0.02, 1e-9);
  close(overpayInflation(1.875), 0.035, 1e-9);
  assert.equal(overpayInflation(3), 0.035);
  const base = {
    prevInflation: 0.02,
    unemployment: 0.05,
    covers: { power: 1, water: 1, waste: 1 },
    goodsRatio: 1,
    prevGoodsRatio: 1,
    gdp: 1_000_000_000,
    deficit: 0,
    transfers: 0,
    moneyFinancing: 0,
  };
  close(yearInflation({ ...base, supportRatio: 1.5 }) - yearInflation(base), 0.02, 1e-9);
  assert.equal(yearInflation({ ...base, supportRatio: 0.5 }), yearInflation(base));
});

test("player-set stipend and dividend amounts drive spending; defaults match the old fixed amounts", () => {
  let s: Ledger = openingState();
  s = applyPolicy(s, "stipend", true);
  s = applyPolicy(s, "dividend", true);
  assert.equal(stipendAmountOf(s.policies), 11_000);
  assert.equal(dividendAmountOf(s.policies), 1_200);
  const standard = advance(s);

  let big: Ledger = openingState();
  big = applyPolicy(big, "stipendAmount", 22_000);
  big = applyPolicy(big, "dividendAmount", 6_000);
  assert.equal(big.policies.stipend, true);
  assert.equal(big.policies.dividend, true);
  const generous = advance(big);
  // Step 3 welfare trap: a generous stipend pulls people out of the workforce, so fewer people are
  // unemployed and draw it. The bill still rises clearly, just not by the full 2x of the amount.
  assert.ok(generous.spend.stipend > standard.spend.stipend * 1.4);
  const perHead = (x: Ledger) => x.spend.stipend / Math.max(1, x.laborForce - x.employed);
  assert.ok(perHead(generous) > perHead(standard) * 1.9, "per unemployed person, generous pays about 2x");
  assert.ok(generous.spend.dividend > standard.spend.dividend * 4.5);

  let off: Ledger = applyPolicy(big, "stipendAmount", 0);
  off = applyPolicy(off, "dividendAmount", 0);
  assert.equal(off.policies.stipend, false);
  const none = advance(off);
  assert.equal(none.spend.stipend, 0);
  assert.equal(none.spend.dividend, 0);

  // Turning the stipend back on after setting it to 0 restores the standard amount.
  const back = applyPolicy(off, "stipend", true);
  assert.equal(stipendAmountOf(back.policies), 11_000);
});

test("support above the cost of living buys no extra stability but raises inflation", () => {
  const run = (stipend: number, dividend: number) => {
    let s: Ledger = openingState();
    s = applyPolicy(s, "gates", "open");
    s = applyPolicy(s, "stipendAmount", stipend);
    s = applyPolicy(s, "dividendAmount", dividend);
    for (let y = 0; y < 12; y++) s = advance(s);
    return s;
  };
  const standard = run(11_000, 1_200);
  const generous = run(22_000, 6_000);
  assert.ok(generous.inflation > standard.inflation, `${generous.inflation} vs ${standard.inflation}`);
  assert.ok(generous.treasury < standard.treasury);
});

test("old saves load with the old fixed stipend and dividend; saved amounts survive", () => {
  const store = new Map<string, string>();
  (globalThis as unknown as { localStorage: unknown }).localStorage = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
    removeItem: (k: string) => void store.delete(k),
  };
  let s: Ledger = openingState();
  s = applyPolicy(s, "stipend", true);
  for (let y = 0; y < 3; y++) s = advance(s);
  const old = JSON.parse(JSON.stringify(s));
  delete old.policies.stipendAmount;
  delete old.policies.dividendAmount;
  delete old.livingBasket;
  store.set("vesper-ledger-v1", JSON.stringify(old));
  const loaded = loadLedger();
  assert.ok(loaded);
  assert.equal(loaded!.policies.stipendAmount, undefined);
  assert.equal(stipendAmountOf(loaded!.policies), 11_000);
  assert.equal(dividendAmountOf(loaded!.policies), 0);
  const next = advance(loaded!);
  assert.ok(next.livingBasket! > 10_000);

  let custom: Ledger = applyPolicy(s, "stipendAmount", 15_000);
  saveLedger(custom);
  const again = loadLedger();
  assert.equal(again!.policies.stipendAmount, 15_000);
  custom = applyPolicy(custom, "stipendAmount", -5);
  assert.equal(custom.policies.stipendAmount, 0);
});
