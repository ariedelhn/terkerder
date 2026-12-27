import { JOB_ELASTICITY, PRICE_CENSUS, SECTORS } from "./constants.ts";
import { clampNum, peopleScale } from "./math.ts";
import type { DemandBook, DemandYear, SectorId, SectorSnap } from "./types.ts";

/**
 * Demand curves (roadmap #4).
 *
 * Everything machines make used to count as sold at full price. Now each sector's supply is checked
 * against what the city can actually buy:
 *  - Need: what the sector would produce for this population with no automation, plus a little headroom.
 *  - Spending power: last year's real household income per resident (wages + stipend + dividends)
 *    against the census. Last year, so profit -> dividend -> spending -> profit cannot loop in one year.
 *  - Surplus above local demand can be exported up to a per-sector cap at a discount; the rest is unsold.
 *  - City-funded services (government, health, education, law) never sell or export surplus.
 * All quantities are worker-years of goods, the same units the profit formula uses.
 */

/** Real household income per resident at the opening census (wage bill / 72,000). */
export const DEMAND_CENSUS_INCOME = 23_680;

/** Local demand covers normal output plus this much slack, so ordinary ups and downs all sell. */
export const DEMAND_HEADROOM = 1.6;

export const SPEND_POWER_MIN = 0.4;
export const SPEND_POWER_MAX = 1.35;

/** Profit multiplier from prices running ahead of wages is capped here (stops the dividend spiral). */
export const PRICE_WAGE_PROFIT_CAP = 1.5;

/**
 * Cost saved by automated city services, in worker-years of pay per machine, capped by the
 * machine surplus that was not counted as output. Keeps public modernization from becoming fake profit.
 */
export const CIVIC_SAVE_PER_MACHINE = 2.5;

/** Inflation cut per share of output left unsold (glut cooling), at most 8 points. */
export const GLUT_COOLING = 0.1;

/** Mild discount on local sales when a private sector is flooded: (demand / supply) ^ this, floored. */
export const GLUT_ELASTICITY = 0.25;
export const GLUT_MARGIN_FLOOR = 0.8;

type DemandModel = {
  /** How strongly local demand follows spending power (0 = fixed need, 1 = one for one). */
  incomeElasticity: number;
  /** Exports allowed, as a share of local demand. */
  exportCap: number;
  /** Export price as a share of the local price. */
  exportPrice: number;
  /** City-funded service: surplus is never sold or exported. */
  civic: boolean;
};

export const DEMAND_MODEL: Record<SectorId, DemandModel> = {
  housing: { incomeElasticity: 0.3, exportCap: 0, exportPrice: 0.6, civic: false },
  transport: { incomeElasticity: 0.6, exportCap: 0.2, exportPrice: 0.6, civic: false },
  food: { incomeElasticity: 0.3, exportCap: 0.15, exportPrice: 0.6, civic: false },
  energy: { incomeElasticity: 0.3, exportCap: 0.15, exportPrice: 0.6, civic: false },
  services: { incomeElasticity: 0.6, exportCap: 0.05, exportPrice: 0.6, civic: false },
  office: { incomeElasticity: 1.0, exportCap: 0.5, exportPrice: 0.65, civic: false },
  government: { incomeElasticity: 0, exportCap: 0, exportPrice: 0, civic: true },
  health: { incomeElasticity: 0, exportCap: 0, exportPrice: 0, civic: true },
  education: { incomeElasticity: 0, exportCap: 0, exportPrice: 0, civic: true },
  law: { incomeElasticity: 0, exportCap: 0, exportPrice: 0, civic: true },
};

