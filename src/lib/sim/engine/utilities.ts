import {
  POWER_TYPES,
  buildCost as powerBuildCost,
  commitFleet,
  fuelBill,
  plantMw,
  powerCapacity,
  powerJobs,
  powerUpkeep,
  retireFleet,
  retireTarget,
  upkeepFactor,
  worksFactor,
} from "../energy.ts";
import type { EnergyState } from "../energy.ts";
import { AUTO_COST_SHARE, AUTO_JOB_SHARE, PLANT_CREW, SECTORS, SERVICES } from "./constants.ts";
import { clamp } from "./math.ts";
import { megaPowerCapacityMw, megaPowerDrawMw, megaPowerJobs } from "./mega-buildings.ts";
import type { Ledger, MegaState, ServiceCover, ServiceId, ServicePlant, ShortYears, Works } from "./types.ts";

export function openingWorks(): Works {
  return {
    power: { plants: 4, auto: 0, staged: 0, stagedAuto: false },
    water: { plants: 3, auto: 0, staged: 0, stagedAuto: false },
    waste: { plants: 3, auto: 0, staged: 0, stagedAuto: false },
  };
}

export function asPlant(
  raw: Partial<ServicePlant> | undefined,
  fallback?: ServicePlant,
): ServicePlant {
  const base = fallback ?? { plants: 0, auto: 0, staged: 0, stagedAuto: false };
  return {
    plants: typeof raw?.plants === "number" ? raw.plants : base.plants,
    auto: typeof raw?.auto === "number" ? raw.auto : 0,
    staged: typeof raw?.staged === "number" ? raw.staged : 0,
    stagedAuto: raw?.stagedAuto === true,
  };
}

export function plantUnits(plant: ServicePlant): number {
  return plant.plants + plant.auto;
}

export function plantJobs(id: ServiceId, plant: ServicePlant, energy?: EnergyState | null): number {
  if (id === "power" && energy) return powerJobs(energy);
  const crew = PLANT_CREW[id];
  return Math.round(plant.plants * crew + plant.auto * crew * AUTO_JOB_SHARE);
}

export function utilityJobs(works: Works, energy?: EnergyState | null, mega?: MegaState | null, powerAutoLive = false): number {
  return (
    SERVICES.reduce((sum, def) => sum + plantJobs(def.id, asPlant(works[def.id]), energy), 0) +
    megaPowerJobs(mega ?? undefined, powerAutoLive)
  );
}

export function serviceDemand(
  id: ServiceId,
  pop: number,
  jobs: number,
  year = 1,
  machines = 0,
  mega?: MegaState | null,
): number {
  const def = SERVICES.find((item) => item.id === id)!;
  const appetite = 1 + Math.max(0, year - 1) * 0.012;
  const machine =
    id === "power" ? machines * 0.014 : id === "water" ? machines * 0.00028 : machines * 0.0015;
  const megaDraw = id === "power" ? megaPowerDrawMw(mega ?? undefined) : 0;
  return (def.perResident * pop + def.perJob * jobs + machine) * appetite + megaDraw;
}

export function serviceCapacity(id: ServiceId, plants: number): number {
  const def = SERVICES.find((item) => item.id === id)!;
  return def.plant * plants;
}

/** Built capacity. Power depends on the plant mix and research; water and waste on research. */
export function capacityOf(id: ServiceId, works: Works, energy?: EnergyState | null, mega?: MegaState | null): number {
  const megaMw = id === "power" ? megaPowerCapacityMw(mega ?? undefined) : 0;
  if (id === "power" && energy) return powerCapacity(energy) + megaMw;
  return (
    serviceCapacity(id, plantUnits(asPlant(works[id]))) * (id === "power" ? 1 : worksFactor(energy)) + megaMw
  );
}

/** Capacity one staged plant (or batch) adds next year. */
export function stagedCapacity(id: ServiceId, works: Works, energy?: EnergyState | null): number {
  const plant = asPlant(works[id]);
  if (id === "power" && energy) {
    const target = energy.retire > 0 ? retireTarget(energy) : null;
    const lost = target ? plantMw(energy, "oil", target.auto) : 0;
    const added =
      plant.staged > 0 ? plant.staged * plantMw(energy, energy.stagedKind, plant.stagedAuto) : 0;
    return added - lost;
  }
  if (plant.staged <= 0) return 0;
  return serviceCapacity(id, 1) * (id === "power" ? 1 : worksFactor(energy));
}

