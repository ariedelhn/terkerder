import { formatInt } from "@/lib/sim/format";

export function formatService(n: number, unit: string): string {
  if (unit === "ML") return `${n.toFixed(1)} ML`;
  return `${formatInt(n)} ${unit}`;
}
