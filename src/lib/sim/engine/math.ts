import { BASE_POP } from "./constants.ts";

export function clampNum(n: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, n));
}

export function clamp(n: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, n));
}

export function ramp(years: number): number {
  if (years <= 0) return 0;
  if (years === 1) return 0.4;
  if (years === 2) return 0.72;
  return 1;
}

export function scaleOf(pop: number): number {
  return pop / BASE_POP;
}

export function peopleScale(pop: number, elasticity: number): number {
  const ratio = Math.max(0.2, pop / BASE_POP);
  return Math.pow(ratio, elasticity);
}

export function wave(year: number, salt: number): number {
  const s =
    Math.sin(year * 0.62 + salt) * 0.55 +
    Math.sin(year * 0.27 + salt * 1.9) * 0.32 +
    Math.sin(year * 1.11 + salt * 0.47) * 0.16;
  return clamp(s / 0.78, -1, 1);
}

export function sumOf(values: readonly number[]): number {
  return values.reduce((sum, n) => sum + n, 0);
}

/** Largest-remainder split so the parts add up to `total`. */
export function scaleTo(weights: readonly number[], total: number): number[] {
  const safeTotal = Math.max(0, Math.round(total));
  const weight = sumOf(weights);
  if (safeTotal === 0 || weight <= 0) return weights.map(() => 0);
  const raw = weights.map((n) => (n * safeTotal) / weight);
  const floors = raw.map((n) => Math.floor(n));
  let left = safeTotal - sumOf(floors);
  const order = raw
    .map((n, index) => ({ index, frac: n - Math.floor(n) }))
    .sort((a, b) => b.frac - a.frac);
  for (const item of order) {
    if (left <= 0) break;
    floors[item.index] = (floors[item.index] ?? 0) + 1;
    left -= 1;
  }
  return floors;
}