export function serviceCover(
  id: ServiceId,
  pop: number,
  jobs: number,
  plants: number,
  year = 1,
  machines = 0,
): number {
  const demand = serviceDemand(id, pop, jobs, year, machines);
  if (demand <= 0) return 1;
  return serviceCapacity(id, plants) / demand;
}

function coverFrom(
  id: ServiceId,
  capacity: number,
  pop: number,
  jobs: number,
  year: number,
  machines: number,
): number {
  const demand = serviceDemand(id, pop, jobs, year, machines);
  if (demand <= 0) return 1;
  return capacity / demand;
}

export function coverOf(
  pop: number,
  jobs: number,
  works: Works,
  year = 1,
  machines = 0,
  energy?: EnergyState | null,
  mega?: MegaState | null,
): ServiceCover {
  return {
    power: coverFrom("power", capacityOf("power", works, energy), pop, jobs, year, machines),
    water: coverFrom("water", capacityOf("water", works, energy), pop, jobs, year, machines),
    waste: coverFrom("waste", capacityOf("waste", works, energy), pop, jobs, year, machines),
  };
}

export function emptyShortYears(): ShortYears {
  return { power: 0, water: 0, waste: 0 };
}

export function asShortYears(raw: unknown): ShortYears {
  const empty = emptyShortYears();
  if (!raw || typeof raw !== "object") return empty;
  const value = raw as Partial<Record<ServiceId, unknown>>;
  const n = (item: unknown) => {
    const num = typeof item === "number" && Number.isFinite(item) ? item : 0;
    return Math.max(0, Math.min(12, Math.round(num)));
  };
  return { power: n(value.power), water: n(value.water), waste: n(value.waste) };
}

export function nextShortYears(
  covers: ServiceCover,
  prev?: Partial<ShortYears> | null,
): ShortYears {
  const prior = asShortYears(prev);
  const tick = (id: ServiceId) => ((covers[id] ?? 1) < 1 ? Math.min(12, prior[id] + 1) : 0);
  return { power: tick("power"), water: tick("water"), waste: tick("waste") };
}

/** A lasting shortfall multiplies the pain: 1× in the first year, up to 2× from year 5. */
export function shortBuild(years: number): number {
  return 1 + 0.25 * Math.min(Math.max(0, years - 1), 4);
}

/**
 * Yearly stability lost when a utility runs under 100% cover.
 * Noticeable at 95% (about 3 points in the first year), harsh at 80% (about 12). None at 100 or above.
 */
export function shortfallPain(cover: number, years = 1): number {
  if (cover >= 1) return 0;
  return clamp((1 - cover) * 60 * shortBuild(years), 0, 20);
}

/** Combined outage, rationing, and waste-backlog pain, capped so three shortfalls cannot stack past 20. */
export function utilityShortPain(
  covers: ServiceCover,
  years: ShortYears = emptyShortYears(),
): { total: number; power: number; water: number; waste: number } {
  const power = shortfallPain(covers.power ?? 1, years.power || 1);
  const water = shortfallPain(covers.water ?? 1, years.water || 1);
  const waste = shortfallPain(covers.waste ?? 1, years.waste || 1);
  return { power, water, waste, total: clamp(power + water + waste, 0, 20) };
}

export function machineCount(state: Pick<Ledger, "sectors">): number {
  return state.sectors.reduce((sum, sector) => sum + (sector.automatons ?? 0), 0);
}

export function stagedMachines(state: Pick<Ledger, "techs">): number {
  let extra = 0;
  for (const sector of SECTORS) {
    const tech = state.techs[sector.tech];
    if (tech?.on && tech.activeYears <= 0)
      extra += Math.round(sector.baseSlots * sector.exposure * 0.4);
  }
  return extra;
}

