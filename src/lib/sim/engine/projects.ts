import {
  POWER_KINDS,
  POWER_TYPES,
  commitFleet,
  plantMw,
  retireFleet,
  worksFactor,
  type EnergyState,
  type PowerKind,
} from "../energy.ts";
import {
  BASE_BUILD_CREWS,
  CONSTRUCTION_JOBS_PER_CREW,
  CREWS_POP_STEP,
  OVERLOAD_CAP_MULT,
  OVERLOAD_COST_MAX,
  OVERLOAD_COST_STEP,
  ROLLOUT_CREWS,
  ROLLOUT_YEARS,
  SERVICES,
  SITE_MACHINES_BUILD_COST,
  SITE_MACHINES_BUILD_TIME,
  TECHS,
  WORKS_OFFICE,
} from "./constants.ts";
import { retrainRamp, trainingTenure } from "./jobs.ts";
import { scaleOf } from "./math.ts";
import { asHomebuild, asPolice, asWorksOffice } from "./normalize.ts";
import { cultureCrews } from "./attraction.ts";
import { megaCrews } from "./mega-buildings.ts";
import { trainsNow } from "./policies.ts";
import type {
  BuildProject,
  CrewsSummary,
  Ledger,
  Policies,
  ServiceId,
  TechId,
  TechState,
  Works,
} from "./types.ts";
import { industryCrews } from "./industry.ts";
import { asUtilitiesAuto, utilityAutopilotCrews } from "./utilities-autopilot.ts";
import { waveDamage } from "./unrest.ts";
import { asPlant, serviceCapacity } from "./utilities.ts";

/** True once Site machines (housing tech) has been enacted for at least one year. */
export function siteMachinesActive(techs: Record<TechId, TechState>): boolean {
  const housing = techs.housing;
  return Boolean(housing?.on && housing.activeYears > 0);
}

/** Base build time (years) and Build crews/yr for a staffed utility/power plant with human crews. */
function baseSpec(
  kind: ServiceId,
  powerKind?: PowerKind,
): { years: number; crews: number; cost: number } {
  if (kind === "power") {
    const pk: PowerKind = powerKind ?? "oil";
    const cost = POWER_TYPES[pk].buildCost;
    if (pk === "solar") return { years: 1, crews: 1, cost };
    if (pk === "wind") return { years: 2, crews: 2, cost };
    return { years: 3, crews: 3, cost };
  }
  const def = SERVICES.find((item) => item.id === kind)!;
  return { years: 2, crews: 2, cost: def.buildCost };
}

/**
 * Build time, total census cost, and yearly Build crews for a new utility/power project.
 * Automated plants need +1 crew/yr for robotics/controls.
 * Active Site machines halve build time (min 1 yr, rounded to 0.5 yr) and halve build cost.
 */
export function projectSpec(
  kind: ServiceId,
  powerKind: PowerKind | undefined,
  auto: boolean,
  techs: Record<TechId, TechState>,
): { years: number; totalCost: number; crews: number } {
  const base = baseSpec(kind, powerKind);
  const crews = base.crews + (auto ? 1 : 0);
  if (!siteMachinesActive(techs)) {
    return { years: base.years, totalCost: base.cost, crews };
  }
  const years = Math.max(1, Math.round(base.years * SITE_MACHINES_BUILD_TIME * 2) / 2);
  const totalCost = Math.round(base.cost * SITE_MACHINES_BUILD_COST);
  return { years, totalCost, crews };
}

/** Yearly census cost of the Public works office expansion. */
export function worksOfficeCost(
  policies: Partial<Pick<Policies, "worksOffice">>,
  pop: number,
): number {
  const cost = WORKS_OFFICE[asWorksOffice(policies.worksOffice)].cost;
  if (cost <= 0) return 0;
  return Math.round(cost * scaleOf(pop));
}

/** Build crews reserved by the city homebuilding policy. */
export function homebuildCrews(policies: Partial<Pick<Policies, "homebuild">>): number {
  const mode = asHomebuild(policies.homebuild);
  if (mode === "big") return 2;
  if (mode === "some") return 1;
  return 0;
}

/**
 * Build crews reserved by active private automation rollouts (permits, grid hookups, retraining).
 * Each rolling-out sector tech (on and not yet at full ramp after ROLLOUT_YEARS) reserves 1 crew
 * and costs the city 0 coins.
 */
export function rolloutCrews(techs: Record<TechId, TechState>): number {
  let count = 0;
  for (const tech of TECHS) {
    const state = techs[tech.id];
    if (state?.on && state.activeYears < ROLLOUT_YEARS) count += ROLLOUT_CREWS;
  }
  return count;
}

