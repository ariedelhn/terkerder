import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  ARCOLOGY_HOMES,
  FUSION_MW,
  MEGA_DEFS,
  SPIRE_PUBLIC_JOBS,
  applyPolicy,
  asMega,
  cancelMega,
  capacityOf,
  coverOf,
  crewsSummary,
  megaSpec,
  megaUnlocked,
  megaUpkeepBill,
  advance,
  openingState,
  type Ledger,
  serviceDemand,
  stageMega,
} from "./engine.ts";
import {
  ARCOLOGY_SOCIAL_SHARE,
  LOGISTICS_AUTO_FLOOR_BOOST,
  SPIRE_STABILITY,
} from "./engine/mega-buildings.ts";
import { spendGroups, spendGroupsMatch } from "./engine/books-breakdown.ts";
import { buildCityMap } from "./city-map.ts";
import { buildIsoWorld } from "./iso.ts";
import { advisors } from "./advisors.ts";

function makeUnlockedLedger(): Ledger {
  let l = openingState();
  l = applyPolicy(l, "culture", "some");
  l = applyPolicy(l, "worksOffice", "major");
  return {
    ...l,
    population: 145_000,
    treasury: 2_000_000_000,
    energy: {
      ...l.energy,
      research: { ...l.energy.research, large: 99, batteries: 99 },
    },
    industry: {
      ...l.industry!,
      adoption: { ...l.industry!.adoption, transport: 0.45, services: 0.45 },
    },
  };
}

