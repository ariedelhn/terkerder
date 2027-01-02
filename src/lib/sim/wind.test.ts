import assert from "node:assert/strict";
import test from "node:test";
import {
  advance,
  capacityOf,
  openingState,
  stagePower,
  projectSpec,
  type Ledger,
} from "./engine.ts";
import {
  MAX_TIDAL,
  MAX_WIND,
  POWER_TYPES,
  RESEARCH,
  SOLAR_FIRM,
  WIND_FIRM,
  WIND_FIRM_BATTERY,
  asEnergy,
  kindUnlocked,
  plantCrew,
  plantMw,
  plantUpkeep,
  powerJobs,
  researchOpen,
  stageRoom,
  windCount,
  type ResearchId,
} from "./energy.ts";
import { buildCityMap, MAP_SIZE } from "./city-map.ts";
import { planStructures } from "./iso.ts";
import { reviveLedger } from "./storage.ts";

function withResearch(state: Ledger, done: ResearchId[]): Ledger {
  const research = { ...state.energy.research };
  const years: Record<ResearchId, number> = { solar: 3, upkeep: 2, batteries: 3, large: 3, tidal: 4, wind: 3, works: 3 };
  for (const id of done) research[id] = years[id];
  return { ...state, energy: { ...state.energy, research } };
}

test("offshore wind unlocks after tidal, with its own research", () => {
  const def = RESEARCH.find((r) => r.id === "wind")!;
  assert.equal(def.needs, "tidal");
  const before = withResearch(openingState(), ["solar", "upkeep"]);
  assert.equal(researchOpen(before.energy, "wind"), false);
  assert.equal(kindUnlocked(before.energy, "wind"), false);
  assert.equal(stagePower(before, "wind", "crew").projects?.length ?? 0, 0, "locked wind cannot be staged");
  const after = withResearch(openingState(), ["solar", "upkeep", "tidal", "wind"]);
  assert.equal(kindUnlocked(after.energy, "wind"), true);
});

test("offshore wind output sits between solar and tidal, and batteries firm it up", () => {
  const e = withResearch(openingState(), ["solar", "upkeep", "tidal", "wind"]).energy;
  const wind = plantMw(e, "wind", false);
  assert.equal(wind, POWER_TYPES.wind.mw * WIND_FIRM);
  assert.ok(wind < plantMw(e, "tidal", false), "one wind farm makes less than one tidal station");
  assert.ok(wind > plantMw(e, "solar", false), "one wind farm makes more firm power than one solar farm without batteries");
  const stored = withResearch(openingState(), ["solar", "upkeep", "tidal", "wind", "batteries"]).energy;
  assert.equal(plantMw(stored, "wind", false), POWER_TYPES.wind.mw * WIND_FIRM_BATTERY);
  assert.ok(WIND_FIRM > SOLAR_FIRM && WIND_FIRM_BATTERY < 1, "wind varies less than solar, more than tidal");
  assert.ok(plantUpkeep(stored, "wind", false) > plantUpkeep(e, "wind", false), "battery upkeep applies to wind");
  assert.equal(POWER_TYPES.wind.fuel, 0);
  const big = withResearch(openingState(), ["upkeep", "tidal", "wind", "large"]).energy;
  assert.ok(plantMw(big, "wind", false) > wind, "large plants raise wind output");
});

test("wind jobs: staffed crew, automated crew is a tenth", () => {
  assert.equal(plantCrew("wind", false), POWER_TYPES.wind.crew);
  assert.ok(Math.abs(plantCrew("wind", true) - POWER_TYPES.wind.crew * 0.1) < 1e-9);
  const s = withResearch(openingState(), ["solar", "upkeep", "tidal", "wind"]);
  assert.deepEqual(projectSpec("power", "wind", false, s.techs), { years: 2, totalCost: 84_000_000, crews: 2 });
  assert.equal(projectSpec("power", "wind", true, s.techs).crews, 3);
});

