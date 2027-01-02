import assert from "node:assert/strict";
import test from "node:test";
import { openingState, type Ledger } from "./engine.ts";
import { MAP_SIZE, buildCityMap } from "./city-map.ts";
import {
  BLOCK,
  HALL_TILE,
  MAX_DRONES,
  buildIsoWorld,
  droneAt,
  drones,
  clampView,
  crowdSpots,
  darkness,
  defaultZoom,
  fitZoom,
  hallView,
  hotSpots,
  isoState,
  moverAt,
  movers,
  pickTile,
  project,
  protestScene,
  tileCenter,
  trashSpots,
  unproject,
  viewShare,
  worldBounds,
  worldSize,
  zoomAt,
  zoomRange,
} from "./iso.ts";

const VW = 412;
const VH = 460;

function withUnrest(ledger: Ledger, line: number, kind: "wave" | "flare"): Ledger {
  const unrest = { ...ledger.unrest };
  if (kind === "wave")
    unrest.wave = {
      started: ledger.year - 1,
      yearsLeft: 2,
      length: 2,
      cut: 0.1,
      closed: 0.1,
      line,
    };
  else unrest.flare = { year: ledger.year, line, punished: false, seen: true };
  return { ...ledger, unrest };
}

test("projection round-trips and the world is the map scaled by BLOCK", () => {
  assert.equal(worldSize(), MAP_SIZE * BLOCK);
  for (const [wx, wy] of [
    [0, 0],
    [3, 7],
    [47, 12.5],
    [20.25, 31],
  ] as const) {
    const p = project(wx, wy);
    const back = unproject(p.x, p.y);
    assert.ok(Math.abs(back.wx - wx) < 1e-9 && Math.abs(back.wy - wy) < 1e-9);
  }
});

test("each block is 2x2 lots with streets; sea, river, piers and bridges follow the sim tiles", () => {
  const map = buildCityMap(openingState());
  const world = buildIsoWorld(map);
  assert.equal(world.cells.length, world.size * world.size);
  const at = (wx: number, wy: number) => world.cells[wy * world.size + wx]!;
  // Land block at (2,10): lots in the top-left 2x2, road on its edges.
  assert.equal(at(6, 30).kind, "lot");
  assert.equal(at(7, 31).kind, "lot");
  assert.equal(at(8, 30).kind, "road");
  assert.equal(at(6, 32).kind, "road");
  assert.equal(at(45, 3).kind, "sea");
  // The river at (2,7) and the bridge at (3,7): the deck runs north-south on the bridge's road column.
  assert.equal(at(6, 21).kind, "river");
  assert.equal(at(3 * BLOCK + 2, 21).kind, "bridge");
  assert.equal(at(3 * BLOCK, 21).kind, "river");
  const piers = world.cells.filter((c) => c.kind === "pier");
  assert.ok(piers.length > 0, "docks out at sea become piers");
  // Every cell maps back to the sim tile it came from.
  for (const cell of world.cells) {
    const tile = map.tiles[cell.tile]!;
    assert.equal(tile.x, Math.floor(cell.wx / BLOCK));
    assert.equal(tile.y, Math.floor(cell.wy / BLOCK));
  }
});

test("car streets are unbroken road runs along the grid", () => {
  const world = buildIsoWorld(buildCityMap(openingState()));
  assert.ok(world.runs.length > 10);
  for (const run of world.runs) {
    assert.equal(run.line % BLOCK, BLOCK - 1);
    assert.ok(run.to - run.from >= 2);
    for (let i = run.from; i <= run.to; i += 1) {
      const cell =
        run.axis === "x"
          ? world.cells[run.line * world.size + i]!
          : world.cells[i * world.size + run.line]!;
      assert.ok(
        cell.kind === "road" || cell.kind === "bridge",
        `${run.axis} ${run.line} ${i} is ${cell.kind}`,
      );
    }
  }
  // The north-south street over the bridge at (3,7) links the industrial north and the homes south.
  assert.ok(
    world.runs.some(
      (r) => r.axis === "y" && r.line === 3 * BLOCK + 2 && r.from <= 20 && r.to >= 22,
    ),
  );
});

