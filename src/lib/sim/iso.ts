/**
 * Pure helpers for the isometric city view. Nothing here touches the sim: the view is
 * derived from buildCityMap tiles and the ledger, so sim results and balance never change.
 *
 * Each sim tile becomes a BLOCK x BLOCK patch of world cells: a 2x2 group of lots plus a
 * road strip on its east and south edges, so blocks are separated by a street grid.
 */
import { MAP_SIZE, type CityMapModel, type MapTile } from "./city-map.ts";
import { pollutionIndex, type Bracket, type Ledger } from "./engine.ts";
import { protestTier, type ProtestTier } from "./events.ts";

export const BLOCK = 3;
export const TILE_W = 32;
export const TILE_H = 16;
export const FLOOR_H = 5;
/** Headroom above the ground diamond for the tallest towers and smoke. */
export const HEADROOM = 110;
/** At default zoom the view shows about 1/8 of the city by area. */
export const DEFAULT_VIEW_SHARE = 1 / 8;
export const HALL_TILE = { x: 8, y: 8 } as const;
/** Bounded airborne drone cap on normal runs (hook for later superintelligence endgame). */
export const MAX_DRONES = 16;

export type CellKind = "lot" | "road" | "bridge" | "river" | "sea" | "pier";

export type IsoCell = {
  wx: number;
  wy: number;
  kind: CellKind;
  /** Index into map.tiles. */
  tile: number;
};

export type StructureKind =
  | "arcology"
  | "fusion"
  | "logistics"
  | "spire"
  | "house"
  | "midrise"
  | "tower"
  | "megatower"
  | "shop"
  | "office"
  | "factory"
  | "solar"
  | "battery"
  | "tidal"
  | "wind"
  | "waterworks"
  | "wasteplant"
  | "data"
  | "hall"
  | "civic"
  | "school"
  | "clinic"
  | "tree"
  | "fountain"
  | "crane"
  | "containers"
  | "warehouse"
  | "ship";

export type Structure = {
  kind: StructureKind;
  wx: number;
  wy: number;
  /** Footprint in cells: 1 for a lot, 2 for a whole block. */
  size: 1 | 2;
  floors: number;
  /** Height in screen px at zoom 1. */
  height: number;
  lit: boolean;
  automated: boolean;
  staged: boolean;
  bracket?: Bracket;
  shuttered?: boolean;
  variant: number;
  tile: number;
};

export type Run = {
  axis: "x" | "y";
  /** Fixed coordinate (row or column) of the street. */
  line: number;
  from: number;
  to: number;
};

export type Skybridge = {
  ax: number;
  ay: number;
  bx: number;
  by: number;
  h: number;
};

export type IsoWorld = {
  size: number;
  cells: IsoCell[];
  structures: Structure[];
  skybridges: Skybridge[];
  runs: Run[];
};

export type ProtestScene = {
  tier: ProtestTier | 0;
  crowd: number;
  fires: number;
  barricades: number;
};

export type IsoState = {
  year: number;
  /** 0 with full power; up to 1 the deeper the blackout. */
  blackout: number;
  waterShort: boolean;
  /** 0..1, how far waste collection falls short. */
  wasteShort: number;
  pollution: number;
  /** 0..0.45 smog overlay strength. */
  haze: number;
  protest: ProtestScene;
  cars: number;
  walkers: number;
  /** City-wide automation share across sectors, 0..1. */
  autoShare: number;
  /** Share of street cars drawn as autonomous pods, 0..1. */
  podShare: number;
  /** Bounded airborne drone count (0..MAX_DRONES). */
  drones: number;
};

export type IsoView = { zoom: number; cx: number; cy: number };

export type Bounds = { minX: number; maxX: number; minY: number; maxY: number };

export function hash(...parts: (number | string)[]): number {
  let h = 2166136261;
  const text = parts.join("|");
  for (let i = 0; i < text.length; i += 1) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/** Deterministic 0..1 from any key. */
export function rand01(...parts: (number | string)[]): number {
  return hash(...parts) / 4294967296;
}

function clamp(n: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, n));
}

export function worldSize(mapSize = MAP_SIZE, block = BLOCK): number {
  return mapSize * block;
}

/** Top corner of world cell (wx, wy) in screen px at zoom 1. */
export function project(wx: number, wy: number): { x: number; y: number } {
  return { x: ((wx - wy) * TILE_W) / 2, y: ((wx + wy) * TILE_H) / 2 };
}

