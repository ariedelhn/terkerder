/**
 * Step 3 street life: cached glow sprites, lamp posts and light pools, park/plaza glow.
 * Everything here is a no-op for Classic. Sprites are painted once (gradients live in the
 * sprite, never per frame) and stamped with drawImage.
 */
import { BLOCK, project, type IsoWorld } from "@/lib/sim/iso";
import type { CityMapModel } from "@/lib/sim/city-map";
import type { LightingProfile } from "./iso-lighting";

type Sprite = HTMLCanvasElement;

const sprites = new Map<string, Sprite>();

function makeSprite(w: number, h: number, paint: (c: CanvasRenderingContext2D) => void): Sprite | null {
  if (typeof document === "undefined") return null;
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const g = c.getContext("2d");
  if (!g) return null;
  paint(g);
  return c;
}

/** Soft round glow, centred, fading to transparent. */
export function glowSprite(color: string): Sprite | null {
  const key = "glow|" + color;
  let s = sprites.get(key);
  if (!s) {
    const made = makeSprite(64, 64, (g) => {
      const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
      grad.addColorStop(0, color);
      grad.addColorStop(0.45, color.replace(/[\d.]+\)$/, (m) => (Number(m.slice(0, -1)) * 0.45).toFixed(3) + ")"));
      grad.addColorStop(1, color.replace(/[\d.]+\)$/, "0)"));
      g.fillStyle = grad;
      g.fillRect(0, 0, 64, 64);
    });
    if (!made) return null;
    s = made;
    sprites.set(key, s);
  }
  return s;
}

export type HeadDir = "xp" | "xn" | "yp" | "yn";

/** Headlight cone sprite for one travel direction; the lamp sits at the sprite's anchor. */
const CONE_ANCHOR: Record<HeadDir, [number, number]> = {
  xp: [6, 10],
  xn: [58, 22],
  yp: [58, 10],
  yn: [6, 22],
};
const CONE_DIR: Record<HeadDir, [number, number]> = {
  xp: [16, 8],
  xn: [-16, -8],
  yp: [-16, 8],
  yn: [16, -8],
};

export function coneSprite(dir: HeadDir, strength: number): Sprite | null {
  const key = "cone|" + dir + "|" + strength;
  let s = sprites.get(key);
  if (!s) {
    const made = makeSprite(64, 32, (g) => {
      const [ax, ay] = CONE_ANCHOR[dir];
      const [dx, dy] = CONE_DIR[dir];
      const len = Math.hypot(dx, dy);
      const ux = dx / len;
      const uy = dy / len;
      const reach = 46;
      const ex = ax + ux * reach;
      const ey = ay + uy * reach;
      const px = -uy;
      const py = ux;
      const spread = 11;
      const grad = g.createLinearGradient(ax, ay, ex, ey);
      grad.addColorStop(0, `rgba(255,236,180,${(0.85 * strength).toFixed(3)})`);
      grad.addColorStop(0.35, `rgba(255,222,150,${(0.38 * strength).toFixed(3)})`);
      grad.addColorStop(1, "rgba(255,210,130,0)");
      g.fillStyle = grad;
      g.beginPath();
      g.moveTo(ax, ay);
      g.lineTo(ex + px * spread, ey + py * spread * 0.55);
      g.lineTo(ex - px * spread, ey - py * spread * 0.55);
      g.closePath();
      g.fill();
    });
    if (!made) return null;
    s = made;
    sprites.set(key, s);
  }
  return s;
}

export function stampCone(
  ctx: CanvasRenderingContext2D,
  dir: HeadDir,
  x: number,
  y: number,
  strength: number,
  scale = 1,
) {
  const s = coneSprite(dir, strength);
  if (!s) return;
  const [ax, ay] = CONE_ANCHOR[dir];
  ctx.drawImage(s, x - ax * scale, y - ay * scale, 64 * scale, 32 * scale);
}

export function stampGlow(
  ctx: CanvasRenderingContext2D,
  color: string,
  x: number,
  y: number,
  rx: number,
  ry: number,
  alpha = 1,
) {
  const s = glowSprite(color);
  if (!s) {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2);
    ctx.fill();
    return;
  }
  const prev = ctx.globalAlpha;
  if (alpha !== 1) ctx.globalAlpha = prev * alpha;
  ctx.drawImage(s, x - rx, y - ry, rx * 2, ry * 2);
  if (alpha !== 1) ctx.globalAlpha = prev;
}