function finite(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

/** Normal demand before any pressure: everything sold, spending power at the census. */
export function normalDemand(): DemandBook {
  return {
    spendPower: 1,
    soldShare: 1,
    unitsSold: 1,
    householdIncome: DEMAND_CENSUS_INCOME,
    sectors: SECTORS.map((sector) => ({
      id: sector.id,
      supply: 0,
      demand: 0,
      soldLocal: 0,
      exported: 0,
      unsold: 0,
      realized: 0,
      soldShare: 1,
    })),
  };
}

/** Read a saved demand book; anything missing or damaged reads as normal (100% sold). */
export function asDemand(raw: unknown): DemandBook {
  const base = normalDemand();
  if (typeof raw !== "object" || raw === null) return base;
  const row = raw as Record<string, unknown>;
  const sectors = Array.isArray(row.sectors) ? row.sectors : [];
  return {
    spendPower: clampNum(finite(row.spendPower, 1), SPEND_POWER_MIN, SPEND_POWER_MAX),
    soldShare: clampNum(finite(row.soldShare, 1), 0, 1),
    unitsSold: clampNum(finite(row.unitsSold, 1), 0, 1),
    householdIncome: Math.max(0, finite(row.householdIncome, DEMAND_CENSUS_INCOME)),
    sectors: base.sectors.map((fallback, index) => {
      const list = sectors as unknown[];
      const named = list.find(
        (item) => typeof item === "object" && item !== null && (item as { id?: unknown }).id === fallback.id,
      );
      const pick = named ?? list[index];
      if (typeof pick !== "object" || pick === null) return fallback;
      const saved = pick as Record<string, unknown>;
      return {
        id: fallback.id,
        supply: Math.max(0, finite(saved.supply, 0)),
        demand: Math.max(0, finite(saved.demand, 0)),
        soldLocal: Math.max(0, finite(saved.soldLocal, 0)),
        exported: Math.max(0, finite(saved.exported, 0)),
        unsold: Math.max(0, finite(saved.unsold, 0)),
        realized: Math.max(0, finite(saved.realized, 0)),
        soldShare: clampNum(finite(saved.soldShare, 1), 0, 1),
      };
    }),
  };
}

const round3 = (n: unknown, fallback: number) => Math.round(clampNum(finite(n, fallback), 0, 10) * 1000) / 1000;

/** Compact yearly record for charts: [spendingPower, soldShare, unitsSold, ...soldShare per sector]. */
export function demandYear(book: DemandBook): DemandYear {
  return [
    round3(book.spendPower, 1),
    round3(book.soldShare, 1),
    round3(book.unitsSold, 1),
    ...SECTORS.map((sector) => round3(book.sectors.find((row) => row.id === sector.id)?.soldShare, 1)),
  ];
}

/** A saved yearly demand record, or undefined when the year predates demand curves. */
export function asDemandYear(raw: unknown): DemandYear | undefined {
  if (!Array.isArray(raw) || raw.length < 3) return undefined;
  const out: number[] = [round3(raw[0], 1), round3(raw[1], 1), round3(raw[2], 1)];
  for (let i = 0; i < SECTORS.length; i += 1) out.push(round3(raw[3 + i], 1));
  return out as DemandYear;
}

/** Household income in a closed year: wages + stipend + city dividend + firm-paid dividend. */
export function householdIncome(input: {
  sectors: readonly SectorSnap[];
  spend?: { stipend?: number; dividend?: number } | null;
  firmPaid?: { dividend?: number } | null;
}): number {
  const wages = input.sectors.reduce(
    (sum, sector) => sum + Math.max(0, finite(sector.employed, 0)) * Math.max(0, finite(sector.wage, 0)),
    0,
  );
  return (
    wages +
    Math.max(0, finite(input.spend?.stipend, 0)) +
    Math.max(0, finite(input.spend?.dividend, 0)) +
    Math.max(0, finite(input.firmPaid?.dividend, 0))
  );
}

/** Spending power from last year's books: real household income per resident vs the census. */
export function spendingPower(
  prev:
    | {
        sectors: readonly SectorSnap[];
        spend?: { stipend?: number; dividend?: number } | null;
        firmPaid?: { dividend?: number } | null;
        priceIndex?: number;
        population: number;
      }
    | null
    | undefined,
): number {
  if (!prev || !Array.isArray(prev.sectors) || prev.sectors.length === 0) return 1;
  const cola = Math.max(0.1, finite(prev.priceIndex, PRICE_CENSUS) / PRICE_CENSUS);
  const pop = Math.max(1, finite(prev.population, 1));
  const perPerson = householdIncome(prev) / cola / pop;
  if (!Number.isFinite(perPerson) || perPerson <= 0) return 1;
  return clampNum(perPerson / DEMAND_CENSUS_INCOME, SPEND_POWER_MIN, SPEND_POWER_MAX);
}

export type DemandSectorInput = {
  id: SectorId;
  /** Worker-years produced this year (people + machines), after protest cuts. */
  supply: number;
  /** People employed in the sector. */
  humans?: number;
  /** Machines working in the sector. */
  machines?: number;
};

/** Price multiplier on profit, capped so a price/wage gap cannot inflate profit without limit. */
export function profitPriceFactor(priceIndex: number, wageScale: number): number {
  const price = finite(priceIndex, PRICE_CENSUS);
  const wages = Math.max(finite(wageScale, 1), 0.2);
  const ratio = price / (PRICE_CENSUS * wages);
  if (!Number.isFinite(ratio) || ratio <= 0) return 1;
  return Math.min(ratio, PRICE_WAGE_PROFIT_CAP);
}

/** Check each sector's supply against local demand and exports. */
export function computeDemand(input: {
  sectors: readonly DemandSectorInput[];
  population: number;
  spendPower: number;
  householdIncome?: number;
}): DemandBook {
  const pop = Math.max(1, finite(input.population, 1));
  const power = clampNum(finite(input.spendPower, 1), SPEND_POWER_MIN, SPEND_POWER_MAX);
  let supplyAll = 0;
  let realizedAll = 0;
  let unitsAll = 0;
  const sectors = SECTORS.map((def) => {
    const model = DEMAND_MODEL[def.id];
    const found = input.sectors.find((row) => row.id === def.id);
    const supply = Math.max(0, finite(found?.supply, 0));
    const need = def.baseSlots * peopleScale(pop, JOB_ELASTICITY[def.id]) * DEMAND_HEADROOM;
    const demand = Math.max(0, need * Math.pow(power, model.incomeElasticity));
    let soldLocal: number;
    let exported: number;
    let unsold: number;
    let realized: number;
    let soldShare: number;
    if (model.civic) {
      // City-funded services are not sold on a market: people doing public work, and public jobs added on
      // purpose, always count. Only the extra output of machines beyond the worker each one replaced is
      // surplus, and that surplus saves cost instead of becoming profit.
      const humans = Math.max(0, finite(found?.humans, supply));
      const machines = Math.max(0, finite(found?.machines, 0));
      const staffed = Math.min(supply, humans + machines);
      realized = Math.min(supply, Math.max(staffed, Math.min(supply, demand)));
      soldLocal = realized;
      exported = 0;
      unsold = Math.max(0, supply - realized);
      soldShare = supply > 0 ? clampNum(realized / supply, 0, 1) : 1;
    } else {
      soldLocal = Math.min(supply, demand);
      const surplus = Math.max(0, supply - soldLocal);
      exported = Math.min(surplus, model.exportCap * demand);
      unsold = Math.max(0, surplus - exported);
      const flooded = supply > demand && demand > 0;
      const margin = flooded ? clampNum(Math.pow(demand / supply, GLUT_ELASTICITY), GLUT_MARGIN_FLOOR, 1) : 1;
      realized = Math.min(supply, soldLocal * margin + exported * model.exportPrice);
      soldShare = supply > 0 ? clampNum(realized / supply, 0, 1) : 1;
    }
    supplyAll += supply;
    realizedAll += realized;
    unitsAll += soldLocal + exported;
    return { id: def.id, supply, demand, soldLocal, exported, unsold, realized, soldShare };
  });
  return {
    spendPower: power,
    soldShare: supplyAll > 0 ? clampNum(realizedAll / supplyAll, 0, 1) : 1,
    unitsSold: supplyAll > 0 ? clampNum(unitsAll / supplyAll, 0, 1) : 1,
    householdIncome: Math.max(0, finite(input.householdIncome, DEMAND_CENSUS_INCOME)),
    sectors,
  };
}

/** Worker-years that earn revenue, summed over sectors (replaces raw output in the profit formula). */
export function realizedUnits(book: DemandBook): number {
  return book.sectors.reduce((sum, row) => sum + Math.max(0, finite(row.realized, 0)), 0);
}