export function unproject(x: number, y: number): { wx: number; wy: number } {
  const a = x / (TILE_W / 2);
  const b = y / (TILE_H / 2);
  return { wx: (a + b) / 2, wy: (b - a) / 2 };
}

export function worldBounds(size = worldSize()): Bounds {
  return {
    minX: (-size * TILE_W) / 2,
    maxX: (size * TILE_W) / 2,
    minY: -HEADROOM,
    maxY: size * TILE_H,
  };
}

/** Screen area of the ground diamond at zoom 1. */
export function groundArea(size = worldSize()): number {
  return (size * TILE_W * size * TILE_H) / 2;
}

export function fitZoom(vw: number, vh: number, bounds = worldBounds()): number {
  return Math.min(vw / (bounds.maxX - bounds.minX), vh / (bounds.maxY - bounds.minY));
}

/** Zoom at which the viewport covers `share` of the ground diamond. */
export function defaultZoom(
  vw: number,
  vh: number,
  size = worldSize(),
  share = DEFAULT_VIEW_SHARE,
): number {
  const zoom = Math.sqrt((vw * vh) / (share * groundArea(size)));
  return Math.max(zoom, fitZoom(vw, vh, worldBounds(size)));
}

export function zoomRange(
  vw: number,
  vh: number,
  size = worldSize(),
): { min: number; max: number } {
  const min = fitZoom(vw, vh, worldBounds(size));
  return { min, max: Math.max(min * 2, defaultZoom(vw, vh, size) * 2.6) };
}

/** Share of the ground diamond the view covers (capped at 1). */
export function viewShare(view: IsoView, vw: number, vh: number, size = worldSize()): number {
  return Math.min(1, (vw * vh) / (view.zoom * view.zoom) / groundArea(size));
}

/** Screen point (zoom 1) at the middle of a sim tile's block. */
export function tileCenter(tx: number, ty: number): { x: number; y: number } {
  const mid = BLOCK * 0.5;
  return project(tx * BLOCK + mid - 0.5, ty * BLOCK + mid - 0.5);
}

export function hallView(vw: number, vh: number, size = worldSize()): IsoView {
  const c = tileCenter(HALL_TILE.x, HALL_TILE.y);
  return clampView({ zoom: defaultZoom(vw, vh, size), cx: c.x, cy: c.y - 20 }, vw, vh, size);
}

/** Keep the zoom in range and the viewport over the city. */
export function clampView(view: IsoView, vw: number, vh: number, size = worldSize()): IsoView {
  const bounds = worldBounds(size);
  const range = zoomRange(vw, vh, size);
  const zoom = clamp(view.zoom, range.min, range.max);
  const halfW = vw / zoom / 2;
  const halfH = vh / zoom / 2;
  const spanX = bounds.maxX - bounds.minX;
  const spanY = bounds.maxY - bounds.minY;
  const cx =
    halfW * 2 >= spanX
      ? (bounds.minX + bounds.maxX) / 2
      : clamp(view.cx, bounds.minX + halfW, bounds.maxX - halfW);
  const cy =
    halfH * 2 >= spanY
      ? (bounds.minY + bounds.maxY) / 2
      : clamp(view.cy, bounds.minY + halfH, bounds.maxY - halfH);
  return { zoom, cx, cy };
}

/** Viewport pixel to world screen coords (zoom 1). */
export function viewToScreen(
  px: number,
  py: number,
  view: IsoView,
  vw: number,
  vh: number,
): { x: number; y: number } {
  return { x: view.cx + (px - vw / 2) / view.zoom, y: view.cy + (py - vh / 2) / view.zoom };
}

/** Zoom by `factor` keeping the viewport point (px, py) fixed. */
export function zoomAt(
  view: IsoView,
  factor: number,
  px: number,
  py: number,
  vw: number,
  vh: number,
  size = worldSize(),
): IsoView {
  const before = viewToScreen(px, py, view, vw, vh);
  const range = zoomRange(vw, vh, size);
  const zoom = clamp(view.zoom * factor, range.min, range.max);
  const cx = before.x - (px - vw / 2) / zoom;
  const cy = before.y - (py - vh / 2) / zoom;
  return clampView({ zoom, cx, cy }, vw, vh, size);
}

