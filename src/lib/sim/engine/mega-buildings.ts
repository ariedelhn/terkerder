/**
 * Stage 3 Step 3: Buildable late-game Mega-Buildings.
 *
 * Each mega-building is a rare, multi-year project that occupies existing fixed slots on the
 * 16x16 city map (never expanding the map), shares Build crews with utilities, and carries
 * genuine fiscal, energy, and social trade-offs.
 *
 * Missing `ledger.mega` on older vesper-ledger-v1 saves defaults cleanly to emptyMega().
 */
import { researchDone, type EnergyState } from "../energy.ts";
import { SITE_MACHINES_BUILD_COST, SITE_MACHINES_BUILD_TIME } from "./constants.ts";
import type {
  Ledger,
  MegaId,
  MegaProject,
  MegaState,
  Policies,
  SectorId,
  ServiceCover,
  TechId,
  TechState,
} from "./types.ts";

export const MEGA_IDS: readonly MegaId[] = ["arcology", "fusion", "logistics", "spire"];

export type MegaDef = {
  id: MegaId;
  name: string;
  shortName: string;
  cap: number;
  /** Census build cost before Site machines. */
  cost: number;
  /** Base build years before Site machines. */
  years: number;
  /** Build crews/yr while under construction. */
  crews: number;
  /** Yearly upkeep at census prices. */
  upkeep: number;
  /** Extra power demand in MW once built (0 for Fusion and Spire). */
  powerDrawMw: number;
  /** Plain-English unlock summary. */
  unlockText: string;
  /** Plain-English main benefit. */
  benefit: string;
  /** Plain-English trade-off. */
  tradeOff: string;
  /** Fixed map footprint description. */
  footprint: string;
};

export const ARCOLOGY_HOMES = 24_000;
export const ARCOLOGY_SOCIAL_SHARE = 0.4;
export const ARCOLOGY_ATTRACT_RATE = 0.0008;
export const ARCOLOGY_BLACKOUT_PENALTY = 1.5;

export const FUSION_MW = 380;
export const FUSION_CREW_STAFFED = 25;
export const FUSION_CREW_AUTO = 8;

export const LOGISTICS_SUPPLY_BOOST = 0.08;
export const LOGISTICS_INFLATION_CUT = 0.003;
export const LOGISTICS_AUTO_FLOOR_BOOST = 0.08;

export const SPIRE_STABILITY = 1.2;
export const SPIRE_PROTEST_CUT = 0.2;
export const SPIRE_ATTRACT_RATE = 0.0015;
export const SPIRE_PUBLIC_JOBS = 600;
export const SPIRE_IDLE_UPKEEP_SHARE = 0.5;

export const MEGA_DEFS: Record<MegaId, MegaDef> = {
  arcology: {
    id: "arcology",
    name: "Residential Arcology",
    shortName: "Arcology",
    cap: 2,
    cost: 260_000_000,
    years: 5,
    crews: 5,
    upkeep: 12_000_000,
    powerDrawMw: 35,
    unlockText: "Needs 130,000+ residents",
    benefit: "+24,000 homes (40% reserved affordable, 60% market), +0.08%/yr attraction",
    tradeOff: "35 MW power draw, 12m/yr upkeep, and harsher stability loss during blackouts; overbuilding drops home prices",
    footprint: "4 residential slots (2×2)",
  },
  fusion: {
    id: "fusion",
    name: "Fusion Core",
    shortName: "Fusion Core",
    cap: 1,
    cost: 420_000_000,
    years: 6,
    crews: 6,
    upkeep: 9_000_000,
    powerDrawMw: 0,
    unlockText: "Needs Large plants + Grid batteries research",
    benefit: "+380 MW clean firm power, zero fuel and zero pollution",
    tradeOff: "Huge 6-year cash & 6-crew lockup (borrowing early risks debt spiral); only 25 crew jobs",
    footprint: "4 power yard slots (2×2)",
  },
  logistics: {
    id: "logistics",
    name: "Automated Logistics Hub",
    shortName: "Logistics Hub",
    cap: 1,
    cost: 220_000_000,
    years: 4,
    crews: 4,
    upkeep: 6_000_000,
    powerDrawMw: 25,
    unlockText: "Needs Transport or Services automation ≥ 40%",
    benefit: "+8% private goods supply efficiency and −0.3%/yr freight inflation drag",
    tradeOff: "25 MW draw, +8 pts permanent Transport & Services automation floor; extra supply sits idle if demand is weak",
    footprint: "2 industrial dockside slots",
  },
  spire: {
    id: "spire",
    name: "Civic Commons Spire",
    shortName: "Civic Spire",
    cap: 1,
    cost: 180_000_000,
    years: 4,
    crews: 4,
    upkeep: 10_000_000,
    powerDrawMw: 0,
    unlockText: "Needs Culture & Leisure active",
    benefit: "+1.2/yr stability, −20% protest damage, +0.15%/yr attraction, +600 public jobs",
    tradeOff: "10m/yr upkeep; if Culture & Leisure lapses, bonuses stop while 50% upkeep remains",
    footprint: "2 civic slots beside City Hall",
  },
};

