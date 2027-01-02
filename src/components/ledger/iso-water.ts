/**
 * Step 2 of the map graphics overhaul: mirror water for the sea and river.
 *
 * Everything here is baked into the cached ground layer (gradients, shoreline
 * foam, quay walls, fake reflections, dock lamps), so the per-frame cost is
 * only the handful of animated glints in drawWaterGlints(). Classic is never
 * routed here.
 */
import { project, rand01, type IsoWorld, type Structure } from "@/lib/sim/iso";
import { gfxCheap } from "./iso-quality";
import type { LightingProfile, MapStyle } from "./iso-lighting";

type Ctx = CanvasRenderingContext2D;
type Rect = { x0: number; y0: number; x1: number; y1: number };

const HW = 26;
const TILE_H = 26;

type WaterLook = {
  /** Gradient stops across the water, from the sun side outward. */
  readonly stops: readonly [string, string, string, string];
  /** Baked caustic / sheen stroke colour. */
  readonly sheen: string;
  readonly sheenAlpha: number;
  /** Shoreline foam / edge highlight. */
  readonly foam: string;
  readonly foamAlpha: number;
  /** Morning mist near the shore. */
  readonly mist: string | null;
  /** Fake reflection tint for buildings (multiplied look via alpha). */
  readonly reflAlpha: number;
  readonly reflWarm: string | null;
  /** Animated glints. */
  readonly glint: string;
  readonly glintAlpha: number;
  /** Quay wall faces. */
  /** Step 5: ripple crest highlight / trough shade, as "r,g,b". */
  readonly crest: string;
  readonly crestAlpha: number;
  readonly trough: string;
  readonly troughAlpha: number;
  /** Shallow tint near shores, "r,g,b", and its strength. */
  readonly shallow: string;
  readonly shallowAlpha: number;
  /** Deep-water tint far from shore. */
  readonly deepTint: string;
  readonly deepAlpha: number;
};

const LOOKS: Record<Exclude<MapStyle, "classic">, WaterLook> = {
  morning: {
    stops: ["#f2c27e", "#e79aaa", "#b48eae", "#6f8fb4"],
    sheen: "#fff0e2",
    sheenAlpha: 0.2,
    foam: "#fff1e6",
    foamAlpha: 0.55,
    mist: "rgba(255,228,220,0.34)",
    reflAlpha: 0.2,
    reflWarm: null,
    glint: "#fff4e6",
    glintAlpha: 0.7,
    crest: "255,240,232",
    crestAlpha: 0.34,
    trough: "90,70,110",
    troughAlpha: 0.12,
    shallow: "255,196,180",
    shallowAlpha: 0.3,
    deepTint: "60,80,140",
    deepAlpha: 0.18,
  },
  day: {
    stops: ["#3fc3c4", "#2aa6c4", "#1f86b4", "#1a6ea4"],
    sheen: "#d8fbff",
    sheenAlpha: 0.2,
    foam: "#ffffff",
    foamAlpha: 0.92,
    mist: null,
    reflAlpha: 0.2,
    reflWarm: null,
    glint: "#ffffff",
    glintAlpha: 0.95,
    crest: "225,252,255",
    crestAlpha: 0.42,
    trough: "6,60,110",
    troughAlpha: 0.2,
    shallow: "70,232,214",
    shallowAlpha: 0.62,
    deepTint: "8,52,120",
    deepAlpha: 0.3,
  },
  evening: {
    stops: ["#3d6a70", "#2f5a66", "#234a5a", "#18384a"],
    sheen: "#ffd9a0",
    sheenAlpha: 0.26,
    foam: "#fff6ea",
    foamAlpha: 0.62,
    mist: null,
    reflAlpha: 0.26,
    reflWarm: "#ffb066",
    glint: "#ffe3a8",
    glintAlpha: 0.85,
    crest: "236,214,196",
    crestAlpha: 0.26,
    trough: "4,18,30",
    troughAlpha: 0.22,
    shallow: "214,150,120",
    shallowAlpha: 0.22,
    deepTint: "6,26,44",
    deepAlpha: 0.25,
  },
  night: {
    stops: ["#142a4e", "#0f2142", "#0b1a36", "#08142c"],
    sheen: "#6f93c8",
    sheenAlpha: 0.12,
    foam: "#d4e6ff",
    foamAlpha: 0.34,
    mist: null,
    reflAlpha: 0.34,
    reflWarm: "#ffc46a",
    glint: "#a9c8f4",
    glintAlpha: 0.45,
    crest: "150,180,225",
    crestAlpha: 0.16,
    trough: "0,4,14",
    troughAlpha: 0.25,
    shallow: "40,80,130",
    shallowAlpha: 0.25,
    deepTint: "2,8,24",
    deepAlpha: 0.3,
  },
};

/** Quay wall faces: [sunlit, shaded] per time of day. */
const QUAY: Record<Exclude<MapStyle, "classic">, readonly [string, string]> = {
  morning: ["#b9a08e", "#6f6a80"],
  day: ["#a9a49a", "#6e7078"],
  evening: ["#b08a62", "#5a5266"],
  night: ["#3a445c", "#232a3c"],
};

function look(profile: LightingProfile): WaterLook | null {
  if (!profile.isOverhaul || profile.mode === "classic") return null;
  return LOOKS[profile.mode];
}

function isWater(kind: string, waterShort: boolean): boolean {
  if (kind === "sea" || kind === "pier") return true;
  if (kind === "river" || kind === "bridge") return !waterShort;
  return false;
}

function overlaps(a: Rect, b: Rect | null): boolean {
  return !b || (a.x1 >= b.x0 && a.x0 <= b.x1 && a.y1 >= b.y0 && a.y0 <= b.y1);
}

function cellRect(wx: number, wy: number): Rect {
  const n = project(wx, wy);
  return { x0: n.x - HW, y0: n.y, x1: n.x + HW, y1: n.y + TILE_H };
}