/** Sim tile under a viewport point, or null off the map. */
export function pickTile(
  px: number,
  py: number,
  view: IsoView,
  vw: number,
  vh: number,
  mapSize = MAP_SIZE,
): { x: number; y: number } | null {
  const s = viewToScreen(px, py, view, vw, vh);
  const { wx, wy } = unproject(s.x, s.y);
  const x = Math.floor(wx / BLOCK);
  const y = Math.floor(wy / BLOCK);
  if (wx < 0 || wy < 0 || x >= mapSize || y >= mapSize) return null;
  return { x, y };
}

function cellKind(tile: MapTile, sx: number, sy: number): CellKind {
  const road = sx === BLOCK - 1 || sy === BLOCK - 1;
  if (tile.terrain === "sea") return tile.kind === "dock" ? "pier" : "sea";
  if (tile.terrain === "river")
    return tile.kind === "bridge" && sx === BLOCK - 1 ? "bridge" : "river";
  return road ? "road" : "lot";
}

export function buildCells(map: CityMapModel): IsoCell[] {
  const size = map.width * BLOCK;
  const cells: IsoCell[] = new Array(size * size);
  for (let wy = 0; wy < size; wy += 1) {
    for (let wx = 0; wx < size; wx += 1) {
      const tx = Math.floor(wx / BLOCK);
      const ty = Math.floor(wy / BLOCK);
      const index = ty * map.width + tx;
      const tile = map.tiles[index]!;
      cells[wy * size + wx] = { wx, wy, kind: cellKind(tile, wx % BLOCK, wy % BLOCK), tile: index };
    }
  }
  return cells;
}

function drivable(kind: CellKind | undefined): boolean {
  return kind === "road" || kind === "bridge";
}

/** Straight streets cars can drive: unbroken road or bridge runs along grid lines, at least 3 cells long. */
export function buildRuns(cells: IsoCell[], size: number): Run[] {
  const runs: Run[] = [];
  const at = (wx: number, wy: number) => cells[wy * size + wx]?.kind;
  for (let line = BLOCK - 1; line < size; line += BLOCK) {
    for (const axis of ["x", "y"] as const) {
      let start = -1;
      for (let i = 0; i <= size; i += 1) {
        const ok = i < size && drivable(axis === "x" ? at(i, line) : at(line, i));
        if (ok && start < 0) start = i;
        if (!ok && start >= 0) {
          if (i - start >= 3) runs.push({ axis, line, from: start, to: i - 1 });
          start = -1;
        }
      }
    }
  }
  return runs;
}

const STRUCT_DEPTH = (s: Structure) => s.wx + s.wy + (s.size - 1) * 2;

function lots(tx: number, ty: number): { wx: number; wy: number; sub: number }[] {
  const bx = tx * BLOCK;
  const by = ty * BLOCK;
  return [
    { wx: bx, wy: by, sub: 0 },
    { wx: bx + 1, wy: by, sub: 1 },
    { wx: bx, wy: by + 1, sub: 2 },
    { wx: bx + 1, wy: by + 1, sub: 3 },
  ];
}

function make(
  kind: StructureKind,
  at: { wx: number; wy: number },
  tile: MapTile,
  index: number,
  floors: number,
  opts: Partial<Pick<Structure, "size" | "lit" | "height">> = {},
): Structure {
  const variant = hash(kind, at.wx, at.wy) % 1000;
  const base =
    kind === "tree" || kind === "fountain" || kind === "solar" || kind === "containers" ? 0 : 3;
  return {
    kind,
    wx: at.wx,
    wy: at.wy,
    size: opts.size ?? 1,
    floors,
    height: opts.height ?? base + floors * FLOOR_H,
    lit: opts.lit ?? true,
    automated: tile.automated,
    staged: tile.staged,
    bracket: tile.bracket,
    shuttered: tile.shuttered,
    variant,
    tile: index,
  };
}

