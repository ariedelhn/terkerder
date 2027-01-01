import { useState } from "react";
import { cutbackNote, type CutbackBook, type YearMark } from "@/lib/sim/engine";
import { formatInt } from "@/lib/sim/format";
import {
  WHY_TOP_COUNT,
  breakdownYears,
  formatPoints1,
  whyMoved,
  type WhyRow,
} from "@/lib/sim/kpi-view";

function Bar({ row, max }: { row: WhyRow; max: number }) {
  const positive = row.value > 0;
  const width = max > 0 ? Math.max(4, (Math.abs(row.value) / max) * 100) : 0;
  return (
    <li
      className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-2 gap-y-0.5 text-sm"
      data-testid={`why-row-${row.key}`}
    >
      <span
        className={`min-w-0 truncate ${row.key === "small" ? "text-subtle" : "text-foreground"}`}
      >
        {row.label}
      </span>
      <span
        className={`text-right font-semibold tabular-nums ${positive ? "text-ok" : row.value < 0 ? "text-danger" : "text-subtle"}`}
      >
        {formatPoints1(row.value)}
      </span>
      <span
        className="col-span-2 h-1.5 overflow-hidden rounded-full bg-elevated"
        aria-hidden="true"
      >
        <span
          className={`block h-full rounded-full ${positive ? "bg-ok" : "bg-danger"} ${row.key === "small" ? "opacity-60" : ""}`}
          style={{ width: `${width}%` }}
        />
      </span>
    </li>
  );
}

