/**
 * Utilities autopilot (roadmap item #2).
 *
 * Each utility (power, water, waste) has its own switch. Turning it on starts a one-year rollout:
 * the first year close begins the rollout (setup fee, 1 Build crew), and the next close puts it
 * live. Going live automates that utility's existing plants and plants under construction, and
 * from then on the autopilot queues automated plants to keep about 15% spare capacity.
 * Turning it off is allowed; plants already automated stay automated.
 */

import {
  MAX_TIDAL,
  POWER_TYPES,
  kindUnlocked,
  plantMw,
  tidalCount,
  worksFactor,
  type EnergyState,
  type PowerKind,
} from "../energy.ts";
import {
  AUTO_COST_SHARE,
  AUTO_JOB_SHARE,
  PLANT_CREW,
  UTILITY_AUTOPILOT_FEE,
  UTILITY_AUTOPILOT_HEADROOM,
  UTILITY_AUTOPILOT_RESERVE_FLOOR,
  UTILITY_AUTOPILOT_SETUP,
} from "./constants.ts";
import { scaleOf } from "./math.ts";
import { makeProjectId, projectSpec } from "./projects.ts";
import type {
  BuildProject,
  Ledger,
  ServiceId,
  UtilitiesAuto,
  UtilityAutoChoice,
  UtilityAutoPhase,
  UtilityAutoState,
  Works,
} from "./types.ts";
import { asPlant, capacityOf, plantJobs, serviceCapacity, serviceDemand } from "./utilities.ts";

export const UTILITY_IDS: readonly ServiceId[] = ["power", "water", "waste"];

const NAMES: Record<ServiceId, string> = { power: "Power", water: "Water", waste: "Waste" };

export function isServiceId(value: unknown): value is ServiceId {
  return value === "power" || value === "water" || value === "waste";
}

function blankUtility(): UtilityAutoState {
  return { choice: "manual", phase: "manual", startedYear: null, paused: null };
}

export function freshUtilitiesAuto(): UtilitiesAuto {
  return { power: blankUtility(), water: blankUtility(), waste: blankUtility() };
}

function asChoice(value: unknown): UtilityAutoChoice {
  return value === "auto" ? "auto" : "manual";
}

function asPhase(value: unknown): UtilityAutoPhase {
  return value === "rolling" || value === "on" ? value : "manual";
}

/** Read saved autopilot state. Saves from before utilities autopilot load as all Manual. */
export function asUtilitiesAuto(raw: unknown): UtilitiesAuto {
  const book = freshUtilitiesAuto();
  if (!raw || typeof raw !== "object") return book;
  const rec = raw as Record<string, unknown>;
  for (const id of UTILITY_IDS) {
    const item = rec[id];
    if (!item || typeof item !== "object") continue;
    const row = item as Record<string, unknown>;
    const phase = asPhase(row.phase);
    book[id] = {
      // A rolling or live utility defaults to wanting autopilot if the choice is missing.
      choice: row.choice === undefined ? (phase === "manual" ? "manual" : "auto") : asChoice(row.choice),
      phase,
      startedYear:
        typeof row.startedYear === "number" && Number.isFinite(row.startedYear)
          ? Math.round(row.startedYear)
          : null,
      paused: row.paused === "crews" || row.paused === "reserve" ? row.paused : null,
    };
  }
  return book;
}

export type UtilityAutoStep = {
  next: UtilitiesAuto;
  /** Utilities whose rollout begins at this close (setup fee charged). */
  started: ServiceId[];
  /** Utilities that go live at this close (plants converted). */
  activated: ServiceId[];
  /** Rollouts cancelled before going live. */
  cancelled: ServiceId[];
  /** Live autopilots switched back to manual. */
  stopped: ServiceId[];
  /** Utilities rolling out during the year being closed (each uses 1 Build crew). */
  rollingDuringYear: ServiceId[];
  /** Utilities live during the year being closed (each pays the yearly fee). */
  liveDuringYear: ServiceId[];
};

/**
 * One year close of the autopilot switches.
 * applyChoices: the real close applies the player's switches; the shadow city keeps what was
 * already under way (a rolling utility still goes live, a live one stays live).
 */
