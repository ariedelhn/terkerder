/**
 * Step 2 of the map graphics overhaul: mirror water for the sea and river.
 *
 * Everything here is baked into the cached ground layer (gradients, shoreline
 * foam, quay walls, fake reflections, dock lamps), so the per-frame cost is
 * only the handful of animated glints in drawWaterGlints(). Classic is never
 * routed here.
 */
import { project, rand01, type IsoWorld, type Structure } from "@/lib/sim/iso";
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
  },
  day: {
    stops: ["#3fc3c4", "#2aa6c4", "#1f86b4", "#1a6ea4"],
    sheen: "#d8fbff",
    sheenAlpha: 0.2,
    foam: "#eafcff",
    foamAlpha: 0.6,
    mist: null,
    reflAlpha: 0.2,
    reflWarm: null,
    glint: "#ffffff",
    glintAlpha: 0.75,
  },
  evening: {
    stops: ["#f0a04e", "#e07868", "#1f6a74", "#0d3d52"],
    sheen: "#ffd9a0",
    sheenAlpha: 0.26,
    foam: "#ffe2b8",
    foamAlpha: 0.55,
    mist: null,
    reflAlpha: 0.26,
    reflWarm: "#ffb066",
    glint: "#ffe3a8",
    glintAlpha: 0.85,
  },
  night: {
    stops: ["#142a4e", "#0f2142", "#0b1a36", "#08142c"],
    sheen: "#6f93c8",
    sheenAlpha: 0.12,
    foam: "#8fb0dc",
    foamAlpha: 0.32,
    mist: null,
    reflAlpha: 0.34,
    reflWarm: "#ffc46a",
    glint: "#a9c8f4",
    glintAlpha: 0.45,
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
    waterDiamond(ctx, c.wx, c.wy, 0.012);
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
    ctx.strokeStyle = style;
    ctx.lineWidth = 1.2;
    for (const c of info.cells) {
      if (view && !overlaps(cellRect(c.wx, c.wy), view)) continue;
      ctx.beginPath();
      waterDiamond(ctx, c.wx, c.wy, 0.04);
      ctx.fill();
      ctx.stroke();
    }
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

  // 2. Baked sheen: soft caustic streaks following the iso axes.
  ctx.lineCap = "round";
  ctx.strokeStyle = L.sheen;
  for (const c of info.cells) {
    if (view && !overlaps(cellRect(c.wx, c.wy), view)) continue;
    const r = rand01(c.wx, c.wy, "sheen");
    if (r < 0.45) continue;
    const along = r > 0.72;
    const ox = rand01(c.wx, c.wy, "sx") * 0.6 + 0.1;
    const oy = rand01(c.wx, c.wy, "sy") * 0.6 + 0.1;
    const a = along ? project(c.wx + ox, c.wy + oy) : project(c.wx + ox, c.wy + oy);
    const e = along
      ? project(c.wx + ox + 0.55, c.wy + oy)
      : project(c.wx + ox, c.wy + oy + 0.55);
    ctx.globalAlpha = L.sheenAlpha * (0.5 + r * 0.5);
    ctx.lineWidth = 0.7 + r * 0.6;
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.quadraticCurveTo((a.x + e.x) / 2, (a.y + e.y) / 2 - 1.2, e.x, e.y);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;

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

  // 5. Shoreline foam and quay walls (outside the clip so the line sits on the edge).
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
      ctx.strokeStyle = L.foam;
      ctx.globalAlpha = L.foamAlpha;
      ctx.lineWidth = 1.1;
      ctx.beginPath();
      ctx.moveTo(a.x, a.y + (facing ? 3.2 : 0));
      ctx.lineTo(e.x, e.y + (facing ? 3.2 : 0));
      ctx.stroke();
      ctx.globalAlpha = L.foamAlpha * 0.35;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(a.x, a.y + (facing ? 4.4 : 1.2));
      ctx.lineTo(e.x, e.y + (facing ? 4.4 : 1.2));
      ctx.stroke();
      ctx.globalAlpha = 1;
    }
  }
  ctx.restore();

  // 6. Pier planks and bridge decks back on top of the water.
  for (const c of info.cells) {
    if (c.kind !== "pier" && c.kind !== "bridge") continue;
    if (view && !overlaps(cellRect(c.wx, c.wy), view)) continue;
    redrawDecks(ctx, c.wx, c.wy, c.kind);
  }

  // 7. Pier edges: a thin shadowed side, and warm dock lamps at night/evening.
  drawPierDetails(ctx, world, waterShort, view, profile, night, evening);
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
    if (pick < 0.86) continue;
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
    // Tiny bright core.
    ctx.globalAlpha = Math.min(1, L.glintAlpha * pulse * 1.1);
    ctx.fillStyle = L.glint;
    ctx.fillRect(a.x - 0.6, a.y - 0.6, 1.2, 1.2);
    drawn += 1;
  }
  ctx.restore();
}