/** Charts tab, under the Stability chart: why stability moved in the selected year. */
export function WhyMovedPanel({
  history,
  year,
  onYear,
  cutback,
}: {
  /** Latest firm output adjustment, shown as a note for the latest year. */
  cutback?: CutbackBook | null;
  history: readonly YearMark[];
  /** Selected year, or null for the latest. */
  year: number | null;
  onYear: (year: number | null) => void;
}) {
  const [showAll, setShowAll] = useState(false);
  const view = whyMoved(history, year);
  const years = history.map((mark) => mark.year);
  const shownYear = view.year ?? years[years.length - 1] ?? null;
  const index = shownYear == null ? -1 : years.indexOf(shownYear);
  const recorded = breakdownYears(history);
  const latestYear = years.length > 0 ? years[years.length - 1]! : null;

  const step = (delta: number) => {
    const next = years[index + delta];
    if (next == null) return;
    onYear(next === latestYear ? null : next);
  };

  // Integer rounding (within half a point) is not a cap, so it is not listed.
  const clampShown =
    view.kind === "data" && view.clamp && view.clamp.kind !== "rounding" ? view.clamp : null;
  const rows =
    view.kind === "data" ? [...view.helps, ...view.hurts, ...(view.small ? [view.small] : [])] : [];
  const max = rows.reduce((m, row) => Math.max(m, Math.abs(row.value)), 0);
  const helps =
    view.kind === "data" ? (showAll ? view.helps : view.helps.slice(0, WHY_TOP_COUNT)) : [];
  const hurts =
    view.kind === "data" ? (showAll ? view.hurts : view.hurts.slice(0, WHY_TOP_COUNT)) : [];
  const hidden =
    view.kind === "data"
      ? Math.max(0, view.helps.length - WHY_TOP_COUNT) +
        Math.max(0, view.hurts.length - WHY_TOP_COUNT)
      : 0;

  return (
    <div
      className="mt-4 min-w-0 rounded-lg border border-border bg-elevated/40 px-3 py-3"
      data-testid="why-moved"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-sans text-sm font-medium text-muted-foreground">Why it moved</h3>
        <div className="flex items-center gap-1" role="group" aria-label="Pick a year">
          <button
            type="button"
            className="min-h-11 min-w-11 rounded-lg bg-elevated px-2 text-sm font-semibold disabled:opacity-40"
            onClick={() => step(-1)}
            disabled={index <= 0}
            aria-label="Previous year"
            data-testid="why-prev"
          >
            ‹
          </button>
          <span
            className="min-w-16 text-center text-sm font-semibold tabular-nums"
            data-testid="why-year"
          >
            Year {shownYear ?? "–"}
          </span>
          <button
            type="button"
            className="min-h-11 min-w-11 rounded-lg bg-elevated px-2 text-sm font-semibold disabled:opacity-40"
            onClick={() => step(1)}
            disabled={index < 0 || index >= years.length - 1}
            aria-label="Next year"
            data-testid="why-next"
          >
            ›
          </button>
          {year != null && year !== latestYear ? (
            <button
              type="button"
              className="min-h-11 rounded-lg bg-elevated px-3 text-sm font-semibold"
              onClick={() => onYear(null)}
              data-testid="why-latest"
            >
              Latest
            </button>
          ) : null}
        </div>
      </div>

      {view.kind === "empty" ? (
        <p className="mt-2 text-sm text-muted-foreground" data-testid="why-empty">
          {view.message}
        </p>
      ) : (
        <>
          <p
            className="mt-1 font-sans text-2xl font-semibold tabular-nums"
            data-testid="why-change"
          >
            <span className={view.change > 0 ? "text-ok" : view.change < 0 ? "text-danger" : ""}>
              {formatPoints1(view.change)}
            </span>
            <span className="text-base font-medium text-muted-foreground">
              {" "}
              · stability {Math.round(view.from)} → {Math.round(view.to)}
            </span>
          </p>
          <div className="why-split mt-3 grid gap-3">
            <div className="min-w-0">
              <p className="text-xs font-medium uppercase tracking-wide text-subtle">Helped</p>
              {helps.length > 0 ? (
                <ul className="mt-1 flex flex-col gap-1.5" data-testid="why-helps">
                  {helps.map((row) => (
                    <Bar key={row.key} row={row} max={max} />
                  ))}
                </ul>
              ) : (
                <p className="mt-1 text-sm text-subtle">Nothing helped this year.</p>
              )}
            </div>
            <div className="min-w-0">
              <p className="text-xs font-medium uppercase tracking-wide text-subtle">Hurt</p>
              {hurts.length > 0 ? (
                <ul className="mt-1 flex flex-col gap-1.5" data-testid="why-hurts">
                  {hurts.map((row) => (
                    <Bar key={row.key} row={row} max={max} />
                  ))}
                </ul>
              ) : (
                <p className="mt-1 text-sm text-subtle">Nothing hurt this year.</p>
              )}
            </div>
          </div>
          {hidden > 0 || showAll ? (
            <button
              type="button"
              className="mt-2 min-h-11 rounded-lg bg-elevated px-3 text-sm font-semibold"
              onClick={() => setShowAll((value) => !value)}
              data-testid="why-show-all"
            >
              {showAll ? "Show top only" : `Show all (${hidden} more)`}
            </button>
          ) : null}
          {view.small || clampShown ? (
            <ul
              className="mt-3 flex flex-col gap-1 border-t border-border pt-2 text-sm"
              data-testid="why-adjustments"
            >
              {view.small ? (
                <li className="flex items-center justify-between gap-2" data-testid="why-small">
                  <span className="text-subtle">{view.small.label}</span>
                  <span className="font-semibold tabular-nums text-subtle">
                    {formatPoints1(view.small.value)}
                  </span>
                </li>
              ) : null}
              {clampShown ? (
                <li
                  className="flex items-center justify-between gap-2"
                  data-testid="why-clamp"
                  data-kind={clampShown.kind}
                >
                  <span className="text-muted-foreground">{clampShown.label}</span>
                  <span className="font-semibold tabular-nums text-muted-foreground">
                    {formatPoints1(clampShown.value)}
                  </span>
                </li>
              ) : null}
            </ul>
          ) : null}
        </>
      )}
      {(() => {
        const mark = history.find((m) => m.year === shownYear);
        if (!mark || mark.livingBasket == null || mark.joblessSupport == null || !(mark.livingBasket > 0)) return null;
        const share = Math.round((mark.joblessSupport / mark.livingBasket) * 100);
        const over = mark.joblessSupport > mark.livingBasket * 1.001;
        return (
          <p className="mt-2 text-sm text-muted-foreground" data-testid="why-cost-of-living">
            Cost of living {formatInt(mark.livingBasket)} per person. A jobless person got{" "}
            {formatInt(mark.joblessSupport)} in stipend and dividend ({share}%).{" "}
            {over
              ? "That is above the cost of living: no extra stability, and prices rise faster."
              : share < 50
                ? "That falls well short, so joblessness hurts stability more."
                : "Support softens the pain of joblessness."}
          </p>
        );
      })()}
      {(() => {
        const note = cutbackNote(cutback);
        if (!note || (year != null && year !== latestYear)) return null;
        return (
          <p className="mt-2 text-sm text-muted-foreground" data-testid="why-cutback">
            {note} Lost jobs show up above under Unemployment.
          </p>
        );
      })()}
      <p className="mt-2 text-xs text-subtle">
        Tap a year on the Stability chart, or step with ‹ ›, to see why it moved that year.
        {recorded.length > 0 && recorded.length < history.filter((mark) => mark.year > 1).length
          ? ` The breakdown starts in Year ${recorded[0]}.`
          : ""}
      </p>
    </div>
  );
}
