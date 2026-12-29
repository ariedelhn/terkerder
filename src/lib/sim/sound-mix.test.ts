import assert from "node:assert/strict";
import test from "node:test";
import { buildCityMap } from "./city-map.ts";
import { openingState, type Ledger } from "./engine.ts";
import {
  BLOCK,
  HALL_TILE,
  buildIsoWorld,
  crowdSpots,
  defaultZoom,
  hotSpots,
  isoState,
  project,
  tileCenter,
  viewShare,
  zoomRange,
} from "./iso.ts";
import {
  DEFAULT_SOUND_SETTINGS,
  SILENT_MIX,
  classifyYearOutcome,
  parseSoundSettings,
  sampleCityMix,
  serializeSoundSettings,
  zoomLevelFromShare,
} from "./sound-mix.ts";

function rectAround(cx: number, cy: number, halfW: number, halfH: number) {
  return { x0: cx - halfW, y0: cy - halfH, x1: cx + halfW, y1: cy + halfH };
}

test("sound settings default to OFF and round-trip cleanly", () => {
  assert.equal(DEFAULT_SOUND_SETTINGS.enabled, false);
  assert.deepEqual(parseSoundSettings(null), DEFAULT_SOUND_SETTINGS);
  assert.deepEqual(parseSoundSettings("not-json"), DEFAULT_SOUND_SETTINGS);

  const raw = serializeSoundSettings({ enabled: true, ambience: 0.4, effects: 0.9 });
  assert.deepEqual(parseSoundSettings(raw), { enabled: true, ambience: 0.4, effects: 0.9 });

  const clamped = parseSoundSettings(JSON.stringify({ enabled: true, ambience: 5, effects: -1 }));
  assert.deepEqual(clamped, { enabled: true, ambience: 1, effects: 0 });
});

test("zoomLevelFromShare crossfades smoothly from rooftop to street level", () => {
  assert.equal(zoomLevelFromShare(0.8), 0);
  assert.equal(zoomLevelFromShare(0.02), 1);
  const mid = zoomLevelFromShare(0.2);
  assert.ok(mid > 0.2 && mid < 0.85, `expected smooth mid zoom, got ${mid}`);
  assert.ok(zoomLevelFromShare(0.1) > zoomLevelFromShare(0.3));
});

test("sampleCityMix crossfades rooftop vs traffic/street by zoom", () => {
  const ledger = openingState();
  const map = buildCityMap(ledger);
  const world = buildIsoWorld(map);
  const state = isoState(ledger);
  const center = tileCenter(HALL_TILE.x, HALL_TILE.y);

  const wide = sampleCityMix({
    world,
    state,
    crowd: [],
    rect: rectAround(center.x, center.y, 900, 500),
    viewShare: 0.75,
  });
  const close = sampleCityMix({
    world,
    state,
    crowd: [],
    rect: rectAround(center.x, center.y, 140, 120),
    viewShare: 0.05,
  });

  assert.ok(wide.rooftop > close.rooftop, "rooftop ambience should be stronger zoomed out");
  assert.ok(close.traffic > wide.traffic, "traffic should fade in when zoomed in");
  assert.ok(close.street > wide.street, "street chatter/footsteps should fade in when zoomed in");
});

test("sampleCityMix weights harbor, parks, and industry by viewport location", () => {
  const ledger = openingState();
  const map = buildCityMap(ledger);
  const world = buildIsoWorld(map);
  const state = isoState(ledger);

  // Find a harbor tile (sea/dock) and a park tile
  const dockTile = map.tiles.find((t) => t.kind === "dock" || t.terrain === "sea")!;
  const parkTile = map.tiles.find((t) => t.kind === "park")!;
  const dockCenter = tileCenter(dockTile.x, dockTile.y);
  const parkCenter = tileCenter(parkTile.x, parkTile.y);

  const atHarbor = sampleCityMix({
    world,
    state,
    crowd: [],
    rect: rectAround(dockCenter.x, dockCenter.y, 160, 120),
    viewShare: 0.08,
  });
  const atPark = sampleCityMix({
    world,
    state,
    crowd: [],
    rect: rectAround(parkCenter.x, parkCenter.y, 160, 120),
    viewShare: 0.08,
  });

  assert.ok(atHarbor.harbor > 0.25, `expected harbor > 0.25 at dock, got ${atHarbor.harbor}`);
  assert.ok(atHarbor.harbor > atPark.harbor, "harbor sound should be higher at harbor than park");
  assert.ok(atPark.park > 0.2, `expected park > 0.2 at park, got ${atPark.park}`);
});

