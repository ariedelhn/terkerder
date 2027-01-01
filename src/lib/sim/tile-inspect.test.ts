import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { applyPolicy, openingState, type Ledger } from "./engine.ts";
import { buildCityMap } from "./city-map.ts";
import { inspectTile } from "./tile-inspect.ts";

describe("Stage 3 Step 4: Rich tile inspection", () => {
  it("inspects residential brackets, power plants, shops, civic buildings, bridges, and mega-buildings", () => {
    let l: Ledger = openingState();
    l = applyPolicy(l, "culture", "some");
    l = {
      ...l,
      population: 165_000,
      mega: {
        built: { arcology: 1, fusion: 1, logistics: 1, spire: 1 },
        active: [],
      },
    };
    const map = buildCityMap(l);

    const house = map.tiles.find((t) => t.kind === "house")!;
    const houseInfo = inspectTile(house, map, l);
    assert.ok(houseInfo.stats.some((s) => s.label === "Occupancy"));
    assert.ok(houseInfo.stats.some((s) => s.label === "Price index"));

    const fusion = map.tiles.find((t) => t.kind === "fusion")!;
    const fusionInfo = inspectTile(fusion, map, l);
    assert.equal(fusionInfo.title, "Fusion Core");
    assert.ok(fusionInfo.stats.some((s) => s.value.includes("380 MW")));

    const arc = map.tiles.find((t) => t.kind === "arcology")!;
    const arcInfo = inspectTile(arc, map, l);
    assert.equal(arcInfo.title, "Residential Arcology");
    assert.ok(arcInfo.stats.some((s) => s.value.includes("24,000")));

    const shop = map.tiles.find((t) => t.kind === "shop")!;
    const shopInfo = inspectTile(shop, map, l);
    assert.ok(shopInfo.stats.some((s) => s.label === "Goods sold"));

    const hall = map.tiles.find((t) => t.kind === "hall")!;
    const hallInfo = inspectTile(hall, map, l);
    assert.equal(hallInfo.title, "City Hall");
    assert.ok(hallInfo.stats.some((s) => s.label === "Public jobs"));

    const bridge = map.tiles.find((t) => t.kind === "bridge")!;
    const bridgeInfo = inspectTile(bridge, map, l);
    assert.equal(bridgeInfo.title, "River bridge");
  });

  it("inspects under-construction mega-buildings and old saves without mega field", () => {
    const oldSave = { ...openingState() } as Record<string, unknown>;
    delete oldSave.mega;
    const ledgerOld = oldSave as unknown as Ledger;
    const mapOld = buildCityMap(ledgerOld);
    const hallInfo = inspectTile(mapOld.tiles.find((t) => t.kind === "hall")!, mapOld, ledgerOld);
    assert.equal(hallInfo.title, "City Hall");

    const building: Ledger = {
      ...openingState(),
      mega: {
        built: { arcology: 0, fusion: 0, logistics: 0, spire: 0 },
        active: [{ id: "fusion", years: 6, progress: 2.0, totalCost: 420_000_000, crews: 6, startedYear: 20 }],
      },
    };
    const mapB = buildCityMap(building);
    const fusTile = mapB.tiles.find((t) => t.kind === "fusion")!;
    const info = inspectTile(fusTile, mapB, building);
    assert.equal(info.badge, "Under construction");
    assert.ok(info.stats.some((s) => s.value.includes("2.0 / 6")));
  });
});
