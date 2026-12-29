import { OPENING_OIL_MW, oilMw } from "../energy.ts";
import type { EnergyState } from "../energy.ts";
import { BASE_POP, HEAVY_CENSUS, HEAVY_SECTORS, SECTORS } from "./constants.ts";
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
  population?: number;
}): number {
  let activity = 0;
  for (const row of state.sectors) {
    if (HEAVY_SECTORS.has(row.id)) activity += row.employed + row.automatons * 0.5;
  }
  const census = heavyCensus();
  const pop =
    typeof state.population === "number" && Number.isFinite(state.population) && state.population > 0
      ? state.population
      : BASE_POP;
  // Oil term follows oil burned per resident vs the opening census (220 MW / 72,000 people),
  // with half-slope above the census baseline so adding oil plants visibly fouls the air
  // and retiring oil for solar/tidal cleans it.
  let oilTerm = 1;
  if (state.energy) {
    const idx = (oilMw(state.energy) / pop) / (OPENING_OIL_MW / BASE_POP);
    oilTerm = idx <= 1 ? idx : 1 + (idx - 1) * 0.5;
  }
  const band = asTaxBand(state.policies.taxHeavy);
  const factor = band === "high" ? 0.8 : band === "low" ? 1.12 : 1;
  // Uncollected waste piles up and fouls the air: 80% cover raises pollution about 12%.
  const waste = state.covers?.waste ?? 1;
  const trash = waste < 1 ? 1 + (1 - waste) * 0.6 : 1;
  return Math.round(100 * (0.7 * (activity / census) + 0.3 * oilTerm) * factor * trash);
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

/** Yearly stability from air quality: cleaner than the census helps up to +1.2, dirtier hurts up to -3.0. */
export function pollutionMood(pollution: number): number {
  return clamp((105 - pollution) * 0.03, -3.0, 1.2);
}

/** Yearly stability lost to newcomers still without work or a home, plus the first open years' strain. */
export function newcomerStrain(
  migration: MigrationState,
  population: number,
  gatesOpen: boolean,
  unemployment = 0,
  housingPressure = 1,
): number {
  const share = migration.newcomers / Math.max(1, population);
  const openYears = migration.openYears ?? 0;
  // Brief initial-adjustment bump when gates first open, fading cleanly over the first 3 open years.
  const early = !gatesOpen ? 0 : openYears <= 1 ? 1.5 : openYears === 2 ? 1.0 : openYears === 3 ? 0.5 : 0;
  // Ongoing newcomer strain scales with actual struggle: joblessness above 6% or housing crowding above 100%.
  const jobStruggle = clamp((unemployment - 0.06) / 0.08, 0, 1);
  const homeStruggle = clamp((housingPressure - 1) / 0.06, 0, 1);
  const struggle = clamp(jobStruggle + homeStruggle, 0, 1);
  return Math.min(3.5, share * 150) * struggle + early;
}
