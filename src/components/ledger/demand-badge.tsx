import type { Ledger, SectorId } from "@/lib/sim/engine";
import { demandBadge, demandOf } from "@/lib/sim/demand-view";

const TONE: Record<string, string> = {
  ok: "bg-ok/15 text-ok",
  warn: "bg-warn/15 text-warn",
  bad: "bg-danger/15 text-danger",
  civic: "bg-water/15 text-water",
};

/** "Sold %" badge for private industries; city services show a cost-saver label instead. */
export function DemandBadge({ ledger, id, compact = false }: { ledger: Ledger; id: SectorId; compact?: boolean }) {
  const badge = demandBadge(demandOf(ledger), id, ledger.cutback);
  return (
    <span
      className={"inline-flex max-w-full items-center rounded px-1.5 py-0.5 text-left font-semibold tabular-nums " + (compact ? "text-[11px]" : "text-xs") + " " + TONE[badge.tone]}
      data-testid={"sold-badge-" + id}
      data-tone={badge.tone}
      title={badge.title}
    >
      <span className="whitespace-normal break-words">{badge.text}</span>
    </span>
  );
}