function isServiceId(value: unknown): value is ServiceId {
  return value === "power" || value === "water" || value === "waste";
}

function isPowerKind(value: unknown): value is PowerKind {
  return typeof value === "string" && (POWER_KINDS as readonly string[]).includes(value);
}

/** Deterministic ID for a newly staged build project. */
export function makeProjectId(
  projects: readonly BuildProject[],
  kind: ServiceId,
  powerKind: PowerKind | undefined,
  year: number,
): string {
  const prefix = kind === "power" ? `power-${powerKind ?? "oil"}` : kind;
  let seq = 1;
  while (projects.some((item) => item.id === `${prefix}-y${year}-${seq}`)) seq += 1;
  return `${prefix}-y${year}-${seq}`;
}

/**
 * Sanitize saved projects, and migrate legacy saves (or direct works[id].staged edits) that have
 * staged plants not yet represented as BuildProjects.
 * Legacy saves without a `projects` field migrate staged plants as 1-year builds so in-flight
 * expectations from older versions finish on the next year close.
 */
export function asProjects(
  raw: unknown,
  works: Works,
  energy: EnergyState,
  techs: Record<TechId, TechState>,
  year: number,
): BuildProject[] {
  const isLegacy = raw === undefined;
  const list: BuildProject[] = [];
  if (Array.isArray(raw)) {
    for (const item of raw) {
      if (!item || typeof item !== "object") continue;
      const rec = item as Partial<BuildProject>;
      if (!isServiceId(rec.kind)) continue;
      const powerKind = rec.kind === "power" ? (isPowerKind(rec.powerKind) ? rec.powerKind : "oil") : undefined;
      const auto = rec.auto === true;
      const fallback = projectSpec(rec.kind, powerKind, auto, techs);
      const years =
        typeof rec.years === "number" && Number.isFinite(rec.years) && rec.years >= 1
          ? rec.years
          : fallback.years;
      const progress =
        typeof rec.progress === "number" && Number.isFinite(rec.progress) && rec.progress >= 0
          ? Math.min(years, rec.progress)
          : 0;
      const totalCost =
        typeof rec.totalCost === "number" && Number.isFinite(rec.totalCost) && rec.totalCost >= 0
          ? rec.totalCost
          : fallback.totalCost;
      const crews =
        typeof rec.crews === "number" && Number.isFinite(rec.crews) && rec.crews >= 1
          ? Math.round(rec.crews)
          : fallback.crews;
      const startedYear =
        typeof rec.startedYear === "number" && Number.isFinite(rec.startedYear)
          ? Math.round(rec.startedYear)
          : year;
      const id =
        typeof rec.id === "string" && rec.id.length > 0
          ? rec.id
          : makeProjectId(list, rec.kind, powerKind, startedYear);
      list.push({ id, kind: rec.kind, powerKind, auto, years, progress, totalCost, crews, startedYear });
    }
  }

  for (const def of SERVICES) {
    const plant = asPlant(works[def.id]);
    const queuedCount = list.filter((p) => p.kind === def.id && p.progress === 0).length;
    const missing = Math.max(0, plant.staged - queuedCount);
    if (missing <= 0) continue;
    const powerKind = def.id === "power" ? energy.stagedKind : undefined;
    const spec = projectSpec(def.id, powerKind, plant.stagedAuto, techs);
    for (let i = 0; i < missing; i += 1) {
      const id = makeProjectId(list, def.id, powerKind, year);
      list.push({
        id,
        kind: def.id,
        powerKind,
        auto: plant.stagedAuto,
        // Legacy vesper-ledger-v1 saves had instant 1-year staging; migrate them as 1-year builds.
        years: isLegacy ? 1 : spec.years,
        progress: 0,
        totalCost: spec.totalCost,
        crews: spec.crews,
        startedYear: year,
      });
    }
  }

  return list;
}

/** Sync legacy works[id].staged counts to match newly queued (progress === 0) projects. */
export function syncWorksStaged(works: Works, projects: readonly BuildProject[]): Works {
  const next = {} as Works;
  for (const def of SERVICES) {
    const plant = asPlant(works[def.id]);
    const queued = projects.filter((p) => p.kind === def.id && p.progress === 0);
    next[def.id] = {
      plants: plant.plants,
      auto: plant.auto,
      staged: queued.length,
      stagedAuto: queued.length > 0 ? queued[0]!.auto : false,
    };
  }
  return next;
}

