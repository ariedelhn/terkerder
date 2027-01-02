import assert from "node:assert/strict";
import test from "node:test";
import {
  DEFAULT_OIL_SEED,
  OPENING_OIL_MW,
  advance,
  goodsBonusKeep,
  oilMw,
  openingState,
  pollutionIndex,
  pollutionMood,
  setResearch,
  setUtilityAutopilot,
  type Ledger,
} from "./engine.ts";
import { asEnergy, nextOilPrice, oilShare, researchDone, researchDef, type ResearchId } from "./energy.ts";
import { applyPolicy } from "./engine/actions.ts";
import { reviveLedger } from "./storage.ts";

function rich(state: Ledger): Ledger {
  return { ...state, treasury: Math.max(state.treasury, 1_500_000_000) };
}

function withResearch(state: Ledger, ids: ResearchId[]): Ledger {
  const research = { ...state.energy.research };
  for (const id of ids) research[id] = researchDef(id).years;
  return { ...state, energy: { ...state.energy, research } };
}

test("pollution scales with oil MW per resident at constant 100% oil share and drops when oil is retired", () => {
  const base = openingState("census");
  assert.equal(oilMw(base.energy), OPENING_OIL_MW);
  const p4 = pollutionIndex(base);
  assert.equal(oilShare(base.energy), 1);

  // Adding oil plants keeps oil share at 100%, yet pollution rises because oil MW per resident rises.
  const twelveOil: Ledger = {
    ...base,
    energy: {
      ...base.energy,
      fleet: {
        oil: { crew: 0, auto: 12 },
        solar: { crew: 0, auto: 0 },
        tidal: { crew: 0, auto: 0 },
        wind: { crew: 0, auto: 0 },
      },
    },
  };
  assert.equal(oilShare(twelveOil.energy), 1);
  const p12 = pollutionIndex(twelveOil);
  assert.ok(p12 > p4 + 25, `12 auto oil plants should raise pollution noticeably: ${p4} -> ${p12}`);

  // Retiring oil for solar & tidal cleans the air below the census baseline.
  const cleanGrid: Ledger = {
    ...base,
    energy: {
      ...base.energy,
      fleet: {
        oil: { crew: 0, auto: 0 },
        solar: { crew: 0, auto: 8 },
        tidal: { crew: 0, auto: 4 },
        wind: { crew: 0, auto: 0 },
      },
    },
  };
  const pClean = pollutionIndex(cleanGrid);
  assert.ok(pClean < p4 - 20, `clean grid should lower pollution: ${p4} -> ${pClean}`);
  assert.ok(pClean <= 75, `zero oil grid should sit near ~70: ${pClean}`);

  // Air mood: clean air bonus stays capped at +1.2, dirty air hurts up to -3.0.
  assert.equal(pollutionMood(105), 0);
  assert.equal(pollutionMood(50), 1.2);
  assert.ok(Math.abs(pollutionMood(167) - -1.86) < 0.01, `pollution 167 -> ${pollutionMood(167)}`);
  assert.equal(pollutionMood(250), -3);
});

test("cheaper-goods taper leaves low-unemployment and high-support cities untouched, and tapers high joblessness without support", () => {
  // Below thresholds (u <= 8%, youth <= 18%): full bonus kept regardless of support.
  assert.equal(goodsBonusKeep(0.06, 0.15, 0), 1);
  assert.equal(goodsBonusKeep(0.08, 0.18, 0), 1);

  // High income replacement (>= 55%): full bonus kept even under severe unemployment.
  assert.equal(goodsBonusKeep(0.20, 0.35, 0.55), 1);
  assert.equal(goodsBonusKeep(0.25, 0.40, 0.90), 1);

  // High unemployment & youth jobless with low support: heavily tapered.
  const alanY73Keep = goodsBonusKeep(0.134, 0.256, 0.10);
  assert.ok(alanY73Keep > 0.30 && alanY73Keep < 0.45, `expected ~0.37 keep, got ${alanY73Keep}`);

  // Extreme unemployment with zero support: tapered all the way to 0.
  assert.equal(goodsBonusKeep(0.18, 0.30, 0), 0);
});

test("yearly stability breakdown sums to actual stability change and KPI history is saved", () => {
  // Run a mix of calm, high-tax/protest, and automation years to exercise caps, waves, and bounds.
  let s = openingState("census");
  assert.equal(s.stabilityBreakdown, undefined, "opening census has no yearly breakdown");
  assert.equal(typeof s.history[0]!.pollution, "number");
  assert.equal(s.history[0]!.oilMw, OPENING_OIL_MW);
  assert.equal(typeof s.history[0]!.crime, "number");

  for (let i = 0; i < 20; i += 1) {
    if (i === 5) s = applyPolicy(s, "tax", "high");
    if (i === 6) s = applyPolicy(s, "taxPoor", "high");
    if (i === 10) s = applyPolicy(s, "stipend", true);
    const prevStab = s.stability;
    s = advance(s);
    const bd = s.stabilityBreakdown;
    assert.ok(bd, `year ${s.year} should record stabilityBreakdown`);
    assert.equal(bd!.from, prevStab);
    assert.equal(bd!.to, s.stability);
    const partsSum = bd!.parts.reduce((sum, p) => sum + p.value, 0);
    const reconstructed = Math.round((partsSum + bd!.clamp) * 100) / 100 || 0;
    assert.equal(
      reconstructed,
      bd!.to - bd!.from,
      `year ${s.year}: sum(parts)=${partsSum} + clamp=${bd!.clamp} must equal ${bd!.to - bd!.from}`,
    );

    const mark = s.history[s.history.length - 1]!;
    assert.equal(mark.year, s.year);
    assert.equal(typeof mark.pollution, "number");
    assert.equal(typeof mark.oilMw, "number");
    assert.equal(typeof mark.crime, "number");
    assert.equal(typeof mark.incomeReplacement, "number");
    assert.ok(mark.incomeReplacement! >= 0 && mark.incomeReplacement! <= 1);
    assert.deepEqual(mark.stabilityBreakdown, bd);
  }

  // Pace shadow runs do not record breakdown into history.
  if (s.shadow) {
    assert.equal(s.shadow.stabilityBreakdown, undefined);
  }
});

