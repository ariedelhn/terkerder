/**
 * Canvas drawing for the isometric city. Everything is drawn in "world screen" space
 * (zoom 1, see project() in iso.ts); the caller sets the canvas transform.
 */
import type { CityMapModel, MapTile, Zone } from "@/lib/sim/city-map";
import {
  BLOCK,
  TILE_H,
  TILE_W,
  darkness,
  droneAt,
  moverAt,
  project,
  rand01,
  type Drone,
  type IsoState,
  type IsoWorld,
  type Mover,
  type Spot,
  type Structure,
} from "@/lib/sim/iso";
import { LIGHTING_PROFILES, tintHex, type LightingProfile } from "./iso-lighting";
import { drawWaterGlints, drawWaterSurface } from "./iso-water";
import { drawStreetLamps, headDir, stampCone, stampGlow } from "./iso-street";
import { gfxCheap } from "./iso-quality";

export type Rect = { x0: number; y0: number; x1: number; y1: number };

let activeProfile: LightingProfile = LIGHTING_PROFILES.classic;
let activePowerOut = false;

function withProfile<T>(profile: LightingProfile | undefined, fn: () => T): T {
  const prev = activeProfile;
  if (profile) activeProfile = profile;
  try {
    return fn();
  } finally {
    activeProfile = prev;
  }
}

type SurfaceFace = "top" | "left" | "right" | "ground" | "entity";

function surfaceColor(hex: string, face: SurfaceFace = "top"): string {
  if (!activeProfile.isOverhaul) return hex;
  const tint =
    face === "top"
      ? activeProfile.top
      : face === "left"
        ? activeProfile.left
        : face === "right"
          ? activeProfile.right
          : face === "ground"
            ? activeProfile.ground
            : activeProfile.entityTint;
  return tintHex(hex, tint, `${activeProfile.mode}:${face}`);
}

const HW = TILE_W / 2;
const HH = TILE_H / 2;

// ---------- colour helpers ----------
const rgbCache = new Map<string, [number, number, number]>();
function rgb(hex: string): [number, number, number] {
  let v = rgbCache.get(hex);
  if (!v) {
    const n = parseInt(hex.slice(1), 16);
    v = [(n >> 16) & 255, (n >> 8) & 255, n & 255];
    rgbCache.set(hex, v);
  }
  return v;
}
const shadeCache = new Map<string, string>();
export function shade(hex: string, f: number): string {
  const key = `${hex}${f}`;
  let out = shadeCache.get(key);
  if (!out) {
    const [r, g, b] = rgb(hex);
    const m = (c: number) =>
      Math.max(0, Math.min(255, Math.round(f >= 1 ? c + (255 - c) * (f - 1) : c * f)));
    out = `rgb(${m(r)},${m(g)},${m(b)})`;
    shadeCache.set(key, out);
  }
  return out;
}
function pick<T>(list: readonly T[], n: number): T {
  return list[Math.abs(n) % list.length]!;
}

// ---------- geometry ----------
function diamond(ctx: CanvasRenderingContext2D, x0: number, y0: number, x1: number, y1: number) {
  const n = project(x0, y0);
  const e = project(x1, y0);
  const s = project(x1, y1);
  const w = project(x0, y1);
  ctx.beginPath();
  ctx.moveTo(n.x, n.y);
  ctx.lineTo(e.x, e.y);
  ctx.lineTo(s.x, s.y);
  ctx.lineTo(w.x, w.y);
  ctx.closePath();
}

type BoxColors = { top: string; left: string; right: string };
export function boxColors(base: string, top?: string): BoxColors {
  if (!activeProfile.isOverhaul) {
    return { top: top ?? shade(base, 1.18), left: shade(base, 0.92), right: shade(base, 0.68) };
  }
  const m = activeProfile.mode;
  return {
    top: tintHex(top ?? base, activeProfile.top, `${m}:t`),
    left: tintHex(base, activeProfile.left, `${m}:l`),
    right: tintHex(base, activeProfile.right, `${m}:r`),
  };
}

/** Box over world rect [x0,x1]x[y0,y1] rising h px from ground level `lift`. */
function box(
  ctx: CanvasRenderingContext2D,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  h: number,
  c: BoxColors,
  lift = 0,
) {
  const e = project(x1, y0);
  const s = project(x1, y1);
  const w = project(x0, y1);
  const n = project(x0, y0);
  const b = -lift;
  if (activeProfile.isOverhaul && lift === 0 && h >= 2.2 && activeProfile.aoAlpha > 0) {
    ctx.strokeStyle = `rgba(8,10,18,${activeProfile.aoAlpha})`;
    ctx.lineWidth = 1.25;
    ctx.beginPath();
    ctx.moveTo(w.x, w.y + 0.5);
    ctx.lineTo(s.x, s.y + 0.5);
    ctx.lineTo(e.x, e.y + 0.5);
    ctx.stroke();
  }
  ctx.fillStyle = c.left;
  ctx.beginPath();
  ctx.moveTo(w.x, w.y + b);
  ctx.lineTo(s.x, s.y + b);
  ctx.lineTo(s.x, s.y + b - h);
  ctx.lineTo(w.x, w.y + b - h);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = c.right;
  ctx.beginPath();
  ctx.moveTo(s.x, s.y + b);
  ctx.lineTo(e.x, e.y + b);
  ctx.lineTo(e.x, e.y + b - h);
  ctx.lineTo(s.x, s.y + b - h);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = c.top;
  ctx.beginPath();
  ctx.moveTo(n.x, n.y + b - h);
  ctx.lineTo(e.x, e.y + b - h);
  ctx.lineTo(s.x, s.y + b - h);
  ctx.lineTo(w.x, w.y + b - h);
  ctx.closePath();
  ctx.fill();
  if (activeProfile.isOverhaul && h >= 3 && activeProfile.rimAlpha > 0) {
    ctx.save();
    ctx.globalAlpha = activeProfile.rimAlpha;
    ctx.strokeStyle = activeProfile.rimColor;
    ctx.lineWidth = 0.75;
    ctx.beginPath();
    if (activeProfile.sunSide === "left") {
      ctx.moveTo(n.x, n.y + b - h);
      ctx.lineTo(w.x, w.y + b - h);
      ctx.lineTo(s.x, s.y + b - h);
    } else {
      ctx.moveTo(n.x, n.y + b - h);
      ctx.lineTo(e.x, e.y + b - h);
      ctx.lineTo(s.x, s.y + b - h);
    }
    ctx.stroke();
    ctx.restore();
  }
}

/** Point on the left (south-west) face: u 0..1 along W->S, v px up. */
function leftFace(x0: number, y1: number, x1: number, u: number, v: number) {
  const w = project(x0, y1);
  const s = project(x1, y1);
  return { x: w.x + (s.x - w.x) * u, y: w.y + (s.y - w.y) * u - v };
}
/** Point on the right (south-east) face: u 0..1 along S->E. */
function rightFace(x1: number, y0: number, y1: number, u: number, v: number) {
  const s = project(x1, y1);
  const e = project(x1, y0);
  return { x: s.x + (e.x - s.x) * u, y: s.y + (e.y - s.y) * u - v };
}

/** Rows of windows on both visible faces. */
function windows(
  ctx: CanvasRenderingContext2D,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  h: number,
  rows: number,
  cols: number,
  color: string,
  bottom = 3,
) {
  const spacing = (h - bottom - 2) / rows;
  if (spacing < 2.2) return;
  const ww = Math.max(0.9, Math.min(2.2, 9 / cols));
  const wh = spacing * 0.45;
  if (!activeProfile.isOverhaul) {
    ctx.fillStyle = color;
    for (let r = 0; r < rows; r += 1) {
      const v = bottom + r * spacing + spacing * 0.25;
      for (let c = 0; c < cols; c += 1) {
        const u = (c + 0.5) / cols;
        const a = leftFace(x0, y1, x1, u, v);
        ctx.fillRect(a.x - ww / 2, a.y - spacing * 0.5, ww, wh);
        const b = rightFace(x1, y0, y1, u, v);
        ctx.fillRect(b.x - ww / 2, b.y - spacing * 0.5, ww, wh);
      }
    }
    return;
  }
  const leftCol = activeProfile.sunSide === "left" ? activeProfile.windowSun : activeProfile.windowShadow;
  const rightCol = activeProfile.sunSide === "right" ? activeProfile.windowSun : activeProfile.windowShadow;
  const em = activeProfile.emissiveStrength;
  const cellCount = rows * cols;
  const denseBonus = cellCount >= 16 ? 0.16 : cellCount >= 8 ? 0.08 : 0;
  const isNight = em >= 0.9;
  const baseLit =
    em <= 0.02
      ? 0
      : activePowerOut
        ? isNight
          ? 0.09
          : 0.04
        : isNight
          ? Math.min(0.76, 0.50 + denseBonus)
          : (0.28 + denseBonus * 0.65) * Math.min(1, em / 0.42);
  const sunSideLit = isNight ? baseLit : baseLit * 0.22;
  const baseSeed = Math.round(x0 * 37 + y0 * 73);
  for (let r = 0; r < rows; r += 1) {
    const v = bottom + r * spacing + spacing * 0.25;
    for (let c = 0; c < cols; c += 1) {
      const u = (c + 0.5) / cols;
      const a = leftFace(x0, y1, x1, u, v);
      const shareL = activeProfile.sunSide === "left" ? sunSideLit : baseLit;
      const litL = shareL > 0 && rand01(baseSeed, r, c, "wl") < shareL;
      ctx.fillStyle = litL
        ? isNight && rand01(baseSeed, r, c, "wc") < 0.15
          ? "#bfe9ff"
          : isNight
            ? rand01(baseSeed, r, c, "ww") < 0.45
              ? "#ffd67c"
              : "#f5be62"
            : "#f5c26b"
        : leftCol;
      ctx.fillRect(a.x - ww / 2, a.y - spacing * 0.5, ww, wh);

      const b = rightFace(x1, y0, y1, u, v);
      const shareR = activeProfile.sunSide === "right" ? sunSideLit : baseLit;
      const litR = shareR > 0 && rand01(baseSeed, r, c, "wr") < shareR;
      ctx.fillStyle = litR
        ? isNight && rand01(baseSeed, r, c, "wcr") < 0.15
          ? "#bfe9ff"
          : isNight
            ? rand01(baseSeed, r, c, "wwr") < 0.45
              ? "#ffd67c"
              : "#f5be62"
            : "#f5c26b"
        : rightCol;
      ctx.fillRect(b.x - ww / 2, b.y - spacing * 0.5, ww, wh);
    }
  }
}

/** Glowing window positions for night lights. */
export type Light = { x: number; y: number; kind: "window" | "street" | "beacon" | "neon"; seed: number };

function windowLights(
  out: Light[],
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  h: number,
  rows: number,
  cols: number,
  seed: number,
  share: number,
  bottom = 3,
) {
  const spacing = (h - bottom - 2) / rows;
  if (spacing < 2.2) return;
  for (let r = 0; r < rows; r += 1) {
    const v = bottom + r * spacing + spacing * 0.5;
    for (let c = 0; c < cols; c += 1) {
      const u = (c + 0.5) / cols;
      if (rand01(seed, r, c, "l") < share) {
        const a = leftFace(x0, y1, x1, u, v);
        out.push({ x: a.x, y: a.y, kind: "window", seed: seed + r * 31 + c });
      }
      if (rand01(seed, r, c, "r") < share) {
        const b = rightFace(x1, y0, y1, u, v);
        out.push({ x: b.x, y: b.y, kind: "window", seed: seed + r * 37 + c * 3 });
      }
    }
  }
}

// ---------- ground ----------
const ZONE_GROUND: Record<Zone, readonly string[]> = {
  residential: ["#6b9a50", "#679650", "#71a056"],
  commercial: ["#a3a6a8", "#9b9fa3", "#a8a9a6"],
  industrial: ["#968a62", "#8f845e", "#9a8f68"],
  none: ["#5f9048", "#5a8a45", "#64944b"],
};
const OVERHAUL_ZONE_GROUND: Record<Zone, readonly string[]> = {
  residential: ["#5c9c46", "#579642", "#62a34b"],
  commercial: ["#9da1a5", "#969ba0", "#a2a4a2"],
  industrial: ["#8e835e", "#877c58", "#938863"],
  none: ["#538f40", "#4e893c", "#599545"],
};
const KIND_GROUND: Partial<Record<MapTile["kind"], string>> = {
  hall: "#c9c0ad",
  park: "#74b257",
  school: "#7fae5a",
  clinic: "#b9bcbd",
  dock: "#8b877d",
  power: "#7d7a72",
  water: "#8c9590",
  waste: "#857a5c",
  data: "#8a8f96",
  solar: "#8e9a74",
  battery: "#8e9a80",
};
const OVERHAUL_KIND_GROUND: Partial<Record<MapTile["kind"], string>> = {
  hall: "#cfc5b1",
  park: "#60b048",
  school: "#6ca44d",
  clinic: "#babebd",
  dock: "#858077",
  power: "#78756d",
  water: "#87918c",
  waste: "#807557",
  data: "#868c94",
  solar: "#7c9164",
  battery: "#7f9272",
};

const ROAD = "#474c55";
const SEA = ["#2a6f97", "#2b7299", "#286b93"];
const RIVER = "#3d93c4";

export function cellBounds(wx: number, wy: number): Rect {
  const n = project(wx, wy);
  return { x0: n.x - HW, y0: n.y, x1: n.x + HW, y1: n.y + TILE_H };
}

function overlaps(a: Rect, b: Rect | null): boolean {
  return !b || (a.x1 >= b.x0 && a.x0 <= b.x1 && a.y1 >= b.y0 && a.y0 <= b.y1);
}

type Pt = { x: number; y: number };

function convexHull(pts: Pt[]): Pt[] {
  const sorted = pts.slice().sort((a, b) => (a.x === b.x ? a.y - b.y : a.x - b.x));
  const cross = (o: Pt, a: Pt, b: Pt) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
  const lower: Pt[] = [];
  for (const p of sorted) {
    while (lower.length >= 2 && cross(lower[lower.length - 2]!, lower[lower.length - 1]!, p) <= 0) {
      lower.pop();
    }
    lower.push(p);
  }
  const upper: Pt[] = [];
  for (let i = sorted.length - 1; i >= 0; i -= 1) {
    const p = sorted[i]!;
    while (upper.length >= 2 && cross(upper[upper.length - 2]!, upper[upper.length - 1]!, p) <= 0) {
      upper.pop();
    }
    upper.push(p);
  }
  lower.pop();
  upper.pop();
  return lower.concat(upper);
}

