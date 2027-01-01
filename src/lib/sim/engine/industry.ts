import type { MegaState } from "./types.ts";
import {
  AUTOMATON_OUTPUT,
  FIRM_AI_OUTPUT,
  INDUSTRY_MODEL,
  SUBSIDY_DEEP_LEAD,
  DEEP_OPEN_SHARE,
  DEEP_ROLLOUT_MULT,
  TAX_DEEP_DELAY,
  INDUSTRY_SUBSIDY_SHARE,
  INDUSTRY_TAX_SHARE,
  LEVY_PACE,
  OWNER_AI_PACE,
  PRIVATE_STANCE_PACE,
  PUBLIC_MODERNIZE_COST,
  PUBLIC_MODERNIZE_YEARS,
  SECTORS,
} from "./constants.ts";
import { aiMaturity } from "./jobs.ts";
import { cutbackAiPace } from "./cutback.ts";
import { clampNum, ramp } from "./math.ts";
import { asOwnership, asTaxBand } from "./normalize.ts";
import { dealOf } from "./policies.ts";
import { megaAutoFloorBoost } from "./mega-buildings.ts";
import type {
  CutbackBook,
  IndustryBook,
  IndustryHistory,
  Policies,
  PrivateIndustryId,
  PrivateStance,
  PublicIndustryId,
  PublicStance,
  SectorDef,
  SectorId,
  SectorSnap,
  TechId,
  TechState,
} from "./types.ts";

export const PRIVATE_INDUSTRY_IDS: readonly PrivateIndustryId[] = [
  "housing",
  "transport",
  "food",
  "energy",
  "services",
  "office",
];

export const PUBLIC_INDUSTRY_IDS: readonly PublicIndustryId[] = [
  "government",
  "health",
  "education",
  "law",
];

export const PRIVATE_STANCES: readonly PrivateStance[] = ["tax", "neutral", "subsidize"];
export const PUBLIC_STANCES: readonly PublicStance[] = ["hold", "modernize"];

export function isPrivateIndustry(id: SectorId): id is PrivateIndustryId {
  return (PRIVATE_INDUSTRY_IDS as readonly string[]).includes(id);
}

export function isPublicIndustry(id: SectorId): id is PublicIndustryId {
  return (PUBLIC_INDUSTRY_IDS as readonly string[]).includes(id);
}

export function asPrivateStance(value: unknown): PrivateStance {
  return value === "tax" || value === "subsidize" ? value : "neutral";
}

export function asPublicStance(value: unknown): PublicStance {
  return value === "modernize" ? "modernize" : "hold";
}

function sectorOf(id: SectorId): SectorDef {
  return SECTORS.find((sector) => sector.id === id)!;
}

/** Old player rollout share for a sector: exposure x ramp(activeYears), 0 unless it went live. */
export function legacyRolloutShare(
  id: SectorId,
  techs: Record<TechId, TechState> | undefined,
): number {
  const tech = techs?.[id];
  if (!tech?.on || !(tech.activeYears > 0)) return 0;
  return sectorOf(id).exposure * ramp(tech.activeYears);
}

function blankRecord(value: number): Record<SectorId, number> {
  return {
    housing: value,
    transport: value,
    food: value,
    energy: value,
    services: value,
    government: value,
    health: value,
    education: value,
    law: value,
    office: value,
  };
}

export function freshIndustry(): IndustryBook {
  const stance = {} as Record<PrivateIndustryId, PrivateStance>;
  for (const id of PRIVATE_INDUSTRY_IDS) stance[id] = "neutral";
  const civic = {} as Record<PublicIndustryId, PublicStance>;
  for (const id of PUBLIC_INDUSTRY_IDS) civic[id] = "hold";
  return {
    adoption: blankRecord(0),
    deep: blankRecord(0),
    stance,
    enactedStance: { ...stance },
    civic,
    enactedCivic: { ...civic },
    legacyTechs: false,
  };
}

function readNumber(value: unknown, fallback: number, lo: number, hi: number): number {
  return typeof value === "number" && Number.isFinite(value) ? clampNum(value, lo, hi) : fallback;
}

/**
 * Read a saved industry book, or build one from an older save.
 * Older saves: adoption = max(firms' own AI, old player rollout share). A public sector whose old
 * rollout was switched on (live or staged) keeps modernizing; private stances start Neutral.
 */