test("older saves without #10 fields or oilSeed load safely via reviveLedger", () => {
  let s = openingState("census");
  s = advance(advance(s));
  const raw = JSON.parse(JSON.stringify(s)) as Record<string, unknown>;
  delete raw.stabilityBreakdown;
  delete raw.incomeReplacement;
  const energyRaw = raw.energy as Record<string, unknown>;
  delete energyRaw.oilSeed;
  const hist = raw.history as Record<string, unknown>[];
  for (const mark of hist) {
    delete mark.pollution;
    delete mark.oilMw;
    delete mark.crime;
    delete mark.incomeReplacement;
    delete mark.stabilityBreakdown;
  }
  const revived = reviveLedger(raw);
  assert.ok(revived, "older save should revive cleanly");
  assert.equal(revived!.stabilityBreakdown, undefined);
  assert.equal(revived!.incomeReplacement, undefined);
  assert.equal(revived!.energy.oilSeed, DEFAULT_OIL_SEED);
  assert.equal(revived!.history[0]!.stabilityBreakdown, undefined);
  const next = advance(revived!);
  assert.ok(next.stabilityBreakdown, "advancing an older save starts recording breakdowns");
});

test("power autopilot auto-queues clean research without overriding player choice, and retires oil safely", () => {
  // 1. Respects player-chosen research ("large" after upkeep).
  let respecting = withResearch(rich(openingState("census")), ["upkeep"]);
  respecting = setResearch(respecting, "large");
  respecting = setUtilityAutopilot(respecting, "power", true);
  respecting = advance(advance(rich(respecting))); // live
  assert.equal(respecting.energy.active, "large", "autopilot must never override player research");

  // 2. When no research is active, power autopilot queues solar -> upkeep -> tidal -> batteries.
  let auto = rich(openingState("census"));
  auto = setUtilityAutopilot(auto, "power", true);
  auto = advance(rich(auto)); // rolling out
  auto = advance(rich(auto)); // goes live and funds solar year 1/3
  assert.equal(auto.energy.research.solar, 1, "power autopilot funded solar research on first live year");
  assert.ok(
    auto.events.some((e) => e.year === auto.year && e.label.includes("Power autopilot funded Solar farms")),
    "chronicle notes autopilot research",
  );

  // Advance until solar, upkeep, tidal finish and oil plants retire.
  let minCover = 99;
  for (let i = 0; i < 18; i += 1) {
    auto = advance(rich(auto));
    minCover = Math.min(minCover, auto.covers?.power ?? 1);
  }
  assert.ok(researchDone(auto.energy, "solar"), "solar finished");
  assert.ok(researchDone(auto.energy, "upkeep"), "upkeep finished");
  assert.ok(researchDone(auto.energy, "tidal"), "tidal finished");
  assert.ok(minCover >= 1, `power cover must never drop below 100%, got ${minCover}`);
  assert.equal(
    auto.energy.fleet.oil.crew + auto.energy.fleet.oil.auto,
    0,
    "all 4 opening oil plants retired once clean capacity covered demand",
  );
});

test("seeded oil prices are deterministic per seed, differ across seeds, stay within 0.6..4, and include shocks", () => {
  const trace = (seed: number, years = 80) => {
    const out = [1];
    let p = 1;
    for (let y = 2; y <= years; y += 1) {
      p = nextOilPrice(p, y, seed);
      out.push(p);
    }
    return out;
  };
  const a1 = trace(42);
  const a2 = trace(42);
  const b = trace(2026);
  assert.deepEqual(a1, a2, "same seed must produce identical price path");
  assert.notDeepEqual(a1, b, "different seeds must produce different price paths");
  for (const p of [...a1, ...b]) {
    assert.ok(p >= 0.6 && p <= 4, `oil price out of bounds: ${p}`);
  }
  // Check that shocks occur over 80 years on at least one of the seeds.
  const hasShock = (path: number[]) =>
    path.some((p, i) => i > 0 && Math.abs(p / path[i - 1]! - 1) > 0.18);
  assert.ok(hasShock(a1) || hasShock(b), "oil market should produce occasional boom/bust shocks");

  // asEnergy keeps valid seed and fills default for missing seed.
  const restored = asEnergy({ oilSeed: 777, oilPrice: 1.5 }, { plants: 4, auto: 0 });
  assert.equal(restored.oilSeed, 777);
  const legacy = asEnergy({ oilPrice: 1.5 }, { plants: 4, auto: 0 });
  assert.equal(legacy.oilSeed, DEFAULT_OIL_SEED);
});