export function stepUtilitiesAuto(
  book: UtilitiesAuto,
  year: number,
  applyChoices: boolean,
): UtilityAutoStep {
  const next = freshUtilitiesAuto();
  const step: UtilityAutoStep = {
    next,
    started: [],
    activated: [],
    cancelled: [],
    stopped: [],
    rollingDuringYear: [],
    liveDuringYear: [],
  };
  for (const id of UTILITY_IDS) {
    const cur = book[id];
    const choice: UtilityAutoChoice = applyChoices
      ? cur.choice
      : cur.phase === "manual"
        ? "manual"
        : "auto";
    const row: UtilityAutoState = { ...cur, choice: cur.choice, paused: null };
    if (cur.phase === "manual") {
      if (choice === "auto") {
        row.phase = "rolling";
        row.startedYear = year;
        step.started.push(id);
      }
    } else if (cur.phase === "rolling") {
      step.rollingDuringYear.push(id);
      if (choice === "auto") {
        row.phase = "on";
        step.activated.push(id);
      } else {
        row.phase = "manual";
        row.startedYear = null;
        step.cancelled.push(id);
      }
    } else {
      step.liveDuringYear.push(id);
      if (choice === "manual") {
        row.phase = "manual";
        row.startedYear = null;
        step.stopped.push(id);
      }
    }
    next[id] = row;
  }
  return step;
}

/** Build crews used by utilities rolling out (1 each). */
export function utilityAutopilotCrews(book: UtilitiesAuto | undefined): number {
  if (!book) return 0;
  return UTILITY_IDS.filter((id) => book[id]?.phase === "rolling").length;
}

/** Setup fees (census coins) for rollouts beginning, and yearly fees for live utilities. */
export function utilityAutopilotBill(
  step: Pick<UtilityAutoStep, "started" | "liveDuringYear">,
  pop: number,
): { setup: number; fees: number } {
  const scale = scaleOf(pop);
  return {
    setup: Math.round(step.started.length * UTILITY_AUTOPILOT_SETUP * scale),
    fees: Math.round(step.liveDuringYear.length * UTILITY_AUTOPILOT_FEE * scale),
  };
}

/** Convert every staffed plant of one utility to automated. */
export function automateUtilityPlants(
  id: ServiceId,
  works: Works,
  energy: EnergyState,
): { works: Works; energy: EnergyState } {
  const plant = asPlant(works[id]);
  const nextWorks: Works = {
    ...works,
    [id]: { ...plant, plants: 0, auto: plant.auto + plant.plants },
  };
  if (id !== "power") return { works: nextWorks, energy };
  const fleet = { ...energy.fleet };
  for (const kind of Object.keys(fleet) as PowerKind[]) {
    const row = fleet[kind];
    fleet[kind] = { crew: 0, auto: row.auto + row.crew };
  }
  return { works: nextWorks, energy: { ...energy, fleet } };
}

/** Staffed plants of one utility still under construction become automated builds. */
export function automateUtilityProjects(
  id: ServiceId,
  projects: readonly BuildProject[],
): BuildProject[] {
  return projects.map((p) => (p.kind === id && !p.auto ? { ...p, auto: true, crews: p.crews + 1 } : p));
}

/** Plant jobs of one utility lost when its staffed plants are automated. */
export function utilityJobsLost(id: ServiceId, works: Works, energy: EnergyState): number {
  const before = plantJobs(id, asPlant(works[id]), energy);
  const after = automateUtilityPlants(id, works, energy);
  return Math.max(0, before - plantJobs(id, asPlant(after.works[id]), after.energy));
}

export type AutopilotPlanInput = {
  works: Works;
  energy: EnergyState;
  projects: BuildProject[];
  /** Utilities that are live for planning (live at the start, or going live at this close). */
  live: readonly ServiceId[];
  population: number;
  employed: number;
  year: number;
  machines: number;
  nextPopulation: number;
  techs: Ledger["techs"];
  treasury: number;
  cola: number;
  crewsAvailable: number;
  crewsUsed: number;
  buildsPausedLastYear: boolean;
};

export type AutopilotPlan = {
  projects: BuildProject[];
  started: { id: ServiceId; powerKind?: PowerKind; count: number }[];
  paused: Partial<Record<ServiceId, "crews" | "reserve">>;
};