/** What stands on each block, from the sim tile. Deterministic per tile. */
export function planStructures(map: CityMapModel): Structure[] {
  const out: Structure[] = [];
  map.tiles.forEach((tile, index) => {
    const spots = lots(tile.x, tile.y);
    const whole = spots[0]!;
    const r = (sub: number, salt = "") => rand01(tile.x, tile.y, sub, salt);
    switch (tile.kind) {
      case "house": {
        const b = tile.bracket;
        if (tile.density >= 4) {
          const floors = (b === "rich" ? 15 : b === "poor" ? 12 : 14) + Math.floor(r(0, "f") * 4);
          out.push(make("megatower", whole, tile, index, floors, { size: 2 }));
          break;
        }
        const treeChance = b === "rich" ? 0.24 : b === "poor" ? 0.08 : 0.18;
        const twoStoryChance = b === "rich" ? 0.6 : b === "poor" ? 0.18 : 0.35;
        for (const spot of spots) {
          if (tile.density === 1) {
            if (r(spot.sub) < treeChance)
              out.push(make("tree", spot, tile, index, 0, { height: b === "rich" ? 12 : 10 }));
            else
              out.push(
                make("house", spot, tile, index, r(spot.sub, "f") < twoStoryChance ? 2 : 1),
              );
          } else if (tile.density === 2) {
            const baseF = b === "rich" ? 3 : b === "poor" ? 3 : 3;
            out.push(make("midrise", spot, tile, index, baseF + Math.floor(r(spot.sub, "f") * 3)));
          } else {
            const tall = r(spot.sub, "f");
            const minFloors = b === "rich" ? 9 : b === "poor" ? 6 : 8;
            const span = b === "rich" ? 7 : b === "poor" ? 5 : 7;
            out.push(
              tall < 0.2
                ? make("midrise", spot, tile, index, 5)
                : make("tower", spot, tile, index, minFloors + Math.floor(tall * span)),
            );
          }
        }
        break;
      }
      case "shop": {
        const open = tile.density > 0;
        for (const spot of spots)
          out.push(
            make("shop", spot, tile, index, 1 + (r(spot.sub, "f") < 0.3 ? 1 : 0), { lit: open }),
          );
        break;
      }
      case "office":
        out.push(
          make("office", whole, tile, index, 12 + Math.floor(r(0, "f") * 8), {
            size: 2,
            lit: tile.density > 0,
          }),
        );
        break;
      case "power":
        out.push(make("factory", whole, tile, index, 3, { size: 2 }));
        break;
      case "solar":
        for (const spot of spots) out.push(make("solar", spot, tile, index, 0, { height: 3 }));
        break;
      case "battery":
        for (const spot of spots) out.push(make("battery", spot, tile, index, 1));
        break;
      case "tidal":
        out.push(make("tidal", whole, tile, index, 0, { size: 2, height: 8 }));
        break;
      case "wind":
        out.push(make("wind", whole, tile, index, 0, { size: 2, height: 24 }));
        break;
      case "water":
        out.push(make("waterworks", whole, tile, index, 2, { size: 2 }));
        break;
      case "waste":
        out.push(make("wasteplant", whole, tile, index, 2, { size: 2 }));
        break;
      case "data":
        out.push(make("data", whole, tile, index, 2, { size: 2 }));
        break;
      case "hall":
        out.push(make("hall", whole, tile, index, 4, { size: 2 }));
        break;
      case "arcology":
        out.push(make("arcology", whole, tile, index, 6, { size: 2, height: 34 }));
        break;
      case "fusion":
        out.push(make("fusion", whole, tile, index, 5, { size: 2, height: 22 }));
        break;
      case "logistics":
        out.push(make("logistics", whole, tile, index, 3, { size: 2, height: 15 }));
        break;
      case "spire":
        out.push(make("spire", whole, tile, index, 7, { size: 2, height: 38 }));
        break;
      case "civic":
        out.push(make("civic", whole, tile, index, 3 + Math.floor(r(0, "f") * 2), { size: 2 }));
        break;
      case "school":
        out.push(make("school", whole, tile, index, 2, { size: 2 }));
        break;
      case "clinic":
        out.push(make("clinic", whole, tile, index, 3, { size: 2 }));
        break;
      case "park":
        for (const spot of spots) {
          if (spot.sub === 3) out.push(make("fountain", spot, tile, index, 0, { height: 4 }));
          else
            out.push(
              make("tree", spot, tile, index, 0, { height: 10 + Math.floor(r(spot.sub) * 5) }),
            );
        }
        break;
      case "dock": {
        if (tile.terrain === "sea") {
          if (r(0, "ship") < 0.6)
            out.push(make("ship", whole, tile, index, 1, { size: 2, height: 9 }));
        } else {
          for (const spot of spots) {
            if (spot.sub === 0) out.push(make("crane", spot, tile, index, 0, { height: 34 }));
            else
              out.push(
                make("containers", spot, tile, index, 0, {
                  height: 6 + Math.floor(r(spot.sub) * 3) * 3,
                }),
              );
          }
        }
        break;
      }
      default: {
        if (tile.terrain !== "land") break;
        for (const spot of spots) {
          const v = r(spot.sub, "e");
          if (tile.zone === "industrial") {
            if (v < 0.22) out.push(make("warehouse", spot, tile, index, 1));
          } else if (tile.zone === "none" || tile.zone === "residential") {
            if (v < 0.3)
              out.push(make("tree", spot, tile, index, 0, { height: 9 + Math.floor(v * 10) }));
          }
        }
      }
    }
  });
  return out.sort((a, b) => STRUCT_DEPTH(a) - STRUCT_DEPTH(b) || a.wy - b.wy || a.wx - b.wx);
}