test("structures are deterministic, sorted by depth, and match the sim tiles", () => {
  const ledger = openingState();
  const a = buildIsoWorld(buildCityMap(ledger)).structures;
  const b = buildIsoWorld(buildCityMap(ledger)).structures;
  assert.deepEqual(a, b);
  for (let i = 1; i < a.length; i += 1) {
    const da = a[i - 1]!.wx + a[i - 1]!.wy + (a[i - 1]!.size - 1) * 2;
    const db = a[i]!.wx + a[i]!.wy + (a[i]!.size - 1) * 2;
    assert.ok(da <= db);
  }
  const kinds = new Set(a.map((s) => s.kind));
  for (const kind of [
    "hall",
    "school",
    "clinic",
    "tree",
    "house",
    "shop",
    "factory",
    "crane",
  ] as const) {
    assert.ok(kinds.has(kind), `missing ${kind}`);
  }
  const hall = a.find((s) => s.kind === "hall")!;
  assert.equal(hall.wx, HALL_TILE.x * BLOCK);
  assert.equal(hall.size, 2);
  // Nothing stands on a street, so cars never pass behind a building.
  const world = buildIsoWorld(buildCityMap(ledger));
  for (const s of a) {
    for (let dy = 0; dy < s.size; dy += 1) {
      for (let dx = 0; dx < s.size; dx += 1) {
        const cell = world.cells[(s.wy + dy) * world.size + s.wx + dx]!;
        assert.notEqual(cell.kind, "road");
        assert.notEqual(cell.kind, "bridge");
      }
    }
  }
});

test("denser homes build taller", () => {
  const ledger = openingState();
  const map = buildCityMap(ledger);
  const homes = map.tiles.filter((t) => t.kind === "house");
  assert.ok(homes.length > 0);
  for (const [i, t] of homes.entries()) t.density = (i % 3) + 1;
  const structures = buildIsoWorld(map).structures;
  const tallest = (density: number) =>
    Math.max(
      ...structures
        .filter(
          (s) => map.tiles[s.tile]!.kind === "house" && map.tiles[s.tile]!.density === density,
        )
        .map((s) => s.height),
    );
  assert.ok(tallest(1) < tallest(2));
  assert.ok(tallest(2) < tallest(3));
});

test("isoState: calm city at the opening; blackouts, rationing, and trash follow the utility covers", () => {
  const base = openingState();
  const calm = isoState(base);
  assert.equal(calm.protest.tier, 0);
  assert.equal(calm.blackout, 0);
  assert.equal(calm.waterShort, false);
  assert.equal(calm.wasteShort, 0);
  assert.ok(calm.cars >= 4 && calm.cars <= 70);
  assert.ok(calm.walkers >= 6 && calm.walkers <= 48);

  const dark = isoState({
    ...base,
    covers: { ...base.covers, power: 0.8, water: 0.9, waste: 0.7 },
  });
  assert.ok(dark.blackout > 0);
  assert.ok(dark.cars < calm.cars, "fewer cars in a blackout");
  assert.equal(dark.waterShort, true);
  assert.ok(dark.wasteShort > 0);
  const world = buildIsoWorld(buildCityMap(base));
  assert.ok(trashSpots(world, buildCityMap(base), dark.wasteShort).length >= 10);
  assert.equal(trashSpots(world, buildCityMap(base), 0).length, 0);
});

test("traffic grows with the city and thins out in a slump", () => {
  const base = openingState();
  const small = isoState({ ...base, population: 30_000 });
  const big = isoState({ ...base, population: 110_000 });
  const slump = isoState({ ...base, population: 110_000, unemployment: 0.3 });
  assert.ok(small.cars < big.cars);
  assert.ok(slump.cars < big.cars);
  assert.ok(isoState({ ...base, population: 10_000_000 }).cars <= 70, "car count is capped");
});

test("protests: tier from the worst of the wave and this year's flare, crowds grow with the tier", () => {
  const base = openingState();
  assert.equal(protestScene(base).tier, 0);
  const t1 = protestScene(withUnrest(base, 70, "wave"));
  const t2 = protestScene(withUnrest(base, 55, "flare"));
  const t4 = protestScene(withUnrest(withUnrest(base, 60, "wave"), 20, "flare"));
  assert.equal(t1.tier, 1);
  assert.equal(t2.tier, 2);
  assert.equal(t4.tier, 4);
  assert.ok(t1.crowd < t2.crowd && t2.crowd < t4.crowd);
  assert.equal(t1.fires, 0);
  assert.ok(t4.fires > 0 && t4.barricades > t2.barricades);
  // A flare from an earlier year is over; a finished wave too.
  const stale = {
    ...base,
    unrest: {
      ...base.unrest,
      flare: { year: base.year - 1, line: 20, punished: true, seen: true },
    },
  };
  assert.equal(protestScene(stale).tier, 0);

  const ledger = withUnrest(base, 20, "flare");
  const map = buildCityMap(ledger);
  const world = buildIsoWorld(map);
  const spots = crowdSpots(world, map, protestScene(ledger));
  assert.equal(spots.length, t4.crowd);
  const hall = { x: HALL_TILE.x * BLOCK + 1, y: HALL_TILE.y * BLOCK + 1 };
  const nearHall = spots.filter((s) => Math.abs(s.wx - hall.x) < 9 && Math.abs(s.wy - hall.y) < 9);
  assert.ok(nearHall.length >= spots.length / 2, "most of the crowd is at city hall");
  assert.deepEqual(spots, crowdSpots(world, map, protestScene(ledger)));
  assert.equal(hotSpots(world, 5, "fire").length, 5);
});