test("sampleCityMix scales protest volume by proximity, zoom, tier, and cutscene", () => {
  const base = openingState();
  const makeProtestLedger = (line: number): Ledger => ({
    ...base,
    unrest: {
      ...base.unrest,
      wave: { started: base.year, yearsLeft: 2, length: 2, cut: 0.1, closed: 0.1, line },
    },
  });

  const t1Ledger = makeProtestLedger(68);
  const t4Ledger = makeProtestLedger(20);
  const map1 = buildCityMap(t1Ledger);
  const world1 = buildIsoWorld(map1);
  const state1 = isoState(t1Ledger);
  const crowd1 = crowdSpots(world1, map1, state1.protest);

  const map4 = buildCityMap(t4Ledger);
  const world4 = buildIsoWorld(map4);
  const state4 = isoState(t4Ledger);
  const crowd4 = crowdSpots(world4, map4, state4.protest);

  const hall = project(HALL_TILE.x * BLOCK + 1.5, HALL_TILE.y * BLOCK + 1.5);
  const farAway = project(0, 0);

  const nearT1 = sampleCityMix({
    world: world1,
    state: state1,
    crowd: crowd1,
    rect: rectAround(hall.x, hall.y, 150, 120),
    viewShare: 0.06,
  });
  const nearT4 = sampleCityMix({
    world: world4,
    state: state4,
    crowd: crowd4,
    rect: rectAround(hall.x, hall.y, 150, 120),
    viewShare: 0.06,
  });
  const farT4 = sampleCityMix({
    world: world4,
    state: state4,
    crowd: crowd4,
    rect: rectAround(farAway.x, farAway.y, 120, 100),
    viewShare: 0.06,
  });
  const cutscene = sampleCityMix({
    world: world1,
    state: isoState(base),
    crowd: [],
    rect: rectAround(farAway.x, farAway.y, 120, 100),
    viewShare: 0.5,
    cutsceneTier: 3,
  });

  assert.ok(nearT1.protest > 0.2, "protest near city hall should be audible");
  assert.ok(nearT4.protest > nearT1.protest, "tier 4 protest should be louder than tier 1");
  assert.ok(
    nearT4.protest > farT4.protest,
    "protest should be louder near the crowd than far away",
  );
  assert.ok(cutscene.protest > 0.7, "protest cutscene should force strong protest audio");
});

test("classifyYearOutcome detects game over, blackout, milestone, and clean years", () => {
  const prev = openingState();

  const clean = classifyYearOutcome(prev, {
    ...prev,
    year: prev.year + 1,
    covers: { power: 1, water: 1, waste: 1 },
  });
  assert.equal(clean.gameOver, false);
  assert.equal(clean.blackout, false);
  assert.equal(clean.milestone, false);

  const blackout = classifyYearOutcome(prev, {
    ...prev,
    year: prev.year + 1,
    covers: { power: 0.7, water: 1, waste: 1 },
  });
  assert.equal(blackout.blackout, true);
  assert.equal(blackout.milestone, false);

  const milestone = classifyYearOutcome(
    { ...prev, population: 98_000 },
    {
      ...prev,
      year: prev.year + 1,
      population: 102_000,
      covers: { power: 1, water: 1, waste: 1 },
    },
  );
  assert.equal(milestone.milestone, true);

  const fallen = classifyYearOutcome(prev, {
    ...prev,
    year: prev.year + 1,
    hasClosedYear: true,
    stability: 0,
  });
  assert.equal(fallen.gameOver, true);
});

