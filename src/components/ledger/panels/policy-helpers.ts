import type { Ledger, PublicHiring, SectorId } from "@/lib/sim/engine";

export function asHiring(value: unknown): PublicHiring {
  return value === "some" || value === "big" ? value : "off";
}

/** Workers machines and firms' AI have displaced, at today's city size. */
export function displacedWorkers(ledger: Ledger): number {
  return ledger.sectors.reduce((sum, sector) => sum + (sector.automatons ?? 0), 0);
}

/** Average yearly pay across health, education, and government. */
export function publicPay(ledger: Ledger): number {
  const ids: SectorId[] = ["health", "education", "government"];
  const rows = ledger.sectors.filter((sector) => ids.includes(sector.id));
  const people = rows.reduce((sum, sector) => sum + sector.employed, 0);
  if (people <= 0) return 42_000;
  return rows.reduce((sum, sector) => sum + sector.employed * sector.wage, 0) / people;
}