test("movers stay on their street and loop", () => {
  const world = buildIsoWorld(buildCityMap(openingState()));
  const cars = movers(world.runs, 30, 5, "car", [1, 2]);
  assert.equal(cars.length, 30);
  assert.deepEqual(cars, movers(world.runs, 30, 5, "car", [1, 2]));
  for (const car of cars) {
    const run = world.runs[car.run]!;
    for (const t of [0, 3.3, 77, 1000]) {
      const p = moverAt(run, car, t);
      const along = run.axis === "x" ? p.wx : p.wy;
      const across = run.axis === "x" ? p.wy : p.wx;
      assert.ok(along >= run.from && along < run.to + 1);
      assert.ok(across > run.line && across < run.line + 1);
    }
  }
});

test("default zoom shows about an eighth of the city, centered on city hall", () => {
  const view = hallView(VW, VH);
  const share = viewShare(view, VW, VH);
  assert.ok(share > 0.1 && share < 0.15, `share ${share}`);
  assert.ok(Math.abs(view.zoom - defaultZoom(VW, VH)) < 1e-9);
  const hall = tileCenter(HALL_TILE.x, HALL_TILE.y);
  assert.ok(Math.abs(view.cx - hall.x) < 1 && Math.abs(view.cy - hall.y) < 40);
  const picked = pickTile(VW / 2, VH / 2 + 20 * view.zoom, view, VW, VH);
  assert.deepEqual(picked, { x: HALL_TILE.x, y: HALL_TILE.y });
});

test("zoom and pan stay over the city", () => {
  const range = zoomRange(VW, VH);
  assert.ok(Math.abs(range.min - fitZoom(VW, VH)) < 1e-9);
  assert.ok(range.max > defaultZoom(VW, VH));
  const out = clampView({ zoom: 0.01, cx: 9999, cy: -9999 }, VW, VH);
  assert.equal(out.zoom, range.min);
  assert.ok(viewShare(out, VW, VH) >= 0.99, "fully zoomed out shows the whole city");
  const b = worldBounds();
  const far = clampView({ zoom: defaultZoom(VW, VH), cx: 1e6, cy: 1e6 }, VW, VH);
  assert.ok(far.cx + VW / far.zoom / 2 <= b.maxX + 1e-9);
  assert.ok(far.cy + VH / far.zoom / 2 <= b.maxY + 1e-9);
  // Zooming keeps the point under the fingers fixed.
  const start = hallView(VW, VH);
  const zoomed = zoomAt(start, 1.5, 200, 230, VW, VH);
  assert.ok(zoomed.zoom > start.zoom);
  assert.ok(
    Math.abs((200 - VW / 2) / start.zoom + start.cx - ((200 - VW / 2) / zoomed.zoom + zoomed.cx)) <
      1e-6,
  );
  assert.equal(pickTile(-5000, -5000, start, VW, VH), null);
});

test("night darkness peaks at midnight and is zero at noon", () => {
  assert.equal(darkness(0.5), 0);
  assert.equal(darkness(0), 0.5);
  assert.ok(darkness(0.25) <= 1e-9);
});

test("proportional map structures carry income brackets, render civic buildings, and stay bounded", () => {
  const open = openingState();
  const huge: Ledger = {
    ...open,
    population: 320_000,
    migration: { ...open.migration, housing: 330_000 },
    unemployment: 0.28,
    energy: {
      ...open.energy,
      research: { ...open.energy.research, solar: 3, batteries: 3, tidal: 4 },
      fleet: {
        oil: { crew: 10, auto: 10 },
        solar: { crew: 10, auto: 30 },
        tidal: { crew: 4, auto: 4 },
        wind: { crew: 0, auto: 0 },
      },
    },
  };
  const map = buildCityMap(huge);
  const world = buildIsoWorld(map);
  assert.equal(world.size, MAP_SIZE * BLOCK);
  assert.ok(world.structures.length <= 600, "structure count stays bounded on the fixed grid");
  const civic = world.structures.filter((s) => s.kind === "civic");
  assert.equal(civic.length, map.counts.civic);
  assert.ok(civic.every((s) => s.size === 2));
  const resBrackets = new Set(
    world.structures
      .filter((s) => s.kind === "house" || s.kind === "midrise" || s.kind === "tower" || s.kind === "megatower")
      .map((s) => s.bracket),
  );
  assert.ok(resBrackets.has("rich") && resBrackets.has("middle") && resBrackets.has("poor"));
});

