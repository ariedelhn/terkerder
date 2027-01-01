import type { CultureLeisure, Homebuild, Ownership, Police, PublicHiring, TaxBand, WorksOffice } from "./types.ts";

/** Missing or damaged ownership falls back to firms so the books stay numeric. */
export function asOwnership(value: unknown): Ownership {
  return value === "city" || value === "citizens" || value === "firms" ? value : "firms";
}

export function asTaxBand(value: unknown, fallback: TaxBand = "mid"): TaxBand {
  return value === "low" || value === "mid" || value === "high" ? value : fallback;
}

export function asHomebuild(value: unknown): Homebuild {
  return value === "some" || value === "big" ? value : "off";
}

export function asCulture(value: unknown): CultureLeisure {
  return value === "some" || value === "big" ? value : "off";
}

export function asPublicHiring(value: unknown): PublicHiring {
  return value === "some" || value === "big" ? value : "off";
}

export function asPolice(value: unknown): Police {
  return value === "low" || value === "strong" ? value : "normal";
}

export function asWorksOffice(value: unknown): WorksOffice {
  return value === "expanded" || value === "major" ? value : "standard";
}

export function finiteOr(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}
