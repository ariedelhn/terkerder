import assert from "node:assert/strict";
import test from "node:test";
import { buildCityMap } from "./city-map.ts";
import { openingState, type Ledger } from "./engine.ts";
import {
  BLOCK,
  HALL_TILE,
  buildIsoWorld,
  crowdSpots,
  isoState,
  project,
  tileCenter,
} from "./iso.ts";
import {
  DEFAULT_SOUND_SETTINGS,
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
  assert.ok(nearT4.protest > farT4.protest, "protest should be louder near the crowd than far away");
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
