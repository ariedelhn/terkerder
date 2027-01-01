import { PRIVATE_SECTORS, SECTORS } from "./constants.ts";
import { clampNum } from "./math.ts";
import type { CutbackBook, DemandBook, SectorCutback, SectorId } from "./types.ts";

/**
 * Firm output adjustment (BTB-53).
 *
 * Demand curves lower prices and profit when goods go unsold, but firms used to keep producing the
 * same amount every year. Real firms cut prices and, while they still earn something, scale output
 * down toward what sells:
 *  - Each private industry keeps an order book: a smoothed share of its capacity that found buyers
 *    (local sales + exports). Discounted sales count as partly unsold.
 *  - After a glut year, firms plan output at what sold plus a small buffer, and move toward that plan
 *    over about 1-3 years.
 *  - The cut falls on machines first (idle capacity). People are kept on at first (hiring freeze);
 *    if the glut lasts, some are laid off.
 *  - Firms invest in AI more slowly while their order book is weak.
 *  - When buyers return, machines restart and hiring recovers, with a lag. Automation is never lost.
 * City services (government, health, education, law) are not sold and never cut back.
 */

/** Buffer above last year's sales that firms keep ready, as a share of capacity. */
export const CUTBACK_BUFFER = 0.05;
/** Capacity use never falls below this: firms keep a core running. */
export const CUTBACK_MIN_USE = 0.35;
/** A glut starts once less than this share of capacity finds buyers at full value. */
export const CUTBACK_GLUT_BELOW = 0.97;
/** Share of the gap to the planned output closed each year while cutting (about 2-3 years). */
export const CUTBACK_DOWN_SPEED = 0.5;
/** Share of the gap closed each year while recovering (slower than cutting). */
export const CUTBACK_UP_SPEED = 0.35;
/** Weight of the newest year in the smoothed order book. */
export const CUTBACK_SMOOTH = 0.6;
/** Discounted sales count this much as unsold in the order book. */
export const CUTBACK_DISCOUNT_WEIGHT = 0.5;
/** Share of the output cut that falls on jobs in the first glut year (hiring freeze only). */
export const CUTBACK_JOB_SHARE_FIRST = 0;
/** ... in the second glut year (few new hires, a few layoffs). */
export const CUTBACK_JOB_SHARE_SECOND = 0.25;
/** ... once the glut has lasted three years or more (layoffs). */
export const CUTBACK_JOB_SHARE_LASTING = 0.45;
/** Share of the job gap closed each year. */
export const CUTBACK_JOB_SPEED = 0.5;
/** Share of the job gap closed each year when rehiring. */
export const CUTBACK_REHIRE_SPEED = 0.35;
/** Firms never cut more than this share of an industry's jobs for lack of buyers. */
export const CUTBACK_MAX_JOB_CUT = 0.35;
/** Firm AI investment pace when the order book is empty; 1 when it is full. */
export const CUTBACK_AI_FLOOR = 0.35;
/** Idle capacity from which a sector card says "cutting output". */
export const CUTBACK_SHOW_IDLE = 0.02;
/** Job cut from which the player is told firms are cutting hiring. */
export const CUTBACK_SHOW_JOBS = 0.01;

const PRIVATE_IDS = SECTORS.map((s) => s.id).filter((id) => PRIVATE_SECTORS.has(id));