export function headDir(axis: "x" | "y", dir: 1 | -1): HeadDir {
  if (axis === "x") return dir === 1 ? "xp" : "xn";
  return dir === 1 ? "yp" : "yn";
}

type Lamp = { x: number; y: number; park: boolean };
const lampCache = new WeakMap<IsoWorld, Lamp[]>();

/**
 * Lamp posts for the overhaul: every other road junction (sparse), plus one lamp
 * per park and civic plaza so their paths pick up the same warm glow at night.
 * x,y is the lamp head; the foot is 7px lower.
 */
export function streetLamps(world: IsoWorld, map: CityMapModel): Lamp[] {
  let out = lampCache.get(world);
  if (out) return out;
  out = [];
  for (const cell of world.cells) {
    if (cell.kind !== "road" || cell.wx % BLOCK !== BLOCK - 1 || cell.wy % BLOCK !== BLOCK - 1) continue;
    const jx = Math.floor(cell.wx / BLOCK);
    const jy = Math.floor(cell.wy / BLOCK);
    if ((jx + jy) % 2 !== 0) continue;
    const p = project(cell.wx + 0.1, cell.wy + 0.1);
    out.push({ x: p.x, y: p.y - 7, park: false });
  }
  const seen = new Set<number>();
  for (const st of world.structures) {
    if (st.kind !== "tree" && st.kind !== "civic") continue;
    const cx = Math.max(0, Math.min(world.size - 1, Math.floor(st.wx)));
    const cy = Math.max(0, Math.min(world.size - 1, Math.floor(st.wy)));
    const cell = world.cells[cy * world.size + cx];
    const tile = cell ? map.tiles[cell.tile] : undefined;
    if (st.kind === "tree" && false) continue;
    const id = cell ? cell.tile : st.tile;
    if (seen.has(id)) continue;
    seen.add(id);
    const p = project(st.wx + 0.4, st.wy + 0.7);
    out.push({ x: p.x, y: p.y - 6, park: true });
  }
  lampCache.set(world, out);
  return out;
}

/** Baked lamp posts, and warm pools on the ground at evening and night. */
export function drawStreetLamps(
  ctx: CanvasRenderingContext2D,
  world: IsoWorld,
  map: CityMapModel,
  view: { x0: number; y0: number; x1: number; y1: number } | null,
  profile: LightingProfile,
  blackout: boolean,
) {
  if (!profile.isOverhaul) return;
  const lamps = streetLamps(world, map);
  const pool = !blackout && (profile.mode === "evening" || profile.mode === "night");
  const poolAlpha = profile.mode === "night" ? 0.95 : 0.6;
  if (pool) {
    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    for (const l of lamps) {
      const fy = l.y + (l.park ? 6 : 7);
      if (view && (l.x < view.x0 - 20 || l.x > view.x1 + 20 || fy < view.y0 - 20 || fy > view.y1 + 20)) continue;
      stampGlow(ctx, "rgba(255,196,110,0.55)", l.x + 1.5, fy + 0.5, l.park ? 16 : 14, l.park ? 8 : 7, poolAlpha);
    }
    ctx.restore();
  }
  for (const l of lamps) {
    const foot = l.y + (l.park ? 6 : 7);
    if (view && (l.x < view.x0 - 4 || l.x > view.x1 + 4 || foot < view.y0 - 4 || l.y > view.y1 + 10)) continue;
    // Small contact shadow at the foot, falling away from the sun.
    const sx = profile.sunSide === "right" ? -1.6 : 1.6;
    ctx.fillStyle = "rgba(8,10,18,0.28)";
    ctx.beginPath();
    ctx.ellipse(l.x + sx, foot + 0.4, 2.2, 0.9, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = profile.mode === "night" ? "#2a3144" : "#2c3038";
    ctx.lineWidth = 0.8;
    ctx.beginPath();
    ctx.moveTo(l.x, foot);
    ctx.lineTo(l.x, l.y + 0.5);
    ctx.lineTo(l.x + 2.2, l.y - 0.4);
    ctx.stroke();
    const lit = pool;
    ctx.fillStyle = lit ? "#ffe3a1" : "#d8d2c2";
    ctx.beginPath();
    ctx.ellipse(l.x + 2.4, l.y - 0.3, 1.3, 0.8, 0, 0, Math.PI * 2);
    ctx.fill();
  }
}
