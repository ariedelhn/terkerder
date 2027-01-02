import assert from "node:assert/strict";
import test from "node:test";
import { openingState, type Ledger } from "./engine.ts";
import {
  MAP_LAYOUT,
  MAP_SIZE,
  allocateProportional,
  buildCityMap,
  governmentShare,
  dataCenterCount,
  homeUnits,
  isRiver,
  isSea,
  machineCount,
  zoneAt,
  type BuildingKind,
} from "./city-map.ts";

function tileAt(ledger: Ledger, x: number, y: number) {
  return buildCityMap(ledger).tiles[y * MAP_SIZE + x]!;
}

function ofKind(ledger: Ledger, kind: BuildingKind) {
  return buildCityMap(ledger).tiles.filter((tile) => tile.kind === kind);
}

function keys(tiles: { x: number; y: number }[]): string[] {
  return tiles.map((tile) => `${tile.x},${tile.y}`);
}

test("the dock town has a sea on the right, a river west to east, and pre-made zones", () => {
  const map = buildCityMap(openingState());
  assert.equal(map.width, 16);
  assert.equal(map.height, 16);
  assert.equal(map.tiles.length, 256);

  for (let y = 0; y < MAP_SIZE; y += 1) {
    assert.equal(tileAt(openingState(), 15, y).terrain, "sea");
    assert.equal(tileAt(openingState(), 14, y).terrain, "sea");
    assert.ok(isSea(13, y));
    assert.equal(zoneAt(15, y), "none");
  }

  const river = map.tiles.filter((tile) => tile.terrain === "river");
  assert.ok(river.some((tile) => tile.x === 0));
  assert.ok(river.some((tile) => tile.x === 12));
  assert.ok(isRiver(0, 7));
  assert.ok(isRiver(12, 6));
  assert.ok(river.every((tile) => tile.x < 13));

  assert.equal(zoneAt(2, 12), "residential");
  assert.equal(zoneAt(1, 15), "residential");
  assert.equal(zoneAt(2, 2), "industrial");
  assert.equal(zoneAt(10, 10), "commercial");
  assert.equal(zoneAt(12, 14), "commercial");
  assert.ok(ofKind(openingState(), "dock").length >= 4);
  assert.ok(ofKind(openingState(), "dock").some((tile) => tile.terrain === "sea"));
  assert.ok(ofKind(openingState(), "hall").length === 1);
  assert.ok(ofKind(openingState(), "park").length >= 1);
});

test("the layout is deterministic and does not use randomness", () => {
  const state = openingState();
  const first = buildCityMap(state);
  const second = buildCityMap(state);
  assert.deepEqual(first, second);
  assert.deepEqual(buildCityMap(structuredClone(state)), first);
});

test("opening plants, homes, and shops appear, and there are no data centers yet", () => {
  const state = openingState();
  const map = buildCityMap(state);
  assert.equal(map.counts.power, 4);
  assert.equal(map.counts.water, 3);
  assert.equal(map.counts.waste, 3);
  assert.equal(ofKind(state, "power").length, 4);
  assert.equal(ofKind(state, "water").length, 3);
  assert.equal(ofKind(state, "waste").length, 3);
  assert.ok(ofKind(state, "power").every((tile) => tile.zone === "industrial" && !tile.automated));
  assert.ok(ofKind(state, "water").every((tile) => tile.zone === "industrial"));
  assert.ok(ofKind(state, "house").length >= 40);
  assert.ok(map.counts.shops >= 6);
  assert.equal(map.counts.data, 0);
  assert.equal(dataCenterCount(state), 0);
  assert.ok(homeUnits(state.population) > 0);
  assert.ok(ofKind(state, "house").every((tile) => tile.zone === "residential"));
  assert.ok(ofKind(state, "shop").every((tile) => tile.zone === "commercial"));
});

test("growing the population densifies homes from the center without moving them", () => {
  const open = openingState();
  const later: Ledger = { ...open, population: open.population * 2 };
  const before = ofKind(open, "house");
  const after = ofKind(later, "house");
  assert.ok(after.length >= before.length);
  assert.ok(buildCityMap(later).counts.homeUnits > buildCityMap(open).counts.homeUnits);
  for (const home of before) {
    const next = tileAt(later, home.x, home.y);
    assert.equal(next.kind, "house");
    assert.ok(next.density >= home.density);
  }
});

