/**
 * Step 4 miniature framing: warm vignette backdrop, tabletop plinth, and tilt-shift.
 * All of it is a no-op for Classic. Gradients and the blurred copy are cached and
 * rebuilt only when the style, size, or view changes.
 */
import { TILE_H, TILE_W, worldSize } from "@/lib/sim/iso";
import type { LightingProfile, MapStyle } from "./iso-lighting";

type RGB = [number, number, number];

const BACKDROP: Record<Exclude<MapStyle, "classic">, { inner: string; outer: string }> = {
  morning: { inner: "#3a3144", outer: "#14121c" },
  day: { inner: "#24384a", outer: "#0e1620" },
  evening: { inner: "#4a3024", outer: "#120e0e" },
  night: { inner: "#16203a", outer: "#050812" },
};

const PLINTH: Record<Exclude<MapStyle, "classic">, { left: string; right: string; lip: string }> = {
  morning: { left: "#8d7a72", right: "#5c5364", lip: "#c9b0a0" },
  day: { left: "#9a948a", right: "#666a72", lip: "#d5d0c6" },
  evening: { left: "#a07a55", right: "#4e4454", lip: "#e0b27a" },
  night: { left: "#2c3650", right: "#1a2133", lip: "#465474" },
};

let backdropCanvas: HTMLCanvasElement | null = null;
let backdropKey = "";

export function paintBackdrop(
  ctx: CanvasRenderingContext2D,
  profile: LightingProfile,
  width: number,
  height: number,
) {
  if (!profile.isOverhaul || profile.mode === "classic") return false;
  const key = profile.mode + "|" + width + "x" + height;
  if (!backdropCanvas || backdropKey !== key) {
    const c = backdropCanvas ?? document.createElement("canvas");
    c.width = width;
    c.height = height;
    const g = c.getContext("2d")!;
    const look = BACKDROP[profile.mode];
    const grad = g.createRadialGradient(
      width * 0.5,
      height * 0.46,
      Math.min(width, height) * 0.08,
      width * 0.5,
      height * 0.5,
      Math.max(width, height) * 0.72,
    );
    grad.addColorStop(0, look.inner);
    grad.addColorStop(1, look.outer);
    g.fillStyle = grad;
    g.fillRect(0, 0, width, height);
    backdropCanvas = c;
    backdropKey = key;
  }
  ctx.drawImage(backdropCanvas, 0, 0);
  return true;
}

/** Tabletop slab under the ground diamond. Drawn in world space before the ground. */
export function drawPlinth(
  ctx: CanvasRenderingContext2D,
  profile: LightingProfile,
  size = worldSize(),
) {
  if (!profile.isOverhaul || profile.mode === "classic") return;
  const look = PLINTH[profile.mode];
  const hw = (size * TILE_W) / 2;
  const hh = (size * TILE_H) / 2;
  const west = { x: -hw, y: hh };
  const south = { x: 0, y: size * TILE_H };
  const east = { x: hw, y: hh };
  const depth = 18;

  ctx.save();
  // Soft contact shadow under the slab.
  ctx.fillStyle = "rgba(0,0,0,0.28)";
  ctx.beginPath();
  ctx.moveTo(west.x - 6, west.y + depth * 0.55);
  ctx.lineTo(south.x, south.y + depth + 10);
  ctx.lineTo(east.x + 6, east.y + depth * 0.55);
  ctx.lineTo(south.x, south.y + depth - 2);
  ctx.closePath();
  ctx.fill();

  // Left (south-west) face.
  ctx.fillStyle = look.left;
  ctx.beginPath();
  ctx.moveTo(west.x, west.y);
  ctx.lineTo(south.x, south.y);
  ctx.lineTo(south.x, south.y + depth);
  ctx.lineTo(west.x, west.y + depth);
  ctx.closePath();
  ctx.fill();

  // Right (south-east) face, shaded.
  ctx.fillStyle = look.right;
  ctx.beginPath();
  ctx.moveTo(south.x, south.y);
  ctx.lineTo(east.x, east.y);
  ctx.lineTo(east.x, east.y + depth);
  ctx.lineTo(south.x, south.y + depth);
  ctx.closePath();
  ctx.fill();

  // Lit lip along the top of the two camera-facing sides.
  ctx.strokeStyle = look.lip;
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.moveTo(west.x, west.y + 0.6);
  ctx.lineTo(south.x, south.y + 0.6);
  ctx.lineTo(east.x, east.y + 0.6);
  ctx.stroke();
  ctx.restore();
}

let blurCanvas: HTMLCanvasElement | null = null;
let blurKey = "";
let tiltTick = 0;

/**
 * Tilt-shift: one cached, downscaled copy of the finished frame, drawn back
 * over the top and bottom bands through a vertical alpha mask.
 */
export function applyTiltShift(
  ctx: CanvasRenderingContext2D,
  source: HTMLCanvasElement,
  key: string,
) {
  const w = source.width;
  const h = source.height;
  if (w < 8 || h < 8) return;
  const fullKey = key + "|" + w + "x" + h;
  tiltTick = (tiltTick + 1) % 24;
  if (!blurCanvas || blurKey !== fullKey || tiltTick === 0) {
    const small = document.createElement("canvas");
    const sw = Math.max(2, Math.round(w / 7));
    const sh = Math.max(2, Math.round(h / 7));
    small.width = sw;
    small.height = sh;
    const sg = small.getContext("2d")!;
    sg.imageSmoothingEnabled = true;
    sg.drawImage(source, 0, 0, sw, sh);

    const out = blurCanvas ?? document.createElement("canvas");
    out.width = w;
    out.height = h;
    const og = out.getContext("2d")!;
    og.setTransform(1, 0, 0, 1, 0, 0);
    og.clearRect(0, 0, w, h);
    og.imageSmoothingEnabled = true;
    og.drawImage(small, 0, 0, w, h);
    // Keep the blurred copy only near the top and bottom edges.
    og.globalCompositeOperation = "destination-in";
    const mask = og.createLinearGradient(0, 0, 0, h);
    mask.addColorStop(0, "rgba(0,0,0,0.92)");
    mask.addColorStop(0.16, "rgba(0,0,0,0.35)");
    mask.addColorStop(0.30, "rgba(0,0,0,0)");
    mask.addColorStop(0.70, "rgba(0,0,0,0)");
    mask.addColorStop(0.84, "rgba(0,0,0,0.35)");
    mask.addColorStop(1, "rgba(0,0,0,0.92)");
    og.fillStyle = mask;
    og.fillRect(0, 0, w, h);
    og.globalCompositeOperation = "source-over";
    blurCanvas = out;
    blurKey = fullKey;
  }
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.drawImage(blurCanvas, 0, 0);
  ctx.restore();
}

export function invalidateTiltShift() {
  blurKey = "";
}

export type { RGB };