let shadowBuffer: HTMLCanvasElement | null = null;

/**
 * Single-pass ground cast shadows rendered onto a reusable offscreen buffer
 * so intersecting building shadows never double-darken, then composited once
 * onto the static ground layer at `profile.shadowAlpha`.
 */
export function drawCastShadows(
  ctx: CanvasRenderingContext2D,
  world: IsoWorld,
  profile: LightingProfile,
  width: number,
  height: number,
  tx: DOMMatrix2DInit,
  view: Rect | null,
) {
  if (!profile.isOverhaul || profile.shadowAlpha <= 0 || width <= 0 || height <= 0) return;
  if (typeof document === "undefined") return;
  if (!shadowBuffer) shadowBuffer = document.createElement("canvas");
  if (shadowBuffer.width !== width || shadowBuffer.height !== height) {
    shadowBuffer.width = width;
    shadowBuffer.height = height;
  }
  const sctx = shadowBuffer.getContext("2d");
  if (!sctx) return;

  sctx.setTransform(1, 0, 0, 1, 0, 0);
  sctx.clearRect(0, 0, width, height);
  sctx.save();
  sctx.setTransform(tx);
  sctx.fillStyle = profile.shadowColor;

  const sdx = profile.shadowDx;
  const sdy = profile.shadowDy;

  for (const st of world.structures) {
    if (st.kind === "ship" || st.kind === "tidal" || st.kind === "wind") continue;
    if (view) {
      const b = structureBounds(st);
      const pad = Math.abs(st.height * sdx) + 22;
      if (b.x1 + pad < view.x0 || b.x0 - pad > view.x1 || b.y1 + pad < view.y0 || b.y0 - pad > view.y1)
        continue;
    }
    if (st.kind === "tree") {
      const c = project(st.wx + st.size / 2, st.wy + st.size / 2);
      const dx = st.height * sdx * 0.45;
      const dy = st.height * sdy * 0.45;
      sctx.beginPath();
      sctx.ellipse(
        c.x + dx * 0.55,
        c.y + 2 + dy * 0.55,
        st.height * 0.44,
        st.height * 0.23,
        0,
        0,
        Math.PI * 2,
      );
      sctx.fill();
      continue;
    }
    if (st.kind === "fountain") {
      const c = project(st.wx + st.size / 2, st.wy + st.size / 2);
      sctx.beginPath();
      sctx.ellipse(c.x + sdx * 2.5, c.y + 1 + sdy * 2.5, 9, 4.4, 0, 0, Math.PI * 2);
      sctx.fill();
      continue;
    }
    const m = st.size === 1 ? 0.14 : 0.12;
    const x0 = st.wx + m;
    const y0 = st.wy + m;
    const x1 = st.wx + st.size - m;
    const y1 = st.wy + st.size - m;
    const h = Math.max(3, st.height);
    const dx = h * sdx;
    const dy = h * sdy;
    const pn = project(x0, y0);
    const pe = project(x1, y0);
    const ps = project(x1, y1);
    const pw = project(x0, y1);
    const hull = convexHull([
      pn,
      pe,
      ps,
      pw,
      { x: pn.x + dx, y: pn.y + dy },
      { x: pe.x + dx, y: pe.y + dy },
      { x: ps.x + dx, y: ps.y + dy },
      { x: pw.x + dx, y: pw.y + dy },
    ]);
    sctx.beginPath();
    sctx.moveTo(hull[0]!.x, hull[0]!.y);
    for (let i = 1; i < hull.length; i += 1) sctx.lineTo(hull[i]!.x, hull[i]!.y);
    sctx.closePath();
    sctx.fill();
  }
  sctx.restore();

  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalAlpha = profile.shadowAlpha;
  ctx.drawImage(shadowBuffer, 0, 0);
  ctx.restore();
}

function drawPierDeck(ctx: CanvasRenderingContext2D, wx: number, wy: number) {
      diamond(ctx, wx + 0.1, wy + 0.1, wx + 0.9, wy + 0.9);
      ctx.fillStyle = surfaceColor("#8a6a42", "ground");
      ctx.fill();
      ctx.strokeStyle = surfaceColor("#6d5232", "ground");
      ctx.lineWidth = 0.5;
      for (let i = 1; i < 4; i += 1) {
        const a = project(wx + 0.1, wy + 0.1 + i * 0.2);
        const b = project(wx + 0.9, wy + 0.1 + i * 0.2);
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.stroke();
      }
}

function drawBridgeDeck(ctx: CanvasRenderingContext2D, wx: number, wy: number, waterShort: boolean) {
  if (waterShort) return;
  const over = activeProfile.isOverhaul;
  const profile = activeProfile;
      // Stone bridge piers resting in the river under the deck.
      const pL = project(wx + 0.14, wy + 0.5);
      const pR = project(wx + 0.86, wy + 0.5);
      ctx.fillStyle = surfaceColor("#5f6870", "right");
      ctx.fillRect(pL.x - 1.4, pL.y, 2.8, 3.4);
      ctx.fillRect(pR.x - 1.4, pR.y, 2.8, 3.4);
      // Full-width concrete bridge deck with raised pedestrian walkways (0.06..0.20 & 0.80..0.94).
      diamond(ctx, wx + 0.06, wy, wx + 0.94, wy + 1);
      ctx.fillStyle = surfaceColor("#a3a7ad", "top");
      ctx.fill();
      // Roadway deck between walkways.
      diamond(ctx, wx + 0.2, wy, wx + 0.8, wy + 1);
      ctx.fillStyle = over ? profile.roadColor : ROAD;
      ctx.fill();
      // Center dashed lane line on bridge.
      ctx.setLineDash([2.5, 2.5]);
      ctx.strokeStyle = over ? profile.roadStripe : "#e3d27a";
      ctx.lineWidth = over ? 0.7 : 0.5;
      const ca = project(wx + 0.5, wy);
      const cb = project(wx + 0.5, wy + 1);
      ctx.beginPath();
      ctx.moveTo(ca.x, ca.y);
      ctx.lineTo(cb.x, cb.y);
      ctx.stroke();
      ctx.setLineDash([]);
      // Elevated parapet guardrails along both outer edges (0.06 & 0.94).
      ctx.strokeStyle = surfaceColor("#e6e1d5", "top");
      ctx.lineWidth = 0.9;
      for (const edge of [0.06, 0.94]) {
        const a = project(wx + edge, wy);
        const b = project(wx + edge, wy + 1);
        ctx.beginPath();
        ctx.moveTo(a.x, a.y - 2.2);
        ctx.lineTo(b.x, b.y - 2.2);
        ctx.stroke();
      }
}

/**
 * Step 2: mirror water, shoreline, quay walls, reflections and dock lamps,
 * baked into the ground layer after cast shadows. Classic is untouched.
 */
export function drawWaterDetails(
  ctx: CanvasRenderingContext2D,
  world: IsoWorld,
  state: IsoState,
  view: Rect | null,
  profile: LightingProfile,
) {
  if (!profile.isOverhaul) return;
  withProfile(profile, () => {
    drawWaterSurface(ctx, world, state.waterShort, view, profile, (c, wx, wy, kind) => {
      if (kind === "pier") drawPierDeck(c, wx, wy);
      else drawBridgeDeck(c, wx, wy, state.waterShort);
    });
  });
}