export function asIndustry(
  raw: unknown,
  techs: Record<TechId, TechState> | undefined,
  firmAdoption: Record<SectorId, number> | undefined,
): IndustryBook {
  const book = freshIndustry();
  const record = typeof raw === "object" && raw !== null ? (raw as Record<string, unknown>) : null;
  if (!record) {
    for (const sector of SECTORS) {
      const id = sector.id;
      const legacy = legacyRolloutShare(id, techs);
      const firm = readNumber(firmAdoption?.[id], 0, 0, 1);
      book.adoption[id] = Math.max(legacy, firm);
      book.deep[id] = legacy;
    }
    for (const id of PUBLIC_INDUSTRY_IDS) {
      const tech = techs?.[id];
      const on = Boolean(tech?.on || (tech?.activeYears ?? 0) > 0);
      book.civic[id] = on ? "modernize" : "hold";
      book.enactedCivic[id] = (tech?.activeYears ?? 0) > 0 ? "modernize" : "hold";
    }
    // Old toggles keep their side effects (Site machines, rollout crews) until the save is resaved
    // without them; the old rollout itself is carried in adoption/deep above.
    book.legacyTechs = SECTORS.some((sector) => {
      const tech = techs?.[sector.id];
      return Boolean(tech?.on || (tech?.activeYears ?? 0) > 0);
    });
    return book;
  }
  const adoption = (record.adoption ?? {}) as Record<string, unknown>;
  const deep = (record.deep ?? {}) as Record<string, unknown>;
  for (const sector of SECTORS) {
    book.adoption[sector.id] = readNumber(adoption[sector.id], 0, 0, 1);
    book.deep[sector.id] = Math.min(
      book.adoption[sector.id],
      readNumber(deep[sector.id], 0, 0, 1),
    );
  }
  const stance = (record.stance ?? {}) as Record<string, unknown>;
  const enactedStance = (record.enactedStance ?? stance) as Record<string, unknown>;
  for (const id of PRIVATE_INDUSTRY_IDS) {
    book.stance[id] = asPrivateStance(stance[id]);
    book.enactedStance[id] = asPrivateStance(enactedStance[id]);
  }
  const civic = (record.civic ?? {}) as Record<string, unknown>;
  const enactedCivic = (record.enactedCivic ?? civic) as Record<string, unknown>;
  for (const id of PUBLIC_INDUSTRY_IDS) {
    book.civic[id] = asPublicStance(civic[id]);
    book.enactedCivic[id] = asPublicStance(enactedCivic[id]);
  }
  book.legacyTechs = record.legacyTechs === true;
  return book;
}

/** Share of an industry's automation that comes from the deep rebuilt lines, 0..1. */
export function deepFraction(adoption: number, deep: number): number {
  if (adoption <= 0) return 0;
  return clampNum(Math.max(0, deep) / adoption, 0, 1);
}

/** Goods per machine: drop-in AI about two workers' worth, deep rebuilt lines ten. */
export function industryMachineOutput(adoption: number, deep: number, id?: SectorId): number {
  if (adoption <= 0) return AUTOMATON_OUTPUT;
  // Step C: blend by how far the deep rebuilt lines have gone toward this industry's deep ceiling,
  // so a subsidized early deep start raises output gradually instead of jumping to ~10 at once.
  const frac = id
    ? clampNum(Math.max(0, deep) / Math.max(0.01, INDUSTRY_MODEL[id].deep), 0, 1)
    : deepFraction(adoption, deep);
  return FIRM_AI_OUTPUT + frac * (AUTOMATON_OUTPUT - FIRM_AI_OUTPUT);
}

/** 0..1 progress of the deep rollout, used for the wage premium and Site machines side effects. */
export function deepProgress(id: SectorId, deep: number): number {
  const model = INDUSTRY_MODEL[id];
  const span = Math.max(0.01, model.deep - model.dropIn);
  return clampNum(deep / span, 0, 1);
}

type PacePolicies = Pick<Policies, "ownership"> &
  Partial<Pick<Policies, "taxTech" | "firmDeal" | "aiLevy">>;

function commonPace(year: number, policies: PacePolicies, prevUnemployment: number): number {
  const owner = OWNER_AI_PACE[asOwnership(policies.ownership)];
  const tech = asTaxBand(policies.taxTech);
  const levy =
    (dealOf(policies) === "levy" ? LEVY_PACE : 1) *
    (tech === "high" ? 0.8 : tech === "low" ? 1.15 : 1);
  const u = Number.isFinite(prevUnemployment) ? prevUnemployment : 0.06;
  const labor = 1 + clampNum((0.06 - u) * 5, -0.35, 0.25);
  return aiMaturity(year) * owner * levy * labor;
}

/**
 * One year of industry automation.
 * Private: drop-in AI climbs toward its ceiling, then firms start the deep rollout on their own once
 * drop-in AI is established and the deep-phase year has come. The stance multiplies the pace.
 * Public: held unless the city chose Modernize, which moves toward the deep ceiling over ~6 years.
 * Adoption never falls, and machines already installed stay installed.
 */