test("futuristic 200k+ city builds megatowers with skybridges, autonomous pods, and bounded drones (<= 16)", () => {
  const open = openingState();
  const future: Ledger = {
    ...open,
    population: 220_000,
    migration: { ...open.migration, housing: 230_000 },
    sectors: open.sectors.map((s) => ({ ...s, employed: 1_500, automatons: 5_000 })),
  };
  const map = buildCityMap(future);
  const world = buildIsoWorld(map);
  const state = isoState(future);
  assert.ok(world.structures.some((s) => s.kind === "megatower" && s.size === 2));
  assert.ok(world.skybridges.length >= 1, "adjacent megatowers link with skybridges");
  assert.ok(world.structures.length <= 600, "structure count stays bounded");
  assert.ok(state.podShare > 0.5, "high automation yields autonomous street pods");
  assert.ok(state.drones >= 1 && state.drones <= MAX_DRONES, "drones stay bounded at <= 16");
  const carList = movers(world.runs, state.cars, future.year, "car", [0.9, 1.9], state.podShare);
  assert.ok(carList.some((c) => c.pod));
  const droneList = drones(world, map, state.drones, future.year);
  assert.equal(droneList.length, state.drones);
  const pos = droneAt(droneList[0]!, 3.5);
  assert.ok(Number.isFinite(pos.wx) && Number.isFinite(pos.wy) && pos.alt > 20);
});


test("cars and walkers never enter river or sea cells and stay inside bridge sidewalks", () => {
  const ledger = openingState();
  const map = buildCityMap(ledger);
  const world = buildIsoWorld(map);
  const state = isoState(ledger);
  const carList = movers(world.runs, state.cars, ledger.year, "car", [0.9, 1.8], state.podShare);
  const walkerList = movers(world.runs, state.walkers, ledger.year, "walk", [0.25, 0.5]);

  for (let t = 0; t <= 20; t += 0.5) {
    for (const car of carList) {
      const run = world.runs[car.run]!;
      const p = moverAt(run, car, t, false);
      const L = 0.22;
      const W = 0.1;
      const checks =
        run.axis === "x"
          ? [
              [p.wx - L, p.wy - W],
              [p.wx + L, p.wy + W],
            ]
          : [
              [p.wx - W, p.wy - L],
              [p.wx + W, p.wy + L],
            ];
      for (const [cx, cy] of checks) {
        const wx = Math.floor(cx);
        const wy = Math.floor(cy);
        const cell = world.cells[wy * world.size + wx];
        assert.ok(cell, `car corner (${cx.toFixed(2)}, ${cy.toFixed(2)}) in bounds`);
        assert.ok(
          cell.kind === "road" || cell.kind === "bridge",
          `car at t=${t} on ${cell.kind} (${wx},${wy}), must stay on road or bridge`,
        );
      }
    }
    for (const w of walkerList) {
      const run = world.runs[w.run]!;
      const p = moverAt(run, w, t, true);
      const wx = Math.floor(p.wx);
      const wy = Math.floor(p.wy);
      const cell = world.cells[wy * world.size + wx];
      assert.ok(cell, "walker in bounds");
      assert.ok(
        cell.kind === "road" || cell.kind === "bridge",
        `walker at t=${t} on ${cell.kind} (${wx},${wy}), must stay on road or bridge`,
      );
      if (cell.kind === "bridge") {
        const fracX = p.wx - Math.floor(p.wx);
        assert.ok(
          fracX >= 0.06 && fracX <= 0.94,
          `bridge walker x=${fracX.toFixed(2)} stays inside bridge railings (0.06..0.94)`,
        );
      }
    }
  }
});

test("zoomed-in ground cache is blitted with the identity transform", async () => {
  const { readFileSync } = await import("node:fs");
  const src = readFileSync(new URL("../../components/ledger/iso-city.tsx", import.meta.url), "utf8");
  const at = src.indexOf("ctx!.drawImage(viewGround, 0, 0);");
  assert.ok(at > 0, "ground cache blit exists");
  const before = src.slice(Math.max(0, at - 400), at);
  const reset = before.lastIndexOf("ctx!.setTransform(1, 0, 0, 1, 0, 0);");
  const camera = before.lastIndexOf("applyView(");
  assert.ok(reset > camera, "identity transform must be set after the plinth's camera transform and before the ground blit");
});