export function planSkybridges(structures: readonly Structure[], map: CityMapModel): Skybridge[] {
  const megaByTile = new Map<string, Structure>();
  for (const s of structures) {
    if (s.kind !== "megatower") continue;
    const tile = map.tiles[s.tile];
    if (tile) megaByTile.set(`${tile.x},${tile.y}`, s);
  }
  const out: Skybridge[] = [];
  for (const [key, a] of megaByTile) {
    const [tx, ty] = key.split(",").map(Number) as [number, number];
    for (const [nx, ny] of [
      [tx + 1, ty],
      [tx, ty + 1],
    ] as const) {
      const b = megaByTile.get(`${nx},${ny}`);
      if (!b) continue;
      if (rand01("sky", tx, ty, nx, ny) > 0.65) continue;
      const h = Math.round(Math.min(a.height, b.height) * 0.62);
      out.push({
        ax: a.wx + 1,
        ay: a.wy + 1,
        bx: b.wx + 1,
        by: b.wy + 1,
        h,
      });
    }
  }
  return out;
}

export function buildIsoWorld(map: CityMapModel): IsoWorld {
  const size = map.width * BLOCK;
  const cells = buildCells(map);
  const structures = planStructures(map);
  return {
    size,
    cells,
    structures,
    skybridges: planSkybridges(structures, map),
    runs: buildRuns(cells, size),
  };
}

const CROWD: Record<ProtestTier, number> = { 1: 18, 2: 38, 3: 62, 4: 90 };
const FIRES: Record<ProtestTier, number> = { 1: 0, 2: 0, 3: 3, 4: 7 };
const BARRICADES: Record<ProtestTier, number> = { 1: 0, 2: 3, 3: 5, 4: 8 };

/** The protest to show this year: the worst of a running wave and this year's flare. */
export function protestScene(ledger: Ledger): ProtestScene {
  const lines: number[] = [];
  const wave = ledger.unrest?.wave;
  if (wave && wave.yearsLeft > 0) lines.push(wave.line);
  const flare = ledger.unrest?.flare;
  if (flare && flare.year === ledger.year) lines.push(flare.line);
  if (lines.length === 0) return { tier: 0, crowd: 0, fires: 0, barricades: 0 };
  const tier = protestTier(Math.min(...lines));
  return { tier, crowd: CROWD[tier], fires: FIRES[tier], barricades: BARRICADES[tier] };
}