/** Slightly enlarged diamond so neighbouring water cells overlap and leave no seams. */
function waterDiamond(ctx: Ctx, wx: number, wy: number, grow: number) {
  // Cell corners (wx,wy)-(wx+1,wy+1), pushed out by grow so neighbours overlap.
  const n = project(wx - grow, wy - grow);
  const e = project(wx + 1 + grow, wy - grow);
  const so = project(wx + 1 + grow, wy + 1 + grow);
  const w = project(wx - grow, wy + 1 + grow);
  ctx.moveTo(n.x, n.y);
  ctx.lineTo(e.x, e.y);
  ctx.lineTo(so.x, so.y);
  ctx.lineTo(w.x, w.y);
  ctx.closePath();
}

type WaterInfo = {
  key: string;
  cells: { wx: number; wy: number; kind: string }[];
  bounds: Rect;
};

const infoCache = new WeakMap<IsoWorld, WaterInfo>();

function waterInfo(world: IsoWorld, waterShort: boolean): WaterInfo {
  const key = waterShort ? "dry" : "wet";
  const hit = infoCache.get(world);
  if (hit && hit.key === key) return hit;
  const cells: WaterInfo["cells"] = [];
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const c of world.cells) {
    if (!isWater(c.kind, waterShort)) continue;
    cells.push({ wx: c.wx, wy: c.wy, kind: c.kind });
    const n = project(c.wx, c.wy);
    x0 = Math.min(x0, n.x - HW);
    x1 = Math.max(x1, n.x + HW);
    y0 = Math.min(y0, n.y);
    y1 = Math.max(y1, n.y + TILE_H);
  }
  const info = { key, cells, bounds: { x0, y0, x1, y1 } };
  infoCache.set(world, info);
  return info;
}

function clipWater(ctx: Ctx, info: WaterInfo, view: Rect | null) {
  ctx.beginPath();
  for (const c of info.cells) {
    if (view && !overlaps(cellRect(c.wx, c.wy), view)) continue;
    waterDiamond(ctx, c.wx, c.wy, 0.06);
  }
  ctx.clip("nonzero");
}

/** Edges of a cell: [neighbour dx, dy, edge start, edge end] in world cells. */
const EDGES: readonly [number, number, number, number, number, number][] = [
  [0, -1, 0, 0, 1, 0], // north edge, neighbour above
  [1, 0, 1, 0, 1, 1], // east
  [0, 1, 0, 1, 1, 1], // south
  [-1, 0, 0, 0, 0, 1], // west
];

function kindAt(world: IsoWorld, wx: number, wy: number): string | null {
  if (wx < 0 || wy < 0 || wx >= world.size || wy >= world.size) return null;
  return world.cells[wy * world.size + wx]?.kind ?? null;
}

/**
 * Baked mirror-water pass for the ground layer. Call after ground and cast
 * shadows; redraws pier decks and bridge decks on top afterwards (caller passes
 * the redraw callbacks so Classic drawing code stays in iso-draw).
 */