function yearlyLimit(id: ServiceId, kind?: PowerKind): number {
  if (id !== "power") return 1;
  return POWER_TYPES[kind ?? "oil"].maxStage;
}

/** Capacity one automated plant adds, in the utility's unit. */
function autoPlantCapacity(id: ServiceId, kind: PowerKind | undefined, energy: EnergyState): number {
  if (id === "power") return plantMw(energy, kind ?? "oil", true);
  return serviceCapacity(id, 1) * worksFactor(energy);
}

/**
 * Queue automated plants for each live utility whose projected cover, counting plants already
 * under construction, is below the headroom target. Never pushes Build crews past the available
 * pool, and starts nothing while the reserve is low or construction was paused last year.
 */
export function planAutopilotBuilds(input: AutopilotPlanInput): AutopilotPlan {
  const projects = [...input.projects];
  const started: AutopilotPlan["started"] = [];
  const paused: AutopilotPlan["paused"] = {};
  let used = input.crewsUsed;
  const lowReserve =
    input.buildsPausedLastYear || input.treasury < UTILITY_AUTOPILOT_RESERVE_FLOOR * input.cola;

  for (const id of UTILITY_IDS) {
    if (!input.live.includes(id)) continue;
    const nextDemand = serviceDemand(
      id,
      input.nextPopulation,
      Math.round(input.employed * (input.nextPopulation / Math.max(1, input.population))),
      input.year + 1,
      input.machines,
    );
    if (nextDemand <= 0) continue;
    const capacity = capacityOf(id, input.works, input.energy);
    const pipeline = () =>
      projects
        .filter((p) => p.kind === id)
        .reduce(
          (sum, p) =>
            sum +
            (p.auto
              ? autoPlantCapacity(id, p.powerKind, input.energy)
              : id === "power"
                ? plantMw(input.energy, p.powerKind ?? "oil", false)
                : serviceCapacity(id, 1) * worksFactor(input.energy)),
          0,
        );
    const retired =
      id === "power" && input.energy.retire > 0
        ? (() => {
            if (input.energy.fleet.oil.crew > 0) return plantMw(input.energy, "oil", false);
            if (input.energy.fleet.oil.auto > 0) return plantMw(input.energy, "oil", true);
            return 0;
          })()
        : 0;
    const projected = () => (capacity + pipeline() - retired) / nextDemand;
    if (projected() >= UTILITY_AUTOPILOT_HEADROOM) continue;
    if (lowReserve) {
      paused[id] = "reserve";
      continue;
    }

    let guard = 0;
    let blockedByCrews = false;
    while (projected() < UTILITY_AUTOPILOT_HEADROOM && guard < 6) {
      guard += 1;
      const startedThisYear = (kind?: PowerKind) =>
        projects.filter(
          (p) =>
            p.kind === id &&
            p.startedYear === input.year &&
            (id !== "power" || (p.powerKind ?? "oil") === kind),
        ).length;
      let kind: PowerKind | undefined;
      if (id === "power") {
        const e = input.energy;
        const tidalPending = projects.filter((p) => p.kind === "power" && p.powerKind === "tidal").length;
        // Best available type: tidal (unlocked, under the 8-station cap), else solar (unlocked), else oil.
        // A tidal station already started this year does not block solar; a used-up solar year waits for next year
        // instead of falling back to oil.
        if (
          kindUnlocked(e, "tidal") &&
          startedThisYear("tidal") < yearlyLimit("power", "tidal") &&
          tidalCount(e) + tidalPending < MAX_TIDAL
        ) {
          kind = "tidal";
        } else if (kindUnlocked(e, "solar")) {
          if (startedThisYear("solar") >= yearlyLimit("power", "solar")) break;
          kind = "solar";
        } else {
          if (startedThisYear("oil") >= yearlyLimit("power", "oil")) break;
          kind = "oil";
        }
      } else {
        if (startedThisYear() >= yearlyLimit(id)) break;
      }
      const spec = projectSpec(id, kind, true, input.techs);
      if (used + spec.crews > input.crewsAvailable) {
        blockedByCrews = true;
        break;
      }
      projects.push({
        id: makeProjectId(projects, id, kind, input.year),
        kind: id,
        ...(id === "power" ? { powerKind: kind } : {}),
        auto: true,
        years: spec.years,
        progress: 0,
        totalCost: spec.totalCost,
        crews: spec.crews,
        startedYear: input.year,
      });
      used += spec.crews;
      const prev = started.find((s) => s.id === id && s.powerKind === kind);
      if (prev) prev.count += 1;
      else started.push({ id, ...(kind ? { powerKind: kind } : {}), count: 1 });
    }
    if (blockedByCrews && projected() < UTILITY_AUTOPILOT_HEADROOM) paused[id] = "crews";
  }
  return { projects, started, paused };
}