export function stepIndustry(
  book: IndustryBook,
  year: number,
  policies: PacePolicies,
  prevUnemployment: number,
  stance: Record<PrivateIndustryId, PrivateStance>,
  civic: Record<PublicIndustryId, PublicStance>,
  protestSlowdown = 0,
  /** Firm output adjustment this year: weak orders slow AI investment. */
  cutback?: CutbackBook | null,
  mega?: MegaState | null,
): IndustryBook {
  const next: IndustryBook = {
    ...book,
    adoption: { ...book.adoption },
    deep: { ...book.deep },
    stance: { ...book.stance },
    enactedStance: { ...stance },
    civic: { ...book.civic },
    enactedCivic: { ...civic },
  };
  const pace = commonPace(year, policies, prevUnemployment);
  for (const id of PRIVATE_INDUSTRY_IDS) {
    const model = INDUSTRY_MODEL[id];
    const mode = stance[id] ?? "neutral";
    const mult = PRIVATE_STANCE_PACE[mode];
    const before = book.adoption[id] ?? 0;
    let adoption = before;
    let deep = book.deep[id] ?? 0;
    if (adoption < model.dropIn) {
      const room = 1 - adoption / model.dropIn;
      adoption = Math.min(model.dropIn, adoption + model.speed * pace * mult * room * cutbackAiPace(cutback, id));
    }
    const shift = mode === "subsidize" ? -SUBSIDY_DEEP_LEAD : mode === "tax" ? TAX_DEEP_DELAY : 0;
    const ceiling = Math.max(model.deep, before);
    // Subsidized industries can start the deep rollout a few years early: the subsidy pays for the rebuilt lines.
    const deepOpen = year >= model.deepStart + shift && adoption >= model.dropIn * DEEP_OPEN_SHARE;
    if (deepOpen && adoption < ceiling) {
      const room = 1 - adoption / ceiling;
      const deepPace = pace * mult * cutbackAiPace(cutback, id);
      const gain = Math.min(ceiling - adoption, model.deepSpeed * DEEP_ROLLOUT_MULT * deepPace * Math.max(0.15, room));
      adoption += gain;
      deep += gain;
    }
    // Late wave: cheaper robots keep nudging hands-on private industries through the utopia years.
    if (year >= 40 && year <= 120 && adoption < model.deep && model.late > 0) {
      const gain = Math.min(model.deep - adoption, model.late * pace * mult * cutbackAiPace(cutback, id));
      adoption += gain;
      deep += gain;
    }
    next.adoption[id] = Math.max(before, adoption);
    next.deep[id] = Math.min(next.adoption[id], Math.max(book.deep[id] ?? 0, deep));
  }
  for (const id of PUBLIC_INDUSTRY_IDS) {
    const model = INDUSTRY_MODEL[id];
    const before = book.adoption[id] ?? 0;
    let adoption = before;
    let deep = book.deep[id] ?? 0;
    if (civic[id] === "modernize" && adoption < model.deep) {
      const rate = 1 - Math.pow(0.02, 1 / PUBLIC_MODERNIZE_YEARS);
      const gain =
        (model.deep - adoption) *
        rate *
        (1 - clampNum(protestSlowdown, 0, 0.45)) *
        Math.max(0.35, aiMaturity(year));
      adoption += gain;
      deep += gain;
    }
    next.adoption[id] = Math.max(before, adoption);
    next.deep[id] = Math.min(next.adoption[id], Math.max(book.deep[id] ?? 0, deep));
  }
  return next;
}

/**
 * Mirror deep rollouts into the old tech flags so Site machines, home building and the UI keep
 * working. Old saves that still carry player toggles keep their own flags.
 */
export function mirrorTechs(
  techs: Record<TechId, TechState>,
  book: IndustryBook,
): Record<TechId, TechState> {
  const next = { ...techs };
  for (const sector of SECTORS) {
    const progress = deepProgress(sector.id, book.deep[sector.id] ?? 0);
    if (progress <= 0.001) {
      next[sector.id] = { on: false, activeYears: 0 };
      continue;
    }
    const activeYears = progress >= 0.999 ? 3 : progress >= 0.6 ? 2 : 1;
    next[sector.id] = { on: true, activeYears };
  }
  return next;
}