describe("Stage 3 Step 3: Late-game Mega-Buildings", () => {
  it("enforces unlock gates at census start and unlocks when conditions are met", () => {
    const fresh = openingState();
    assert.equal(megaUnlocked("arcology", fresh).unlocked, false);
    assert.equal(megaUnlocked("fusion", fresh).unlocked, false);
    assert.equal(megaUnlocked("logistics", fresh).unlocked, false);
    assert.equal(megaUnlocked("spire", fresh).unlocked, false);

    const ready = makeUnlockedLedger();
    assert.equal(megaUnlocked("arcology", ready).unlocked, true);
    assert.equal(megaUnlocked("fusion", ready).unlocked, true);
    assert.equal(megaUnlocked("logistics", ready).unlocked, true);
    assert.equal(megaUnlocked("spire", ready).unlocked, true);
  });

  it("halves build time and cost when Site machines (housing tech) is live", () => {
    const fresh = openingState();
    const baseArc = megaSpec("arcology", fresh.techs);
    assert.equal(baseArc.years, 5);
    assert.equal(baseArc.totalCost, 260_000_000);
    assert.equal(baseArc.crews, 5);

    const withMachines = {
      ...fresh.techs,
      housing: { ...fresh.techs.housing, on: true, activeYears: 2 },
    };
    const fastArc = megaSpec("arcology", withMachines);
    assert.equal(fastArc.years, 2.5);
    assert.equal(fastArc.totalCost, 130_000_000);
    assert.equal(fastArc.crews, 5);

    const fastFus = megaSpec("fusion", withMachines);
    assert.equal(fastFus.years, 3);
    assert.equal(fastFus.totalCost, 210_000_000);
    assert.equal(fastFus.crews, 6);
  });

  it("stages, charges Build crews, cancels cleanly, and finishes Residential Arcology with +24k homes (40% affordable), 35 MW draw, and vacancy price drops when overbuilt", () => {
    let l = makeUnlockedLedger();
    l = {
      ...l,
      techs: { ...l.techs, housing: { ...l.techs.housing, on: true, activeYears: 2 } },
    };
    l = stageMega(l, "arcology");
    assert.equal(asMega(l.mega).active.length, 1);
    assert.equal(crewsSummary(l).bySource.mega, 5);

    const cancelled = cancelMega(l, "arcology");
    assert.equal(asMega(cancelled.mega).active.length, 0);
    assert.equal(crewsSummary(cancelled).bySource.mega, 0);

    const homesBefore = l.migration.housing;
    const socialBefore = l.migration.socialHousing ?? 0;
    for (let i = 0; i < 5 && asMega(l.mega).active.length > 0; i += 1) {
      l = advance(l);
    }
    assert.equal(asMega(l.mega).built.arcology, 1);
    assert.equal(asMega(l.mega).active.length, 0);
    assert.ok(l.migration.housing >= homesBefore + ARCOLOGY_HOMES - 1500, "Arcology adds +24k homes");
    assert.ok(
      (l.migration.socialHousing ?? 0) >= socialBefore + Math.round(ARCOLOGY_HOMES * ARCOLOGY_SOCIAL_SHARE) - 100,
      "40% of Arcology homes are reserved affordable",
    );
    assert.ok(
      l.events.some((e) => e.label.includes("Residential Arcology")),
      "Chronicle logs Arcology completion",
    );

    const demandWith = serviceDemand("power", l.population, 60_000, l.year, 0, l.mega);
    const demandWithout = serviceDemand("power", l.population, 60_000, l.year, 0, null);
    assert.equal(demandWith - demandWithout, 35);

    const overbuilt = {
      ...l,
      population: 120_000,
      migration: { ...l.migration, housing: 195_000, price: 120 },
    };
    const nextOverbuilt = advance(overbuilt);
    assert.ok(
      (nextOverbuilt.migration.price ?? 120) < 120,
      "Arcology overbuild triggers vacancy home price drop",
    );
  });

  it("completes Fusion Core for +380 MW clean firm power and energy autopilot accounts for built and in-flight Fusion MW", () => {
    let l = makeUnlockedLedger();
    l = {
      ...l,
      techs: { ...l.techs, housing: { ...l.techs.housing, on: true, activeYears: 2 } },
      utilitiesAuto: {
        ...l.utilitiesAuto!,
        power: { ...l.utilitiesAuto!.power, choice: "auto" as const, phase: "on" as const },
      },
    };
    l = stageMega(l, "fusion");
    // Advance 1 year while Fusion is in-flight: autopilot sees 380 MW incoming and should NOT start redundant power builds
    const year1 = advance(l);
    const autoPowerStarted = (year1.projects ?? []).filter((p) => p.kind === "power" && p.auto);
    assert.equal(
      autoPowerStarted.length,
      0,
      "Autopilot accounts for in-flight Fusion Core 380 MW and avoids redundant power builds",
    );

    let done = year1;
    for (let i = 0; i < 5 && asMega(done.mega).active.length > 0; i += 1) {
      done = advance(done);
    }
    assert.equal(asMega(done.mega).built.fusion, 1);
    const capWith = capacityOf("power", done.works, done.energy, done.mega);
    const capWithout = capacityOf("power", done.works, done.energy, null);
    assert.equal(capWith - capWithout, FUSION_MW);
    const cover = coverOf(done.population, 60_000, done.works, done.year, 0, done.energy, done.mega);
    assert.ok(cover.power > 1);
  });

  it("applies Automated Logistics Hub +8% supply efficiency and +8 pts automation floor, and idles output when demand is weak", () => {
    let l = makeUnlockedLedger();
    l = {
      ...l,
      mega: {
        built: { arcology: 0, fusion: 0, logistics: 1, spire: 0 },
        active: [],
      },
    };
    const next = advance(l);
    const transport = next.sectors.find((s) => s.id === "transport")!;
    const services = next.sectors.find((s) => s.id === "services")!;
    assert.ok(transport.automatons > 0, "Transport automation floor active");
    assert.ok(services.automatons > 0, "Services automation floor active");
    assert.equal(LOGISTICS_AUTO_FLOOR_BOOST, 0.08);

    let weak = applyPolicy(l, "tax", "high");
    weak = applyPolicy(weak, "taxRich", "high");
    weak = applyPolicy(weak, "taxPoor", "high");
    weak = applyPolicy(weak, "dividend", false);
    const weakNext = advance(weak);
    assert.ok(weakNext.demand != null, "Demand book is computed");
    assert.ok(
      weakNext.demand!.soldShare <= 1,
      "Supply efficiency boost cannot exceed demand when buyers are weak",
    );
  });

  it("runs Civic Commons Spire with +1.2/yr stability & 600 public jobs when Culture is on, and pauses bonuses at 50% upkeep when Culture lapses", () => {
    const base = makeUnlockedLedger();
    const withSpire = {
      ...base,
      mega: { built: { arcology: 0, fusion: 0, logistics: 0, spire: 1 }, active: [] },
    };
    assert.equal(megaUpkeepBill(withSpire.mega, withSpire.policies, false), MEGA_DEFS.spire.upkeep);

    const noCulture = applyPolicy(withSpire, "culture", "off");
    assert.equal(
      megaUpkeepBill(noCulture.mega, noCulture.policies, false),
      Math.round(MEGA_DEFS.spire.upkeep * 0.5),
      "Lapsed Culture & Leisure still pays 50% Spire upkeep",
    );

    const healthyBase = applyPolicy(openingState(), "culture", "some");
    const healthySpire = { ...healthyBase, mega: withSpire.mega };
    const nextActive = advance(healthySpire);
    const nextBase = advance(healthyBase);
    assert.ok(
      nextActive.stability > nextBase.stability,
      `Active Spire boosts yearly stability (${nextActive.stability} vs ${nextBase.stability})`,
    );
    assert.equal(SPIRE_STABILITY, 1.2);
    assert.equal(SPIRE_PUBLIC_JOBS, 600);
  });

  it("keeps Books spendGroupsMatch exact with megaUpkeep and loads older saves without mega field", () => {
    let l = makeUnlockedLedger();
    l = {
      ...l,
      mega: { built: { arcology: 1, fusion: 1, logistics: 1, spire: 1 }, active: [] },
    };
    const next = advance(l);
    assert.ok((next.spend.megaUpkeep ?? 0) > 0, "megaUpkeep recorded in ledger.spend");
    assert.ok(spendGroups(next.spend).utilities >= (next.spend.megaUpkeep ?? 0));
    assert.equal(spendGroupsMatch(next.spend), true);

    const oldSave = { ...openingState() } as Record<string, unknown>;
    delete oldSave.mega;
    const advancedOld = advance(oldSave as unknown as ReturnType<typeof openingState>);
    assert.equal(advancedOld.year, 2);
    assert.equal(asMega(advancedOld.mega).built.arcology, 0);
  });

  it("places mega-buildings on fixed 16x16 map slots with distinct iso structures and zero street collisions", () => {
    let l = makeUnlockedLedger();
    l = {
      ...l,
      mega: { built: { arcology: 1, fusion: 1, logistics: 1, spire: 1 }, active: [] },
    };
    const map = buildCityMap(l);
    assert.equal(map.tiles.length, 256, "Map stays strictly 16x16 (256 tiles)");
    assert.equal(map.tiles.filter((t) => t.kind === "arcology").length, 4);
    assert.equal(map.tiles.filter((t) => t.kind === "fusion").length, 4);
    assert.equal(map.tiles.filter((t) => t.kind === "logistics").length, 2);
    assert.equal(map.tiles.filter((t) => t.kind === "spire").length, 2);

    const world = buildIsoWorld(map);
    for (const kind of ["arcology", "fusion", "logistics", "spire"] as const) {
      const structs = world.structures.filter((s) => s.kind === kind);
      assert.ok(structs.length > 0, `Iso world renders ${kind} structures`);
      for (const s of structs) {
        for (let dy = 0; dy < s.size; dy += 1) {
          for (let dx = 0; dx < s.size; dx += 1) {
            const cell = world.cells[(s.wy + dy) * world.size + (s.wx + dx)];
            assert.notEqual(cell, "road", `${kind} never sits on a street`);
            assert.notEqual(cell, "bridge", `${kind} never sits on a bridge`);
          }
        }
      }
    }

    const adv = advisors(l);
    assert.ok(adv.length > 0);
  });
});