test("zooming IN on a protest gets louder, for small tier-1 and big tier-4 protests, and panning away fades it", () => {
  const base = openingState();
  const makeProtestLedger = (line: number): Ledger => ({
    ...base,
    unrest: {
      ...base.unrest,
      wave: { started: base.year, yearsLeft: 2, length: 2, cut: 0.1, closed: 0.1, line },
    },
  });
  const CHANT_THRESHOLD = 0.18;

  for (const [vw, vh, label] of [
    [390, 760, "phone"],
    [1440, 860, "desktop"],
  ] as const) {
    for (const [line, tierLabel] of [
      [68, "tier 1"],
      [20, "tier 4"],
    ] as const) {
      const ledger = makeProtestLedger(line);
      const map = buildCityMap(ledger);
      const world = buildIsoWorld(map);
      const state = isoState(ledger);
      const crowd = crowdSpots(world, map, state.protest);
      const protestActivity = [
        ...hotSpots(world, state.protest.barricades, "barricade"),
        ...hotSpots(world, state.protest.fires, "fire"),
      ];
      const hall = tileCenter(HALL_TILE.x, HALL_TILE.y);
      const range = zoomRange(vw, vh);

      const viewMix = (zoom: number, cx: number, cy: number) => {
        const hw = vw / zoom / 2;
        const hh = vh / zoom / 2;
        return sampleCityMix({
          world,
          state,
          crowd,
          protestActivity,
          rect: rectAround(cx, cy, hw, hh),
          viewShare: viewShare({ zoom, cx, cy }, vw, vh),
        });
      };

      const fit = viewMix(range.min, hall.x, hall.y);
      const normal = viewMix(defaultZoom(vw, vh), hall.x, hall.y);
      const close = viewMix(range.max, hall.x, hall.y);
      const tag = label + " " + tierLabel;

      assert.ok(close.protest > fit.protest + 0.3, tag + ": max zoom should beat zoomed out");
      assert.ok(
        close.protest >= normal.protest,
        tag + ": max zoom should not be quieter than default",
      );
      assert.ok(
        close.protest > 0.65,
        tag + ": zoomed in on the protest should be loud, got " + close.protest,
      );
      assert.ok(normal.protest > CHANT_THRESHOLD, tag + ": default view should chant");

      // Zoom in on every protester group, including splinter groups away from city hall.
      for (const spot of crowd) {
        const p = project(spot.wx, spot.wy);
        const onSpot = viewMix(range.max, p.x, p.y);
        const fromAbove = viewMix(range.min, p.x, p.y);
        assert.ok(
          onSpot.protest > CHANT_THRESHOLD,
          tag + ": zoomed in on a protester gave " + onSpot.protest,
        );
        assert.ok(
          onSpot.protest > fromAbove.protest,
          tag + ": zooming in on a protester should get louder",
        );
      }

      // Pan far away at max zoom: no protest on screen, no protest sound.
      const corner = project(world.size - 1, 0);
      const away = viewMix(range.max, corner.x + 200, corner.y - 100);
      assert.ok(away.protest < 0.02, tag + ": panned away should be silent, got " + away.protest);
    }
  }

  // No active protest: nothing, even with stray spots passed in.
  const calmMap = buildCityMap(base);
  const calmWorld = buildIsoWorld(calmMap);
  const calm = sampleCityMix({
    world: calmWorld,
    state: isoState(base),
    crowd: [{ wx: 25, wy: 25, seed: 1 }],
    protestActivity: [{ wx: 25, wy: 25, seed: 2 }],
    rect: rectAround(0, 400, 100, 100),
    viewShare: 0.02,
  });
  assert.equal(calm.protest, 0);
});

test("barricades and protest fires count as protest activity on screen", () => {
  const base = openingState();
  const ledger: Ledger = {
    ...base,
    unrest: {
      ...base.unrest,
      wave: { started: base.year, yearsLeft: 2, length: 2, cut: 0.1, closed: 0.1, line: 20 },
    },
  };
  const map = buildCityMap(ledger);
  const world = buildIsoWorld(map);
  const state = isoState(ledger);
  const barricades = hotSpots(world, state.protest.barricades, "barricade");
  assert.ok(barricades.length > 0);
  const b = barricades[0]!;
  const p = project(b.wx, b.wy);
  const rect = rectAround(p.x, p.y, 36, 70);
  const without = sampleCityMix({ world, state, crowd: [], rect, viewShare: 0.02 });
  const withBarricade = sampleCityMix({
    world,
    state,
    crowd: [],
    protestActivity: barricades,
    rect,
    viewShare: 0.02,
  });
  assert.equal(without.protest, 0);
  assert.ok(
    withBarricade.protest > 0.18,
    "barricade in view should be heard, got " + withBarricade.protest,
  );
});