/** Build crews used by subsidized private industries and active public modernization. */
export function industryCrews(book: IndustryBook | undefined): { subsidies: number; civic: number } {
  if (!book) return { subsidies: 0, civic: 0 };
  let subsidies = 0;
  let civic = 0;
  for (const id of PRIVATE_INDUSTRY_IDS) {
    if (book.stance[id] === "subsidize" && (book.adoption[id] ?? 0) < INDUSTRY_MODEL[id].deep - 0.005)
      subsidies += 1;
  }
  for (const id of PUBLIC_INDUSTRY_IDS) {
    if (book.civic[id] === "modernize" && (book.adoption[id] ?? 0) < INDUSTRY_MODEL[id].deep - 0.005)
      civic += 1;
  }
  return { subsidies, civic };
}

export type IndustryMoney = { tax: number; subsidy: number; modernization: number };

/**
 * Yearly money from industry stances, in nominal coins.
 * Tax: ~8% of the industry's machine profit. Subsidy: ~3% of its wage bill.
 * Public modernization costs a yearly program bill while it is rolling out.
 */
export function industryMoney(
  book: IndustryBook,
  sectors: readonly SectorSnap[],
  stance: Record<PrivateIndustryId, PrivateStance>,
  civic: Record<PublicIndustryId, PublicStance>,
  pop: number,
): IndustryMoney {
  let tax = 0;
  let subsidy = 0;
  let modernization = 0;
  for (const snap of sectors) {
    const id = snap.id;
    if (isPrivateIndustry(id)) {
      const mode = stance[id] ?? "neutral";
      if (mode === "tax") {
        const output = industryMachineOutput(book.adoption[id] ?? 0, book.deep[id] ?? 0, id);
        const machineProfit = Math.max(0, snap.automatons) * Math.min(3, output) * snap.wage;
        tax += machineProfit * INDUSTRY_TAX_SHARE;
      } else if (mode === "subsidize") {
        subsidy += Math.max(0, snap.employed) * snap.wage * INDUSTRY_SUBSIDY_SHARE;
      }
    } else if (isPublicIndustry(id)) {
      if (
        civic[id] === "modernize" &&
        (book.adoption[id] ?? 0) < INDUSTRY_MODEL[id].deep - 0.005
      ) {
        modernization += PUBLIC_MODERNIZE_COST[id] * Math.max(0.2, pop / 72_000);
      }
    }
  }
  return {
    tax: Math.round(tax),
    subsidy: Math.round(subsidy),
    modernization: Math.round(modernization),
  };
}

/**
 * Per-industry snapshot for charts, in SECTORS order: [expectedJobs, actualJobs, output, automation].
 * Expected = the headcount the industry would need if people did the machines' work (actual + machines).
 */
export function industryHistory(
  book: IndustryBook,
  sectors: readonly SectorSnap[],
): IndustryHistory {
  return SECTORS.map((sector) => {
    const snap = sectors.find((item) => item.id === sector.id);
    const actual = Math.round(snap?.employed ?? 0);
    const adoption = clampNum(book.adoption[sector.id] ?? 0, 0, 1);
    let machines = Math.round(snap?.automatons ?? 0);
    if (machines <= 0 && adoption > 0 && adoption < 0.98)
      machines = Math.round((actual * adoption) / (1 - adoption));
    const expected = actual + machines;
    const each = industryMachineOutput(adoption, book.deep[sector.id] ?? 0, sector.id);
    const output = Math.round((actual + machines * each) * sector.baseWage);
    return [expected, actual, output, Math.round(adoption * 1000) / 1000];
  });
}

/** True when a chosen stance differs from the one in force, so the change is a statute. */
export function industryStanceDiffer(book: IndustryBook): boolean {
  return (
    PRIVATE_INDUSTRY_IDS.some((id) => book.stance[id] !== book.enactedStance[id]) ||
    PUBLIC_INDUSTRY_IDS.some((id) => book.civic[id] !== book.enactedCivic[id])
  );
}

/** Chronicle lines for stance changes that took effect this close. */
export function industryStanceLabels(before: IndustryBook, after: IndustryBook): string[] {
  const labels: string[] = [];
  for (const id of PRIVATE_INDUSTRY_IDS) {
    if (before.enactedStance[id] === after.enactedStance[id]) continue;
    const name = sectorOf(id).name;
    const mode = after.enactedStance[id];
    labels.push(
      mode === "tax"
        ? name + " automation taxed"
        : mode === "subsidize"
          ? name + " automation subsidized"
          : name + " automation back to neutral",
    );
  }
  for (const id of PUBLIC_INDUSTRY_IDS) {
    if (before.enactedCivic[id] === after.enactedCivic[id]) continue;
    const name = sectorOf(id).name;
    labels.push(
      after.enactedCivic[id] === "modernize"
        ? name + " modernization began"
        : name + " modernization held",
    );
  }
  return labels;
}