export function emptyMega(): MegaState {
  return {
    built: { arcology: 0, fusion: 0, logistics: 0, spire: 0 },
    active: [],
  };
}

function isMegaId(value: unknown): value is MegaId {
  return value === "arcology" || value === "fusion" || value === "logistics" || value === "spire";
}

export function asMega(raw: unknown): MegaState {
  const base = emptyMega();
  if (!raw || typeof raw !== "object") return base;
  const rec = raw as Partial<MegaState>;
  if (rec.built && typeof rec.built === "object") {
    for (const id of MEGA_IDS) {
      const n = rec.built[id];
      if (typeof n === "number" && Number.isFinite(n) && n >= 0) {
        base.built[id] = Math.min(MEGA_DEFS[id].cap, Math.floor(n));
      }
    }
  }
  if (Array.isArray(rec.active)) {
    for (const item of rec.active) {
      if (!item || typeof item !== "object") continue;
      const p = item as Partial<MegaProject>;
      if (!isMegaId(p.id)) continue;
      const def = MEGA_DEFS[p.id];
      const years = typeof p.years === "number" && p.years > 0 ? p.years : def.years;
      const progress = typeof p.progress === "number" && p.progress >= 0 ? Math.min(years, p.progress) : 0;
      const totalCost = typeof p.totalCost === "number" && p.totalCost >= 0 ? p.totalCost : def.cost;
      const crews = typeof p.crews === "number" && p.crews > 0 ? Math.round(p.crews) : def.crews;
      const startedYear = typeof p.startedYear === "number" ? Math.floor(p.startedYear) : 1;
      base.active.push({ id: p.id, years, progress, totalCost, crews, startedYear });
    }
  }
  return base;
}

/** Build time, census cost, and Build crews for a mega-building (Site machines halves time and cost). */
export function megaSpec(
  id: MegaId,
  techs: Record<TechId, TechState>,
): { years: number; totalCost: number; crews: number } {
  const def = MEGA_DEFS[id];
  const siteOn = Boolean(techs.housing?.on && techs.housing.activeYears > 0);
  if (!siteOn) return { years: def.years, totalCost: def.cost, crews: def.crews };
  const years = Math.max(1, Math.round(def.years * SITE_MACHINES_BUILD_TIME * 2) / 2);
  const totalCost = Math.round(def.cost * SITE_MACHINES_BUILD_COST);
  return { years, totalCost, crews: def.crews };
}

function sectorAutoShare(state: Pick<Ledger, "sectors" | "industry">, id: SectorId): number {
  const fromInd = state.industry?.adoption?.[id];
  if (typeof fromInd === "number" && Number.isFinite(fromInd)) return fromInd;
  const s = (state.sectors ?? []).find((item) => item.id === id);
  if (!s) return 0;
  const total = (s.employed ?? 0) + (s.automatons ?? 0);
  return total > 0 ? (s.automatons ?? 0) / total : 0;
}

export function megaUnlocked(
  id: MegaId,
  state: Pick<Ledger, "population" | "policies" | "sectors"> &
    Partial<Pick<Ledger, "energy" | "industry">>,
  energy?: EnergyState | null,
): { unlocked: boolean; reason: string } {
  const def = MEGA_DEFS[id];
  if (id === "arcology") {
    const ok = state.population >= 130_000;
    return { unlocked: ok, reason: ok ? "Ready to build" : def.unlockText };
  }
  if (id === "fusion") {
    const en = energy ?? state.energy;
    const ok = Boolean(en && researchDone(en, "large") && researchDone(en, "batteries"));
    return { unlocked: ok, reason: ok ? "Ready to build" : def.unlockText };
  }
  if (id === "logistics") {
    const ok =
      sectorAutoShare(state, "transport") >= 0.4 || sectorAutoShare(state, "services") >= 0.4;
    return { unlocked: ok, reason: ok ? "Ready to build" : def.unlockText };
  }
  const ok = Boolean(state.policies.culture && state.policies.culture !== "off");
  return { unlocked: ok, reason: ok ? "Ready to build" : def.unlockText };
}

export function megaCountTotal(mega: MegaState | undefined, id: MegaId): number {
  const m = asMega(mega);
  return m.built[id] + m.active.filter((p) => p.id === id).length;
}

export function megaCrews(mega: MegaState | undefined): number {
  return asMega(mega).active.reduce((sum, p) => sum + p.crews, 0);
}

export function megaPowerCapacityMw(mega: MegaState | undefined): number {
  return asMega(mega).built.fusion * FUSION_MW;
}

export function megaInFlightPowerMw(mega: MegaState | undefined): number {
  return asMega(mega).active.filter((p) => p.id === "fusion").length * FUSION_MW;
}

export function megaPowerDrawMw(mega: MegaState | undefined): number {
  const m = asMega(mega);
  return (
    m.built.arcology * MEGA_DEFS.arcology.powerDrawMw +
    m.built.logistics * MEGA_DEFS.logistics.powerDrawMw
  );
}

export function megaPowerJobs(mega: MegaState | undefined, powerAutoLive = false): number {
  const fusion = asMega(mega).built.fusion;
  return fusion * (powerAutoLive ? FUSION_CREW_AUTO : FUSION_CREW_STAFFED);
}