/** Compute available Build crews, used crews, overload speed, and overload cost multiplier. */
export function crewsSummary(
  state: Pick<Ledger, "population" | "policies" | "techs" | "year"> &
    Partial<
    Pick<Ledger, "projects" | "works" | "energy" | "events" | "enacted" | "unrest" | "protest" | "industry" | "utilitiesAuto" | "migration" | "mega">
  >,
): CrewsSummary {
  const pop = Math.max(0, state.population);
  const base = BASE_BUILD_CREWS;
  const population = Math.floor(Math.max(0, pop - 72_000) / CREWS_POP_STEP);
  const works = state.policies.works ? 2 : 0;
  const tenure =
    state.events && state.enacted
      ? trainingTenure({ events: state.events, enacted: state.enacted }, state.policies, state.year + 1)
      : trainsNow(state.policies)
        ? 3
        : 0;
  const retrain = trainsNow(state.policies) ? Math.round(2 * retrainRamp(tenure)) : 0;
  const office = WORKS_OFFICE[asWorksOffice(state.policies.worksOffice)].crews;
  const techs =
    (state.techs.housing?.on && state.techs.housing.activeYears >= ROLLOUT_YEARS ? 1 : 0) +
    (state.techs.education?.on && state.techs.education.activeYears >= ROLLOUT_YEARS ? 1 : 0);

  const available = Math.max(1, base + population + works + retrain + office + techs);

  const projects =
    state.projects !== undefined
      ? state.projects
      : state.works && state.energy
        ? asProjects(undefined, state.works, state.energy, state.techs, state.year)
        : [];
  const plants = projects.reduce((sum, p) => sum + p.crews, 0);
  // Item #7: only subsidized private industries and active public modernization use Build crews.
  // Old saves that still carry player rollouts keep their rollout crews until those rollouts finish.
  const industry = state.industry ? industryCrews(state.industry) : null;
  const rollouts = industry
    ? industry.subsidies + industry.civic
    : rolloutCrews(state.techs);
  // Utilities autopilot rollouts use 1 Build crew each during their rollout year.
  const pilotRollouts = utilityAutopilotCrews(state.utilitiesAuto ? asUtilitiesAuto(state.utilitiesAuto) : undefined);
  const homebuild = homebuildCrews(state.policies);
  // Culture & Leisure uses 1 Build crew only while it is being set up.
  const culture = cultureCrews(state.policies, state.migration);
  const mega = megaCrews(state.mega);
  const used = plants + rollouts + homebuild + pilotRollouts + culture + mega;
  const over = Math.max(0, used - available);
  const baseSpeed = over > 0 ? Math.max(0.25, available / used) : 1;
  const waveSlow = waveDamage(state.unrest?.wave ?? null, asPolice(state.policies.police)).buildSlowdown;
  const protestSlowdown = Math.min(0.45, waveSlow + (state.protest && waveSlow === 0 ? 0.15 : 0));
  const speed = Math.max(0.25, baseSpeed * (1 - protestSlowdown));
  const costMultiplier =
    over > 0 ? Math.min(OVERLOAD_COST_MAX, Math.round((1 + over * OVERLOAD_COST_STEP) * 1000) / 1000) : 1;

  return {
    available,
    used,
    over,
    speed,
    protestSlowdown,
    costMultiplier,
    breakdown: { base, population, works, retrain, office, techs },
    bySource: { plants, rollouts, homebuild, culture, mega },
  };
}

/** True if adding `additionalCrews` stays within the 2x soft overload cap. */
export function canStageCrews(
  state: Pick<Ledger, "population" | "policies" | "techs" | "year"> &
    Partial<Pick<Ledger, "projects" | "works" | "energy" | "events" | "enacted" | "mega" | "industry" | "utilitiesAuto" | "migration">>,
  additionalCrews: number,
  replacingCrews = 0,
): boolean {
  const summary = crewsSummary(state);
  return summary.used - replacingCrews + additionalCrews <= summary.available * OVERLOAD_CAP_MULT;
}

/** Temporary construction jobs created by active physical utility/power builds. */
export function constructionJobs(
  projects: readonly BuildProject[],
  techs: Record<TechId, TechState>,
): number {
  const perCrew = siteMachinesActive(techs)
    ? CONSTRUCTION_JOBS_PER_CREW / 2
    : CONSTRUCTION_JOBS_PER_CREW;
  return projects.reduce((sum, p) => sum + Math.round(p.crews * perCrew), 0);
}

/** In-flight tidal stations currently under construction (counts toward MAX_TIDAL). */
export function pendingTidalCount(projects: readonly BuildProject[]): number {
  return projects.filter((p) => p.kind === "power" && p.powerKind === "tidal").length;
}