/** How the city looks this year. Pure: same ledger, same picture. */
export function isoState(ledger: Ledger): IsoState {
  const covers = ledger.covers ?? { power: 1, water: 1, waste: 1 };
  const blackout = covers.power < 1 ? clamp((1 - covers.power) * 3, 0.25, 1) : 0;
  const wasteShort = covers.waste < 1 ? clamp((1 - covers.waste) * 4, 0.2, 1) : 0;
  let pollution = 100;
  try {
    pollution = pollutionIndex({
      sectors: ledger.sectors ?? [],
      energy: ledger.energy,
      policies: ledger.policies ?? {},
      covers,
      population: ledger.population,
    });
  } catch {
    pollution = 100;
  }
  if (!Number.isFinite(pollution)) pollution = 100;
  const haze = clamp((pollution - 95) / 220, 0, 0.45);
  const protest = protestScene(ledger);
  const people = Math.max(0, ledger.population ?? 0) / 72_000;
  const econ = clamp(1 - Math.max(0, (ledger.unemployment ?? 0.06) - 0.06) * 2.5, 0.35, 1.1);
  const powerFactor = blackout > 0 ? clamp(1 - blackout * 0.6, 0.35, 1) : 1;
  const streetFactor = protest.tier ? 1 - protest.tier * 0.1 : 1;
  const cars = Math.round(clamp((14 + people * 34) * econ * powerFactor * streetFactor, 4, 70));
  const walkers = Math.round(clamp((10 + people * 24) * econ, 6, 48));
  const sectors = ledger.sectors ?? [];
  let totalEmp = 0;
  let totalAuto = 0;
  let transEmp = 0;
  let transAuto = 0;
  for (const s of sectors) {
    const e = Math.max(0, s.employed ?? 0);
    const a = Math.max(0, s.automatons ?? 0);
    totalEmp += e;
    totalAuto += a;
    if (s.id === "transport") {
      transEmp += e;
      transAuto += a;
    }
  }
  const autoShare = totalEmp + totalAuto > 0 ? clamp(totalAuto / (totalEmp + totalAuto), 0, 1) : 0;
  const transShare =
    transEmp + transAuto > 0 ? clamp(transAuto / (transEmp + transAuto), 0, 1) : autoShare;
  const podShare = clamp(Math.max(transShare, autoShare * 0.85), 0, 0.92);
  const rawDrones =
    autoShare < 0.05 && totalAuto < 200
      ? 0
      : Math.round(clamp((autoShare * 18 + Math.min(4, totalAuto / 8000)) * powerFactor, 1, MAX_DRONES));
  const dronesCount = blackout > 0.7 ? 0 : Math.min(MAX_DRONES, rawDrones);
  return {
    year: ledger.year,
    blackout,
    waterShort: covers.water < 1,
    wasteShort,
    pollution,
    haze,
    protest,
    cars,
    walkers,
    autoShare,
    podShare,
    drones: dronesCount,
  };
}

export type Spot = { wx: number; wy: number; seed: number };

function roadCellsNear(world: IsoWorld, tx: number, ty: number, radius: number): IsoCell[] {
  const out: IsoCell[] = [];
  const x0 = Math.max(0, (tx - radius) * BLOCK);
  const y0 = Math.max(0, (ty - radius) * BLOCK);
  const x1 = Math.min(world.size - 1, (tx + radius + 1) * BLOCK - 1);
  const y1 = Math.min(world.size - 1, (ty + radius + 1) * BLOCK - 1);
  for (let wy = y0; wy <= y1; wy += 1) {
    for (let wx = x0; wx <= x1; wx += 1) {
      const cell = world.cells[wy * world.size + wx]!;
      if (cell.kind === "road") out.push(cell);
    }
  }
  return out;
}

/**
 * Where protesters stand: packed into the streets right in front of city hall, then
 * spilling over the blockaded squares the sim marked. Deterministic for a given map and scene.
 */
export function crowdSpots(world: IsoWorld, map: CityMapModel, scene: ProtestScene): Spot[] {
  if (!scene.tier || scene.crowd <= 0) return [];
  const hx = HALL_TILE.x * BLOCK;
  const hy = HALL_TILE.y * BLOCK;
  const road = (wx: number, wy: number) => world.cells[wy * world.size + wx]?.kind === "road";
  // The hall block's own streets face the viewer (south-west and south-east): the front of the crowd.
  const front: IsoCell[] = [];
  const ring: IsoCell[] = [];
  for (let wy = hy - 1; wy <= hy + BLOCK - 1; wy += 1) {
    for (let wx = hx - 1; wx <= hx + BLOCK - 1; wx += 1) {
      if (!road(wx, wy)) continue;
      const cell = world.cells[wy * world.size + wx]!;
      if (wx === hx + BLOCK - 1 || wy === hy + BLOCK - 1) front.push(cell);
      else ring.push(cell);
    }
  }
  const spill = scene.tier >= 3 ? roadCellsNear(world, HALL_TILE.x, HALL_TILE.y, 1) : [];
  const marked: IsoCell[] = [];
  const autoRoads: IsoCell[] = [];
  for (const tile of map.tiles) {
    if (tile.protest) {
      for (const cell of roadCellsNear(world, tile.x, tile.y, 0)) marked.push(cell);
    }
    if (scene.tier >= 3 && (tile.kind === "data" || (tile.automated && tile.kind !== "empty"))) {
      for (const cell of roadCellsNear(world, tile.x, tile.y, 0)) autoRoads.push(cell);
    }
  }
  const spots: Spot[] = [];
  for (let i = 0; i < scene.crowd; i += 1) {
    const roll = rand01("crowd-pool", i);
    let list: IsoCell[];
    if (autoRoads.length > 0 && roll < 0.34) list = autoRoads;
    else if (marked.length > 0 && roll < 0.5) list = marked;
    else if (spill.length > 0 && roll < 0.36) list = spill;
    else if (ring.length > 0 && roll < 0.52) list = ring;
    else list = front;
    if (list.length === 0) list = front.length > 0 ? front : ring;
    if (list.length === 0) break;
    const cell = list[hash("crowd", i, scene.tier) % list.length]!;
    spots.push({
      wx: cell.wx + 0.08 + rand01("cx", i) * 0.84,
      wy: cell.wy + 0.08 + rand01("cy", i) * 0.84,
      seed: hash("walker", i),
    });
  }
  return spots;
}

