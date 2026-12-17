import { nextPopulation } from "./settle.ts";
import type { Ledger, ServiceId, ServiceOutlook } from "./types.ts";
import {
  capacityOf,
  machineCount,
  serviceDemand,
  stagedCapacity,
  stagedMachines,
} from "./utilities.ts";

/** This year's use, and next year's coverage if no new plant opens. */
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
  const nextCapacity = capacity + stagedCapacity(id, state.works, energy);
  const nextCover = nextDemand <= 0 ? 1 : nextCapacity / nextDemand;
  return { demand, capacity, cover, nextDemand, nextCover };
}