/** In-flight offshore wind farms under construction (counts toward MAX_WIND). */
export function pendingWindCount(projects: readonly BuildProject[]): number {
  return projects.filter((p) => p.kind === "power" && p.powerKind === "wind").length;
}

/** Capacity of in-flight projects for a utility service. Pass `withinYears` to count only projects finishing within that window. */
export function projectCapacity(
  id: ServiceId,
  projects: readonly BuildProject[],
  energy: EnergyState | null | undefined,
  withinYears?: number,
): number {
  let total = 0;
  for (const p of projects) {
    if (p.kind !== id) continue;
    const remaining = Math.max(0, p.years - p.progress);
    if (withinYears !== undefined && remaining > withinYears + 1e-6) continue;
    if (id === "power" && energy) {
      total += plantMw(energy, p.powerKind ?? "oil", p.auto);
    } else {
      total += serviceCapacity(id, 1) * (id === "power" ? 1 : worksFactor(energy));
    }
  }
  return total;
}

function openedLabelsFor(
  completed: readonly BuildProject[],
  closedOil: boolean,
): string[] {
  const labels: string[] = [];
  if (closedOil) labels.push("Oil plant closed");
  const groups = new Map<string, { kind: ServiceId; powerKind?: PowerKind; auto: boolean; count: number }>();
  for (const p of completed) {
    const key = `${p.kind}:${p.powerKind ?? ""}:${p.auto ? 1 : 0}`;
    const prev = groups.get(key);
    if (prev) prev.count += 1;
    else groups.set(key, { kind: p.kind, powerKind: p.powerKind, auto: p.auto, count: 1 });
  }
  for (const g of groups.values()) {
    if (g.kind === "power") {
      const type = POWER_TYPES[g.powerKind ?? "oil"];
      const what = g.count > 1 ? `${g.count} ${type.plural}` : type.name.toLowerCase();
      const label = g.auto
        ? `Automated ${what}`
        : what.charAt(0).toUpperCase() + what.slice(1);
      labels.push(`${label} opened`);
    } else {
      const def = SERVICES.find((item) => item.id === g.kind)!;
      const base = g.count > 1 ? `${g.count} ${def.name.toLowerCase()} plants` : `${def.name.toLowerCase()} plant`;
      const label = g.auto
        ? `Automated ${base}`
        : base.charAt(0).toUpperCase() + base.slice(1);
      labels.push(`${label} opened`);
    }
  }
  return labels;
}

/**
 * Advance every active project by one year (scaled by `speed`).
 * Projects that finish commit into `works` and `energy.fleet`.
 * Yearly construction cost is proportional to the fraction built this year, multiplied by `costMultiplier`.
 */
export function tickProjects(
  projects: readonly BuildProject[],
  works: Works,
  energy: EnergyState,
  speed: number,
  costMultiplier: number,
): {
  projects: BuildProject[];
  works: Works;
  energy: EnergyState;
  constructionCost: number;
  opened: string[];
} {
  const retired = retireFleet(energy);
  let fleet = retired.energy;
  const closed = retired.closed;

  const nextWorks: Works = {
    power: {
      ...asPlant(works.power),
      plants: Math.max(0, asPlant(works.power).plants - (closed && !closed.auto ? 1 : 0)),
      auto: Math.max(0, asPlant(works.power).auto - (closed && closed.auto ? 1 : 0)),
    },
    water: { ...asPlant(works.water) },
    waste: { ...asPlant(works.waste) },
  };

  const remaining: BuildProject[] = [];
  const completed: BuildProject[] = [];
  let constructionCost = 0;

  for (const p of projects) {
    const left = Math.max(0, p.years - p.progress);
    const step = Math.min(left, speed);
    const share = p.years > 0 ? step / p.years : 1;
    constructionCost += Math.round(p.totalCost * share * costMultiplier);
    const nextProgress = Math.round((p.progress + step) * 1000) / 1000;
    if (nextProgress >= p.years - 1e-6) {
      completed.push(p);
      if (p.auto) nextWorks[p.kind].auto += 1;
      else nextWorks[p.kind].plants += 1;
      if (p.kind === "power") {
        fleet = commitFleet(fleet, p.powerKind ?? "oil", 1, p.auto);
      }
    } else {
      remaining.push({ ...p, progress: nextProgress });
    }
  }

  return {
    projects: remaining,
    works: syncWorksStaged(nextWorks, remaining),
    energy: fleet,
    constructionCost,
    opened: openedLabelsFor(completed, closed !== null),
  };
}