/** Barricades and fires sit on the streets next to city hall, and outside automated buildings in reckless waves. */
export function hotSpots(world: IsoWorld, count: number, salt: string, map?: CityMapModel): Spot[] {
  if (count <= 0) return [];
  const near = roadCellsNear(world, HALL_TILE.x, HALL_TILE.y, 2);
  const autoRoads: IsoCell[] = [];
  if (map) {
    for (const tile of map.tiles) {
      if (tile.kind === "data" || (tile.automated && tile.protest)) {
        for (const cell of roadCellsNear(world, tile.x, tile.y, 0)) autoRoads.push(cell);
      }
    }
  }
  if (near.length === 0 && autoRoads.length === 0) return [];
  const out: Spot[] = [];
  for (let i = 0; i < count; i += 1) {
    const useAuto = autoRoads.length > 0 && i % 5 < 2;
    const pool = useAuto ? autoRoads : near.length > 0 ? near : autoRoads;
    const cell = pool[hash(salt, i) % pool.length]!;
    out.push({ wx: cell.wx + 0.5, wy: cell.wy + 0.5, seed: hash(salt, "s", i) });
  }
  return out;
}

/** Trash piles at the curb in homes and shop districts while collection falls short. */
export function trashSpots(world: IsoWorld, map: CityMapModel, wasteShort: number): Spot[] {
  if (wasteShort <= 0) return [];
  const want = Math.round(10 + wasteShort * 50);
  const candidates: IsoCell[] = [];
  for (const cell of world.cells) {
    if (cell.kind !== "road") continue;
    const tile = map.tiles[cell.tile]!;
    if (tile.kind === "house" || tile.kind === "shop") candidates.push(cell);
  }
  if (candidates.length === 0) return [];
  const out: Spot[] = [];
  for (let i = 0; i < want; i += 1) {
    const cell = candidates[hash("trash", i) % candidates.length]!;
    out.push({
      wx: cell.wx + 0.1 + rand01("tx", i) * 0.3,
      wy: cell.wy + 0.1 + rand01("ty", i) * 0.3,
      seed: hash("trash-s", i),
    });
  }
  return out;
}

export type Mover = {
  run: number;
  offset: number;
  speed: number;
  dir: 1 | -1;
  lane: number;
  color: number;
  /** True for autonomous self-driving pods/trucks. */
  pod?: boolean;
};

/** Cars or walkers spread over the streets, deterministic per year and count. */
export function movers(
  runs: Run[],
  count: number,
  year: number,
  salt: string,
  speed: [number, number],
  podShare = 0,
): Mover[] {
  if (runs.length === 0 || count <= 0) return [];
  const podCount = Math.round(count * clamp(podShare, 0, 1));
  const out: Mover[] = [];
  for (let i = 0; i < count; i += 1) {
    const run = hash(salt, year, i) % runs.length;
    out.push({
      run,
      offset: rand01(salt, "o", year, i),
      speed: speed[0] + rand01(salt, "s", year, i) * (speed[1] - speed[0]),
      dir: hash(salt, "d", year, i) % 2 === 0 ? 1 : -1,
      lane: hash(salt, "l", year, i) % 2 === 0 ? 0.3 : 0.7,
      color: hash(salt, "c", year, i) % 8,
      pod: i < podCount,
    });
  }
  return out;
}