test("new plants append in a fixed order and existing plants stay put", () => {
  const open = openingState();
  const start = ofKind(open, "power");
  assert.equal(start.length, 4);
  const expanded: Ledger = {
    ...open,
    works: {
      ...open.works,
      power: { plants: 4, auto: 1, staged: 1, stagedAuto: false },
    },
  };
  const plants = ofKind(expanded, "power");
  assert.equal(plants.length, 6);
  assert.deepEqual(keys(plants.slice(0, 4)), keys(start));
  const auto = plants.filter((tile) => tile.automated && !tile.staged);
  const staged = plants.filter((tile) => tile.staged);
  assert.equal(auto.length, 1);
  assert.equal(staged.length, 1);
  assert.equal(auto[0]?.zone, "industrial");
});

test("data centers appear as automation grows, on a stable campus", () => {
  const open = openingState();
  assert.equal(machineCount(open), 0);
  const some: Ledger = {
    ...open,
    sectors: open.sectors.map((sector) =>
      sector.id === "food" ? { ...sector, automatons: 500 } : sector,
    ),
  };
  const more: Ledger = {
    ...open,
    sectors: open.sectors.map((sector) =>
      sector.id === "food" || sector.id === "transport" || sector.id === "services"
        ? { ...sector, automatons: 4_000 }
        : sector,
    ),
  };
  const first = ofKind(some, "data");
  const second = ofKind(more, "data");
  assert.ok(first.length >= 1);
  assert.ok(second.length > first.length);
  assert.ok(first.every((tile) => tile.zone === "industrial"));
  for (const hall of first) {
    const next = tileAt(more, hall.x, hall.y);
    assert.equal(next.kind, "data");
  }
});

test("a ledger without works still draws the opening plants", () => {
  const loose = { ...openingState(), works: undefined } as unknown as Ledger;
  const map = buildCityMap(loose);
  assert.equal(map.counts.power, 4);
  assert.equal(map.counts.water, 3);
  assert.equal(map.counts.waste, 3);
});

test("allocateProportional splits fixed slots cleanly and keeps active categories visible", () => {
  assert.deepEqual(allocateProportional([10, 55, 35], 60), [6, 33, 21]);
  assert.deepEqual(allocateProportional([1, 98, 1], 25, true), [1, 23, 1]);
  assert.deepEqual(allocateProportional([0, 0, 0], 10), [0, 0, 0]);
  assert.deepEqual(allocateProportional([15, 20, 5], 25), [9, 13, 3]);
});

test("residential tiles split proportionally by income bracket and react to higher unemployment", () => {
  const open = openingState();
  const baseMap = buildCityMap(open);
  const { rich, middle, poor } = baseMap.counts.homesByBracket;
  assert.equal(rich + middle + poor, baseMap.counts.homes);
  assert.ok(rich >= 1 && middle > rich && poor > rich);
  const houseTiles = baseMap.tiles.filter((t) => t.kind === "house");
  assert.ok(houseTiles.every((t) => t.bracket === "rich" || t.bracket === "middle" || t.bracket === "poor"));
  assert.ok(houseTiles.some((t) => t.label.startsWith("High-income")));
  assert.ok(houseTiles.some((t) => t.label.startsWith("Middle-income")));
  assert.ok(houseTiles.some((t) => t.label.startsWith("Low-income")));

  // High unsupported unemployment swells the low-income bracket share on the map.
  const stressed: Ledger = { ...open, unemployment: 0.35 };
  const stressedMap = buildCityMap(stressed);
  assert.ok(stressedMap.counts.homesByBracket.poor > baseMap.counts.homesByBracket.poor);
});