export function drawWaterSurface(
  ctx: Ctx,
  world: IsoWorld,
  waterShort: boolean,
  view: Rect | null,
  profile: LightingProfile,
  redrawDecks: (ctx: Ctx, wx: number, wy: number, kind: string) => void,
) {
  const L = look(profile);
  if (!L) return;
  const info = waterInfo(world, waterShort);
  if (!info.cells.length) return;
  const b = info.bounds;
  const night = profile.mode === "night";
  const evening = profile.mode === "evening";
  const morning = profile.mode === "morning";
  const quay = QUAY[profile.mode as Exclude<MapStyle, "classic">];

  ctx.save();
  // Paint each water diamond (slightly grown, plus a matching stroke) instead of
  // clipping: overlapping same-direction diamonds can cancel out under the clip rule.
  const paintWater = (style: string | CanvasGradient) => {
    ctx.fillStyle = style;
    ctx.beginPath();
    for (const c of info.cells) {
      if (view && !overlaps(cellRect(c.wx, c.wy), view)) continue;
      waterDiamond(ctx, c.wx, c.wy, 0.04);
    }
    ctx.fill("nonzero");
  };

  // 1. Mirror gradient. Evening: warm amber by the sun (south-west / lower left)
  // fading to deep teal. Morning: pale gold and pink from the east (right).
  let g: CanvasGradient;
  if (morning) g = ctx.createLinearGradient(b.x1, b.y1, b.x0, b.y0);
  else if (profile.mode === "day") g = ctx.createLinearGradient(b.x0, b.y0, b.x1, b.y1);
  else g = ctx.createLinearGradient(b.x0, b.y1, b.x1, b.y0);
  if (evening) {
    g.addColorStop(0, L.stops[0]);
    g.addColorStop(0.28, L.stops[1]);
    g.addColorStop(0.55, L.stops[2]);
    g.addColorStop(1, L.stops[3]);
  } else {
    g.addColorStop(0, L.stops[0]);
    g.addColorStop(0.32, L.stops[1]);
    g.addColorStop(0.68, L.stops[2]);
    g.addColorStop(1, L.stops[3]);
  }
  paintWater(g);

  // Evening: a warm rose band low over the water, like the sky on the horizon.
  if (evening) {
    const rg = ctx.createLinearGradient(b.x0, b.y1, (b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2);
    rg.addColorStop(0, "rgba(232,128,120,0.30)");
    rg.addColorStop(1, "rgba(232,128,120,0)");
    paintWater(rg);
  }

  // 2. Step 5: shallow-to-deep tint, then fine natural ripples (replacing the old sheen strokes).
  drawDepthTint(ctx, world, waterShort, view, L);
  if (evening) {
    // Warm sky tint low over the water.
    const wg = ctx.createLinearGradient(b.x0, b.y1, (b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2);
    wg.addColorStop(0, "rgba(236,150,110,0.16)");
    wg.addColorStop(1, "rgba(236,150,110,0)");
    paintWater(wg);
  }
  drawRipples(ctx, world, waterShort, view, L, profile.mode);

  ctx.save();
  clipWater(ctx, info, view);
  // 3. Fake reflections: flipped, faded, rippled silhouettes of shore buildings,
  // ships, turbines and tidal stations, stretched straight down the screen.
  drawReflections(ctx, world, waterShort, view, profile, L);

  ctx.restore();
  // 4. Morning mist hugging the shore.
  if (L.mist) {
    for (const c of info.cells) {
      if (view && !overlaps(cellRect(c.wx, c.wy), view)) continue;
      let shore = false;
      for (const [dx, dy] of EDGES) {
        const k = kindAt(world, c.wx + dx, c.wy + dy);
        if (k && !isWater(k, waterShort)) shore = true;
      }
      if (!shore) continue;
      const p = project(c.wx + 0.5, c.wy + 0.5);
      const mg = ctx.createRadialGradient(p.x, p.y, 1, p.x, p.y, 30);
      mg.addColorStop(0, L.mist);
      mg.addColorStop(1, "rgba(255,236,232,0)");
      ctx.fillStyle = mg;
      ctx.fillRect(p.x - 30, p.y - 30, 60, 60);
    }
  }
  ctx.restore();

  // 5. Quay walls, then Step 5 broken foam bands along the shore.
  ctx.save();
  ctx.lineCap = "butt";
  for (const c of info.cells) {
    if (view && !overlaps(cellRect(c.wx, c.wy), view)) continue;
    for (const [dx, dy, ax, ay, bx, by] of EDGES) {
      const k = kindAt(world, c.wx + dx, c.wy + dy);
      if (!k || isWater(k, waterShort)) continue;
      const a = project(c.wx + ax, c.wy + ay);
      const e = project(c.wx + bx, c.wy + by);
      // Quay wall: the land edge drops a few px into the water on the two
      // camera-facing edges (south and east), lit or shaded by the sun side.
      const facing = (dx === 0 && dy === 1) || (dx === 1 && dy === 0);
      if (facing && c.kind !== "bridge") {
        const lit = dx === 1 ? profile.sunSide === "right" : profile.sunSide === "left";
        ctx.fillStyle = lit ? quay[0] : quay[1];
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(e.x, e.y);
        ctx.lineTo(e.x, e.y + 3.2);
        ctx.lineTo(a.x, a.y + 3.2);
        ctx.closePath();
        ctx.fill();
      }
      ctx.globalAlpha = 1;
    }
  }
  ctx.restore();
  drawShoreFoam(ctx, world, waterShort, view, L);
  if (night && !gfxCheap()) drawNightStreaks(ctx, world, waterShort, view);

  // 6. Pier planks and bridge decks back on top of the water.
  for (const c of info.cells) {
    if (c.kind !== "pier" && c.kind !== "bridge") continue;
    if (view && !overlaps(cellRect(c.wx, c.wy), view)) continue;
    redrawDecks(ctx, c.wx, c.wy, c.kind);
  }

  // 7. Pier edges: a thin shadowed side, and warm dock lamps at night/evening.
  drawPierDetails(ctx, world, waterShort, view, profile, night, evening);
}


type ShoreField = { dist: Map<string, number>; edges: ShoreEdge[] };
type ShoreEdge = { wx: number; wy: number; ax: number; ay: number; bx: number; by: number; dx: number; dy: number };
const shoreCache = new WeakMap<IsoWorld, Map<string, ShoreField>>();

/** Distance (in tiles, capped) from each water cell to the nearest shore, plus the shore edges. */
function shoreField(world: IsoWorld, waterShort: boolean): ShoreField {
  let byKey = shoreCache.get(world);
  if (!byKey) {
    byKey = new Map();
    shoreCache.set(world, byKey);
  }
  const key = waterShort ? "dry" : "wet";
  const hit = byKey.get(key);
  if (hit) return hit;
  const info = waterInfo(world, waterShort);
  const dist = new Map<string, number>();
  const edges: ShoreEdge[] = [];
  let frontier: { wx: number; wy: number }[] = [];
  for (const c of info.cells) {
    let shore = false;
    for (const [dx, dy, ax, ay, bx, by] of EDGES) {
      const k = kindAt(world, c.wx + dx, c.wy + dy);
      if (k && !isWater(k, waterShort)) {
        shore = true;
        if (c.kind !== "bridge") edges.push({ wx: c.wx, wy: c.wy, ax, ay, bx, by, dx, dy });
      }
    }
    if (shore) {
      dist.set(c.wx + "," + c.wy, 0);
      frontier.push({ wx: c.wx, wy: c.wy });
    }
  }
  const CAP = 6;
  for (let d = 1; d <= CAP && frontier.length; d += 1) {
    const next: { wx: number; wy: number }[] = [];
    for (const c of frontier) {
      for (const [dx, dy] of EDGES) {
        const nx = c.wx + dx;
        const ny = c.wy + dy;
        const k = kindAt(world, nx, ny);
        if (!k || !isWater(k, waterShort)) continue;
        const kk = nx + "," + ny;
        if (dist.has(kk)) continue;
        dist.set(kk, d);
        next.push({ wx: nx, wy: ny });
      }
    }
    frontier = next;
  }
  const f = { dist, edges };
  byKey.set(key, f);
  return f;
}

function cellDist(f: ShoreField, wx: number, wy: number): number {
  return f.dist.get(wx + "," + wy) ?? 6;
}

/** Smooth distance estimate at a world point, bilinear over cell centres. */
function distAtPoint(f: ShoreField, x: number, y: number): number {
  const gx = x - 0.5;
  const gy = y - 0.5;
  const x0 = Math.floor(gx);
  const y0 = Math.floor(gy);
  const tx = gx - x0;
  const ty = gy - y0;
  const a = cellDist(f, x0, y0);
  const b = cellDist(f, x0 + 1, y0);
  const c = cellDist(f, x0, y0 + 1);
  const d = cellDist(f, x0 + 1, y0 + 1);
  return (a * (1 - tx) + b * tx) * (1 - ty) + (c * (1 - tx) + d * tx) * ty;
}

function smoothstep(a: number, b: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

/**
 * Step 5: shallow tint near the shores and a deep tint far out, painted as a
 * fine mesh of small quads in world space so the fade is smooth and never
 * shows tile edges.
 */
function drawDepthTint(ctx: Ctx, world: IsoWorld, waterShort: boolean, view: Rect | null, L: WaterLook) {
  const f = shoreField(world, waterShort);
  const info = waterInfo(world, waterShort);
  const m = ctx.getTransform();
  const sx = m.a || 1;
  const sy = m.d || 1;
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const c of info.cells) {
    if (view && !overlaps(cellRect(c.wx, c.wy), view)) continue;
    for (const [wx, wy] of [[c.wx, c.wy], [c.wx + 1, c.wy], [c.wx + 1, c.wy + 1], [c.wx, c.wy + 1]] as const) {
      const q = project(wx, wy);
      const px = sx * q.x + m.c * q.y + m.e;
      const py = m.b * q.x + sy * q.y + m.f;
      x0 = Math.min(x0, px); y0 = Math.min(y0, py);
      x1 = Math.max(x1, px); y1 = Math.max(y1, py);
    }
  }
  if (!isFinite(x0)) return;
  const cw = ctx.canvas.width;
  const ch = ctx.canvas.height;
  x0 = Math.max(0, Math.floor(x0) - 2);
  y0 = Math.max(0, Math.floor(y0) - 2);
  x1 = Math.min(cw, Math.ceil(x1) + 2);
  y1 = Math.min(ch, Math.ceil(y1) + 2);
  if (x1 <= x0 || y1 <= y0) return;
  // Low-res raster, smoothed when scaled up: continuous tint, no quad seams.
  const STEP = 3;
  const rw = Math.max(1, Math.ceil((x1 - x0) / STEP));
  const rh = Math.max(1, Math.ceil((y1 - y0) / STEP));
  const off = document.createElement("canvas");
  off.width = rw;
  off.height = rh;
  const oc = off.getContext("2d")!;
  const img = oc.createImageData(rw, rh);
  const data = img.data;
  const parse = (t: string) => t.split(",").map((v) => Number(v.trim()));
  const shc = parse(L.shallow);
  const dpc = parse(L.deepTint);
  const hw = HW;
  const hh = TILE_H / 2;
  for (let j = 0; j < rh; j += 1) {
    const py = y0 + (j + 0.5) * STEP;
    for (let i = 0; i < rw; i += 1) {
      const px = x0 + (i + 0.5) * STEP;
      const wx0 = (px - m.e) / sx;
      const wy0 = (py - m.f) / sy;
      const wx = wx0 / (2 * hw) + wy0 / (2 * hh);
      const wy = wy0 / (2 * hh) - wx0 / (2 * hw);
      const cx = Math.floor(wx);
      const cy = Math.floor(wy);
      const k = kindAt(world, cx, cy);
      if (!k || !isWater(k, waterShort) || k === "pier" || k === "bridge") continue;
      const d = distAtPoint(f, wx, wy);
      const sh = (1 - smoothstep(0.0, 2.6, d)) * L.shallowAlpha;
      const dp = smoothstep(2.2, 5.5, d) * L.deepAlpha;
      const o = (j * rw + i) * 4;
      if (sh > 0.012) {
        data[o] = shc[0]!; data[o + 1] = shc[1]!; data[o + 2] = shc[2]!;
        data[o + 3] = Math.round(sh * 255);
      } else if (dp > 0.012) {
        data[o] = dpc[0]!; data[o + 1] = dpc[1]!; data[o + 2] = dpc[2]!;
        data[o + 3] = Math.round(dp * 255);
      }
    }
  }
  oc.putImageData(img, 0, 0);
  ctx.save();
  clipWater(ctx, info, view);
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(off, x0, y0, rw * STEP, rh * STEP);
  ctx.restore();
}

/**
 * Step 5: fine natural ripples. Short, thin strokes laid along the two iso
 * axes in world space, placed on a jittered lattice (never a visible grid),
 * with varied length, and a crest highlight paired with a trough shade just
 * below it. Drawn as vectors in the cached layer, so they stay crisp at any
 * zoom the layer is baked for, and they are anchored to the water, not tiles.
 */
function drawRipples(ctx: Ctx, world: IsoWorld, waterShort: boolean, view: Rect | null, L: WaterLook, mode: string) {
  const info = waterInfo(world, waterShort);
  const f = shoreField(world, waterShort);
  const SU = 0.2;
  const SV = 0.17;
  const night = mode === "night";
  // Collect segments, then stroke them in a few opacity buckets (one path each).
  const BUCKETS = 6;
  const crest: number[][] = Array.from({ length: BUCKETS }, () => []);
  const trough: number[][] = Array.from({ length: BUCKETS }, () => []);
  const width: number[][] = Array.from({ length: BUCKETS }, () => []);
  for (const c of info.cells) {
    if (c.kind === "pier" || c.kind === "bridge") continue;
    if (view && !overlaps(cellRect(c.wx, c.wy), view)) continue;
    const us = [c.wx - c.wy, c.wx + 1 - c.wy, c.wx - c.wy - 1, c.wx + 1 - c.wy - 1];
    const vs = [c.wx + c.wy, c.wx + 1 + c.wy, c.wx + c.wy + 1, c.wx + 1 + c.wy + 1];
    const i0 = Math.ceil(Math.min(...us) / SU);
    const i1 = Math.floor(Math.max(...us) / SU);
    const j0 = Math.ceil(Math.min(...vs) / SV);
    const j1 = Math.floor(Math.max(...vs) / SV);
    for (let j = j0; j <= j1; j += 1) {
      for (let i = i0; i <= i1; i += 1) {
        const u = i * SU;
        const v = j * SV;
        const wx0 = (u + v) / 2;
        const wy0 = (v - u) / 2;
        if (wx0 < c.wx || wx0 >= c.wx + 1 || wy0 < c.wy || wy0 >= c.wy + 1) continue;
        const r0 = rand01(i, j, "rp0");
        const patch =
          0.5 +
          0.32 * Math.sin(i * 0.23 + j * 0.17 + 1.3) +
          0.18 * Math.sin(j * 0.41 - i * 0.11 + 0.4);
        if (r0 < 0.12 + 0.62 * (1 - patch)) continue;
        const wx = wx0 + (rand01(i, j, "rpu") - 0.5) * SU;
        const wy = wy0 + (rand01(i, j, "rpv") - 0.5) * SV;
        const r1 = rand01(i, j, "rp1");
        const r2 = rand01(i, j, "rp2");
        const r3 = rand01(i, j, "rp3");
        const len = 0.06 + r1 * 0.16 + (r2 > 0.9 ? 0.12 : 0);
        const d = distAtPoint(f, wx, wy);
        const near = 1 - 0.3 * smoothstep(1, 5, d);
        const strength = Math.min(1, (0.35 + r2 * 0.65) * near * (0.5 + 0.5 * patch) * (night ? 0.85 : 1));
        const tilt = (r3 - 0.5) * 0.05;
        const a = project(wx - len / 2, wy + len / 2 - tilt);
        const b = project(wx + len / 2, wy - len / 2 + tilt);
        const bend = (r1 - 0.5) * 1.4;
        const mx = (a.x + b.x) / 2;
        const my = (a.y + b.y) / 2 + bend;
        const q = Math.min(BUCKETS - 1, Math.floor(strength * BUCKETS));
        crest[q]!.push(a.x, a.y, mx, my, b.x, b.y);
        trough[q]!.push(a.x, a.y + 0.8, mx, my + 0.8, b.x, b.y + 0.8);
        width[q]!.push(0.5 + r1 * 0.35);
      }
    }
  }
  ctx.save();
  clipWater(ctx, info, view);
  ctx.lineCap = "round";
  for (let q = 0; q < BUCKETS; q += 1) {
    const segs = crest[q]!;
    if (!segs.length) continue;
    const st = (q + 0.5) / BUCKETS;
    ctx.strokeStyle = "rgba(" + L.trough + "," + (L.troughAlpha * st * 0.8).toFixed(3) + ")";
    ctx.lineWidth = 0.8;
    ctx.beginPath();
    const tr = trough[q]!;
    for (let k = 0; k < tr.length; k += 6) {
      ctx.moveTo(tr[k]!, tr[k + 1]!);
      ctx.quadraticCurveTo(tr[k + 2]!, tr[k + 3]!, tr[k + 4]!, tr[k + 5]!);
    }
    ctx.stroke();
    ctx.strokeStyle = "rgba(" + L.crest + "," + (L.crestAlpha * st).toFixed(3) + ")";
    const ws = width[q]!;
    let avg = 0;
    for (const w of ws) avg += w;
    ctx.lineWidth = avg / ws.length;
    ctx.beginPath();
    for (let k = 0; k < segs.length; k += 6) {
      ctx.moveTo(segs[k]!, segs[k + 1]!);
      ctx.quadraticCurveTo(segs[k + 2]!, segs[k + 3]!, segs[k + 4]!, segs[k + 5]!);
    }
    ctx.stroke();
  }
  ctx.restore();
}

/** Step 5: soft broken foam bands hugging the shore, fading outward. */
function drawShoreFoam(ctx: Ctx, world: IsoWorld, waterShort: boolean, view: Rect | null, L: WaterLook) {
  const f = shoreField(world, waterShort);
  const info = waterInfo(world, waterShort);
  ctx.save();
  clipWater(ctx, info, view);
  ctx.lineCap = "round";
  for (const e of f.edges) {
    if (view && !overlaps(cellRect(e.wx, e.wy), view)) continue;
    const a = project(e.wx + e.ax, e.wy + e.ay);
    const b = project(e.wx + e.bx, e.wy + e.by);
    const ctr = project(e.wx + 0.5, e.wy + 0.5);
    const mx = (a.x + b.x) / 2;
    const my = (a.y + b.y) / 2;
    let nx = ctr.x - mx;
    let ny = ctr.y - my;
    const nl = Math.hypot(nx, ny) || 1;
    nx /= nl;
    ny /= nl;
    const ex = b.x - a.x;
    const ey = b.y - a.y;
    const facing = (e.dx === 0 && e.dy === 1) || (e.dx === 1 && e.dy === 0);
    const base = facing ? 3.2 : 0;
    const seed = e.wx * 4 + e.dx + 1 + (e.dy + 1) * 0.37;
    // Bands: [offset px into the water, alpha factor, width]
    const bands: [number, number, number][] = [
      [base + 0.8, 1.0, 1.9],
      [base + 3.0, 0.55, 1.3],
      [base + 5.4, 0.26, 1.0],
    ];
    (gfxCheap() ? bands.slice(0, 1) : bands).forEach(([off, af, lw], bi) => {
      const pieces = 5;
      for (let p = 0; p < pieces; p += 1) {
        const rr = rand01(e.wx * 7 + p, e.wy * 5 + bi, "foam", e.dx * 3 + e.dy + seed);
        if (rr < (bi === 0 ? 0.12 : 0.38)) continue;
        const t0 = p / pieces + rr * 0.06;
        const t1 = Math.min(1, (p + 1) / pieces - rand01(p, bi, "fe", e.wx + e.wy) * 0.08);
        if (t1 <= t0) continue;
        const wob = (rand01(p, bi, "fw", e.wx * 3 + e.wy) - 0.5) * 1.2;
        const o = off + wob;
        ctx.strokeStyle = L.foam;
        ctx.globalAlpha = Math.min(1, L.foamAlpha * af * (0.78 + rr * 0.22));
        ctx.lineWidth = lw;
        ctx.beginPath();
        ctx.moveTo(a.x + ex * t0 + nx * o, a.y + ey * t0 + ny * o);
        ctx.quadraticCurveTo(
          a.x + ex * (t0 + t1) * 0.5 + nx * (o + 0.6),
          a.y + ey * (t0 + t1) * 0.5 + ny * (o + 0.6),
          a.x + ex * t1 + nx * o,
          a.y + ey * t1 + ny * o,
        );
        ctx.stroke();
      }
    });
  }
  ctx.globalAlpha = 1;
  ctx.restore();
}

/** Step 5 night: vertical shimmering streaks of shore and harbour light on the water. */
function drawNightStreaks(ctx: Ctx, world: IsoWorld, waterShort: boolean, view: Rect | null) {
  const f = shoreField(world, waterShort);
  ctx.save();
  for (const e of f.edges) {
    if (view && !overlaps(cellRect(e.wx, e.wy), view)) continue;
    const a = project(e.wx + e.ax, e.wy + e.ay);
    const b = project(e.wx + e.bx, e.wy + e.by);
    const ctr = project(e.wx + 0.5, e.wy + 0.5);
    let nx = ctr.x - (a.x + b.x) / 2;
    let ny = ctr.y - (a.y + b.y) / 2;
    const nl = Math.hypot(nx, ny) || 1;
    nx /= nl;
    ny /= nl;
    for (let p = 0; p < 3; p += 1) {
      const rr = rand01(e.wx * 3 + p, e.wy * 7, "streak", e.dx + e.dy * 2);
      if (rr < 0.45) continue;
      const t = (p + 0.2 + rr * 0.6) / 3;
      const x = a.x + (b.x - a.x) * t + nx * 3;
      const y = a.y + (b.y - a.y) * t + ny * 3;
      const warm = rr > 0.62;
      const col = warm ? "255,196,110" : "150,190,240";
      const len = 14 + rr * 28;
      const g = ctx.createLinearGradient(0, y, 0, y + len);
      g.addColorStop(0, "rgba(" + col + "," + (0.5 * rr + 0.3).toFixed(3) + ")");
      g.addColorStop(1, "rgba(" + col + ",0)");
      ctx.fillStyle = g;
      // Broken into short dashes that wobble sideways: shimmer.
      const seg = 2.2;
      for (let s = 0, yy = y; yy < y + len; s += 1, yy += seg + 0.9) {
        const fade = 1 - (yy - y) / len;
        const wob = Math.sin(s * 2.1 + rr * 9) * (0.4 + s * 0.12);
        ctx.globalAlpha = 0.55 + 0.45 * fade;
        ctx.fillRect(x - 0.55 + wob, yy, 1.1, seg * (0.6 + 0.4 * fade));
      }
    }
  }
  ctx.globalAlpha = 1;
  ctx.restore();
}

const REFL_SKIP = new Set(["tree", "fountain", "solar"]);

function drawReflections(
  ctx: Ctx,
  world: IsoWorld,
  waterShort: boolean,
  view: Rect | null,
  profile: LightingProfile,
  L: WaterLook,
) {
  const night = profile.mode === "night";
  for (const s of world.structures as Structure[]) {
    if (REFL_SKIP.has(s.kind) || s.staged) continue;
    const offshore = s.kind === "ship" || s.kind === "wind" || s.kind === "tidal";
    const cx = s.wx + s.size / 2;
    const cy = s.wy + s.size / 2;
    // Find water touching the footprint (or under it, for offshore things).
    let best: { wx: number; wy: number; d: number } | null = null;
    const r0 = Math.floor(s.wy) - 1;
    const r1 = Math.floor(s.wy + s.size) + 2;
    const c0 = Math.floor(s.wx) - 1;
    const c1 = Math.floor(s.wx + s.size) + 1;
    for (let wy = r0; wy <= r1; wy += 1) {
      for (let wx = c0; wx <= c1; wx += 1) {
        const k = kindAt(world, wx, wy);
        if (!k || !isWater(k, waterShort) || k === "pier" || k === "bridge") continue;
        const d = Math.hypot(wx + 0.5 - cx, wy + 0.5 - cy);
        if (!best || d < best.d) best = { wx, wy, d };
      }
    }
    if (!best) continue;
    // Step 5b: land buildings use the real mirrored building layer instead.
    if (!offshore) continue;
    if (!offshore && s.height < 9) continue;
    if (!offshore && best.d > s.size + 1.2) continue;

    const base = offshore
      ? project(cx, cy + s.size * 0.25)
      : project(best.wx + 0.5, best.wy + 0.5);
    const h = Math.min(offshore ? 26 : 60, Math.max(6, s.height * (offshore ? 0.8 : 0.7)));
    const halfW = offshore ? (s.kind === "wind" ? 2.2 : 7) : s.size * 9;
    if (view && (base.x + halfW < view.x0 || base.x - halfW > view.x1 || base.y > view.y1 || base.y + h < view.y0))
      continue;

    // Start the reflection at the shore-side of the water cell for land buildings,
    // and slide it toward the building so it reads as attached to the shore.
    let sx = base.x;
    let sy = base.y - (offshore ? 0 : 4);
    if (!offshore) {
      const bc = project(cx, cy + s.size / 2);
      sx = base.x * 0.55 + bc.x * 0.45;
      sy = Math.max(base.y, bc.y) - 2;
    }

    const warm = L.reflWarm;
    const col = night || profile.mode === "evening" ? (warm ?? "#9fc4e8") : "#dfe9ee";
    const alpha = L.reflAlpha * (offshore ? 0.8 : 1);
    const grad = ctx.createLinearGradient(0, sy, 0, sy + h);
    grad.addColorStop(0, col);
    grad.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = grad;
    ctx.globalAlpha = alpha;
    // Rippled silhouette: stacked slices, each shifted sideways a little.
    const slices = Math.max(3, Math.round(h / 3));
    for (let i = 0; i < slices; i += 1) {
      const t0 = i / slices;
      const y = sy + t0 * h;
      const sh = h / slices + 0.6;
      const wob = Math.sin(i * 1.7 + s.variant * 3 + s.wx) * (0.6 + t0 * 1.8);
      const w = halfW * (1 - t0 * 0.25);
      ctx.globalAlpha = alpha * (1 - t0 * 0.55);
      ctx.fillRect(sx - w + wob, y, w * 2, sh);
    }
    // Night: warm window flecks in the reflection.
    if ((night || profile.mode === "evening") && !offshore) {
      ctx.fillStyle = "#ffd27a";
      for (let i = 0; i < 5; i += 1) {
        const rr = rand01(s.wx, s.wy, "rw", i);
        const t0 = 0.08 + rr * 0.6;
        const wob = Math.sin(Math.round(t0 * slices) * 1.7 + s.variant * 3 + s.wx) * (0.6 + t0 * 1.8);
        ctx.globalAlpha = (night ? 0.55 : 0.3) * (1 - t0);
        ctx.fillRect(sx - halfW * 0.7 + rr * halfW * 1.4 + wob, sy + t0 * h, 1.4, 2.2);
      }
    }
    ctx.globalAlpha = 1;
  }

  // Night: vertical streaks of harbour and shore light on the water near piers.
  if (night) {
    ctx.fillStyle = "#ffc46a";
    for (const c of world.cells) {
      if (c.kind !== "pier") continue;
      const p = project(c.wx + 0.5, c.wy + 1);
      ctx.globalAlpha = 0.22;
      ctx.fillRect(p.x - 0.8, p.y, 1.6, 12);
      ctx.globalAlpha = 0.1;
      ctx.fillRect(p.x - 1.6, p.y + 2, 3.2, 18);
    }
    ctx.globalAlpha = 1;
  }
}

function drawPierDetails(
  ctx: Ctx,
  world: IsoWorld,
  waterShort: boolean,
  view: Rect | null,
  profile: LightingProfile,
  night: boolean,
  evening: boolean,
) {
  void waterShort;
  for (const c of world.cells) {
    if (c.kind !== "pier") continue;
    if (view && !overlaps(cellRect(c.wx, c.wy), view)) continue;
    // Shadowed plank edge on the camera-facing sides where the pier meets open sea.
    for (const [dx, dy, ax, ay, bx, by] of EDGES) {
      if (!((dx === 0 && dy === 1) || (dx === 1 && dy === 0))) continue;
      const k = kindAt(world, c.wx + dx, c.wy + dy);
      if (k !== "sea") continue;
      const a = project(c.wx + ax + (dx === 1 ? -0.1 : 0.1), c.wy + ay + 0.1);
      const e = project(c.wx + bx - 0.1, c.wy + by - 0.1);
      ctx.fillStyle = night ? "rgba(4,8,18,0.55)" : "rgba(40,26,14,0.45)";
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(e.x, e.y);
      ctx.lineTo(e.x, e.y + 2.2);
      ctx.lineTo(a.x, a.y + 2.2);
      ctx.closePath();
      ctx.fill();
    }
    if (!(night || evening)) continue;
    // Dock lamp at the outer corner of every other pier cell.
    if ((c.wx + c.wy) % 2 !== 0) continue;
    const south = kindAt(world, c.wx, c.wy + 1) === "sea";
    const east = kindAt(world, c.wx + 1, c.wy) === "sea";
    if (!south && !east) continue;
    const p = south ? project(c.wx + 0.5, c.wy + 0.9) : project(c.wx + 0.9, c.wy + 0.5);
    const a = night ? 1 : 0.6;
    const glow = ctx.createRadialGradient(p.x, p.y - 7, 0.5, p.x, p.y - 7, 9);
    glow.addColorStop(0, `rgba(255,206,120,${0.55 * a})`);
    glow.addColorStop(1, "rgba(255,190,90,0)");
    ctx.fillStyle = glow;
    ctx.fillRect(p.x - 9, p.y - 16, 18, 18);
    ctx.fillStyle = night ? "#2a2d36" : "#3a3632";
    ctx.fillRect(p.x - 0.45, p.y - 7, 0.9, 7);
    ctx.fillStyle = "#ffe2a0";
    ctx.beginPath();
    ctx.arc(p.x, p.y - 7.4, 1.3, 0, Math.PI * 2);
    ctx.fill();
  }
}

/** A few animated specular glints for the overhaul looks (Classic keeps its own). */
export function drawWaterGlints(
  ctx: Ctx,
  world: IsoWorld,
  t: number,
  view: Rect | null,
  waterShort: boolean,
  profile: LightingProfile,
) {
  const L = look(profile);
  if (!L) return;
  const info = waterInfo(world, waterShort);
  ctx.save();
  ctx.lineCap = "round";
  ctx.strokeStyle = L.glint;
  let drawn = 0;
  for (const c of info.cells) {
    if (drawn > 90) break;
    const pick = rand01(c.wx, c.wy, "glint");
    if (pick < 0.78) continue;
    if (c.kind === "pier" || c.kind === "bridge") continue;
    if (view && !overlaps(cellRect(c.wx, c.wy), view)) continue;
    const river = c.kind === "river";
    const phase = rand01(c.wx, c.wy, "gp");
    const k = (t * (river ? 0.22 : 0.09) + phase) % 1;
    const pulse = Math.sin(k * Math.PI);
    if (pulse < 0.08) continue;
    const fx = c.wx + 0.15 + phase * 0.4 + (river ? k * 0.3 : 0);
    const fy = c.wy + 0.2 + (1 - phase) * 0.5;
    const a = project(fx, fy);
    const len = 0.25 + pick * 0.3;
    const b = river ? project(fx + len, fy) : project(fx + len * 0.7, fy + len * 0.3);
    ctx.globalAlpha = L.glintAlpha * pulse;
    ctx.lineWidth = 0.9;
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.stroke();
    // Tiny soft bright core (a dot, never a square).
    ctx.globalAlpha = Math.min(1, L.glintAlpha * pulse * 1.1);
    ctx.fillStyle = L.glint;
    ctx.beginPath();
    ctx.ellipse(a.x, a.y, 0.95, 0.62, 0, 0, Math.PI * 2);
    ctx.fill();
    drawn += 1;
  }
  ctx.restore();
}

/** Step 5b: real mirror reflections from the cached building layer. */
export function drawMirrorReflections(
  ctx: Ctx,
  build: HTMLCanvasElement,
  world: IsoWorld,
  waterShort: boolean,
  view: Rect | null,
  profile: LightingProfile,
) {
  const L = look(profile);
  if (!L || gfxCheap()) return;
  const info = waterInfo(world, waterShort);
  if (!info.cells.length) return;
  const night = profile.mode === "night";
  const evening = profile.mode === "evening";
  const m = ctx.getTransform();
  const sc = m.a || 1;
  const squash = night ? 0.78 : evening ? 0.62 : 0.58;
  const baseAlpha = night ? 0.72 : evening ? 0.55 : 0.88;

  ctx.save();
  clipWater(ctx, info, view);
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  if (!night) ctx.globalCompositeOperation = "multiply";

  for (const s of world.structures as Structure[]) {
    if (REFL_SKIP.has(s.kind) || s.staged) continue;
    if (s.kind === "ship" || s.kind === "wind" || s.kind === "tidal") continue;
    const cx = s.wx + s.size / 2;
    const cy = s.wy + s.size / 2;
    let best: { wx: number; wy: number; d: number } | null = null;
    const r0 = Math.floor(s.wy) - 1;
    const r1 = Math.floor(s.wy + s.size) + 2;
    const c0 = Math.floor(s.wx) - 1;
    const c1 = Math.floor(s.wx + s.size) + 1;
    for (let wy = r0; wy <= r1; wy += 1) {
      for (let wx = c0; wx <= c1; wx += 1) {
        const k = kindAt(world, wx, wy);
        if (!k || !isWater(k, waterShort) || k === "pier" || k === "bridge") continue;
        const d = Math.hypot(wx + 0.5 - cx, wy + 0.5 - cy);
        if (!best || d < best.d) best = { wx, wy, d };
      }
    }
    if (!best || best.d > s.size + 1.6) continue;
    if (s.height < 8) continue;

    const south = project(s.wx + s.size, s.wy + s.size);
    const north = project(s.wx, s.wy);
    const west = project(s.wx, s.wy + s.size);
    const east = project(s.wx + s.size, s.wy);
    const water = project(best.wx + 0.5, best.wy + 0.5);
    const footY = (south.y + north.y) / 2;
    const dir = water.y >= footY - 2 ? 1 : -1;
    // Waterline: the footprint edge facing the water.
    const anchorY = dir > 0 ? south.y - 1 : north.y + 1;

    const toPx = (x: number, y: number) => ({
      x: m.a * x + m.c * y + m.e,
      y: m.b * x + m.d * y + m.f,
    });
    const left = toPx(west.x - 3, 0).x;
    const right = toPx(east.x + 3, 0).x;
    const topW = north.y - s.height - 6;
    const botW = south.y + 3;
    const top = toPx(0, topW).y;
    const bot = toPx(0, botW).y;
    const anchor = toPx(0, anchorY).y;
    if (view) {
      const v0 = toPx(view.x0, view.y0);
      const v1 = toPx(view.x1, view.y1);
      if (right < v0.x - 40 || left > v1.x + 40 || bot < v0.y - 80 || top > v1.y + 80) continue;
    }
    const srcH = Math.max(2, bot - top);
    const slice = Math.max(2, Math.round(2.4 * sc));
    const seed = s.wx * 1.7 + s.wy * 0.9 + s.variant;
    for (let y = top; y < bot; y += slice) {
      const h = Math.min(slice + 0.6, bot - y + 0.6);
      // Distance of this source row from the waterline, toward the roof.
      const fromBase = dir > 0 ? anchor - y : y + h - anchor;
      if (fromBase < -slice) continue;
      const t = Math.max(0, fromBase) / Math.max(1, srcH * 0.85);
      if (t > 1.05) continue;
      const fade = Math.pow(1 - Math.min(1, t), 1.15);
      if (fade <= 0.02) continue;
      const wob = Math.sin(y * 0.09 + seed * 3) * (0.35 + t * 1.7) * sc
        + Math.sin(y * 0.23 + seed) * 0.35 * sc;
      const destH = h * squash + 0.4;
      const destY = dir > 0
        ? anchor + (anchor - (y + h)) * squash
        : anchor - (y - anchor) * squash - destH;
      ctx.globalAlpha = baseAlpha * fade;
      // Flip vertically: the source strip is drawn upside down into the slice.
      ctx.save();
      ctx.translate(wob, destY + destH);
      ctx.scale(1, -1);
      ctx.drawImage(build, left, y, right - left, h, left, 0, right - left, destH);
      ctx.restore();
    }
  }
  ctx.globalAlpha = 1;
  ctx.restore();
}