export type Drone = {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  alt: number;
  speed: number;
  phase: number;
  kind: "delivery" | "utility";
};

/**
 * Bounded airborne drones flying between data centers, docks, commercial blocks and towers.
 * Capped at `cap` (default MAX_DRONES = 16); later superintelligence endgame can raise the cap.
 */
export function drones(
  world: IsoWorld,
  map: CityMapModel,
  count: number,
  year: number,
  cap = MAX_DRONES,
): Drone[] {
  const n = Math.min(cap, Math.max(0, Math.round(count)));
  if (n <= 0) return [];
  const hubs: { wx: number; wy: number }[] = [];
  const targets: { wx: number; wy: number }[] = [];
  for (const t of map.tiles) {
    const wx = t.x * BLOCK + 1;
    const wy = t.y * BLOCK + 1;
    if (t.kind === "data" || t.kind === "dock" || t.kind === "hall") hubs.push({ wx, wy });
    if (t.kind === "house" || t.kind === "shop" || t.kind === "office" || t.kind === "civic") {
      targets.push({ wx, wy });
    }
  }
  if (hubs.length === 0) hubs.push({ wx: HALL_TILE.x * BLOCK + 1, wy: HALL_TILE.y * BLOCK + 1 });
  if (targets.length === 0) targets.push({ wx: world.size / 2, wy: world.size / 2 });
  const out: Drone[] = [];
  for (let i = 0; i < n; i += 1) {
    const a = hubs[hash("dr-a", year, i) % hubs.length]!;
    const b = targets[hash("dr-b", year, i) % targets.length]!;
    out.push({
      x0: a.wx,
      y0: a.wy,
      x1: b.wx,
      y1: b.wy,
      alt: 36 + rand01("dr-alt", year, i) * 34,
      speed: 0.045 + rand01("dr-sp", year, i) * 0.045,
      phase: rand01("dr-ph", year, i),
      kind: i % 3 === 0 ? "utility" : "delivery",
    });
  }
  return out;
}

export function droneAt(d: Drone, t: number): { wx: number; wy: number; alt: number } {
  const u = (d.phase + t * d.speed) % 2;
  const f = u <= 1 ? u : 2 - u;
  const bob = Math.sin(t * 3.2 + d.phase * 12) * 1.6;
  return {
    wx: d.x0 + (d.x1 - d.x0) * f,
    wy: d.y0 + (d.y1 - d.y0) * f,
    alt: d.alt + bob,
  };
}

/**
 * Position of a mover at time t (seconds): fractional world coords strictly inside its drivable run.
 * Uses smooth ping-pong with an inset margin so cars and walkers never overshoot dead-end riverbanks
 * or sea edges, and keeps walkers inside bridge sidewalks (0.13 / 0.87) rather than over open water.
 */
export function moverAt(
  run: Run,
  mover: Mover,
  t: number,
  sidewalk = false,
): { wx: number; wy: number; dir: 1 | -1 } {
  const inset = sidewalk ? 0.22 : 0.28;
  const minPos = run.from + inset;
  const maxPos = run.to + 1 - inset;
  const span = Math.max(0.5, maxPos - minPos);
  const period = span * 2;
  const raw = (mover.offset * period + mover.dir * mover.speed * t) % period;
  const u = (raw + period) % period;
  const forward = u <= span;
  const along = forward ? minPos + u : maxPos - (u - span);
  const effDir: 1 | -1 = forward ? 1 : -1;
  // Drive on the right: each direction gets its own lane; walkers stay safely inside bridge & street sidewalks.
  const lane = sidewalk ? (mover.lane < 0.5 ? 0.13 : 0.87) : effDir > 0 ? 0.68 : 0.32;
  if (run.axis === "x") return { wx: along, wy: run.line + lane, dir: effDir };
  return { wx: run.line + lane, wy: along, dir: effDir };
}

/** 0 at noon up to `max` at midnight; `phase` is 0..1 through a day. */
export function darkness(phase: number, max = 0.5): number {
  const v = Math.cos(phase * Math.PI * 2);
  return clamp(v, 0, 1) * max;
}