test("offshore wind builds, joins the fleet, and adds capacity and jobs", () => {
  const s = withResearch(openingState(), ["solar", "upkeep", "tidal", "wind"]);
  let staged = stagePower(s, "wind", "crew");
  staged = stagePower(staged, "wind", "crew");
  assert.equal(staged.works.power.staged, 2, "two wind farms a year");
  assert.equal(stagePower(staged, "wind", "crew").works.power.staged, 0, "third tap cancels");
  const built = advance(advance(staged));
  assert.equal(built.energy.fleet.wind.crew, 2);
  assert.equal(built.works.power.plants, 6);
  const expect = 4 * 55 + 2 * POWER_TYPES.wind.mw * WIND_FIRM;
  assert.ok(Math.abs(capacityOf("power", built.works, built.energy) - expect) < 1e-6);
  assert.equal(powerJobs(built.energy), 4 * 48 + 2 * POWER_TYPES.wind.crew);

  const auto = advance(advance(stagePower(s, "wind", "auto")));
  assert.equal(auto.energy.fleet.wind.auto, 1);
});

test("the sea holds sixteen offshore wind farms, counting ones under construction", () => {
  assert.equal(MAX_WIND, 2 * MAX_TIDAL);
  const s = withResearch(openingState(), ["solar", "upkeep", "tidal", "wind"]);
  const full: Ledger = {
    ...s,
    energy: { ...s.energy, fleet: { ...s.energy.fleet, wind: { crew: 15, auto: 0 } } },
    works: { ...s.works, power: { ...s.works.power, plants: s.works.power.plants + 15 } },
  };
  assert.equal(stageRoom(full.energy, "wind"), 1);
  const one = stagePower(full, "wind", "crew");
  const building = advance(one);
  assert.equal(stagePower(building, "wind", "crew").projects?.filter((p) => p.progress === 0).length ?? 0, 0, "no wind past the cap while one is building");
  const done = advance(building);
  assert.equal(windCount(done.energy), 16);
  assert.equal(stageRoom(done.energy, "wind"), 0);
});

test("old saves without wind load with no wind farms", () => {
  const s = openingState();
  const old = JSON.parse(JSON.stringify(s));
  delete old.energy.fleet.wind;
  delete old.energy.research.wind;
  const revived = reviveLedger(old);
  assert.ok(revived);
  assert.deepEqual(revived!.energy.fleet.wind, { crew: 0, auto: 0 });
  assert.equal(revived!.energy.research.wind, 0);
  assert.equal(revived!.works.power.plants, s.works.power.plants);
  const direct = asEnergy(old.energy, { plants: 4, auto: 0 });
  assert.deepEqual(direct.fleet.wind, { crew: 0, auto: 0 });
  const map = buildCityMap(revived!);
  assert.equal(map.tiles.filter((t) => t.kind === "wind").length, 0);
});

test("offshore wind stands in the sea beyond the tidal stations, inside the fixed map", () => {
  const s = withResearch(openingState(), ["solar", "upkeep", "tidal", "wind"]);
  const withFleets: Ledger = {
    ...s,
    energy: {
      ...s.energy,
      fleet: { ...s.energy.fleet, tidal: { crew: 8, auto: 0 }, wind: { crew: 10, auto: 6 } },
    },
    works: { ...s.works, power: { ...s.works.power, plants: s.works.power.plants + 18, auto: s.works.power.auto + 6 } },
  };
  const map = buildCityMap(withFleets);
  assert.equal(map.width, MAP_SIZE);
  assert.equal(map.height, MAP_SIZE);
  const tidal = map.tiles.filter((t) => t.kind === "tidal");
  const wind = map.tiles.filter((t) => t.kind === "wind");
  assert.equal(wind.length, 16);
  assert.ok(wind.every((t) => t.terrain === "sea"));
  const tidalMaxX = Math.max(...tidal.map((t) => t.x));
  assert.ok(wind.every((t) => t.x > tidalMaxX), "wind is further out than every tidal station");
  const keys = new Set(wind.map((t) => t.x + "," + t.y));
  assert.equal(keys.size, wind.length, "no two wind farms share a tile");
  assert.ok(wind.every((t) => !tidal.some((o) => o.x === t.x && o.y === t.y)));
  assert.equal(wind.filter((t) => t.automated).length, 6);
  const structures = planStructures(map).filter((st) => st.kind === "wind");
  assert.equal(structures.length, 16);
});
