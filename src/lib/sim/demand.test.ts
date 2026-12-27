import assert from "node:assert/strict";
import test from "node:test";
import {
  advance,
  applyPolicy,
  computeDemand,
  openingState,
  profitPriceFactor,
  spendingPower,
  DEMAND_MODEL,
  PRICE_WAGE_PROFIT_CAP,
  SECTORS,
  type Ledger,
} from "./engine.ts";
import { reviveLedger } from "./storage.ts";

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

function run(state: Ledger, years: number): Ledger {
  let next = state;
  for (let i = 0; i < years; i += 1) next = advance(next);
  return next;
}

test("opening and low-automation years sell essentially everything", () => {
  const open = openingState();
  assert.equal(open.demand?.soldShare, 1);
  assert.equal(open.demand?.spendPower, 1);
  assert.ok(open.history?.every((mark) => mark.demand == null || mark.demand[1] === 1));

  let state = open;
  for (let year = 2; year <= 9; year += 1) {
    state = advance(state);
    assert.ok((state.demand?.soldShare ?? 0) >= 0.98, `year ${state.year} sold ${state.demand?.soldShare}`);
    assert.ok((state.demand?.spendPower ?? 0) >= 0.9, `year ${state.year} power ${state.demand?.spendPower}`);
    for (const row of state.demand?.sectors ?? []) {
      assert.ok(row.soldShare >= 0.97, `year ${state.year} ${row.id} sold ${row.soldShare}`);
    }
    const mark = state.history?.at(-1);
    assert.ok(mark?.demand, `year ${state.year} history demand missing`);
    assert.equal(mark?.demand?.length, 3 + SECTORS.length);
  }
});

test("replacing workers without replacing income lowers spending power, sales, profit and profit tax", () => {
  const automated = forceDeep(openingState(), ["transport", "food", "services", "office"], 0.6);
  const bare = run(automated, 4);
  const supported = run(
    applyPolicy(
      applyPolicy(applyPolicy(automated, "stipend", true), "dividend", true),
      "ownership",
      "citizens",
    ),
    4,
  );
  assert.ok(
    (bare.demand?.spendPower ?? 1) < (supported.demand?.spendPower ?? 0),
    `bare power ${bare.demand?.spendPower} vs supported ${supported.demand?.spendPower}`,
  );
  assert.ok(
    (bare.demand?.soldShare ?? 1) < (supported.demand?.soldShare ?? 0) + 0.02,
    `bare sold ${bare.demand?.soldShare} vs supported ${supported.demand?.soldShare}`,
  );
  assert.ok(bare.profit < supported.profit, `bare profit ${bare.profit} vs supported ${supported.profit}`);
  assert.ok(
    bare.taxRevenue < supported.taxRevenue,
    `bare tax ${bare.taxRevenue} vs supported ${supported.taxRevenue}`,
  );
  assert.ok((bare.demand?.spendPower ?? 1) < 0.85, `unsupported spending power ${bare.demand?.spendPower}`);
});

test("restoring citizen income lifts spending power and sales", () => {
  const supply = SECTORS.map((def) => ({
    id: def.id,
    supply: def.baseSlots * 3,
    humans: def.baseSlots * 0.4,
    machines: def.baseSlots * 0.6,
  }));
  const poor = computeDemand({ sectors: supply, population: 72_000, spendPower: 0.5 });
  const rich = computeDemand({ sectors: supply, population: 72_000, spendPower: 1.2 });
  assert.ok(rich.spendPower > poor.spendPower);
  assert.ok(rich.soldShare > poor.soldShare, `rich sold ${rich.soldShare} vs poor ${poor.soldShare}`);
  const officePoor = poor.sectors.find((row) => row.id === "office")!;
  const officeRich = rich.sectors.find((row) => row.id === "office")!;
  assert.ok(officeRich.demand > officePoor.demand);
  assert.ok(officeRich.realized > officePoor.realized);
});