test("energy yard scales proportionally once land power units exceed the 25 fixed slots", () => {
  const open = openingState();
  const hugeFleet: Ledger = {
    ...open,
    energy: {
      ...open.energy,
      research: { ...open.energy.research, solar: 3, batteries: 3, tidal: 4 },
      fleet: {
        oil: { crew: 12, auto: 4 },
        solar: { crew: 8, auto: 16 },
        tidal: { crew: 3, auto: 5 },
        wind: { crew: 0, auto: 0 },
      },
    },
    works: {
      ...open.works,
      power: { plants: 23, auto: 25, staged: 0, stagedAuto: false },
    },
  };
  const map = buildCityMap(hugeFleet);
  assert.equal(map.counts.powerScaled, true);
  assert.equal(map.counts.oil, 16);
  assert.equal(map.counts.solar, 24);
  assert.equal(map.counts.tidal, 8);
  const oilTiles = map.tiles.filter((t) => t.kind === "power");
  const solarTiles = map.tiles.filter((t) => t.kind === "solar");
  const battTiles = map.tiles.filter((t) => t.kind === "battery");
  const tidalTiles = map.tiles.filter((t) => t.kind === "tidal");
  assert.equal(oilTiles.length + solarTiles.length + battTiles.length, MAP_LAYOUT.powerSlots);
  assert.ok(oilTiles.length >= 1 && solarTiles.length > oilTiles.length && battTiles.length >= 1);
  assert.equal(tidalTiles.length, MAP_LAYOUT.tidalSlots);
  assert.ok(solarTiles.some((t) => t.label.includes("24 city-wide")));
});

test("government vs private district around City Hall grows with public programs", () => {
  const open = openingState();
  const lean: Ledger = {
    ...open,
    policies: {
      ...open.policies,
      police: "low",
      worksOffice: "standard",
      culture: "off",
      retrain: false,
      homebuild: "off",
      stipend: false,
      dividend: false,
      ownership: "firms",
      publicHiring: "off",
    },
  };
  const bigGov: Ledger = {
    ...open,
    policies: {
      ...open.policies,
      police: "strong",
      worksOffice: "major",
      culture: "big",
      retrain: true,
      homebuild: "big",
      stipend: true,
      dividend: true,
      ownership: "city",
      publicHiring: "big",
    },
    sectors: open.sectors.map((s) =>
      s.id === "government" ? { ...s, employed: 1000, automatons: 2500 } : s,
    ),
  };
  assert.ok(governmentShare(bigGov) > governmentShare(lean));
  const leanMap = buildCityMap(lean);
  const bigMap = buildCityMap(bigGov);
  assert.ok(bigMap.counts.civic > leanMap.counts.civic);
  assert.ok(bigMap.counts.govShare > leanMap.counts.govShare);
  const civicTiles = bigMap.tiles.filter((t) => t.kind === "civic");
  assert.equal(civicTiles.length, bigMap.counts.civic);
  assert.ok(civicTiles.every((t) => t.zone === "commercial" && t.automated));
  assert.ok(bigMap.counts.shops >= 6, "private shops still have room alongside the civic district");
});

test("past ~185k population core residential lots evolve to density-4 futuristic mega-towers", () => {
  const open = openingState();
  const megaCity: Ledger = {
    ...open,
    population: 215_000,
    migration: { ...open.migration, housing: 225_000 },
  };
  const map = buildCityMap(megaCity);
  assert.ok(map.counts.megaTowers >= 10);
  const megaTiles = map.tiles.filter((t) => t.kind === "house" && t.density === 4);
  assert.equal(megaTiles.length, map.counts.megaTowers);
  assert.ok(megaTiles.every((t) => t.label.endsWith("mega-tower")));
});

test("output cutbacks shutter a proportional share of shops without looting them", () => {
  const open = openingState();
  const quiet: Ledger = {
    ...open,
    cutback: {
      services: { orders: 0.65, use: 0.7, jobs: 0.9, glutYears: 2, idle: 0.3, jobCut: 0.1 },
    },
  };
  const map = buildCityMap(quiet);
  assert.ok(map.counts.shuttered >= 1);
  const shutTiles = map.tiles.filter((t) => t.kind === "shop" && t.shuttered);
  assert.equal(shutTiles.length, map.counts.shuttered);
  assert.ok(shutTiles.every((t) => t.density === 1 && t.label.includes("cutting output")));
});

test("reckless protests mark automated buildings and data centers as protest targets", () => {
  const open = openingState();
  const angry: Ledger = {
    ...open,
    sectors: open.sectors.map((s) =>
      s.id === "services" || s.id === "transport" ? { ...s, automatons: 4_000 } : s,
    ),
    unrest: {
      ...open.unrest,
      wave: { started: 3, yearsLeft: 2, length: 2, cut: 0.12, closed: 0.12, line: 25 },
    },
  };
  const map = buildCityMap(angry);
  const dataProtests = map.tiles.filter((t) => t.kind === "data" && t.protest);
  assert.ok(dataProtests.length >= 1, "data centers draw anti-automation protests in reckless waves");
});
