import { plantMw, retireTarget } from "../energy.ts";
import { asProjects, crewsSummary, projectCapacity } from "./projects.ts";
import { nextPopulation } from "./settle.ts";
import type { Ledger, ServiceId, ServiceOutlook } from "./types.ts";
import {
  capacityOf,
  machineCount,
  serviceDemand,
  stagedMachines,
} from "./utilities.ts";

/** This year's use, next year's coverage (counting builds finishing next year), and total pipeline capacity. */
export function serviceOutlook(state: Ledger, id: ServiceId): ServiceOutlook {
  const machines = machineCount(state);
  const demand = serviceDemand(id, state.population, state.employed, state.year, machines);
  const energy = state.energy ?? null;
  const capacity = capacityOf(id, state.works, energy);
  const cover = demand <= 0 ? 1 : capacity / demand;
  const nextPop = nextPopulation(state);
  const nextJobs = Math.round(state.employed * (nextPop / Math.max(1, state.population)));
  const nextDemand = serviceDemand(
    id,
    nextPop,
    nextJobs,
    state.year + 1,
    machines + stagedMachines(state),
  );
  const projects = energy
    ? asProjects(state.projects, state.works, energy, state.techs, state.year)
    : [];
  const crews = crewsSummary({ ...state, projects });
  const finishing = projectCapacity(id, projects, energy, crews.speed);
  const pipelineCapacity = projectCapacity(id, projects, energy);
  const retired =
    id === "power" && energy && energy.retire > 0
      ? (() => {
          const target = retireTarget(energy);
          return target ? plantMw(energy, "oil", target.auto) : 0;
        })()
      : 0;
  const nextCapacity = capacity + finishing - retired;
  const nextCover = nextDemand <= 0 ? 1 : nextCapacity / nextDemand;
  const inProgress = projects.filter((p) => p.kind === id).length;
  return { demand, capacity, cover, nextDemand, nextCover, pipelineCapacity, inProgress };
}