function finite(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

export function fullCutback(): SectorCutback {
  return { orders: 1, use: 1, jobs: 1, glutYears: 0, idle: 0, jobCut: 0 };
}

/** Read a saved cutback book; missing or damaged entries read as full output. */
export function asCutback(raw: unknown): CutbackBook {
  const out: CutbackBook = {};
  const record = typeof raw === "object" && raw !== null ? (raw as Record<string, unknown>) : {};
  for (const id of PRIVATE_IDS) {
    const item = record[id];
    const base = fullCutback();
    if (typeof item === "object" && item !== null) {
      const row = item as Record<string, unknown>;
      base.orders = clampNum(finite(row.orders, 1), 0, 1);
      base.use = clampNum(finite(row.use, 1), CUTBACK_MIN_USE, 1);
      base.jobs = clampNum(finite(row.jobs, 1), 1 - CUTBACK_MAX_JOB_CUT, 1);
      base.glutYears = Math.max(0, Math.round(finite(row.glutYears, 0)));
      base.idle = clampNum(finite(row.idle, 0), 0, 1);
      base.jobCut = clampNum(finite(row.jobCut, 0), 0, 1);
    }
    out[id] = base;
  }
  return out;
}

/** Share of a sector's capacity that found buyers at full value last year, 0..1. */
function fullValueSold(row: {
  supply: number;
  soldLocal: number;
  exported: number;
  soldShare: number;
}): number {
  if (!(row.supply > 0)) return 1;
  const units = clampNum((row.soldLocal + row.exported) / row.supply, 0, 1);
  const discount = Math.max(0, units - clampNum(row.soldShare, 0, 1));
  const fullValue = clampNum(units - CUTBACK_DISCOUNT_WEIGHT * discount, 0, 1);
  return fullValue;
}

/** Share of capacity that found buyers at full value: what this year's output sold, times capacity use. */
function capacitySold(
  row: { supply: number; soldLocal: number; exported: number; soldShare: number },
  prevUse: number,
): number {
  // Supply was already cut to prevUse of capacity, so measure sales against capacity.
  return clampNum(fullValueSold(row) * prevUse, 0, 1);
}

/**
 * Plan this year's output from last year's closed books.
 * `prevDemand` is last year's demand book; `prev` last year's cutback book.
 */
export function stepCutback(
  prev: unknown,
  prevDemand: DemandBook | null | undefined,
  hasClosedYear: boolean,
): CutbackBook {
  const before = asCutback(prev);
  const next: CutbackBook = {};
  for (const id of PRIVATE_IDS) {
    const was = before[id] ?? fullCutback();
    if (!hasClosedYear || !prevDemand) {
      next[id] = fullCutback();
      continue;
    }
    const row = prevDemand.sectors.find((item) => item.id === id);
    const sold = row ? capacitySold(row, was.use) : 1;
    const orders = clampNum(was.orders + CUTBACK_SMOOTH * (sold - was.orders), 0, 1);
    // A glut is about what firms produced this year going unsold, not about how much capacity is idle.
    const glut = (row ? fullValueSold(row) : 1) < CUTBACK_GLUT_BELOW;
    const glutYears = glut ? was.glutYears + 1 : 0;
    // Cutting starts only once a glut year has closed; recovery starts as soon as buyers return.
    let target = 1;
    if (glutYears >= 1) target = clampNum(orders + CUTBACK_BUFFER, CUTBACK_MIN_USE, 1);
    // Buyers took what was made: firms plan full output again and get there over a few years.
    else if (was.use < 1) target = 1;
    const speed = target < was.use ? CUTBACK_DOWN_SPEED : CUTBACK_UP_SPEED;
    const use = clampNum(was.use + (target - was.use) * speed, CUTBACK_MIN_USE, 1);
    const cut = 1 - use;
    const share =
      glutYears >= 3
        ? CUTBACK_JOB_SHARE_LASTING
        : glutYears === 2
          ? CUTBACK_JOB_SHARE_SECOND
          : glutYears === 1
            ? CUTBACK_JOB_SHARE_FIRST
            : CUTBACK_JOB_SHARE_LASTING;
    // While recovering (no glut), jobs follow the output recovery with the lasting share.
    const jobTarget = clampNum(
      1 - Math.min(CUTBACK_MAX_JOB_CUT, cut * share),
      1 - CUTBACK_MAX_JOB_CUT,
      1,
    );
    const jobSpeed = jobTarget < was.jobs ? CUTBACK_JOB_SPEED : CUTBACK_REHIRE_SPEED;
    const jobs = clampNum(was.jobs + (jobTarget - was.jobs) * jobSpeed, 1 - CUTBACK_MAX_JOB_CUT, 1);
    next[id] = { orders, use, jobs, glutYears, idle: 0, jobCut: 0 };
  }
  return next;
}

/** Job factor for desired slots: planned jobs share for private industries, 1 otherwise. */
export function cutbackJobFactor(book: CutbackBook | null | undefined, id: SectorId): number {
  if (!book || !PRIVATE_SECTORS.has(id)) return 1;
  return clampNum(book[id]?.jobs ?? 1, 1 - CUTBACK_MAX_JOB_CUT, 1);
}

/** Firm AI investment pace from the order book: 1 when full, down to CUTBACK_AI_FLOOR. */
export function cutbackAiPace(book: CutbackBook | null | undefined, id: SectorId): number {
  if (!book || !PRIVATE_SECTORS.has(id)) return 1;
  const row = book[id];
  if (!row) return 1;
  const weak = Math.min(row.orders, row.use);
  if (weak >= CUTBACK_GLUT_BELOW) return 1;
  return clampNum(
    CUTBACK_AI_FLOOR + (1 - CUTBACK_AI_FLOOR) * (weak / CUTBACK_GLUT_BELOW),
    CUTBACK_AI_FLOOR,
    1,
  );
}

export type SectorSupply = {
  id: SectorId;
  employed: number;
  automatons: number;
  machineEach: number;
  /** Protest share of output lost. */
  protestCut: number;
};

/**
 * Output this year after firms idle machines. Machines are kept at the count the industry would
 * have with its full workforce (firms do not scrap automation), and the output cut beyond the job
 * cut falls on machines standing idle.
 */
export function cutbackSupply(
  book: CutbackBook,
  rows: readonly SectorSupply[],
): {
  supply: { id: SectorId; supply: number; humans: number; machines: number }[];
  book: CutbackBook;
} {
  const out: CutbackBook = { ...book };
  const supply = rows.map((row) => {
    const keep = 1 - row.protestCut;
    const plan = PRIVATE_SECTORS.has(row.id) ? book[row.id] : undefined;
    const plain = {
      id: row.id,
      supply: (row.employed + row.automatons * row.machineEach) * keep,
      humans: row.employed * keep,
      machines: row.automatons * keep,
    };
    if (!plan) return plain;
    const jobs = clampNum(plan.jobs, 1 - CUTBACK_MAX_JOB_CUT, 1);
    const fullHumans = jobs > 0 ? row.employed / jobs : row.employed;
    const installed = jobs > 0 ? row.automatons / jobs : row.automatons;
    const capacity = fullHumans + installed * row.machineEach;
    const full = row.employed + installed * row.machineEach;
    const wanted = Math.min(full, plan.use * capacity);
    const produced = Math.max(row.employed, wanted);
    const idle = capacity > 0 ? clampNum(1 - produced / capacity, 0, 1) : 0;
    const jobCut = clampNum(1 - jobs, 0, 1);
    out[row.id] = { ...plan, idle, jobCut };
    return {
      id: row.id,
      supply: produced * keep,
      humans: row.employed * keep,
      machines: installed * keep,
    };
  });
  return { supply, book: out };
}

/** Private industries cutting output now, worst first. */
export function cuttingSectors(
  book: CutbackBook | null | undefined,
): { id: SectorId; idle: number; jobCut: number }[] {
  if (!book) return [];
  return PRIVATE_IDS.map((id) => ({ id, idle: book[id]?.idle ?? 0, jobCut: book[id]?.jobCut ?? 0 }))
    .filter((row) => row.idle >= CUTBACK_SHOW_IDLE || row.jobCut >= CUTBACK_SHOW_JOBS)
    .sort((a, b) => b.idle - a.idle);
}

/** Capacity-weighted idle share and job cut across private industry. */
export function cutbackSummary(book: CutbackBook | null | undefined): {
  idle: number;
  jobCut: number;
  cutting: number;
} {
  if (!book) return { idle: 0, jobCut: 0, cutting: 0 };
  let idle = 0;
  let jobCut = 0;
  let n = 0;
  for (const id of PRIVATE_IDS) {
    idle += book[id]?.idle ?? 0;
    jobCut += book[id]?.jobCut ?? 0;
    n += 1;
  }
  return {
    idle: n ? idle / n : 0,
    jobCut: n ? jobCut / n : 0,
    cutting: cuttingSectors(book).length,
  };
}

/** Plain-English note for the player when private firms are cutting output. Null when none are. */
export function cutbackNote(book: CutbackBook | null | undefined): string | null {
  const cutting = cuttingSectors(book);
  if (cutting.length === 0) return null;
  const names = cutting
    .slice(0, 3)
    .map((row) => SECTORS.find((s) => s.id === row.id)?.name.toLowerCase() ?? row.id);
  const list =
    names.length === 1
      ? names[0]
      : names.length === 2
        ? names[0] + " and " + names[1]
        : names.slice(0, -1).join(", ") + ", and " + names[names.length - 1];
  const worst = cutting[0]!;
  const jobs = cutting.some((row) => row.jobCut >= CUTBACK_SHOW_JOBS);
  return (
    "Firms in " +
    list +
    " are cutting output because people can't afford what they make. " +
    "Up to " +
    Math.round(worst.idle * 100) +
    "% of capacity sits idle. " +
    (jobs
      ? "They hire fewer people, and where the glut has lasted they lay some off, so unemployment is higher than automation alone would explain."
      : "For now they keep their workers and idle machines instead; if buyers stay away, hiring slows next.") +
    " When people have more to spend, machines restart and hiring recovers, with a lag."
  );
}