export function drawGround(
  ctx: CanvasRenderingContext2D,
  world: IsoWorld,
  map: CityMapModel,
  state: IsoState,
  trash: Spot[],
  view: Rect | null,
  profile: LightingProfile = LIGHTING_PROFILES.classic,
) {
  withProfile(profile, () => {
  const over = profile.isOverhaul;
  const size = world.size;
  for (const cell of world.cells) {
    if (view && !overlaps(cellBounds(cell.wx, cell.wy), view)) continue;
    const tile = map.tiles[cell.tile]!;
    const { wx, wy } = cell;
    const v = (wx * 7 + wy * 13) % 3;
    let fill: string;
    switch (cell.kind) {
      case "sea":
      case "pier":
        fill = over ? profile.seaColors[0] : pick(SEA, v);
        break;
      case "river":
      case "bridge":
        fill = state.waterShort
          ? surfaceColor(cell.kind === "bridge" ? "#8a8a7a" : "#8f876c", "ground")
          : over
            ? profile.riverColor
            : RIVER;
        break;
      case "road":
        fill = over ? profile.roadColor : ROAD;
        break;
      default: {
        const raw = over
          ? (OVERHAUL_KIND_GROUND[tile.kind] ?? pick(OVERHAUL_ZONE_GROUND[tile.zone], v))
          : (KIND_GROUND[tile.kind] ?? pick(ZONE_GROUND[tile.zone], v));
        fill = surfaceColor(raw, "ground");
      }
    }
    diamond(ctx, wx, wy, wx + 1, wy + 1);
    ctx.fillStyle = fill;
    ctx.fill();

    const sx = wx % BLOCK;
    const sy = wy % BLOCK;
    if (cell.kind === "river" && state.waterShort) {
      // Rationing: the river runs low, leaving a cracked bed and a few puddles.
      const r = rand01(wx, wy, "puddle");
      if (r < 0.55) {
        const c = project(wx + 0.3 + rand01(wx, wy, "px") * 0.4, wy + 0.3 + rand01(wx, wy, "py") * 0.4);
        ctx.fillStyle = "#4f8aa6";
        ctx.beginPath();
        ctx.ellipse(c.x, c.y, 3 + r * 9, 1.5 + r * 4, 0, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.strokeStyle = "rgba(70,60,45,0.45)";
      ctx.lineWidth = 0.4;
      const a = project(wx + 0.2, wy + 0.5);
      const b = project(wx + 0.5, wy + 0.35);
      const d = project(wx + 0.75, wy + 0.7);
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.lineTo(d.x, d.y);
      ctx.stroke();
    } else if (cell.kind === "pier") {
      diamond(ctx, wx + 0.1, wy + 0.1, wx + 0.9, wy + 0.9);
      ctx.fillStyle = surfaceColor("#8a6a42", "ground");
      ctx.fill();
      ctx.strokeStyle = surfaceColor("#6d5232", "ground");
      ctx.lineWidth = 0.5;
      for (let i = 1; i < 4; i += 1) {
        const a = project(wx + 0.1, wy + 0.1 + i * 0.2);
        const b = project(wx + 0.9, wy + 0.1 + i * 0.2);
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.stroke();
      }
    } else if (cell.kind === "bridge") {
      // Stone bridge piers resting in the river under the deck.
      const pL = project(wx + 0.14, wy + 0.5);
      const pR = project(wx + 0.86, wy + 0.5);
      ctx.fillStyle = surfaceColor("#5f6870", "right");
      ctx.fillRect(pL.x - 1.4, pL.y, 2.8, 3.4);
      ctx.fillRect(pR.x - 1.4, pR.y, 2.8, 3.4);
      // Full-width concrete bridge deck with raised pedestrian walkways (0.06..0.20 & 0.80..0.94).
      diamond(ctx, wx + 0.06, wy, wx + 0.94, wy + 1);
      ctx.fillStyle = surfaceColor("#a3a7ad", "top");
      ctx.fill();
      // Roadway deck between walkways.
      diamond(ctx, wx + 0.2, wy, wx + 0.8, wy + 1);
      ctx.fillStyle = over ? profile.roadColor : ROAD;
      ctx.fill();
      // Center dashed lane line on bridge.
      ctx.setLineDash([2.5, 2.5]);
      ctx.strokeStyle = over ? profile.roadStripe : "#e3d27a";
      ctx.lineWidth = over ? 0.7 : 0.5;
      const ca = project(wx + 0.5, wy);
      const cb = project(wx + 0.5, wy + 1);
      ctx.beginPath();
      ctx.moveTo(ca.x, ca.y);
      ctx.lineTo(cb.x, cb.y);
      ctx.stroke();
      ctx.setLineDash([]);
      // Elevated parapet guardrails along both outer edges (0.06 & 0.94).
      ctx.strokeStyle = surfaceColor("#e6e1d5", "top");
      ctx.lineWidth = 0.9;
      for (const edge of [0.06, 0.94]) {
        const a = project(wx + edge, wy);
        const b = project(wx + edge, wy + 1);
        ctx.beginPath();
        ctx.moveTo(a.x, a.y - 2.2);
        ctx.lineTo(b.x, b.y - 2.2);
        ctx.stroke();
      }
    } else if (cell.kind === "road") {
      const along =
        sx === BLOCK - 1 && sy !== BLOCK - 1
          ? "y"
          : sy === BLOCK - 1 && sx !== BLOCK - 1
            ? "x"
            : null;
      if (along) {
        if (over) {
          // Crisp high-contrast curbs along both sides of the street.
          ctx.strokeStyle = profile.curbColor;
          ctx.lineWidth = 0.65;
          for (const edge of [0.06, 0.94]) {
            const ea = along === "x" ? project(wx, wy + edge) : project(wx + edge, wy);
            const eb = along === "x" ? project(wx + 1, wy + edge) : project(wx + edge, wy + 1);
            ctx.beginPath();
            ctx.moveTo(ea.x, ea.y);
            ctx.lineTo(eb.x, eb.y);
            ctx.stroke();
          }
        }
        ctx.setLineDash([2.5, 2.5]);
        ctx.strokeStyle = over ? profile.roadStripe : "#e3d27a";
        ctx.lineWidth = over ? 0.72 : 0.5;
        ctx.beginPath();
        const a = along === "x" ? project(wx, wy + 0.5) : project(wx + 0.5, wy);
        const b = along === "x" ? project(wx + 1, wy + 0.5) : project(wx + 0.5, wy + 1);
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.stroke();
        ctx.setLineDash([]);
      } else if (sx === BLOCK - 1 && sy === BLOCK - 1) {
        // Crosswalk stripes at the junction.
        ctx.strokeStyle = over ? profile.roadCrosswalk : "rgba(235,235,230,0.55)";
        ctx.lineWidth = over ? 0.8 : 0.7;
        for (let i = 0; i < 4; i += 1) {
          const t = 0.2 + i * 0.2;
          const a = project(wx + t, wy + 0.05);
          const b = project(wx + t, wy + 0.2);
          ctx.beginPath();
          ctx.moveTo(a.x, a.y);
          ctx.lineTo(b.x, b.y);
          ctx.stroke();
          if (over) {
            const c2 = project(wx + 0.05, wy + t);
            const d2 = project(wx + 0.2, wy + t);
            ctx.beginPath();
            ctx.moveTo(c2.x, c2.y);
            ctx.lineTo(d2.x, d2.y);
            ctx.stroke();
          }
        }
      }
    } else if (cell.kind === "lot") {
      // Shoreline: sand where land meets the sea.
      const east = world.cells[wy * size + wx + 1];
      if (east && (east.kind === "sea" || east.kind === "pier") && tile.kind !== "dock") {
        diamond(ctx, wx + 0.75, wy, wx + 1, wy + 1);
        ctx.fillStyle = surfaceColor("#d8c690", "ground");
        ctx.fill();
      }
      if (tile.kind === "school" && sx === 1 && sy === 1) {
        // Sports field.
        diamond(ctx, wx + 0.12, wy + 0.12, wx + 0.88, wy + 0.88);
        ctx.fillStyle = surfaceColor("#4a9e42", "ground");
        ctx.fill();
        ctx.strokeStyle = surfaceColor("#e9eee4", "top");
        ctx.lineWidth = 0.5;
        ctx.stroke();
      }
    }
  }
  // Streetlight poles at junctions. Overhaul uses its own sparser lamp posts.
  if (!over) {
    for (const p of streetlights(world)) {
      if (view && (p.x < view.x0 || p.x > view.x1 || p.y < view.y0 || p.y > view.y1)) continue;
      ctx.fillStyle = surfaceColor("#2b2f36", "ground");
      ctx.fillRect(p.x - 0.35, p.y - 1, 0.7, 7);
    }
  } else {
    drawStreetLamps(ctx, world, map, view, profile, state.blackout > 0.5);
  }
  // Trash at the curb while collection falls short.
  for (const t of trash) {
    const p = project(t.wx, t.wy);
    if (view && (p.x < view.x0 || p.x > view.x1 || p.y < view.y0 || p.y > view.y1)) continue;
    const r = 1.6 + (t.seed % 3) * 0.5;
    ctx.fillStyle = surfaceColor(pick(["#5b5f3a", "#3d4a36", "#6b5a3b", "#2f2f33"], t.seed), "ground");
    ctx.beginPath();
    ctx.ellipse(p.x, p.y, r * 1.5, r * 0.8, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = surfaceColor(pick(["#c9c4a8", "#8fb3c9", "#c98f6b"], t.seed >> 3), "top");
    ctx.fillRect(p.x - 0.6, p.y - r * 0.9, 1.4, 1.1);
  }
  });
}

const lightCache = new WeakMap<IsoWorld, { x: number; y: number }[]>();
/** Lamp posts: one per land junction (screen point of the lamp head). */
export function streetlights(world: IsoWorld): { x: number; y: number }[] {
  let out = lightCache.get(world);
  if (!out) {
    out = [];
    for (const cell of world.cells) {
      if (cell.kind !== "road" || cell.wx % BLOCK !== BLOCK - 1 || cell.wy % BLOCK !== BLOCK - 1)
        continue;
      const p = project(cell.wx + 0.12, cell.wy + 0.12);
      out.push({ x: p.x, y: p.y - 6 });
    }
    lightCache.set(world, out);
  }
  return out;
}

/** Animated glints on water. Cheap: a few short strokes per visible water cell. */
export function drawWater(
  ctx: CanvasRenderingContext2D,
  world: IsoWorld,
  t: number,
  view: Rect | null,
  waterShort: boolean,
  profile: LightingProfile = LIGHTING_PROFILES.classic,
) {
  if (profile.isOverhaul) {
    if (!gfxCheap()) drawWaterGlints(ctx, world, t, view, waterShort, profile);
    return;
  }
  ctx.lineWidth = 0.8;
  for (const cell of world.cells) {
    const sea = cell.kind === "sea";
    const river = cell.kind === "river";
    if (!sea && !river) continue;
    if (view && !overlaps(cellBounds(cell.wx, cell.wy), view)) continue;
    if (river && waterShort) continue;
    const phase = rand01(cell.wx, cell.wy, "w");
    // River flows west to east (toward the sea); the sea swells north-south.
    const k = river ? (t * 0.35 + phase) % 1 : (t * 0.12 + phase) % 1;
    const alpha = river ? 0.5 : 0.35 * Math.sin(k * Math.PI);
    if (alpha <= 0.03) continue;
    if (profile.isOverhaul) {
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.strokeStyle = profile.waterSparkle;
    } else {
      ctx.strokeStyle = river ? `rgba(200,235,255,${alpha})` : `rgba(210,240,255,${alpha})`;
    }
    const fx = river ? cell.wx + k : cell.wx + 0.2 + phase * 0.5;
    const fy = river ? cell.wy + 0.3 + phase * 0.4 : cell.wy + k;
    const a = project(fx, fy);
    const b = river
      ? project(Math.min(cell.wx + 1, fx + 0.3), fy)
      : project(fx, Math.min(cell.wy + 1, fy + 0.25));
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.stroke();
    if (profile.isOverhaul) ctx.restore();
  }
}

// ---------- structures ----------
export function structureBounds(s: Structure): Rect {
  const n = project(s.wx, s.wy);
  const w = project(s.wx, s.wy + s.size);
  const e = project(s.wx + s.size, s.wy);
  const so = project(s.wx + s.size, s.wy + s.size);
  return { x0: w.x - 2, y0: n.y - s.height - 26, x1: e.x + 2, y1: so.y + 2 };
}

const ROOFS = ["#a8473a", "#8c3f35", "#5b6f8a", "#7a5a3c", "#9a6b3c", "#4f6b4c"];
const WALLS = ["#e8dcc0", "#d9cbb0", "#f0e6d2", "#cfd7d9", "#e3c9a8"];
const MID = ["#c9b79c", "#b8a48a", "#d0c4b0", "#a8b4bc", "#c4a68a"];
const TOWER = ["#7f98b0", "#6f8aa6", "#8aa0b2", "#5f7f9a", "#9aa8b4"];
const AWNING = ["#d9534f", "#2e86c1", "#27ae60", "#f39c12", "#8e44ad", "#16a085"];
const RICH_WALLS = ["#f4efe2", "#ece6d6", "#e8e3d9", "#f0e8d4"];
const RICH_ROOFS = ["#3b5369", "#8c4637", "#4d6173", "#2f574b"];
const RICH_MID = ["#e6dfd1", "#dad5ca", "#e2dcd0", "#cdd8df"];
const RICH_TOWER = ["#d4dfe6", "#c4d4de", "#e0dcd2", "#b8cad6"];
const POOR_WALLS = ["#cbb79d", "#bfa68a", "#c6ae93", "#b8a995"];
const POOR_ROOFS = ["#6c6055", "#7a5343", "#5c6266", "#6f5d47"];
const POOR_MID = ["#a3988a", "#998d7e", "#aa9b87", "#918c84"];
const POOR_TOWER = ["#8d8982", "#978f82", "#828588", "#9e9280"];

type Ctx = CanvasRenderingContext2D;

function drawTree(ctx: Ctx, s: Structure, cx: number, cy: number, scale = 1) {
  const h = s.height * scale;
  ctx.fillStyle = surfaceColor("#5b4030", "ground");
  ctx.fillRect(cx - 0.6, cy - h * 0.45, 1.2, h * 0.45);
  if (!activeProfile.isOverhaul) {
    const green = pick(["#2f7d3a", "#3b8a3f", "#2a6f35", "#47924a"], s.variant);
    ctx.fillStyle = shade(green, 0.85);
    ctx.beginPath();
    ctx.ellipse(cx + 0.8, cy - h * 0.62, h * 0.36, h * 0.3, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = green;
    ctx.beginPath();
    ctx.ellipse(cx - 0.4, cy - h * 0.72, h * 0.3, h * 0.27, 0, 0, Math.PI * 2);
    ctx.fill();
    return;
  }
  const green = pick(["#2c8638", "#3a9840", "#257532", "#47a048"], s.variant);
  const m = activeProfile.mode;
  const sunDir = activeProfile.sunSide === "left" ? -1 : 1;
  // Shadowed lower-opposite canopy lobe
  ctx.fillStyle = tintHex(green, activeProfile.treeShadow, `${m}:ts`);
  ctx.beginPath();
  ctx.ellipse(cx - sunDir * 1.1, cy - h * 0.58, h * 0.40, h * 0.32, 0, 0, Math.PI * 2);
  ctx.fill();
  // Rich mid-green core
  ctx.fillStyle = tintHex(green, activeProfile.treeMid, `${m}:tm`);
  ctx.beginPath();
  ctx.ellipse(cx, cy - h * 0.68, h * 0.36, h * 0.30, 0, 0, Math.PI * 2);
  ctx.fill();
  // Sunlit crown lobe toward sunSide
  ctx.fillStyle = tintHex(green, activeProfile.treeSun, `${m}:tl`);
  ctx.beginPath();
  ctx.ellipse(cx + sunDir * 1.0, cy - h * 0.78, h * 0.28, h * 0.24, 0, 0, Math.PI * 2);
  ctx.fill();
}

function pyramidRoof(
  ctx: Ctx,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  base: number,
  rise: number,
  color: string,
) {
  const e = project(x1, y0);
  const s = project(x1, y1);
  const w = project(x0, y1);
  const c = project((x0 + x1) / 2, (y0 + y1) / 2);
  ctx.fillStyle = activeProfile.isOverhaul ? surfaceColor(color, "left") : shade(color, 1.05);
  ctx.beginPath();
  ctx.moveTo(w.x, w.y - base);
  ctx.lineTo(s.x, s.y - base);
  ctx.lineTo(c.x, c.y - base - rise);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = activeProfile.isOverhaul ? surfaceColor(color, "right") : shade(color, 0.75);
  ctx.beginPath();
  ctx.moveTo(s.x, s.y - base);
  ctx.lineTo(e.x, e.y - base);
  ctx.lineTo(c.x, c.y - base - rise);
  ctx.closePath();
  ctx.fill();
}

function stack(ctx: Ctx, wx: number, wy: number, h: number, base: number) {
  box(ctx, wx - 0.09, wy - 0.09, wx + 0.09, wy + 0.09, h, boxColors("#8a8580"), base);
  box(ctx, wx - 0.1, wy - 0.1, wx + 0.1, wy + 0.1, 2, boxColors("#b03a2e"), base + h - 5);
}

/** Smoke emitters (world-screen points at the stack top). */
export type Emitter = { x: number; y: number; seed: number; kind: "stack" | "fire" };

export type Decor = { lights: Light[]; emitters: Emitter[] };

export function drawStructure(ctx: Ctx, s: Structure, tile: MapTile, decor: Decor | null, powerOut = false) {
  const x0 = s.wx;
  const y0 = s.wy;
  const x1 = s.wx + s.size;
  const y1 = s.wy + s.size;
  const center = project(s.wx + s.size / 2, s.wy + s.size / 2);
  const lights = decor?.lights;
  const v = s.variant;
  switch (s.kind) {
    case "tree":
      drawTree(ctx, s, center.x, center.y + 2);
      break;
    case "fountain": {
      ctx.fillStyle = surfaceColor("#b9b3a6", "top");
      ctx.beginPath();
      ctx.ellipse(center.x, center.y, 9, 4.5, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle =
        tile.kind === "park" && s.staged
          ? surfaceColor("#9a9a9a", "top")
          : activeProfile.isOverhaul
            ? activeProfile.riverColor
            : "#4fa3d1";
      ctx.beginPath();
      ctx.ellipse(center.x, center.y, 7, 3.3, 0, 0, Math.PI * 2);
      ctx.fill();
      break;
    }
    case "house": {
      const b = s.bracket;
      const m = b === "poor" ? 0.12 : b === "rich" ? 0.16 : 0.18;
      const wall = pick(b === "rich" ? RICH_WALLS : b === "poor" ? POOR_WALLS : WALLS, v);
      const roof = pick(b === "rich" ? RICH_ROOFS : b === "poor" ? POOR_ROOFS : ROOFS, v >> 2);
      const h = s.height;
      box(ctx, x0 + m, y0 + m, x1 - m, y1 - m, h, boxColors(wall));
      // Door and a window (deterministic warm glow at evening/night).
      ctx.fillStyle = surfaceColor("#5a4a3a", "left");
      const d = leftFace(x0 + m, y1 - m, x1 - m, 0.3, 0);
      ctx.fillRect(d.x - 0.8, d.y - 3.2, 1.6, 3.2);
      const em = activeProfile.emissiveStrength;
      const houseLit =
        activeProfile.isOverhaul &&
        em > 0.25 &&
        !activePowerOut &&
        rand01(v, "hw") < (em >= 0.9 ? 0.62 : 0.32);
      ctx.fillStyle = houseLit
        ? em >= 0.9
          ? "#ffd479"
          : "#f5c26b"
        : activeProfile.isOverhaul
          ? activeProfile.sunSide === "right"
            ? activeProfile.windowSun
            : activeProfile.windowShadow
          : b === "rich"
            ? "#8ec0dc"
            : "#6f8ea6";
      const wnd = rightFace(x1 - m, y0 + m, y1 - m, 0.5, h * 0.55);
      ctx.fillRect(wnd.x - 1, wnd.y - 1, 2, 2);
      pyramidRoof(
        ctx,
        x0 + m - 0.04,
        y0 + m - 0.04,
        x1 - m + 0.04,
        y1 - m + 0.04,
        h,
        b === "poor" ? 3.5 : 5,
        roof,
      );
      if (lights) {
        if (rand01(v, "h") < 0.6) lights.push({ x: wnd.x, y: wnd.y, kind: "window", seed: v });
      }
      break;
    }
    case "midrise": {
      const b = s.bracket;
      const m = b === "poor" ? 0.07 : 0.1;
      const h = s.height;
      const base = pick(b === "rich" ? RICH_MID : b === "poor" ? POOR_MID : MID, v);
      const cols = b === "poor" ? 4 : 3;
      const glass = b === "rich" ? "#7ea8c4" : b === "poor" ? "#454c54" : "#4d6478";
      box(ctx, x0 + m, y0 + m, x1 - m, y1 - m, h, boxColors(base));
      windows(ctx, x0 + m, y0 + m, x1 - m, y1 - m, h, s.floors, cols, glass);
      if (b === "rich") {
        // Rooftop terrace greenery.
        box(ctx, x0 + 0.22, y0 + 0.22, x1 - 0.22, y1 - 0.22, 1.8, boxColors("#58a15c"), h);
      } else {
        box(ctx, x0 + 0.35, y0 + 0.35, x0 + 0.6, y0 + 0.6, 2.5, boxColors("#9a9a9a"), h);
      }
      if (lights) windowLights(lights, x0 + m, y0 + m, x1 - m, y1 - m, h, s.floors, cols, v, 0.45);
      break;
    }
    case "tower": {
      const b = s.bracket;
      const m = b === "poor" ? 0.09 : 0.14;
      const h = s.height;
      const base = pick(b === "rich" ? RICH_TOWER : b === "poor" ? POOR_TOWER : TOWER, v);
      const cols = b === "poor" ? 4 : 3;
      const glass = b === "rich" ? "#76a8c8" : b === "poor" ? "#3b424a" : "#2f4256";
      box(ctx, x0 + m, y0 + m, x1 - m, y1 - m, h, boxColors(base, b === "rich" ? "#eef4f7" : undefined));
      windows(ctx, x0 + m, y0 + m, x1 - m, y1 - m, h, s.floors, cols, glass);
      if (b === "rich") {
        // Penthouse cap with subtle roof garden.
        box(ctx, x0 + 0.26, y0 + 0.26, x1 - 0.26, y1 - 0.26, 3.5, boxColors("#eef2f5", "#6bb36f"), h);
      } else if (b === "poor") {
        // Compact rooftop water tank.
        box(ctx, x0 + 0.32, y0 + 0.32, x0 + 0.62, y0 + 0.62, 3, boxColors("#7d7870"), h);
      } else if (v % 3 === 0) {
        ctx.fillStyle = "#555";
        ctx.fillRect(center.x - 0.3, center.y - h - 9, 0.6, 9);
        lights?.push({ x: center.x, y: center.y - h - 9, kind: "beacon", seed: v });
      }
      if (lights) windowLights(lights, x0 + m, y0 + m, x1 - m, y1 - m, h, s.floors, cols, v, 0.5);
      break;
    }
    case "megatower": {
      // Futuristic density-4 mega-tower: stepped podium, glass shaft, vertical greenery & neon strips.
      const b = s.bracket;
      const h = s.height;
      const podH = 12;
      const midH = Math.round(h * 0.56);
      const topH = Math.max(12, h - podH - midH);
      const baseTone =
        b === "rich" ? "#c8dae6" : b === "poor" ? "#7e858c" : "#8ea4b8";
      const podTone = b === "rich" ? "#3b4c5c" : "#323b45";
      const neon = b === "rich" ? "#3ecfb2" : b === "poor" ? "#f0a83a" : v % 2 === 0 ? "#3ecfb2" : "#56b4e9";
      box(ctx, x0 + 0.1, y0 + 0.1, x1 - 0.1, y1 - 0.1, podH, boxColors(podTone, "#5c6b78"));
      box(ctx, x0 + 0.16, y0 + 0.16, x1 - 0.16, y1 - 0.16, 1.8, boxColors("#4ea858"), podH);
      const m1 = 0.24;
      box(ctx, x0 + m1, y0 + m1, x1 - m1, y1 - m1, midH, boxColors(baseTone, "#cfdbe3"), podH + 1.5);
      ctx.save();
      ctx.translate(0, -(podH + 1.5));
      windows(ctx, x0 + m1, y0 + m1, x1 - m1, y1 - m1, midH, Math.max(4, Math.floor(s.floors * 0.5)), 5, "#233547");
      ctx.restore();
      const midTop = podH + 1.5 + midH;
      box(ctx, x0 + 0.28, y0 + 0.28, x1 - 0.28, y1 - 0.28, 1.8, boxColors("#58ba62"), midTop);
      const m2 = 0.42;
      const crownTone = b === "rich" ? "#d8e7f0" : b === "poor" ? "#9299a1" : "#a4b9cc";
      box(ctx, x0 + m2, y0 + m2, x1 - m2, y1 - m2, topH, boxColors(crownTone, "#e3edf4"), midTop + 1.5);
      ctx.save();
      ctx.translate(0, -(midTop + 1.5));
      windows(ctx, x0 + m2, y0 + m2, x1 - m2, y1 - m2, topH, Math.max(2, Math.floor(s.floors * 0.28)), 3, "#1f3245");
      ctx.restore();
      const crownTop = midTop + 1.5 + topH;
      for (const bandH of [podH + 1, midTop + 0.5, crownTop - 1.5]) {
        const l0 = leftFace(x0 + m1, y1 - m1, x1 - m1, 0.15, bandH);
        const l1 = leftFace(x0 + m1, y1 - m1, x1 - m1, 0.85, bandH);
        ctx.strokeStyle = neon;
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.moveTo(l0.x, l0.y);
        ctx.lineTo(l1.x, l1.y);
        ctx.stroke();
        if (lights) {
          lights.push({ x: (l0.x + l1.x) / 2, y: (l0.y + l1.y) / 2, kind: "neon", seed: v + Math.round(bandH) });
        }
      }
      ctx.fillStyle = "#6c7a86";
      ctx.fillRect(center.x - 0.4, center.y - crownTop - 8, 0.8, 8);
      lights?.push({ x: center.x, y: center.y - crownTop - 8, kind: "beacon", seed: v });
      if (lights) {
        const local: Light[] = [];
        windowLights(local, x0 + m1, y0 + m1, x1 - m1, y1 - m1, midH, Math.max(4, Math.floor(s.floors * 0.5)), 5, v, 0.55);
        for (const l of local) lights.push({ ...l, y: l.y - (podH + 1.5) });
      }
      break;
    }
    case "shop": {
      const m = 0.12;
      const h = s.height;
      const shut = Boolean(s.shuttered) && s.lit;
      const open = s.lit && !shut;
      const wall = open
        ? pick(["#efe3c8", "#e6d3b3", "#dcd6cc", "#f2d8c0"], v)
        : shut
          ? "#bab4aa"
          : "#9b958c";
      box(ctx, x0 + m, y0 + m, x1 - m, y1 - m, h, boxColors(wall));
      const shopGlow =
        activeProfile.isOverhaul &&
        open &&
        !activePowerOut &&
        activeProfile.emissiveStrength > 0.25 &&
        rand01(v, "sw") < (activeProfile.emissiveStrength >= 0.9 ? 0.72 : 0.38);
      ctx.fillStyle = shopGlow
        ? activeProfile.emissiveStrength >= 0.9
          ? "#ffd67c"
          : "#f5c26b"
        : surfaceColor(open ? "#8fc1dc" : shut ? "#66717d" : "#5b4a3a", "left");
      for (const u of [0.25, 0.7]) {
        const a = leftFace(x0 + m, y1 - m, x1 - m, u, 1.2);
        ctx.fillRect(a.x - 2, a.y - 3.2, 4, 3.2);
        const b = rightFace(x1 - m, y0 + m, y1 - m, u, 1.2);
        ctx.fillRect(b.x - 2, b.y - 3.2, 4, 3.2);
        if (shut) {
          ctx.strokeStyle = "#48515c";
          ctx.lineWidth = 0.45;
          ctx.beginPath();
          ctx.moveTo(a.x - 2, a.y - 2.1);
          ctx.lineTo(a.x + 2, a.y - 2.1);
          ctx.moveTo(a.x - 2, a.y - 1.1);
          ctx.lineTo(a.x + 2, a.y - 1.1);
          ctx.moveTo(b.x - 2, b.y - 2.1);
          ctx.lineTo(b.x + 2, b.y - 2.1);
          ctx.stroke();
        }
      }
      const colour = open ? pick(AWNING, v >> 1) : shut ? "#7c838c" : "#6b665f";
      const top = 5.6;
      const a0 = leftFace(x0 + m, y1 - m + 0.08, x1 - m, 0, top);
      const a1 = leftFace(x0 + m, y1 - m + 0.08, x1 - m + 0.08, 1, top);
      const b1 = rightFace(x1 - m + 0.08, y0 + m, y1 - m, 1, top);
      ctx.fillStyle = colour;
      ctx.beginPath();
      ctx.moveTo(a0.x, a0.y);
      ctx.lineTo(a1.x, a1.y);
      ctx.lineTo(b1.x, b1.y);
      ctx.lineTo(b1.x, b1.y + 2.4);
      ctx.lineTo(a1.x, a1.y + 2.4);
      ctx.lineTo(a0.x, a0.y + 2.4);
      ctx.closePath();
      ctx.fill();
      if (open) {
        ctx.strokeStyle = "rgba(255,255,255,0.75)";
        ctx.lineWidth = 0.7;
        for (let i = 1; i < 6; i += 1) {
          const p = leftFace(x0 + m, y1 - m + 0.08, x1 - m + 0.08, i / 6, top);
          ctx.beginPath();
          ctx.moveTo(p.x, p.y);
          ctx.lineTo(p.x, p.y + 2.4);
          ctx.stroke();
          const q = rightFace(x1 - m + 0.08, y0 + m, y1 - m, i / 6, top);
          ctx.beginPath();
          ctx.moveTo(q.x, q.y);
          ctx.lineTo(q.x, q.y + 2.4);
          ctx.stroke();
        }
        if (lights) {
          const a = leftFace(x0 + m, y1 - m, x1 - m, 0.5, 2.5);
          lights.push({ x: a.x, y: a.y, kind: "window", seed: v });
        }
      } else if (!shut) {
        // Looted and boarded up.
        ctx.strokeStyle = "#c8a46a";
        ctx.lineWidth = 0.8;
        const a = leftFace(x0 + m, y1 - m, x1 - m, 0.25, 1.2);
        ctx.beginPath();
        ctx.moveTo(a.x - 2, a.y - 3);
        ctx.lineTo(a.x + 2, a.y);
        ctx.moveTo(a.x + 2, a.y - 3);
        ctx.lineTo(a.x - 2, a.y);
        ctx.stroke();
      }
      break;
    }
    case "office": {
      const m = 0.42;
      const h = s.height;
      const busy = s.lit && !powerOut;
      box(ctx, x0 + 0.2, y0 + 0.2, x1 - 0.2, y1 - 0.2, 4, boxColors("#8c9299"));
      box(
        ctx,
        x0 + m,
        y0 + m,
        x1 - m,
        y1 - m,
        h,
        boxColors(pick(["#5d86ad", "#4f7aa3", "#6a8fb0"], v), "#a9c3d9"),
        4,
      );
      ctx.save();
      ctx.translate(0, -4);
      windows(ctx, x0 + m, y0 + m, x1 - m, y1 - m, h, s.floors, 4, busy ? "#cfe4f2" : "#2b3a48");
      ctx.restore();
      if (lights && s.lit) {
        const local: Light[] = [];
        windowLights(local, x0 + m, y0 + m, x1 - m, y1 - m, h, s.floors, 4, v, 0.65);
        for (const l of local) lights.push({ ...l, y: l.y - 4 });
      }
      ctx.fillStyle = "#cc3333";
      ctx.fillRect(center.x - 0.4, center.y - h - 4 - 6, 0.8, 6);
      lights?.push({ x: center.x, y: center.y - h - 10, kind: "beacon", seed: v });
      break;
    }
    case "factory": {
      box(ctx, x0 + 0.15, y0 + 0.2, x1 - 0.5, y1 - 0.15, 14, boxColors("#9c8f7a"));
      // Saw-tooth roof.
      for (let i = 0; i < 3; i += 1) {
        const a = x0 + 0.2 + i * 0.42;
        box(ctx, a, y0 + 0.2, a + 0.3, y1 - 0.15, 4, boxColors("#7c7466", "#b9b0a0"), 14);
      }
      box(ctx, x1 - 0.5, y0 + 0.5, x1 - 0.15, y1 - 0.4, 8, boxColors("#857a69"));
      const stacks = [
        { x: x1 - 0.32, y: y0 + 0.28 },
        { x: x1 - 0.32, y: y1 - 0.25 },
      ];
      for (const st of stacks) {
        stack(ctx, st.x, st.y, 38, 0);
        const p = project(st.x, st.y);
        decor?.emitters.push({ x: p.x, y: p.y - 38, seed: v + st.y * 100, kind: "stack" });
      }
      if (lights) windowLights(lights, x0 + 0.15, y0 + 0.2, x1 - 0.5, y1 - 0.15, 14, 2, 5, v, 0.5);
      break;
    }
    case "solar": {
      ctx.fillStyle = surfaceColor("#1f3a68", "top");
      for (let i = 0; i < 3; i += 1) {
        const a = y0 + 0.1 + i * 0.28;
        const n = project(x0 + 0.1, a);
        const e = project(x1 - 0.1, a);
        const so = project(x1 - 0.1, a + 0.2);
        const w = project(x0 + 0.1, a + 0.2);
        ctx.beginPath();
        ctx.moveTo(n.x, n.y - 3);
        ctx.lineTo(e.x, e.y - 3);
        ctx.lineTo(so.x, so.y - 1);
        ctx.lineTo(w.x, w.y - 1);
        ctx.closePath();
        ctx.fill();
        ctx.strokeStyle = surfaceColor("#6f8fc0", activeProfile.sunSide);
        ctx.lineWidth = 0.35;
        ctx.stroke();
      }
      break;
    }
    case "battery": {
      box(ctx, x0 + 0.15, y0 + 0.15, x1 - 0.15, y1 - 0.15, 7, boxColors("#e5e7e3"));
      box(ctx, x0 + 0.15, y0 + 0.15, x1 - 0.15, y1 - 0.15, 1.5, boxColors("#3fae5a"), 3);
      break;
    }
    case "waterworks": {
      box(ctx, x0 + 0.2, y0 + 1.1, x1 - 0.2, y1 - 0.2, 8, boxColors("#b6bcc0"));
      const water = "#4fa3d1";
      for (const [tx, ty] of [
        [x0 + 0.55, y0 + 0.55],
        [x1 - 0.5, y0 + 0.5],
      ] as const) {
        const p = project(tx, ty);
        if (activeProfile.isOverhaul) {
          const grad = ctx.createLinearGradient(p.x - 9, p.y, p.x + 9, p.y);
          grad.addColorStop(0, surfaceColor("#a6b0b6", "left"));
          grad.addColorStop(1, surfaceColor("#a6b0b6", "right"));
          ctx.fillStyle = grad;
        } else {
          ctx.fillStyle = "#9aa4aa";
        }
        ctx.fillRect(p.x - 9, p.y - 9, 18, 9);
        ctx.beginPath();
        ctx.ellipse(p.x, p.y, 9, 4.5, 0, 0, Math.PI);
        ctx.fill();
        ctx.fillStyle = surfaceColor("#c4ccd0", "top");
        ctx.beginPath();
        ctx.ellipse(p.x, p.y - 9, 9, 4.5, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = s.staged
          ? surfaceColor("#8b8f88", "top")
          : activeProfile.isOverhaul
            ? activeProfile.riverColor
            : water;
        ctx.beginPath();
        ctx.ellipse(p.x, p.y - 9, 7, 3.3, 0, 0, Math.PI * 2);
        ctx.fill();
      }
      break;
    }
    case "wasteplant": {
      box(ctx, x0 + 0.2, y0 + 0.2, x1 - 0.6, y1 - 0.3, 12, boxColors("#7d8a6a"));
      stack(ctx, x1 - 0.35, y0 + 0.4, 30, 0);
      const p = project(x1 - 0.35, y0 + 0.4);
      decor?.emitters.push({ x: p.x, y: p.y - 30, seed: v, kind: "stack" });
      for (let i = 0; i < 3; i += 1) {
        const q = project(x1 - 0.4, y0 + 1.0 + i * 0.25);
        ctx.fillStyle = surfaceColor(pick(["#6b5a3b", "#5b5f3a", "#4a4a40"], i + v), "ground");
        ctx.beginPath();
        ctx.ellipse(q.x, q.y, 6, 3, 0, Math.PI, Math.PI * 2);
        ctx.fill();
      }
      break;
    }
    case "data": {
      box(ctx, x0 + 0.2, y0 + 0.2, x1 - 0.2, y1 - 0.2, 12, boxColors("#6d727c", "#9aa0aa"));
      for (let i = 0; i < 3; i += 1) {
        const a = x0 + 0.4 + i * 0.4;
        box(ctx, a, y0 + 0.5, a + 0.25, y0 + 0.75, 3, boxColors("#b9bdc4"), 12);
      }
      ctx.fillStyle = "#4fd1c5";
      for (let i = 0; i < 6; i += 1) {
        const a = leftFace(x0 + 0.2, y1 - 0.2, x1 - 0.2, (i + 0.5) / 6, 6);
        ctx.fillRect(a.x - 0.5, a.y - 0.5, 1, 1);
      }
      break;
    }

    case "arcology": {
      box(ctx, x0 + 0.08, y0 + 0.08, x1 - 0.08, y1 - 0.08, 10, boxColors("#d6ddd8"));
      box(ctx, x0 + 0.16, y0 + 0.16, x1 - 0.16, y1 - 0.16, 1.8, boxColors("#4d9b67"), 10);
      box(ctx, x0 + 0.24, y0 + 0.24, x1 - 0.24, y1 - 0.24, 10, boxColors("#9ec5d8"), 11.8);
      box(ctx, x0 + 0.34, y0 + 0.34, x1 - 0.34, y1 - 0.34, 1.6, boxColors("#58a86f"), 21.8);
      box(ctx, x0 + 0.44, y0 + 0.44, x1 - 0.44, y1 - 0.44, 7, boxColors("#c9e4f2"), 23.4);
      const topBase = project((x0 + x1) / 2, (y0 + y1) / 2);
      const top = { x: topBase.x, y: topBase.y - 31.5 };
      ctx.fillStyle = powerOut ? "#5a717f" : "#67e8f9";
      ctx.beginPath();
      ctx.ellipse(top.x, top.y, 7, 4.2, 0, Math.PI, 0);
      ctx.fill();
      if (decor && !powerOut) {
        decor.lights.push({ x: top.x, y: top.y - 2, kind: "neon", seed: s.tile });
      }
      break;
    }
    case "fusion": {
      box(ctx, x0 + 0.1, y0 + 0.1, x1 - 0.1, y1 - 0.1, 4, boxColors("#cfd6de"));
      box(ctx, x0 + 0.22, y0 + 0.22, x1 - 0.22, y1 - 0.22, 8, boxColors("#e3e9f0"), 4);
      box(ctx, x0 + 0.12, y0 + 0.12, x0 + 0.36, y0 + 0.36, 13, boxColors("#9aa7b6"), 4);
      box(ctx, x1 - 0.36, y1 - 0.36, x1 - 0.12, y1 - 0.12, 13, boxColors("#9aa7b6"), 4);
      const centerBase = project((x0 + x1) / 2, (y0 + y1) / 2);
      const center = { x: centerBase.x, y: centerBase.y - 14 };
      ctx.fillStyle = "#b8c7d9";
      ctx.beginPath();
      ctx.ellipse(center.x, center.y + 1, 12, 7.5, 0, Math.PI, 0);
      ctx.fill();
      ctx.strokeStyle = powerOut ? "#4b6274" : "#22d3ee";
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.ellipse(center.x, center.y - 1.5, 8.5, 4.2, 0, 0, Math.PI * 2);
      ctx.stroke();
      if (decor && !powerOut) {
        decor.lights.push({ x: center.x, y: center.y - 2, kind: "neon", seed: s.tile });
      }
      break;
    }
    case "logistics": {
      box(ctx, x0 + 0.1, y0 + 0.1, x1 - 0.1, y1 - 0.1, 8, boxColors("#586778"));
      box(ctx, x0 + 0.18, y0 + 0.18, x1 - 0.18, y1 - 0.18, 2.2, boxColors("#d98b2b"), 8);
      box(ctx, x0 + 0.16, y0 + 0.2, x0 + 0.32, y1 - 0.2, 6, boxColors("#cbd5e1"), 10.2);
      box(ctx, x1 - 0.32, y0 + 0.2, x1 - 0.16, y1 - 0.2, 6, boxColors("#cbd5e1"), 10.2);
      const padBase = project((x0 + x1) / 2, (y0 + y1) / 2);
      const pad = { x: padBase.x, y: padBase.y - 11.2 };
      ctx.strokeStyle = powerOut ? "#64748b" : "#fbbf24";
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.ellipse(pad.x, pad.y, 6, 3.2, 0, 0, Math.PI * 2);
      ctx.stroke();
      if (decor && !powerOut) {
        decor.lights.push({ x: pad.x, y: pad.y, kind: "beacon", seed: s.tile });
      }
      break;
    }
    case "spire": {
      box(ctx, x0 + 0.1, y0 + 0.1, x1 - 0.1, y1 - 0.1, 4, boxColors("#dfd7c6"));
      box(ctx, x0 + 0.26, y0 + 0.26, x1 - 0.26, y1 - 0.26, 14, boxColors("#a7c9d9"), 4);
      box(ctx, x0 + 0.42, y0 + 0.42, x1 - 0.42, y1 - 0.42, 13, boxColors("#d8edf7"), 18);
      const spireBase = project((x0 + x1) / 2, (y0 + y1) / 2);
      const base = { x: spireBase.x, y: spireBase.y - 31 };
      const tip = { x: spireBase.x, y: spireBase.y - 41 };
      ctx.strokeStyle = powerOut ? "#7c8b99" : "#f5c451";
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.moveTo(base.x, base.y);
      ctx.lineTo(tip.x, tip.y);
      ctx.stroke();
      if (decor && !powerOut) {
        decor.lights.push({ x: tip.x, y: tip.y, kind: "beacon", seed: s.tile });
      }
      break;
    }
    case "hall": {
      // Steps, columns, pediment and a dome.
      box(ctx, x0 + 0.15, y0 + 0.15, x1 - 0.15, y1 - 0.15, 3, boxColors("#d8d2c4"));
      const m = 0.35;
      box(ctx, x0 + m, y0 + m, x1 - m, y1 - m, 18, boxColors("#ece6d8"), 3);
      for (let i = 0; i < 7; i += 1) {
        ctx.fillStyle = surfaceColor("#b9b1a0", "left");
        const a = leftFace(x0 + m, y1 - m, x1 - m, (i + 0.5) / 7, 3);
        ctx.fillRect(a.x - 0.6, a.y - 15, 1.2, 15);
        ctx.fillStyle = surfaceColor("#b9b1a0", "right");
        const b = rightFace(x1 - m, y0 + m, y1 - m, (i + 0.5) / 7, 3);
        ctx.fillRect(b.x - 0.6, b.y - 15, 1.2, 15);
      }
      const top = 21;
      ctx.fillStyle = surfaceColor("#d9d2c2", "top");
      ctx.beginPath();
      ctx.ellipse(center.x, center.y - top - 2, 12, 6, 0, 0, Math.PI * 2);
      ctx.fill();
      if (activeProfile.isOverhaul) {
        const drum = ctx.createLinearGradient(center.x - 8, 0, center.x + 8, 0);
        drum.addColorStop(0, surfaceColor("#e9e3d5", "left"));
        drum.addColorStop(1, surfaceColor("#e9e3d5", "right"));
        ctx.fillStyle = drum;
      } else {
        ctx.fillStyle = "#e9e3d5";
      }
      ctx.fillRect(center.x - 8, center.y - top - 10, 16, 8);
      if (activeProfile.isOverhaul) {
        const dome = ctx.createLinearGradient(center.x - 8, 0, center.x + 8, 0);
        dome.addColorStop(0, surfaceColor("#6f9fb0", "left"));
        dome.addColorStop(1, surfaceColor("#5c8b9c", "right"));
        ctx.fillStyle = dome;
      } else {
        ctx.fillStyle = "#6f9fb0";
      }
      ctx.beginPath();
      ctx.ellipse(center.x, center.y - top - 10, 8, 9, 0, Math.PI, Math.PI * 2);
      ctx.fill();
      if (!activeProfile.isOverhaul) {
        ctx.fillStyle = "#4f7f90";
        ctx.beginPath();
        ctx.ellipse(center.x + 2, center.y - top - 10, 5, 8, 0, Math.PI * 1.5, Math.PI * 2);
        ctx.lineTo(center.x + 2, center.y - top - 10);
        ctx.fill();
      }
      // Flag.
      ctx.fillStyle = surfaceColor("#3a3a3a", "top");
      ctx.fillRect(center.x - 0.3, center.y - top - 28, 0.6, 10);
      ctx.fillStyle = surfaceColor("#2f8f6f", "top");
      ctx.fillRect(center.x + 0.3, center.y - top - 28, 6, 3.5);
      if (lights) {
        windowLights(lights, x0 + m, y0 + m, x1 - m, y1 - m, 21, 2, 6, v, 0.4, 6);
      }
      break;
    }
    case "civic": {
      // Government district public building: limestone plinth, colonnaded block, slate cap.
      const h = s.height;
      box(ctx, x0 + 0.14, y0 + 0.14, x1 - 0.14, y1 - 0.14, 2.5, boxColors("#d6d0c2"));
      const m = 0.24;
      const wall = pick(["#eae4d6", "#e4ded0", "#dfd9cc"], v);
      const roof = s.automated ? "#4f9b96" : "#6c8094";
      box(ctx, x0 + m, y0 + m, x1 - m, y1 - m, h, boxColors(wall, roof), 2.5);
      ctx.save();
      ctx.translate(0, -2.5);
      windows(ctx, x0 + m, y0 + m, x1 - m, y1 - m, h, Math.max(2, s.floors - 1), 5, "#5c758a");
      ctx.restore();
      // Subtle pilasters echoing City Hall.
      ctx.fillStyle = surfaceColor("#c4bcb0", "left");
      for (let i = 0; i < 4; i += 1) {
        const u = (i + 0.5) / 4;
        const a = leftFace(x0 + m, y1 - m, x1 - m, u, 2.5);
        ctx.fillRect(a.x - 0.45, a.y - h + 2, 0.9, h - 2);
      }
      if (s.automated) {
        // Modernized civic teal trim band near roofline.
        ctx.fillStyle = "#3ecfb2";
        const a = leftFace(x0 + m, y1 - m, x1 - m, 0.5, h + 1);
        ctx.fillRect(a.x - 4, a.y - 1, 8, 1.4);
      }
      if (lights) {
        const local: Light[] = [];
        windowLights(local, x0 + m, y0 + m, x1 - m, y1 - m, h, Math.max(2, s.floors - 1), 5, v, 0.45);
        for (const l of local) lights.push({ ...l, y: l.y - 2.5 });
      }
      break;
    }
    case "school": {
      box(ctx, x0 + 0.15, y0 + 0.15, x1 - 0.15, y0 + 0.85, 12, boxColors("#b5563f"));
      box(ctx, x0 + 0.15, y0 + 0.85, x0 + 0.85, y1 - 0.15, 9, boxColors("#c0654c"));
      windows(ctx, x0 + 0.15, y0 + 0.15, x1 - 0.15, y0 + 0.85, 12, 2, 6, "#e9e1c8");
      ctx.fillStyle = surfaceColor("#e0b43a", "top");
      const p = project(x1 - 0.4, y1 - 0.3);
      ctx.fillRect(p.x - 4, p.y - 3, 8, 3);
      if (lights)
        windowLights(lights, x0 + 0.15, y0 + 0.15, x1 - 0.15, y0 + 0.85, 12, 2, 6, v, 0.3);
      break;
    }
    case "clinic": {
      box(ctx, x0 + 0.3, y0 + 0.3, x1 - 0.3, y1 - 0.3, 16, boxColors("#eef0ee", "#ffffff"));
      windows(ctx, x0 + 0.3, y0 + 0.3, x1 - 0.3, y1 - 0.3, 16, 3, 5, "#7aa6c2");
      const c = project(s.wx + 1, s.wy + 1);
      ctx.fillStyle = surfaceColor("#d63b3b", "top");
      ctx.fillRect(c.x - 5, c.y - 16 - 1.5, 10, 3);
      ctx.fillRect(c.x - 1.5, c.y - 16 - 5, 3, 10);
      if (lights) windowLights(lights, x0 + 0.3, y0 + 0.3, x1 - 0.3, y1 - 0.3, 16, 3, 5, v, 0.7);
      break;
    }
    case "crane": {
      // Gantry crane: a truss mast, a short jib over the quay, a hook and its load.
      const base = project(s.wx + 0.45, s.wy + 0.45);
      const h = s.height;
      box(ctx, s.wx + 0.25, s.wy + 0.25, s.wx + 0.65, s.wy + 0.65, 3, boxColors("#6d6d6d"));
      ctx.strokeStyle = surfaceColor("#e0a526", activeProfile.sunSide === "right" ? "right" : "left");
      ctx.lineWidth = 0.9;
      ctx.beginPath();
      ctx.moveTo(base.x - 1.4, base.y - 3);
      ctx.lineTo(base.x - 1.4, base.y - h);
      ctx.moveTo(base.x + 1.4, base.y - 3);
      ctx.lineTo(base.x + 1.4, base.y - h);
      for (let y = base.y - 3; y > base.y - h + 3; y -= 4) {
        ctx.moveTo(base.x - 1.4, y);
        ctx.lineTo(base.x + 1.4, y - 4);
      }
      ctx.stroke();
      const tip = project(s.wx + 1.35, s.wy + 0.45);
      const back = project(s.wx + 0.1, s.wy + 0.45);
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(back.x, back.y - h);
      ctx.lineTo(tip.x, tip.y - h);
      ctx.stroke();
      ctx.fillStyle = "#555";
      ctx.fillRect(back.x - 1.5, back.y - h, 3, 2.5);
      ctx.strokeStyle = "#333";
      ctx.lineWidth = 0.4;
      ctx.beginPath();
      ctx.moveTo(tip.x - 1.5, tip.y - h);
      ctx.lineTo(tip.x - 1.5, tip.y - h + 12);
      ctx.stroke();
      ctx.fillStyle = "#c0392b";
      ctx.fillRect(tip.x - 3.5, tip.y - h + 12, 4, 2.5);
      if (activeProfile.isOverhaul && (activeProfile.mode === "night" || activeProfile.mode === "evening")) {
        const la = activeProfile.mode === "night" ? 0.5 : 0.28;
        const lg = ctx.createRadialGradient(tip.x - 1.5, tip.y - h + 3, 0.5, tip.x - 1.5, tip.y - h + 3, 12);
        lg.addColorStop(0, `rgba(255,214,140,${la})`);
        lg.addColorStop(1, "rgba(255,214,140,0)");
        ctx.fillStyle = lg;
        ctx.fillRect(tip.x - 13.5, tip.y - h - 9, 24, 24);
        ctx.fillStyle = "#ff4a3a";
        ctx.beginPath();
        ctx.arc(base.x, base.y - h - 1.5, 1.1, 0, Math.PI * 2);
        ctx.fill();
      }
      break;
    }
    case "containers": {
      const colours = ["#c0392b", "#2e86c1", "#27ae60", "#d68910", "#7d3c98"];
      const layers = Math.max(1, Math.round(s.height / 3) - 1);
      for (let l = 0; l < layers; l += 1) {
        for (let i = 0; i < 2; i += 1) {
          const a = y0 + 0.12 + i * 0.4;
          box(
            ctx,
            x0 + 0.1,
            a,
            x1 - 0.1,
            a + 0.32,
            3,
            boxColors(pick(colours, v + i * 3 + l * 7)),
            l * 3,
          );
        }
      }
      break;
    }
    case "warehouse": {
      box(ctx, x0 + 0.1, y0 + 0.1, x1 - 0.1, y1 - 0.1, 9, boxColors("#a49a86", "#c2baa8"));
      ctx.fillStyle = surfaceColor("#6d675c", "right");
      const d = rightFace(x1 - 0.1, y0 + 0.1, y1 - 0.1, 0.5, 0);
      ctx.fillRect(d.x - 2.5, d.y - 5, 5, 5);
      break;
    }
    case "ship": {
      // A freighter berthed along the pier, bow to the north.
      const hx0 = s.wx + 0.55;
      const hx1 = s.wx + 1.35;
      const hy0 = s.wy + 0.1;
      const hy1 = s.wy + 1.9;
      box(
        ctx,
        hx0,
        hy0 + 0.2,
        hx1,
        hy1,
        5,
        boxColors(pick(["#7a2b2b", "#2b4a7a", "#2b6a4a"], v)),
        -1,
      );
      const bow = project((hx0 + hx1) / 2, hy0 - 0.15);
      const nl = project(hx0, hy0 + 0.2);
      const ne = project(hx1, hy0 + 0.2);
      ctx.fillStyle = shade(pick(["#7a2b2b", "#2b4a7a", "#2b6a4a"], v), 1.1);
      ctx.beginPath();
      ctx.moveTo(nl.x, nl.y - 4 + 1);
      ctx.lineTo(bow.x, bow.y - 4 + 1);
      ctx.lineTo(ne.x, ne.y - 4 + 1);
      ctx.closePath();
      ctx.fill();
      const colours = ["#c0392b", "#2e86c1", "#d68910", "#27ae60"];
      for (let i = 0; i < 3; i += 1) {
        const a = hy0 + 0.4 + i * 0.35;
        box(ctx, hx0 + 0.1, a, hx1 - 0.1, a + 0.28, 3, boxColors(pick(colours, v + i)), 4);
      }
      box(ctx, hx0 + 0.15, hy1 - 0.4, hx1 - 0.15, hy1 - 0.1, 9, boxColors("#e8e8e4"), 4);
      if (activeProfile.isOverhaul) drawShipDetails(ctx, hx0, hx1, hy0, hy1);
      if (lights) {
        const p = project(hx1 - 0.15, hy1 - 0.25);
        lights.push({ x: p.x, y: p.y - 10, kind: "window", seed: v });
      }
      break;
    }
    case "tidal": {
      // Base platform; the rotor is drawn live.
      for (const [px, py] of [
        [s.wx + 0.6, s.wy + 0.6],
        [s.wx + 1.4, s.wy + 1.4],
      ] as const) {
        // Offshore marine tidal caisson & yellow safety rail (low-profile ocean turbine).
        box(ctx, px - 0.26, py - 0.26, px + 0.26, py + 0.26, 4.5, boxColors("#98a8ad", "#1f7a7a"));
        box(ctx, px - 0.2, py - 0.2, px + 0.2, py + 0.2, 1.2, boxColors("#e6b83a"), 4.5);
      }
      break;
    }
    case "wind": {
      // Old offshore wind turbine art (the tidal look before the marine tidal redesign):
      // a pale mast on a small platform; the three blades are drawn live.
      const px = s.wx + WIND_AT[0];
      const py = s.wy + WIND_AT[1];
      box(ctx, px - 0.22, py - 0.22, px + 0.22, py + 0.22, 4, boxColors("#c9ced2"));
      const p = project(px, py);
      if (activeProfile.isOverhaul) {
        const mast = s.staged ? "#b9bfc4" : "#e9ecee";
        const litLeft = activeProfile.sunSide === "left";
        ctx.fillStyle = surfaceColor(mast, litLeft ? "left" : "right");
        ctx.fillRect(p.x - 0.9, p.y - 24, 0.9, 20);
        ctx.fillStyle = surfaceColor(mast, litLeft ? "right" : "left");
        ctx.fillRect(p.x, p.y - 24, 0.9, 20);
      } else {
        ctx.fillStyle = s.staged ? "#b9bfc4" : "#e9ecee";
        ctx.fillRect(p.x - 0.9, p.y - 24, 1.8, 20);
      }
      break;
    }
  }

  // Robots at work: a teal beacon on the roof.
  if (s.automated && s.kind !== "tree" && s.kind !== "fountain") {
    const top = project(s.wx + s.size / 2, s.wy + s.size / 2);
    ctx.fillStyle = "#3ecfb2";
    ctx.beginPath();
    ctx.arc(top.x, top.y - s.height - 3, 1.6, 0, Math.PI * 2);
    ctx.fill();
  }
  // Under construction: scaffolding.
  if (s.staged && s.size === 2) {
    ctx.strokeStyle = "#f0c14a";
    ctx.lineWidth = 0.7;
    ctx.setLineDash([2, 1.5]);
    const w = project(x0 + 0.1, y1 - 0.1);
    const so = project(x1 - 0.1, y1 - 0.1);
    const e = project(x1 - 0.1, y0 + 0.1);
    ctx.beginPath();
    ctx.moveTo(w.x, w.y);
    ctx.lineTo(so.x, so.y);
    ctx.lineTo(e.x, e.y);
    ctx.moveTo(w.x, w.y - 10);
    ctx.lineTo(so.x, so.y - 10);
    ctx.lineTo(e.x, e.y - 10);
    ctx.stroke();
    ctx.setLineDash([]);
  }
}

/** Step 2 extras on a berthed freighter: waterline, sun rim, foam, and night lights. */
function drawShipDetails(
  ctx: Ctx,
  hx0: number,
  hx1: number,
  hy0: number,
  hy1: number,
) {
  const pr = activeProfile;
  const night = pr.mode === "night";
  const dusk = night || pr.mode === "evening";
  const w = project(hx0, hy1);
  const so = project(hx1, hy1);
  const e = project(hx1, hy0 + 0.2);
  ctx.strokeStyle = night ? "rgba(4,8,18,0.55)" : "rgba(20,16,14,0.38)";
  ctx.lineWidth = 1.3;
  ctx.beginPath();
  ctx.moveTo(w.x, w.y - 0.2);
  ctx.lineTo(so.x, so.y - 0.2);
  ctx.lineTo(e.x, e.y - 0.2);
  ctx.stroke();
  ctx.strokeStyle = pr.rimColor;
  ctx.globalAlpha = Math.max(0.35, pr.rimAlpha);
  ctx.lineWidth = 0.8;
  ctx.beginPath();
  if (pr.sunSide === "left") {
    ctx.moveTo(w.x, w.y - 5);
    ctx.lineTo(so.x, so.y - 5);
  } else {
    ctx.moveTo(so.x, so.y - 5);
    ctx.lineTo(e.x, e.y - 5);
  }
  ctx.stroke();
  ctx.globalAlpha = 1;
  ctx.strokeStyle = night ? "rgba(150,180,220,0.28)" : "rgba(240,250,255,0.45)";
  ctx.lineWidth = 1.1;
  ctx.beginPath();
  ctx.moveTo(w.x - 1.2, w.y + 1.2);
  ctx.lineTo(so.x, so.y + 2);
  ctx.lineTo(e.x + 1.2, e.y + 1.2);
  ctx.stroke();
  if (dusk) {
    ctx.fillStyle = night ? "#ffd479" : "rgba(255,206,120,0.8)";
    for (let i = 0; i < 3; i += 1) {
      const q = project(hx0 + 0.22 + i * 0.2, hy1 - 0.1);
      ctx.fillRect(q.x - 0.7, q.y - 11.5, 1.4, 1.8);
    }
    const q2 = project(hx1 - 0.15, hy1 - 0.3);
    for (let i = 0; i < 2; i += 1) {
      ctx.fillRect(q2.x - 1.2, q2.y - 10 + i * 2.6, 1.4, 1.6);
    }
    const port = project(hx0, hy0 + 0.25);
    const star = project(hx1, hy0 + 0.25);
    const a = night ? 1 : 0.7;
    for (const [q, col, glow] of [
      [port, "#ff3b30", "255,59,48"],
      [star, "#2ee66b", "46,230,107"],
    ] as const) {
      const g = ctx.createRadialGradient(q.x, q.y - 6, 0.3, q.x, q.y - 6, 4.5);
      g.addColorStop(0, `rgba(${glow},${(0.55 * a).toFixed(2)})`);
      g.addColorStop(1, `rgba(${glow},0)`);
      ctx.fillStyle = g;
      ctx.fillRect(q.x - 4.5, q.y - 10.5, 9, 9);
      ctx.fillStyle = col;
      ctx.beginPath();
      ctx.arc(q.x, q.y - 6, 1.1, 0, Math.PI * 2);
      ctx.fill();
    }
    const top = project((hx0 + hx1) / 2, hy1 - 0.25);
    ctx.fillStyle = "#fff4d0";
    ctx.beginPath();
    ctx.arc(top.x, top.y - 14, 0.9, 0, Math.PI * 2);
    ctx.fill();
  }
}

export function drawStructures(
  ctx: Ctx,
  world: IsoWorld,
  map: CityMapModel,
  view: Rect | null,
  decor: Decor | null,
  powerOut = false,
  profile: LightingProfile = LIGHTING_PROFILES.classic,
) {
  const prevPower = activePowerOut;
  activePowerOut = powerOut;
  try {
  withProfile(profile, () => {
  for (const s of world.structures) {
    if (view && !overlaps(structureBounds(s), view)) continue;
    drawStructure(ctx, s, map.tiles[s.tile]!, decor, powerOut);
  }
  for (const sb of world.skybridges) {
    const a = project(sb.ax, sb.ay);
    const b = project(sb.bx, sb.by);
    const ay = a.y - sb.h;
    const by = b.y - sb.h;
    if (
      view &&
      (Math.max(a.x, b.x) < view.x0 - 10 ||
        Math.min(a.x, b.x) > view.x1 + 10 ||
        Math.max(ay, by) < view.y0 - 10 ||
        Math.min(ay, by) > view.y1 + 10)
    )
      continue;
    ctx.strokeStyle = surfaceColor("#8eb4cc", "top");
    ctx.lineWidth = 3.2;
    ctx.beginPath();
    ctx.moveTo(a.x, ay);
    ctx.lineTo(b.x, by);
    ctx.stroke();
    ctx.strokeStyle = "#3ecfb2";
    ctx.lineWidth = 0.8;
    ctx.beginPath();
    ctx.moveTo(a.x, ay + 1.5);
    ctx.lineTo(b.x, by + 1.5);
    ctx.stroke();
  }
  });
  } finally {
    activePowerOut = prevPower;
  }
}

// ---------- live layers ----------
const CAR_COLOURS = [
  "#d64541",
  "#f2f1ec",
  "#2e86c1",
  "#1f1f24",
  "#f4d03f",
  "#7f8c8d",
  "#27ae60",
  "#e67e22",
];

export function drawCars(
  ctx: Ctx,
  world: IsoWorld,
  cars: Mover[],
  t: number,
  view: Rect | null,
  heads: Light[] | null,
  profile: LightingProfile = LIGHTING_PROFILES.classic,
) {
  withProfile(profile, () => {
  for (const car of cars) {
    const run = world.runs[car.run]!;
    const p = moverAt(run, car, t);
    const c = project(p.wx, p.wy);
    if (
      view &&
      (c.x < view.x0 - 10 || c.x > view.x1 + 10 || c.y < view.y0 - 10 || c.y > view.y1 + 10)
    )
      continue;
    const L = 0.22;
    const W = 0.1;
    const x0 = run.axis === "x" ? p.wx - L : p.wx - W;
    const x1 = run.axis === "x" ? p.wx + L : p.wx + W;
    const y0 = run.axis === "y" ? p.wy - L : p.wy - W;
    const y1 = run.axis === "y" ? p.wy + L : p.wy + W;
    const over = activeProfile.isOverhaul;
    const kind = car.pod ? "pod" : car.color % 5 === 0 ? "bus" : car.color % 5 === 3 ? "truck" : "car";
    let L2 = L;
    const W2 = W;
    if (over && kind === "bus") L2 = 0.32;
    if (over && kind === "truck") L2 = 0.28;
    const x0b = run.axis === "x" ? p.wx - L2 : p.wx - W2;
    const x1b = run.axis === "x" ? p.wx + L2 : p.wx + W2;
    const y0b = run.axis === "y" ? p.wy - L2 : p.wy - W2;
    const y1b = run.axis === "y" ? p.wy + L2 : p.wy + W2;
    if (over) {
      const sx = activeProfile.shadowDx >= 0 ? 1.1 : -1.1;
      ctx.fillStyle = "rgba(8,10,18,0.30)";
      ctx.beginPath();
      ctx.ellipse(c.x + sx, c.y + 0.7, kind === "bus" ? 6.2 : 4.6, 2.0, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    const lit = over && !gfxCheap() && (activeProfile.mode === "evening" || activeProfile.mode === "night");
    if (lit) {
      const strength = activeProfile.mode === "night" ? 1 : 0.62;
      const dir = headDir(run.axis, car.dir);
      const f =
        run.axis === "x"
          ? project(p.wx + L2 * car.dir, p.wy)
          : project(p.wx, p.wy + L2 * car.dir);
      const b =
        run.axis === "x"
          ? project(p.wx - L2 * car.dir, p.wy)
          : project(p.wx, p.wy - L2 * car.dir);
      ctx.save();
      ctx.globalCompositeOperation = "lighter";
      stampCone(ctx, dir, f.x, f.y - 0.6, strength, kind === "bus" ? 1.15 : 1);
      stampGlow(ctx, "rgba(255,70,55,0.8)", b.x, b.y - 1.1, 2.2, 1.3, strength);
      ctx.restore();
    }
    const colour = car.pod
      ? "#eef4f8"
      : kind === "bus"
        ? "#e8b23a"
        : kind === "truck"
          ? "#d9dde2"
          : CAR_COLOURS[car.color]!;
    const bh = over && kind === "bus" ? 3.1 : over && kind === "truck" ? 2.8 : 2.2;
    box(ctx, over ? x0b : x0, over ? y0b : y0, over ? x1b : x1, over ? y1b : y1, bh, boxColors(colour, car.pod ? "#ffffff" : undefined));
    const inset = car.pod ? 0.03 : 0.05;
    const cx0 = over ? x0b : x0;
    const cx1 = over ? x1b : x1;
    const cy0 = over ? y0b : y0;
    const cy1 = over ? y1b : y1;
    box(
      ctx,
      cx0 + inset + (run.axis === "x" ? (car.pod ? 0.03 : 0.06) : 0),
      cy0 + inset + (run.axis === "y" ? (car.pod ? 0.03 : 0.06) : 0),
      cx1 - inset - (run.axis === "x" ? (car.pod ? 0.03 : 0.06) : 0),
      cy1 - inset - (run.axis === "y" ? (car.pod ? 0.03 : 0.06) : 0),
      over && kind === "bus" ? 1.6 : 1.3,
      boxColors(car.pod ? "#162c3d" : "#2d3b48"),
      bh,
    );
    if (lit) {
      const f =
        run.axis === "x"
          ? project(p.wx + L2 * car.dir, p.wy)
          : project(p.wx, p.wy + L2 * car.dir);
      const b =
        run.axis === "x"
          ? project(p.wx - L2 * car.dir, p.wy)
          : project(p.wx, p.wy - L2 * car.dir);
      ctx.fillStyle = "#fff4c8";
      ctx.fillRect(f.x - 0.7, f.y - bh + 0.2, 1.4, 0.9);
      ctx.fillStyle = "#ff3b32";
      ctx.fillRect(b.x - 0.7, b.y - bh + 0.3, 1.4, 0.8);
    }
    if (car.pod) {
      ctx.fillStyle = "#3ecfb2";
      ctx.fillRect(c.x - 1.5, c.y - 2.6, 3, 0.9);
    }
    if (heads) {
      const f =
        run.axis === "x" ? project(p.wx + L * car.dir, p.wy) : project(p.wx, p.wy + L * car.dir);
      heads.push({ x: f.x, y: f.y - 1.4, kind: "window", seed: car.color });
    }
  }
  });
}

const SHIRTS = [
  "#d64541",
  "#2e86c1",
  "#f4d03f",
  "#27ae60",
  "#e67e22",
  "#8e44ad",
  "#ecf0f1",
  "#34495e",
];

function figure(
  ctx: Ctx,
  x: number,
  y: number,
  seed: number,
  bob: number,
  sign: boolean,
  armsUp: boolean,
  scale = 1,
) {
  if (scale !== 1) {
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(scale, scale);
    figure(ctx, 0, 0, seed, bob, sign, armsUp, 1);
    ctx.restore();
    return;
  }
  ctx.fillStyle = surfaceColor("#2c2c34", "entity");
  ctx.fillRect(x - 0.7, y - 2.6, 1.4, 2.6);
  ctx.fillStyle = surfaceColor(pick(SHIRTS, seed), "entity");
  ctx.fillRect(x - 0.9, y - 5.2 - bob, 1.8, 2.8);
  ctx.fillStyle = surfaceColor(pick(["#f1c9a5", "#c68e63", "#8d5a3b", "#e0ac7e"], seed >> 3), "entity");
  ctx.beginPath();
  ctx.arc(x, y - 6.3 - bob, 0.95, 0, Math.PI * 2);
  ctx.fill();
  if (sign) {
    ctx.fillStyle = surfaceColor("#6b4f2f", "entity");
    ctx.fillRect(x + 0.6, y - 10.5 - bob, 0.4, 6);
    ctx.fillStyle = surfaceColor(pick(["#ffffff", "#f7e27a", "#ffd2c2"], seed >> 5), "entity");
    ctx.fillRect(x - 1.4, y - 13 - bob, 4.6, 3);
    ctx.fillStyle = surfaceColor("#c0392b", "entity");
    ctx.fillRect(x - 0.9, y - 12 - bob, 3.4, 0.6);
  } else if (armsUp) {
    ctx.fillStyle = surfaceColor(pick(SHIRTS, seed), "entity");
    ctx.fillRect(x - 1.5, y - 7.8 - bob, 0.6, 2.8);
    ctx.fillRect(x + 0.9, y - 7.8 - bob, 0.6, 2.8);
  }
}

export function drawWalkers(
  ctx: Ctx,
  world: IsoWorld,
  walkers: Mover[],
  t: number,
  view: Rect | null,
  profile: LightingProfile = LIGHTING_PROFILES.classic,
) {
  withProfile(profile, () => {
    const over = activeProfile.isOverhaul;
    const cheap = gfxCheap();
    for (const w of walkers) {
      if (cheap && rand01(w.color, w.offset, "cheapwalk") < 0.5) continue;
      if (over && activeProfile.mode === "night" && rand01(w.color, w.offset, "nightwalk") < 0.55) continue;
      if (over && activeProfile.mode === "evening" && rand01(w.color, w.offset, "evewalk") < 0.18) continue;
      const run = world.runs[w.run]!;
      const p = moverAt(run, w, t, true);
      const c = project(p.wx, p.wy);
      if (view && (c.x < view.x0 || c.x > view.x1 || c.y < view.y0 || c.y > view.y1 + 8)) continue;
      const step = Math.abs(Math.sin(t * 8 + w.offset * 20)) * 0.5;
      if (over) {
        const sx = activeProfile.shadowDx * 2.2;
        ctx.fillStyle = "rgba(8,10,18,0.32)";
        ctx.beginPath();
        ctx.ellipse(c.x + sx, c.y + 0.6, 2.5, 1.0, 0, 0, Math.PI * 2);
        ctx.fill();
      }
      if (over && !gfxCheap() && activeProfile.mode === "night") {
        stampGlow(ctx, "rgba(255,214,150,0.45)", c.x, c.y - 4, 4.2, 5.2, 0.7);
      }
      figure(ctx, c.x, c.y, w.color * 7 + Math.round(w.offset * 50), step, false, false, over ? 1.5 : 1);
    }
  });
}

export function drawProtest(
  ctx: Ctx,
  crowd: Spot[],
  barricades: Spot[],
  fires: Spot[],
  t: number,
  tier: number,
  view: Rect | null,
) {
  for (const b of barricades) {
    const p = project(b.wx, b.wy);
    if (view && (p.x < view.x0 || p.x > view.x1 || p.y < view.y0 || p.y > view.y1 + 10)) continue;
    const along = b.seed % 2 === 0;
    const x0 = b.wx - (along ? 0.4 : 0.12);
    const x1 = b.wx + (along ? 0.4 : 0.12);
    const y0 = b.wy - (along ? 0.12 : 0.4);
    const y1 = b.wy + (along ? 0.12 : 0.4);
    box(ctx, x0, y0, x1, y1, 3, boxColors("#7a5a3a"));
    box(
      ctx,
      x0 + 0.05,
      y0 + 0.05,
      x1 - 0.05,
      y1 - 0.05,
      1.4,
      boxColors(b.seed % 3 === 0 ? "#e74c3c" : "#ecf0f1"),
      3,
    );
    if (tier >= 4) {
      // Tyres.
      ctx.fillStyle = "#1c1c1c";
      ctx.beginPath();
      ctx.ellipse(p.x + 4, p.y + 1, 2.4, 1.2, 0, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  // Sort the crowd by depth so figures overlap properly.
  const sorted = [...crowd].sort((a, b) => a.wx + a.wy - (b.wx + b.wy));
  for (const [i, s] of sorted.entries()) {
    const sway = Math.sin(t * 2 + s.seed) * 0.12;
    const p = project(s.wx + sway, s.wy - sway);
    if (view && (p.x < view.x0 || p.x > view.x1 || p.y < view.y0 || p.y > view.y1 + 14)) continue;
    const bob = Math.max(0, Math.sin(t * (4 + (s.seed % 4)) + s.seed)) * (tier >= 3 ? 1.6 : 0.9);
    figure(ctx, p.x, p.y, s.seed, bob, s.seed % 5 < 2, tier >= 2 && i % 3 === 0, 1.3);
  }
  for (const f of fires) {
    const p = project(f.wx, f.wy);
    if (view && (p.x < view.x0 || p.x > view.x1 || p.y < view.y0 - 20 || p.y > view.y1 + 10))
      continue;
    ctx.fillStyle = "#1c1c1c";
    ctx.beginPath();
    ctx.ellipse(p.x, p.y, 4, 2, 0, 0, Math.PI * 2);
    ctx.fill();
    for (let k = 0; k < 3; k += 1) {
      const flick = Math.sin(t * 13 + f.seed + k * 2.1) * 1.5;
      const h = 9 + flick + (2 - k) * 2;
      ctx.fillStyle = ["#f39c12", "#e74c3c", "#f9e79f"][k]!;
      ctx.beginPath();
      ctx.moveTo(p.x - 3.4 + k, p.y);
      ctx.quadraticCurveTo(
        p.x - 2 + k * 0.4 + flick * 0.3,
        p.y - h * 0.6,
        p.x + flick * 0.4,
        p.y - h,
      );
      ctx.quadraticCurveTo(p.x + 2 - k * 0.4, p.y - h * 0.5, p.x + 3.4 - k, p.y);
      ctx.closePath();
      ctx.fill();
    }
  }
}

/** Smoke from stacks and fires: deterministic puffs by time. */
export function drawSmoke(
  ctx: Ctx,
  emitters: Emitter[],
  t: number,
  pollution: number,
  view: Rect | null,
) {
  const heavy = Math.min(1, Math.max(0.25, (pollution - 40) / 160));
  const puffs = Math.round(4 + heavy * 6);
  for (const em of emitters) {
    if (
      view &&
      (em.x < view.x0 - 60 || em.x > view.x1 + 60 || em.y < view.y0 - 80 || em.y > view.y1 + 20)
    )
      continue;
    const fire = em.kind === "fire";
    for (let i = 0; i < puffs; i += 1) {
      const age = (t * (fire ? 0.35 : 0.18) + i / puffs + (em.seed % 97) / 97) % 1;
      const r = (fire ? 2.5 : 2) + age * (fire ? 9 : 10);
      const x = em.x + age * 26 + Math.sin(age * 6 + em.seed) * 3;
      const y = em.y - age * (fire ? 34 : 40);
      const alpha = (1 - age) * (fire ? 0.55 : 0.42 * heavy + 0.08);
      const g = fire ? 40 : Math.round(150 - heavy * 60);
      ctx.fillStyle = `rgba(${g},${g},${g + 5},${alpha.toFixed(3)})`;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}

/** Where the single wind turbine stands inside its tile (world cells from the tile corner). */
export const WIND_AT: readonly [number, number] = [1.5, 1.5];

/** Offshore wind turbines: the old three-blade rotor, turning slowly. */
export function drawWind(
  ctx: Ctx,
  world: IsoWorld,
  t: number,
  view: Rect | null,
  profile: LightingProfile = LIGHTING_PROFILES.classic,
) {
  withProfile(profile, () => {
  for (const s of world.structures) {
    if (s.kind !== "wind" || s.staged) continue;
    const p = project(s.wx + WIND_AT[0], s.wy + WIND_AT[1]);
    if (
      view &&
      (p.x < view.x0 - 20 || p.x > view.x1 + 20 || p.y < view.y0 - 36 || p.y > view.y1 + 10)
    )
      continue;
    const hub = { x: p.x + 1.2, y: p.y - 23 };
    ctx.strokeStyle = surfaceColor("#f8fafa", "top");
    ctx.lineWidth = 1.6;
    for (let k = 0; k < 3; k += 1) {
      const a = t * 1.1 + (k * Math.PI * 2) / 3 + s.variant;
      ctx.beginPath();
      ctx.moveTo(hub.x, hub.y);
      ctx.lineTo(hub.x + Math.cos(a) * 4.2, hub.y + Math.sin(a) * 11);
      ctx.stroke();
    }
    ctx.fillStyle = surfaceColor("#16a085", "top");
    ctx.beginPath();
    ctx.arc(hub.x, hub.y, 1.4, 0, Math.PI * 2);
    ctx.fill();
    if (profile.isOverhaul && (profile.mode === "night" || profile.mode === "evening")) {
      const blink = (t * 0.8 + s.variant) % 1 < 0.45;
      if (blink) {
        const g = ctx.createRadialGradient(hub.x, hub.y - 2.2, 0.3, hub.x, hub.y - 2.2, 5);
        g.addColorStop(0, "rgba(255,60,48,0.75)");
        g.addColorStop(1, "rgba(255,60,48,0)");
        ctx.fillStyle = g;
        ctx.fillRect(hub.x - 5, hub.y - 7.2, 10, 10);
      }
      ctx.fillStyle = blink ? "#ff4a3c" : "#7a2a26";
      ctx.beginPath();
      ctx.arc(hub.x, hub.y - 2.2, 1, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  });
}

/** Tidal rotors turning under the surface, and buoys. */
export function drawTidal(ctx: Ctx, world: IsoWorld, t: number, view: Rect | null) {
  for (const s of world.structures) {
    if (s.kind !== "tidal") continue;
    for (const [px, py] of [
      [s.wx + 0.6, s.wy + 0.6],
      [s.wx + 1.4, s.wy + 1.4],
    ] as const) {
      const p = project(px, py);
      if (
        view &&
        (p.x < view.x0 - 20 || p.x > view.x1 + 20 || p.y < view.y0 - 30 || p.y > view.y1 + 10)
      )
        continue;
      const pulse = (t * 0.8 + s.variant * 0.13) % 1;
      ctx.strokeStyle = `rgba(210,245,255,${(0.65 - pulse * 0.45).toFixed(2)})`;
      ctx.lineWidth = 0.8;
      ctx.beginPath();
      ctx.ellipse(p.x, p.y + 1, 5 + pulse * 5, 2.5 + pulse * 2.5, 0, 0, Math.PI * 2);
      ctx.stroke();
      const hub = { x: p.x, y: p.y - 1.5 };
      ctx.strokeStyle = "#dff7f4";
      ctx.lineWidth = 1.2;
      for (let k = 0; k < 3; k += 1) {
        const a = t * 2.1 + (k * Math.PI * 2) / 3 + s.variant;
        ctx.beginPath();
        ctx.moveTo(hub.x, hub.y);
        ctx.lineTo(hub.x + Math.cos(a) * 6.5, hub.y + Math.sin(a) * 2.6);
        ctx.stroke();
      }
      ctx.fillStyle = "#16b8a6";
      ctx.beginPath();
      ctx.arc(hub.x, hub.y - 4.5, 1.3, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}

/** Fountains spray unless water is rationed. */
export function drawFountains(
  ctx: Ctx,
  world: IsoWorld,
  t: number,
  view: Rect | null,
  dry: boolean,
) {
  for (const s of world.structures) {
    if (s.kind !== "fountain") continue;
    const c = project(s.wx + 0.5, s.wy + 0.5);
    if (view && (c.x < view.x0 || c.x > view.x1 || c.y < view.y0 - 20 || c.y > view.y1)) continue;
    if (dry) {
      ctx.fillStyle = "#a9a49a";
      ctx.beginPath();
      ctx.ellipse(c.x, c.y, 7, 3.3, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = "#8a8478";
      ctx.lineWidth = 0.4;
      ctx.beginPath();
      ctx.moveTo(c.x - 4, c.y - 1);
      ctx.lineTo(c.x - 1, c.y + 0.5);
      ctx.lineTo(c.x + 3, c.y - 0.8);
      ctx.stroke();
      continue;
    }
    for (let k = 0; k < 7; k += 1) {
      const age = (t * 0.9 + k / 7) % 1;
      const a = (k / 7) * Math.PI * 2;
      const x = c.x + Math.cos(a) * age * 6;
      const y = c.y - 9 * Math.sin(age * Math.PI) + Math.sin(a) * age * 2;
      ctx.fillStyle = `rgba(210,240,255,${(0.9 - age * 0.6).toFixed(2)})`;
      ctx.fillRect(x - 0.5, y - 0.5, 1, 1);
    }
  }
}

/** Boats crossing the bay. */
export function drawBoats(
  ctx: Ctx,
  world: IsoWorld,
  t: number,
  view: Rect | null,
  profile: LightingProfile = LIGHTING_PROFILES.classic,
) {
  withProfile(profile, () => {
  const lanes = [world.size - 1.6, world.size - 3.2, world.size - 4.6];
  for (const [i, lane] of lanes.entries()) {
    const span = world.size + 6;
    const wy = ((t * (0.35 + i * 0.12) + i * 17) % span) - 3;
    const dir = i % 2 === 0 ? 1 : -1;
    const y = dir > 0 ? wy : world.size - wy;
    const cell =
      world.cells[
        Math.max(0, Math.min(world.size - 1, Math.floor(y))) * world.size + Math.floor(lane)
      ];
    if (!cell || cell.kind !== "sea") continue;
    const p = project(lane, y);
    if (
      view &&
      (p.x < view.x0 - 10 || p.x > view.x1 + 10 || p.y < view.y0 - 10 || p.y > view.y1 + 10)
    )
      continue;
    box(
      ctx,
      lane - 0.15,
      y - 0.4,
      lane + 0.15,
      y + 0.4,
      2.5,
      boxColors(i === 1 ? "#f2f1ec" : "#c0392b"),
      -0.5,
    );
    box(ctx, lane - 0.1, y - 0.05, lane + 0.1, y + 0.2, 2.5, boxColors("#ecf0f1"), 2);
    if (profile.isOverhaul) {
      // Step 5: long foamy V wake trailing behind the stern, fading out.
      const stern = y - 0.42 * dir;
      const night = profile.mode === "night";
      const wakeCol = night ? "150,180,225" : profile.mode === "evening" ? "255,226,190" : "240,250,255";
      const wakeMax = night ? 0.4 : 0.8;
      const LEN = 10;
      ctx.lineCap = "round";
      for (const side of [-1, 1]) {
        for (let k = 1; k <= LEN; k += 1) {
          const t0 = (k - 1) / LEN;
          const t1 = k / LEN;
          const a0 = project(lane + side * (0.05 + t0 * 0.7), stern - t0 * 4.8 * dir);
          const a1 = project(lane + side * (0.05 + t1 * 0.7), stern - t1 * 4.8 * dir);
          const al = wakeMax * (1 - t0) * (1 - t0 * 0.35);
          ctx.strokeStyle = "rgba(" + wakeCol + "," + al.toFixed(3) + ")";
          ctx.lineWidth = 1.9 - t0 * 1.0;
          ctx.beginPath();
          ctx.moveTo(a0.x, a0.y);
          ctx.lineTo(a1.x, a1.y);
          ctx.stroke();
          if (k <= 6) {
            const b0 = project(lane + side * t0 * 0.18, stern - t0 * 3.2 * dir);
            const b1 = project(lane + side * t1 * 0.18, stern - t1 * 3.2 * dir);
            ctx.strokeStyle = "rgba(" + wakeCol + "," + (al * 0.55).toFixed(3) + ")";
            ctx.lineWidth = 1.0;
            ctx.beginPath();
            ctx.moveTo(b0.x, b0.y);
            ctx.lineTo(b1.x, b1.y);
            ctx.stroke();
          }
        }
      }
      // Bow foam.
      const bow = project(lane, y + 0.45 * dir);
      ctx.fillStyle = night ? "rgba(170,200,235,0.35)" : "rgba(245,252,255,0.6)";
      ctx.beginPath();
      ctx.ellipse(bow.x, bow.y, 2.2, 1.1, 0, 0, Math.PI * 2);
      ctx.fill();
      if (night || profile.mode === "evening") {
        // Cabin light plus red/green side lights.
        const cab = project(lane, y + 0.08);
        ctx.fillStyle = "#ffd98a";
        ctx.fillRect(cab.x - 0.8, cab.y - 4.2, 1.6, 1.4);
        const lp = project(lane - 0.16, y + 0.2 * dir);
        const rp = project(lane + 0.16, y + 0.2 * dir);
        ctx.fillStyle = "#ff3b30";
        ctx.fillRect(lp.x - 0.7, lp.y - 3.2, 1.4, 1.4);
        ctx.fillStyle = "#2ee66b";
        ctx.fillRect(rp.x - 0.7, rp.y - 3.2, 1.4, 1.4);
      }
      continue;
    }
    ctx.strokeStyle = "rgba(255,255,255,0.5)";
    ctx.lineWidth = 0.6;
    const w = project(lane, y - 0.6 * dir);
    ctx.beginPath();
    ctx.moveTo(p.x, p.y);
    ctx.lineTo(w.x, w.y);
    ctx.stroke();
  }
  });
}

/** Bounded airborne delivery & utility drones flying above the skyline. */
export function drawDrones(
  ctx: Ctx,
  list: readonly Drone[],
  t: number,
  view: Rect | null,
  night = 0,
  profile: LightingProfile = LIGHTING_PROFILES.classic,
) {
  withProfile(profile, () => {
  for (const d of list) {
    const pos = droneAt(d, t);
    const g = project(pos.wx, pos.wy);
    const x = g.x;
    const y = g.y - pos.alt;
    if (
      view &&
      (x < view.x0 - 12 || x > view.x1 + 12 || y < view.y0 - 12 || g.y > view.y1 + 12)
    )
      continue;
    const over = activeProfile.isOverhaul;
    const sdx = over ? activeProfile.shadowDx * 3.2 : 0;
    ctx.fillStyle = over ? "rgba(8,10,18,0.26)" : "rgba(0,0,0,0.16)";
    ctx.beginPath();
    ctx.ellipse(g.x + sdx, g.y + (over ? 0.6 : 0), over ? 3.0 : 2.2, over ? 1.4 : 1.1, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "#526373";
    ctx.lineWidth = 0.7;
    ctx.beginPath();
    ctx.moveTo(x - 3, y - 0.8);
    ctx.lineTo(x + 3, y + 0.8);
    ctx.moveTo(x - 3, y + 0.8);
    ctx.lineTo(x + 3, y - 0.8);
    ctx.stroke();
    ctx.fillStyle = d.kind === "utility" ? "#d9e4ec" : "#f4f7fa";
    ctx.beginPath();
    ctx.ellipse(x, y, 2.1, 1.1, 0, 0, Math.PI * 2);
    ctx.fill();
    const on = Math.sin(t * 5 + d.phase * 10) > -0.2;
    if (on) {
      if (over && !gfxCheap() && night > 0.2) {
        ctx.save();
        ctx.globalCompositeOperation = "lighter";
        stampGlow(ctx, d.kind === "utility" ? "rgba(255,190,80,0.85)" : "rgba(90,240,210,0.85)", x, y - 0.4, 3.4, 2.2, Math.min(1, night + 0.3));
        ctx.restore();
      }
      ctx.fillStyle = d.kind === "utility" ? "#f5b942" : "#3ecfb2";
      ctx.beginPath();
      ctx.arc(x, y - 0.4, night > 0.25 ? 1.35 : 1.0, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  });
}

/** Night tint, smog, then glowing lights on top. */
export function drawAtmosphere(
  ctx: Ctx,
  rect: Rect,
  state: IsoState,
  phase: number,
  t: number,
  lights: Light[],
  heads: Light[],
  street: { x: number; y: number }[],
  profile: LightingProfile = LIGHTING_PROFILES.classic,
) {
  const over = profile.isOverhaul;
  const dark = over ? 0 : darkness(phase, 0.55);
  const w = rect.x1 - rect.x0;
  const h = rect.y1 - rect.y0;
  if (state.haze > 0) {
    const g = ctx.createLinearGradient(0, rect.y0, 0, rect.y1);
    g.addColorStop(0, `rgba(120,104,72,${(state.haze * 1.15).toFixed(3)})`);
    g.addColorStop(1, `rgba(150,130,90,${(state.haze * 0.75).toFixed(3)})`);
    ctx.fillStyle = g;
    ctx.fillRect(rect.x0, rect.y0, w, h);
  }
  if (!over) {
    const blackoutTint = state.blackout * 0.12;
    const tint = Math.min(0.75, dark + blackoutTint * (dark > 0.05 ? 1 : 0.5));
    if (tint > 0.01) {
      ctx.fillStyle = `rgba(8,14,38,${tint.toFixed(3)})`;
      ctx.fillRect(rect.x0, rect.y0, w, h);
    }
  } else {
    if (profile.washColor) {
      ctx.fillStyle = profile.washColor;
      ctx.fillRect(rect.x0, rect.y0, w, h);
    }
    if (state.blackout > 0.05) {
      ctx.fillStyle = `rgba(6,10,24,${(state.blackout * 0.24).toFixed(3)})`;
      ctx.fillRect(rect.x0, rect.y0, w, h);
    }
  }
  const glow = over ? profile.emissiveStrength : Math.min(1, dark / 0.35);
  if (glow <= 0.02) return;
  ctx.save();
  ctx.globalCompositeOperation = "lighter";
  // During a blackout most windows go dark; a few run on generators.
  const windowShare = state.blackout > 0 ? Math.max(0.03, 0.18 - state.blackout * 0.15) : 1;
  for (const l of lights) {
    if (l.x < rect.x0 || l.x > rect.x1 || l.y < rect.y0 || l.y > rect.y1) continue;
    if (l.kind === "neon") {
      if (state.blackout > 0) continue;
      ctx.fillStyle = l.seed % 3 === 0 ? `rgba(245,185,66,${(0.75 * glow).toFixed(2)})` : `rgba(62,207,178,${(0.8 * glow).toFixed(2)})`;
      ctx.fillRect(l.x - 2.6, l.y - 0.6, 5.2, 1.2);
      continue;
    }
    if (l.kind === "beacon") {
      if (state.blackout > 0) continue;
      const on = Math.sin(t * 3 + l.seed) > 0.3;
      if (!on) continue;
      ctx.fillStyle = `rgba(255,70,60,${(0.9 * glow).toFixed(2)})`;
      ctx.beginPath();
      ctx.arc(l.x, l.y, 1.4, 0, Math.PI * 2);
      ctx.fill();
      continue;
    }
    if (state.blackout > 0 && rand01(l.seed, "gen") > windowShare) continue;
    ctx.fillStyle = `rgba(255,214,120,${(0.85 * glow).toFixed(2)})`;
    ctx.fillRect(l.x - 0.9, l.y - 0.9, 1.8, 1.8);
  }
  if (state.blackout === 0) {
    for (const p of street) {
      if (p.x < rect.x0 - 10 || p.x > rect.x1 + 10 || p.y < rect.y0 - 10 || p.y > rect.y1 + 10)
        continue;
      // Overhaul evening/night pools are baked on the ground; skip the overlay pool there.
      if (!(over && (profile.mode === "evening" || profile.mode === "night"))) {
        ctx.fillStyle = `rgba(255,200,110,${(0.1 * glow).toFixed(3)})`;
        ctx.beginPath();
        ctx.ellipse(p.x, p.y + 6, 8, 4, 0, 0, Math.PI * 2);
        ctx.fill();
      }
      if (!over) {
      ctx.fillStyle = `rgba(255,236,180,${(0.95 * glow).toFixed(2)})`;
      ctx.beginPath();
      ctx.arc(p.x, p.y, 1.1, 0, Math.PI * 2);
      ctx.fill();
      }
    }
  }
  for (const l of heads) {
    ctx.fillStyle = `rgba(255,250,220,${(0.8 * glow).toFixed(2)})`;
    ctx.beginPath();
    ctx.arc(l.x, l.y, 0.9, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

export const DIAMOND_HALF = { w: HW, h: HH };