test("exports are capped by sector and housing exports nothing", () => {
  assert.equal(DEMAND_MODEL.housing.exportCap, 0);
  assert.ok(DEMAND_MODEL.office.exportCap > DEMAND_MODEL.food.exportCap);
  assert.ok(DEMAND_MODEL.office.exportCap > DEMAND_MODEL.energy.exportCap);
  assert.ok(DEMAND_MODEL.office.exportPrice >= 0.6 && DEMAND_MODEL.office.exportPrice <= 0.65);

  const supply = SECTORS.map((def) => ({
    id: def.id,
    supply: def.baseSlots * 8,
    humans: def.baseSlots * 0.2,
    machines: def.baseSlots * 0.8,
  }));
  const book = computeDemand({ sectors: supply, population: 72_000, spendPower: 1 });
  const housing = book.sectors.find((row) => row.id === "housing")!;
  const food = book.sectors.find((row) => row.id === "food")!;
  const energy = book.sectors.find((row) => row.id === "energy")!;
  const office = book.sectors.find((row) => row.id === "office")!;
  assert.equal(housing.exported, 0);
  assert.ok(housing.unsold > 0);
  assert.ok(office.exported > food.exported);
  assert.ok(office.exported > energy.exported);
  assert.ok(office.exported <= DEMAND_MODEL.office.exportCap * office.demand + 1e-6);
  assert.ok(food.exported <= DEMAND_MODEL.food.exportCap * food.demand + 1e-6);
  assert.ok(office.unsold > 0, "surplus beyond the export cap stays unsold");
  assert.ok(office.realized < office.soldLocal + office.exported, "exports and glut sell below the local price");
});

test("city services do not book surplus machine output as profit", () => {
  const supply = SECTORS.map((def) => ({
    id: def.id,
    supply: def.baseSlots * (DEMAND_MODEL[def.id].civic ? 4 : 1),
    humans: def.baseSlots * 0.3,
    machines: def.baseSlots * 0.7,
  }));
  const book = computeDemand({ sectors: supply, population: 72_000, spendPower: 1 });
  for (const id of ["government", "health", "education", "law"] as const) {
    const row = book.sectors.find((item) => item.id === id)!;
    assert.equal(row.exported, 0, `${id} exported`);
    assert.ok(row.unsold > 0, `${id} surplus should stay unsold`);
    assert.ok(row.realized < row.supply, `${id} realized ${row.realized} supply ${row.supply}`);
    assert.ok(row.soldShare < 1, `${id} sold share ${row.soldShare}`);
  }
});

test("price/wage profit multiplier is capped at 1.5", () => {
  assert.equal(PRICE_WAGE_PROFIT_CAP, 1.5);
  assert.equal(profitPriceFactor(100, 1), 1);
  assert.equal(profitPriceFactor(400, 1), 1.5);
  assert.equal(profitPriceFactor(1_000_000, 1), 1.5);
  assert.ok(profitPriceFactor(50, 1) < 1);
  assert.equal(profitPriceFactor(Number.NaN, 1), 1);
});

test("legacy saves without demand read as normal demand", () => {
  const fresh = openingState();
  const legacy = JSON.parse(JSON.stringify(fresh)) as Record<string, unknown>;
  delete legacy.demand;
  if (Array.isArray(legacy.history)) {
    for (const mark of legacy.history as Record<string, unknown>[]) delete mark.demand;
  }
  const revived = reviveLedger(legacy);
  assert.ok(revived, "legacy save revived");
  assert.equal(revived.demand?.spendPower, 1);
  assert.equal(revived.demand?.soldShare, 1);
  assert.ok(revived.demand?.sectors.every((row) => row.soldShare === 1));
  const next = advance(revived);
  assert.ok(Number.isFinite(next.treasury));
  assert.ok((next.demand?.soldShare ?? 0) > 0.9);
  assert.ok(next.history?.at(-1)?.demand, "advanced legacy save records demand history");
});

test("spending power stays finite and bounded for damaged books", () => {
  assert.equal(spendingPower(null), 1);
  assert.equal(
    spendingPower({
      sectors: [],
      population: 0,
      priceIndex: 0,
    }),
    1,
  );
  const broken = computeDemand({
    sectors: [{ id: "office", supply: Number.NaN }],
    population: Number.NaN,
    spendPower: Number.NaN,
  });
  assert.ok(Number.isFinite(broken.soldShare));
  assert.ok(broken.soldShare >= 0 && broken.soldShare <= 1);
  assert.ok(broken.sectors.every((row) => Number.isFinite(row.realized) && Number.isFinite(row.soldShare)));
});