/** Yearly running cost of each utility at census prices. Power includes imported fuel. */
export function serviceBill(works: Works, energy?: EnergyState | null): Record<ServiceId, number> {
  const bill: Record<ServiceId, number> = { power: 0, water: 0, waste: 0 };
  const upkeep = upkeepFactor(energy);
  for (const def of SERVICES) {
    if (def.id === "power" && energy) {
      bill.power = powerUpkeep(energy) + fuelBill(energy);
      continue;
    }
    const plant = asPlant(works[def.id]);
    bill[def.id] = Math.round(
      (def.yearlyCost * plant.plants + def.yearlyCost * AUTO_COST_SHARE * plant.auto) *
        (def.id === "power" ? 1 : upkeep),
    );
  }
  return bill;
}

export function worstCover(covers: ServiceCover): number {
  return Math.min(covers.power, covers.water, covers.waste);
}

export function businessClimate(covers: ServiceCover, protest: boolean): number {
  let factor = 1;
  // Rolling blackouts shut factories and shops for part of the week: 5% short costs about 2.5% of output, 20% short about 10%.
  if (covers.power < 1) factor *= 1 - clamp((1 - covers.power) * 0.5, 0, 0.4);
  // Water rationing slows wet industry and shops a little.
  if (covers.water < 1) factor *= 1 - clamp((1 - covers.water) * 0.25, 0, 0.2);
  // Garbage in the streets keeps some customers away.
  if (covers.waste < 1) factor *= 1 - clamp((1 - covers.waste) * 0.1, 0, 0.1);
  if (protest) factor *= 0.96;
  return factor;
}

export function serviceOpex(works: Works, energy: EnergyState): number {
  const bill = serviceBill(works, energy);
  return bill.power + bill.water + bill.waste;
}

export function serviceCapex(works: Works, energy: EnergyState): number {
  return SERVICES.reduce((sum, def) => {
    const staged = asPlant(works[def.id]).staged;
    if (def.id === "power") return sum + powerBuildCost(energy.stagedKind, staged);
    return sum + def.buildCost * Math.min(1, staged);
  }, 0);
}

export function commitWorks(
  works: Works,
  energy: EnergyState,
): { works: Works; energy: EnergyState } {
  const next = {} as Works;
  const retired = retireFleet(energy);
  let fleet = retired.energy;
  const closed = retired.closed;
  for (const def of SERVICES) {
    const plant = asPlant(works[def.id]);
    const count = def.id === "power" ? plant.staged : Math.min(1, plant.staged);
    const lostCrew = def.id === "power" && closed && !closed.auto ? 1 : 0;
    const lostAuto = def.id === "power" && closed && closed.auto ? 1 : 0;
    next[def.id] = {
      plants: Math.max(0, plant.plants - lostCrew) + (count > 0 && !plant.stagedAuto ? count : 0),
      auto: Math.max(0, plant.auto - lostAuto) + (count > 0 && plant.stagedAuto ? count : 0),
      staged: plant.staged,
      stagedAuto: plant.stagedAuto,
    };
    if (def.id === "power" && count > 0)
      fleet = commitFleet(fleet, energy.stagedKind, count, plant.stagedAuto);
  }
  return { works: next, energy: fleet };
}

export function clearStaged(works: Works): Works {
  const next = {} as Works;
  for (const def of SERVICES) {
    const plant = asPlant(works[def.id]);
    next[def.id] = { plants: plant.plants, auto: plant.auto, staged: 0, stagedAuto: false };
  }
  return next;
}

export function plantLabels(works: Works, energy?: EnergyState | null): string[] {
  const labels: string[] = [];
  if (energy && energy.retire > 0 && retireTarget(energy)) labels.push("Oil plant closed");
  for (const def of SERVICES) {
    const plant = asPlant(works[def.id]);
    if (plant.staged <= 0) continue;
    if (def.id === "power" && energy) {
      const type = POWER_TYPES[energy.stagedKind];
      const what = plant.staged > 1 ? `${plant.staged} ${type.plural}` : type.name.toLowerCase();
      const label = plant.stagedAuto
        ? `Automated ${what}`
        : what.charAt(0).toUpperCase() + what.slice(1);
      labels.push(`${label} opened`);
      continue;
    }
    labels.push(
      plant.stagedAuto
        ? `Automated ${def.name.toLowerCase()} plant opened`
        : `${def.name} plant opened`,
    );
  }
  return labels;
}
