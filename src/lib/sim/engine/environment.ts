import { oilShare } from "../energy.ts";
import type { EnergyState } from "../energy.ts";
import { HEAVY_CENSUS, HEAVY_SECTORS, SECTORS } from "./constants.ts";
import { clamp } from "./math.ts";
import { asTaxBand } from "./normalize.ts";
import type { MigrationState, Policies, ServiceCover } from "./types.ts";

/** Rent pain: stability lost a year once home prices run past 8% above the census. */
export function rentPain(price: number): number {
  return clamp((price - 106) * 0.15, 0, 5);
}

export function homePrice(state: { migration?: MigrationState }): number {
  return state.migration?.price ?? 100;
}

/**
 * Pollution index, 100 at the census: heavy industry (crews, and machines at half weight) plus the oil share of the grid.
 * A high heavy-industry tax cleans it up; a low one lets it grow.
 */
export function pollutionIndex(state: {
  sectors: readonly { id: string; employed: number; automatons: number }[];
  energy?: EnergyState | null;
  policies: Partial<Pick<Policies, "taxHeavy">>;
  covers?: Partial<ServiceCover> | null;
}): number {
  let activity = 0;
  for (const row of state.sectors) {
    if (HEAVY_SECTORS.has(row.id)) activity += row.employed + row.automatons * 0.5;
  }
  const census = heavyCensus();
  const oil = state.energy ? oilShare(state.energy) : 1;
  const band = asTaxBand(state.policies.taxHeavy);
  const factor = band === "high" ? 0.8 : band === "low" ? 1.12 : 1;
  // Uncollected waste piles up and fouls the air: 80% cover raises pollution about 12%.
  const waste = state.covers?.waste ?? 1;
  const trash = waste < 1 ? 1 + (1 - waste) * 0.6 : 1;
  return Math.round(100 * (0.7 * (activity / census) + 0.3 * oil) * factor * trash);
}

let heavyCensusCache = 0;

function heavyCensus(): number {
  if (heavyCensusCache > 0) return heavyCensusCache;
  const total = SECTORS.filter((sector) => HEAVY_SECTORS.has(sector.id)).reduce(
    (sum, sector) => sum + sector.baseSlots,
    0,
  );
  heavyCensusCache = total > 0 ? total : HEAVY_CENSUS;
  return heavyCensusCache;
}

/** Yearly stability from air quality: cleaner than the census helps a little, dirtier hurts. */
export function pollutionMood(pollution: number): number {
  return clamp((105 - pollution) * 0.03, -1.2, 1.2);
}

/** Yearly stability lost to newcomers still without work or a home, plus the first open years' strain. */
export function newcomerStrain(
  migration: MigrationState,
  population: number,
  gatesOpen: boolean,
): number {
  const share = migration.newcomers / Math.max(1, population);
  const early = gatesOpen && (migration.openYears ?? 0) <= 2 ? 1.5 : 0;
  return Math.min(3.5, share * 150) + early;
}