export function megaSpireActive(
  mega: MegaState | undefined,
  policies: Partial<Pick<Policies, "culture">>,
  austerity = false,
): boolean {
  if (asMega(mega).built.spire <= 0) return false;
  if (austerity) return false;
  return Boolean(policies.culture && policies.culture !== "off");
}

/** Yearly census upkeep for all completed mega-buildings. */
export function megaUpkeepBill(
  mega: MegaState | undefined,
  policies: Partial<Pick<Policies, "culture">>,
  austerity = false,
): number {
  const m = asMega(mega);
  let total = 0;
  total += m.built.arcology * MEGA_DEFS.arcology.upkeep;
  total += m.built.fusion * MEGA_DEFS.fusion.upkeep;
  total += m.built.logistics * MEGA_DEFS.logistics.upkeep;
  if (m.built.spire > 0) {
    const active = megaSpireActive(m, policies, austerity);
    total +=
      m.built.spire *
      Math.round(MEGA_DEFS.spire.upkeep * (active ? 1 : SPIRE_IDLE_UPKEEP_SHARE));
  }
  return total;
}

export function megaStabilityDelta(
  mega: MegaState | undefined,
  policies: Partial<Pick<Policies, "culture">>,
  covers: ServiceCover,
  austerity = false,
): { spire: number; arcologyBlackout: number } {
  const m = asMega(mega);
  const spire = megaSpireActive(m, policies, austerity) ? m.built.spire * SPIRE_STABILITY : 0;
  const arcologyBlackout =
    covers.power < 1 && m.built.arcology > 0
      ? -m.built.arcology * ARCOLOGY_BLACKOUT_PENALTY * Math.min(1.5, (1 - covers.power) * 4)
      : 0;
  return { spire, arcologyBlackout };
}

export function megaAttractionRate(
  mega: MegaState | undefined,
  policies: Partial<Pick<Policies, "culture">>,
  austerity = false,
): number {
  const m = asMega(mega);
  const arc = m.built.arcology * ARCOLOGY_ATTRACT_RATE;
  const sp = megaSpireActive(m, policies, austerity) ? m.built.spire * SPIRE_ATTRACT_RATE : 0;
  return arc + sp;
}

export function megaProtestCut(
  mega: MegaState | undefined,
  policies: Partial<Pick<Policies, "culture">>,
  austerity = false,
): number {
  return megaSpireActive(mega, policies, austerity) ? SPIRE_PROTEST_CUT : 0;
}

export function megaSupplyMult(mega: MegaState | undefined): number {
  return asMega(mega).built.logistics > 0 ? 1 + LOGISTICS_SUPPLY_BOOST : 1;
}

export function megaInflationDelta(mega: MegaState | undefined): number {
  return asMega(mega).built.logistics > 0 ? -LOGISTICS_INFLATION_CUT : 0;
}

export function megaAutoFloorBoost(mega: MegaState | undefined, id: SectorId): number {
  if (asMega(mega).built.logistics <= 0) return 0;
  return id === "transport" || id === "services" ? LOGISTICS_AUTO_FLOOR_BOOST : 0;
}

export function megaPublicJobs(mega: MegaState | undefined): number {
  return asMega(mega).built.spire * SPIRE_PUBLIC_JOBS;
}

/** Advance active mega-projects by one year using the city's shared Build crew speed & overload cost. */
export function tickMegaProjects(
  megaIn: MegaState | undefined,
  speed: number,
  costMultiplier: number,
): {
  mega: MegaState;
  constructionCost: number;
  opened: MegaId[];
  arcologyHomesAdded: number;
  arcologySocialAdded: number;
} {
  const m = asMega(megaIn);
  if (m.active.length === 0) {
    return {
      mega: m,
      constructionCost: 0,
      opened: [],
      arcologyHomesAdded: 0,
      arcologySocialAdded: 0,
    };
  }
  const built = { ...m.built };
  const remaining: MegaProject[] = [];
  const opened: MegaId[] = [];
  let constructionCost = 0;
  let arcologyHomesAdded = 0;
  let arcologySocialAdded = 0;

  for (const p of m.active) {
    const step = Math.min(p.years - p.progress, Math.max(0.25, speed));
    const share = step / Math.max(1, p.years);
    constructionCost += Math.round(p.totalCost * share * costMultiplier);
    const nextProgress = p.progress + step;
    if (nextProgress >= p.years - 1e-6) {
      built[p.id] = Math.min(MEGA_DEFS[p.id].cap, built[p.id] + 1);
      opened.push(p.id);
      if (p.id === "arcology") {
        arcologyHomesAdded += ARCOLOGY_HOMES;
        arcologySocialAdded += Math.round(ARCOLOGY_HOMES * ARCOLOGY_SOCIAL_SHARE);
      }
    } else {
      remaining.push({ ...p, progress: Math.round(nextProgress * 100) / 100 });
    }
  }

  return {
    mega: { built, active: remaining },
    constructionCost,
    opened,
    arcologyHomesAdded,
    arcologySocialAdded,
  };
}
