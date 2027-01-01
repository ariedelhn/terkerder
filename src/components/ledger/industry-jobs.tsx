import { useState } from "react";
import { SECTORS, type Ledger, type SectorId } from "@/lib/sim/engine";
import { industrySeries } from "@/lib/sim/industry-charts";
import { formatInt } from "@/lib/sim/format";
import { IndustryJobsChart, IndustryLegend } from "./industry-chart";
import { cutbackNote } from "@/lib/sim/engine";
import { DemandBadge } from "./demand-badge";

export function IndustryJobsView({ ledger }: { ledger: Ledger }) {
  const [picked, setPicked] = useState<SectorId>("office");
  const [showAll, setShowAll] = useState(false);
  const sector = SECTORS.find((s) => s.id === picked) ?? SECTORS[0]!;
  const points = industrySeries(ledger, sector.id);
  const last = points.length > 0 ? points[points.length - 1]! : null;
  const first = points.length > 0 ? points[0]! : null;
  const cutNote = cutbackNote(ledger.cutback);
  const missing = last ? Math.max(0, last.expected - last.actual) : 0;
  const outputChange =
    last && first && first.output > 0 ? Math.round(((last.output - first.output) / first.output) * 100) : null;

  return (
    <div className="mt-3 min-w-0" data-testid="industry-jobs-view">
      <div className="-mx-4 flex gap-2 overflow-x-auto px-4" role="radiogroup" aria-label="Which industry to chart">
        {SECTORS.map((item) => {
          const selected = item.id === sector.id && !showAll;
          return (
            <button
              key={item.id}
              type="button"
              role="radio"
              aria-checked={selected}
              data-testid={`industry-pick-${item.id}`}
              className={`min-h-11 shrink-0 rounded-lg px-3 text-sm font-semibold ${selected ? "bg-accent text-accent-foreground" : "bg-elevated text-foreground"}`}
              onClick={() => {
                setPicked(item.id);
                setShowAll(false);
              }}
            >
              {item.name}
            </button>
          );
        })}
      </div>

      <div className="mt-3 hidden min-[600px]:block">
        <button
          type="button"
          aria-pressed={showAll}
          data-testid="industry-all-toggle"
          className={`min-h-11 rounded-lg px-3 text-sm font-semibold ${showAll ? "bg-accent text-accent-foreground" : "bg-elevated text-foreground"}`}
          onClick={() => setShowAll((v) => !v)}
        >
          {showAll ? "Back to one industry" : "Show all 10"}
        </button>
      </div>

      {showAll ? (
        <div className="mt-3 hidden grid-cols-2 gap-2 min-[600px]:grid" data-testid="industry-grid">
          {SECTORS.map((item) => {
            const rows = industrySeries(ledger, item.id);
            const end = rows.length > 0 ? rows[rows.length - 1]! : null;
            return (
              <button
                key={item.id}
                type="button"
                data-testid={`industry-grid-${item.id}`}
                className={`min-w-0 rounded-lg border px-2 py-2 text-left ${item.id === sector.id ? "border-accent/60 bg-elevated" : "border-border bg-background/40"}`}
                onClick={() => {
                  setPicked(item.id);
                  setShowAll(false);
                }}
              >
                <span className="flex items-baseline justify-between gap-1 text-xs">
                  <span className="truncate font-semibold">{item.name}</span>
                  {end ? <span className="shrink-0 tabular-nums text-subtle">{Math.round(end.automation * 100)}%</span> : null}
                </span>
                <span className="mt-1 flex">
                  <DemandBadge ledger={ledger} id={item.id} compact />
                </span>
                <IndustryJobsChart points={rows} size="mini" showOutput label={item.name} />
              </button>
            );
          })}
        </div>
      ) : null}

      <div className={showAll ? "min-[600px]:hidden" : ""}>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <h3 className="font-sans text-lg font-semibold" data-testid="industry-chart-title">
            {sector.name}
          </h3>
          <DemandBadge ledger={ledger} id={sector.id} />
        </div>
        {last ? (
          <p className="mt-1 text-sm tabular-nums text-muted-foreground" data-testid="industry-chart-summary">
            <span className="font-semibold text-danger">{formatInt(missing)}</span> fewer jobs than without
            automation · <span className="text-ok">{formatInt(last.expected)}</span> expected ·{" "}
            <span className="text-danger">{formatInt(last.actual)}</span> actual ·{" "}
            <span className="font-semibold text-foreground">{Math.round(last.automation * 100)}% automated</span>
            {outputChange != null ? (
              <>
                {" · output "}
                <span className="text-gold">
                  {outputChange > 0 ? "+" : outputChange < 0 ? "−" : ""}
                  {Math.abs(outputChange)}%
                </span>{" "}
                since year {first!.year}
              </>
            ) : null}
          </p>
        ) : (
          <p className="mt-1 text-sm text-muted-foreground">
            Expected jobs are what this industry would need if people did the machines' work.
          </p>
        )}
        <div className="mt-2">
          <IndustryLegend output />
        </div>
        <div className="mt-2 min-w-0">
          <IndustryJobsChart points={points} size="full" showOutput label={sector.name} />
        </div>
        {cutNote ? (
          <p className="mt-2 text-sm text-warn" data-testid="cutback-note">
            {cutNote}
          </p>
        ) : null}
        <p className="mt-2 text-sm text-muted-foreground">
          Green is the jobs this industry would have without automation. Red is the people it employs.
          Gold is its output, indexed to the first year shown (right axis).
        </p>
      </div>
    </div>
  );
}