/** Chronicle lines for autopilot changes and builds at this close. */
export function utilityAutopilotLabels(
  step: UtilityAutoStep,
  jobsLost: Partial<Record<ServiceId, number>>,
  plan: Pick<AutopilotPlan, "started" | "paused">,
): string[] {
  const labels: string[] = [];
  for (const id of step.started) labels.push(`${NAMES[id]} autopilot rolling out`);
  for (const id of step.activated) {
    const lost = jobsLost[id] ?? 0;
    labels.push(
      lost > 0
        ? `${NAMES[id]} autopilot live: ${lost} plant jobs automated`
        : `${NAMES[id]} autopilot live`,
    );
  }
  for (const id of step.cancelled) labels.push(`${NAMES[id]} autopilot rollout cancelled`);
  for (const id of step.stopped) labels.push(`${NAMES[id]} autopilot turned off`);
  for (const s of plan.started) {
    const what =
      s.id === "power"
        ? `${s.count} automated ${s.count === 1 ? POWER_TYPES[s.powerKind ?? "oil"].name.toLowerCase() : POWER_TYPES[s.powerKind ?? "oil"].plural}`
        : `${s.count} automated ${NAMES[s.id].toLowerCase()} plant${s.count === 1 ? "" : "s"}`;
    labels.push(`Autopilot started ${what}`);
  }
  for (const id of UTILITY_IDS) {
    const why = plan.paused[id];
    if (why === "reserve") labels.push(`${NAMES[id]} autopilot paused: reserve too low`);
    if (why === "crews") labels.push(`${NAMES[id]} autopilot waiting for a free Build crew`);
  }
  return labels;
}

/** Rollouts under way, for the Projects in progress list (Step B UI). */
export function utilityAutopilotRollouts(
  state: Pick<Ledger, "utilitiesAuto">,
): { id: ServiceId; label: string; crews: number }[] {
  const book = asUtilitiesAuto(state.utilitiesAuto);
  return UTILITY_IDS.filter((id) => book[id].phase === "rolling").map((id) => ({
    id,
    label: `${NAMES[id]} autopilot rollout`,
    crews: 1,
  }));
}

/** Plain status of one utility's autopilot, for the Step B card. */
export function utilityAutopilotStatus(
  state: Pick<Ledger, "utilitiesAuto">,
  id: ServiceId,
): { phase: UtilityAutoPhase; choice: UtilityAutoChoice; pending: string | null; note: string | null } {
  const row = asUtilitiesAuto(state.utilitiesAuto)[id];
  let pending: string | null = null;
  if (row.phase === "manual" && row.choice === "auto") pending = "Starts rolling out when the year advances";
  if (row.phase === "rolling" && row.choice === "auto") pending = "Rolling out: goes live next year";
  if (row.phase === "rolling" && row.choice === "manual") pending = "Rollout cancelled when the year advances";
  if (row.phase === "on" && row.choice === "manual") pending = "Turns off when the year advances";
  const note =
    row.paused === "reserve"
      ? "Paused: reserve too low"
      : row.paused === "crews"
        ? "Waiting for a free Build crew"
        : null;
  return { phase: row.phase, choice: row.choice, pending, note };
}

/** Staffed vs automated crew and upkeep for one plant, for the Step B card. */
export function utilityPlantStaffing(id: ServiceId): { staffed: number; automated: number; upkeepShare: number } {
  const crew = PLANT_CREW[id];
  return { staffed: crew, automated: crew * AUTO_JOB_SHARE, upkeepShare: AUTO_COST_SHARE };
}
