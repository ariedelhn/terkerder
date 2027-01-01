import { useState } from "react";
import type { PopulationDriverKey, YearMark } from "@/lib/sim/engine";
import { formatInt } from "@/lib/sim/format";

const LABELS: Record<PopulationDriverKey, string> = {
  births: "Births over deaths",
  jobs: "Jobs and wages",
  gates: "Border gates",
  taxes: "Tax on high incomes",
  stability: "Stability",
  qualityOfLife: "Quality of life",
  housing: "Homes",
  culture: "Culture & Leisure",
  publicHiring: "Public hiring",
  countryside: "Moved to the countryside",
  water: "Water shortage",
  world: "Wider migration trends",
  diminishing: "Diminishing returns as the city grows",
  limits: "Growth limits and rounding",
};

function signed(n: number): string {
  return `${n > 0 ? "+" : n < 0 ? "−" : ""}${formatInt(Math.abs(n))}`;
}

function Row({ label, value, max, muted }: { label: string; value: number; max: number; muted?: boolean }) {
  const positive = value > 0;
  const width = max > 0 ? Math.max(4, (Math.abs(value) / max) * 100) : 0;
  return (
    <li className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-2 gap-y-0.5 text-sm">
      <span className={`min-w-0 ${muted ? "text-subtle" : "text-foreground"}`}>{label}</span>
      <span
        className={`text-right font-semibold tabular-nums ${positive ? "text-ok" : value < 0 ? "text-danger" : "text-subtle"}`}
      >
        {signed(value)}
      </span>
      <span className="col-span-2 h-1.5 overflow-hidden rounded-full bg-elevated" aria-hidden="true">
        <span
          className={`block h-full rounded-full ${positive ? "bg-ok" : "bg-danger"} ${muted ? "opacity-60" : ""}`}
          style={{ width: `${width}%` }}
        />
      </span>
    </li>
  );
}

/** Charts tab, under the People chart: why the population moved in the selected year. */
export function PopulationMovedPanel({
  history,
  year,
  onYear,
}: {
  history: readonly YearMark[];
  year: number | null;
  onYear: (year: number | null) => void;
}) {
  const [showAll, setShowAll] = useState(false);
  const recorded = history.filter((mark) => mark.populationBreakdown != null);
  const years = history.map((mark) => mark.year);
  const latest = recorded.length > 0 ? recorded[recorded.length - 1]! : null;
  const chosen = year == null ? latest : (recorded.find((mark) => mark.year === year) ?? null);
  const shownYear = year ?? latest?.year ?? years[years.length - 1] ?? null;
  const index = shownYear == null ? -1 : years.indexOf(shownYear);
  const latestYear = years.length > 0 ? years[years.length - 1]! : null;

  const step = (delta: number) => {
    const next = years[index + delta];
    if (next == null) return;
    onYear(next === latestYear ? null : next);
  };

  const bd = chosen?.populationBreakdown ?? null;
  const parts = bd ? [...bd.parts].sort((a, b) => Math.abs(b.value) - Math.abs(a.value)) : [];
  const arrived = parts.filter((p) => p.value > 0);
  const left = parts.filter((p) => p.value < 0);
  const max = parts.reduce((m, p) => Math.max(m, Math.abs(p.value)), 0);
  const limit = showAll ? parts.length : 4;
  const change = bd ? bd.to - bd.from : 0;

  return (
    <div
      className="mt-4 min-w-0 rounded-lg border border-border bg-elevated/40 px-3 py-3"
      data-testid="population-moved"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-sans text-sm font-medium text-muted-foreground">Why population moved</h3>
        <div className="flex items-center gap-1" role="group" aria-label="Pick a year">
          <button
            type="button"
            className="min-h-11 min-w-11 rounded-lg bg-elevated px-2 text-sm font-semibold disabled:opacity-40"
            onClick={() => step(-1)}
            disabled={index <= 0}
            aria-label="Previous year"
          >
            ‹
          </button>
          <span className="min-w-16 text-center text-sm font-semibold tabular-nums" data-testid="population-moved-year">
            Year {shownYear ?? "–"}
          </span>
          <button
            type="button"
            className="min-h-11 min-w-11 rounded-lg bg-elevated px-2 text-sm font-semibold disabled:opacity-40"
            onClick={() => step(1)}
            disabled={index < 0 || index >= years.length - 1}
            aria-label="Next year"
          >
            ›
          </button>
          {year != null && year !== latestYear ? (
            <button
              type="button"
              className="min-h-11 rounded-lg bg-elevated px-3 text-sm font-semibold"
              onClick={() => onYear(null)}
            >
              Latest
            </button>
          ) : null}
        </div>
      </div>

      {!bd ? (
        <p className="mt-2 text-sm text-muted-foreground" data-testid="population-moved-empty">
          {recorded.length === 0
            ? "No breakdown recorded yet. It starts with the next year you close."
            : `No breakdown recorded for Year ${shownYear}.`}
        </p>
      ) : (
        <>
          <p className="mt-1 font-sans text-2xl font-semibold tabular-nums" data-testid="population-moved-change">
            <span className={change > 0 ? "text-ok" : change < 0 ? "text-danger" : ""}>{signed(change)}</span>
            <span className="text-base font-medium text-muted-foreground">
              {" "}
              · people {formatInt(bd.from)} → {formatInt(bd.to)}
            </span>
          </p>
          <div className="why-split mt-3 grid gap-3">
            <div className="min-w-0">
              <p className="text-xs font-medium uppercase tracking-wide text-subtle">Arrived or born</p>
              {arrived.length > 0 ? (
                <ul className="mt-1 flex flex-col gap-1.5" data-testid="population-moved-in">
                  {arrived.slice(0, limit).map((p) => (
                    <Row key={p.key} label={LABELS[p.key] ?? p.key} value={p.value} max={max} muted={p.key === "limits"} />
                  ))}
                </ul>
              ) : (
                <p className="mt-1 text-sm text-subtle">Nobody was drawn in this year.</p>
              )}
            </div>
            <div className="min-w-0">
              <p className="text-xs font-medium uppercase tracking-wide text-subtle">Left</p>
              {left.length > 0 ? (
                <ul className="mt-1 flex flex-col gap-1.5" data-testid="population-moved-out">
                  {left.slice(0, limit).map((p) => (
                    <Row key={p.key} label={LABELS[p.key] ?? p.key} value={p.value} max={max} muted={p.key === "limits" || p.key === "diminishing"} />
                  ))}
                </ul>
              ) : (
                <p className="mt-1 text-sm text-subtle">Nobody left this year.</p>
              )}
            </div>
          </div>
          {arrived.length > 4 || left.length > 4 || showAll ? (
            <button
              type="button"
              className="mt-2 min-h-11 rounded-lg bg-elevated px-3 text-sm font-semibold"
              onClick={() => setShowAll((v) => !v)}
            >
              {showAll ? "Show top only" : "Show all"}
            </button>
          ) : null}
        </>
      )}
      <p className="mt-2 text-xs text-subtle">
        Tap a year on the People chart, or step with ‹ ›, to see why the population moved that year.
        {recorded.length > 0 && recorded[0]!.year > 2 ? ` The breakdown starts in Year ${recorded[0]!.year}.` : ""}
      </p>
    </div>
  );
}