test("pickProtestChantClip favors clear chants at low tiers and garbled ones at high tiers", async () => {
  const { pickProtestChantClip } = await import("./sound-mix.ts");
  const count = (tier: number) => {
    const counts = [0, 0, 0, 0, 0];
    let prev = 0;
    let seed = 12345;
    const rnd = () => {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      return seed / 2147483648;
    };
    for (let i = 0; i < 4000; i++) {
      const clip = pickProtestChantClip(tier, prev, rnd);
      assert.ok(clip >= 1 && clip <= 4);
      assert.notEqual(clip, prev, "chant should not repeat straight away");
      counts[clip]! += 1;
      prev = clip;
    }
    return counts;
  };
  const low = count(1);
  assert.equal(low[4], 0, "tier 1 never uses the garbled chant");
  assert.ok(low[1]! + low[2]! > low[3]! * 2, "tier 1 favors clear chants");
  const high = count(4);
  assert.ok(high[3]! + high[4]! > high[1]! + high[2]!, "tier 4 favors slurred/garbled chants");
  assert.ok(high[4]! > 0 && high[1]! > 0, "tier 4 still mixes all chants");
  assert.equal(pickProtestChantClip(2, 0, () => 0), 1);
});

test("park birds fade at dusk, stay silent at night, and return at dawn", () => {
  const ledger = openingState();
  const map = buildCityMap(ledger);
  const world = buildIsoWorld(map);
  const state = isoState(ledger);
  const parkTile = map.tiles.find((t) => t.kind === "park")!;
  const center = tileCenter(parkTile.x, parkTile.y);
  const at = (phase?: number) =>
    sampleCityMix({
      world,
      state,
      crowd: [],
      rect: rectAround(center.x, center.y, 160, 120),
      viewShare: 0.08,
      phase,
    });

  const noon = at(0.5);
  assert.ok(noon.park > 0.18);
  assert.equal(noon.birds, noon.park);
  assert.equal(noon.birdDaylight, 1);
  assert.equal(at().birds, noon.birds);

  for (const phase of [0.25, 0.36, 0.5, 0.7, 0.75]) {
    assert.ok(Math.abs(at(phase).birds - noon.park) < 1e-9, `daytime phase ${phase}`);
  }
  for (const phase of [0.87, 0.9, 0.99, 0, 0.05, 0.13, -0.1]) {
    const night = at(phase);
    assert.equal(night.birds, 0, `night phase ${phase}`);
    assert.equal(night.birdDaylight, 0, `night phase ${phase}`);
  }

  const earlyDusk = at(0.78);
  const lateDusk = at(0.83);
  assert.ok(earlyDusk.birds < noon.birds && earlyDusk.birds > lateDusk.birds);
  assert.ok(lateDusk.birds > 0);
  const earlyDawn = at(0.17);
  const lateDawn = at(0.22);
  assert.ok(earlyDawn.birds > 0 && earlyDawn.birds < lateDawn.birds);
  assert.ok(lateDawn.birds < noon.birds);

  // Fountain and all other ambience keep their levels throughout the day and night.
  for (const phase of [0, 0.2, 0.5, 0.8, 0.95]) {
    const { birds, birdDaylight, ...rest } = at(phase);
    const { birds: dayBirds, birdDaylight: dayLight, ...dayRest } = noon;
    assert.deepEqual(rest, dayRest);
    assert.ok(Math.abs(birds - rest.park * birdDaylight) < 1e-12);
    assert.equal(dayBirds, dayRest.park * dayLight);
  }

  assert.equal(SILENT_MIX.birds, 0);
  assert.equal(SILENT_MIX.birdDaylight, 0);
});
