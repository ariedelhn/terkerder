import { useState } from "react";
import {
  CartesianGrid,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type { Bracket, Ledger } from "@/lib/sim/engine";
import { formatInt } from "@/lib/sim/format";
import {
  HOUSING_AVAIL_CAP,
  HOUSING_BRACKET_COLOR,
  HOUSING_BRACKET_TEXT,
  HOUSING_VIEW_ORDER,
  availabilityAxisTop,
  formatAvailabilityActual,
  housingAvailabilityRows,
  housingBracketLabel,
  housingHistoryState,
  housingSupplyRows,
  housingTableRows,
  type HousingAvailRow,
} from "@/lib/sim/housing-view";

type TipItem = {
  dataKey?: string | number;
  value?: number | string;
  payload?: Record<string, unknown>;
};

const tipBox = "rounded-lg border border-border bg-elevated px-3 py-2 text-sm text-foreground";

function AvailabilityTip({
  active,
  payload,
  label,
}: {
  active?: boolean;
  payload?: TipItem[];
  label?: string | number;
}) {
  if (!active || !payload?.length) return null;
  const row = payload[0]?.payload as HousingAvailRow | undefined;
  if (!row) return null;
  return (
    <div className={tipBox}>
      <p className="font-medium">Year {label}</p>
      {HOUSING_VIEW_ORDER.map((bracket) => {
        const actual = row[`${bracket}Actual` as const];
        return (
          <p key={bracket} className={`tabular-nums ${HOUSING_BRACKET_TEXT[bracket]}`}>
            {housingBracketLabel(bracket)} {formatAvailabilityActual(actual)}
            {actual > HOUSING_AVAIL_CAP ? (
              <span className="text-subtle"> (drawn at {HOUSING_AVAIL_CAP}%)</span>
            ) : null}
          </p>
        );
      })}
    </div>
  );
}

function SupplyTip({
  active,
  payload,
  label,
  bracket,
}: {
  active?: boolean;
  payload?: TipItem[];
  label?: string | number;
  bracket: Bracket;
}) {
  if (!active || !payload?.length) return null;
  const available = payload.find((item) => item.dataKey === "available")?.value;
  const demand = payload.find((item) => item.dataKey === "demand")?.value;
  return (
    <div className={tipBox}>
      <p className="font-medium">
        Year {label} · {housingBracketLabel(bracket)}
      </p>
      {typeof available === "number" ? (
        <p className={`tabular-nums ${HOUSING_BRACKET_TEXT[bracket]}`}>
          Homes available {formatInt(available)}
        </p>
      ) : null}
      {typeof demand === "number" ? (
        <p className="tabular-nums">People needing one {formatInt(demand)}</p>
      ) : null}
      {typeof available === "number" && typeof demand === "number" ? (
        <p className={`tabular-nums ${available < demand ? "text-danger" : "text-subtle"}`}>
          {available < demand
            ? `Short by ${formatInt(demand - available)}`
            : `Spare ${formatInt(available - demand)}`}
        </p>
      ) : null}
    </div>
  );
}

function HousingTable({ ledger }: { ledger: Ledger }) {
  const rows = housingTableRows(ledger);
  return (
    <div className="min-w-0" data-testid="housing-bracket-table">
      <h3 className="font-sans text-sm font-medium text-muted-foreground">
        This year · Year {ledger.year}
      </h3>
      <table className="mt-2 w-full table-fixed text-sm tabular-nums">
        <colgroup>
          <col className="w-[30%]" />
          <col className="w-[19%]" />
          <col className="w-[19%]" />
          <col className="w-[17%]" />
          <col className="w-[15%]" />
        </colgroup>
        <thead>
          <tr className="text-xs text-subtle">
            <th scope="col" className="pb-1 text-left font-medium">
              Bracket
            </th>
            <th scope="col" className="pb-1 text-right font-medium">
              Demand
            </th>
            <th scope="col" className="pb-1 text-right font-medium">
              Available
            </th>
            <th scope="col" className="pb-1 text-right font-medium">
              Avail. %
            </th>
            <th scope="col" className="pb-1 text-right font-medium">
              Short
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr
              key={row.bracket}
              className="border-t border-border"
              data-testid={`housing-row-${row.bracket}`}
            >
              <th
                scope="row"
                className={`py-1.5 text-left font-semibold ${HOUSING_BRACKET_TEXT[row.bracket]}`}
              >
                {row.label}
              </th>
              <td className="py-1.5 text-right">{formatInt(row.demand)}</td>
              <td className="py-1.5 text-right">{formatInt(row.available)}</td>
              <td
                className={`py-1.5 text-right font-semibold ${row.availability < 100 ? "text-danger" : ""}`}
              >
                {formatAvailabilityActual(row.availability)}
              </td>
              <td className={`py-1.5 text-right ${row.short > 0 ? "text-danger" : "text-subtle"}`}>
                {row.short > 0 ? formatInt(row.short) : "–"}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="mt-2 text-xs text-subtle">
        Demand is people who need a home; newcomers still settling count with Low income. Available
        is homes left for that bracket after higher-income households are housed (city home building
        reserves half its new homes for Low income). Below 100% means a shortage.
      </p>
    </div>
  );
}

/** Charts tab: housing availability by wealth bracket, and supply vs demand for one bracket. */
export function HousingBracketView({
  ledger,
  mounted,
  quiet,
}: {
  ledger: Ledger;
  mounted: boolean;
  quiet: boolean;
}) {
  const [view, setView] = useState<"availability" | "supply">("availability");
  const [picked, setPicked] = useState<Bracket>("poor");
  const history = ledger.history ?? [];
  const state = housingHistoryState(history);
  const availRows = housingAvailabilityRows(history);
  const supplyRows = housingSupplyRows(history, picked);
  const table = housingTableRows(ledger);
  const tightest = [...table].sort((a, b) => a.availability - b.availability)[0]!;
  const top = availabilityAxisTop(availRows);
  const supplyMax = supplyRows.reduce((max, row) => Math.max(max, row.available, row.demand), 0);
  const supplyMin = supplyRows.reduce(
    (min, row) => Math.min(min, row.available, row.demand),
    supplyMax,
  );
  // Zoom to the bracket's own range so a small shortage between the two lines stays visible.
  const supplyStep = supplyMax > 20000 ? 1000 : 500;
  const supplySpan = Math.max(supplyMax - supplyMin, supplyMax * 0.1, supplyStep);
  const supplyTop = Math.max(
    supplyStep,
    Math.ceil((supplyMax + supplySpan * 0.25) / supplyStep) * supplyStep,
  );
  const supplyBottom = Math.max(
    0,
    Math.floor((supplyMin - supplySpan * 0.35) / supplyStep) * supplyStep,
  );
  const pickedColor = HOUSING_BRACKET_COLOR[picked];

  return (
    <div className="mt-3 min-w-0" data-testid="housing-bracket-view">
      <p
        className="font-sans text-2xl font-semibold tabular-nums"
        data-testid="housing-bracket-value"
      >
        {HOUSING_VIEW_ORDER.map((bracket, index) => {
          const row = table.find((item) => item.bracket === bracket)!;
          return (
            <span key={bracket}>
              {index > 0 ? <span className="text-muted-foreground"> / </span> : null}
              <span
                className={row.availability < 100 ? "text-danger" : HOUSING_BRACKET_TEXT[bracket]}
              >
                {formatAvailabilityActual(row.availability)}
              </span>
            </span>
          );
        })}
        <span className="text-base font-medium text-muted-foreground">
          {" "}
          high / middle / low income
        </span>
      </p>
      <p className="mt-2 text-sm text-muted-foreground" data-testid="housing-bracket-note">
        {view === "availability"
          ? `Homes each bracket can get, as a share of the people in it who need one. The dotted line is 100%: enough homes. Higher-income households claim market homes first, so Low income feels a shortage first. Lines above ${HOUSING_AVAIL_CAP}% are drawn at ${HOUSING_AVAIL_CAP}%; hover or tap a year to see the real figure.`
          : `Homes available to ${housingBracketLabel(picked).toLowerCase()} households, against the people in that bracket who need one. When the colored line falls below the dashed line, that bracket is short.`}
        {tightest.availability < 100
          ? ` Right now ${tightest.label} households are the tightest, at ${formatAvailabilityActual(tightest.availability)}.`
          : " Right now every bracket has enough homes."}
      </p>

      <div
        className="mt-3 grid grid-cols-2 gap-2"
        role="radiogroup"
        aria-label="Housing chart view"
      >
        {(
          [
            ["availability", "Availability %"],
            ["supply", "Supply vs. demand"],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            role="radio"
            aria-checked={view === id}
            data-testid={`housing-view-${id}`}
            className={`min-h-11 rounded-lg px-3 text-sm font-semibold ${view === id ? "bg-accent text-accent-foreground" : "bg-elevated text-foreground"}`}
            onClick={() => setView(id)}
          >
            {label}
          </button>
        ))}
      </div>

      {view === "supply" ? (
        <div
          className="mt-2 flex gap-2 overflow-x-auto"
          role="radiogroup"
          aria-label="Which bracket to chart"
        >
          {HOUSING_VIEW_ORDER.map((bracket) => (
            <button
              key={bracket}
              type="button"
              role="radio"
              aria-checked={picked === bracket}
              data-testid={`housing-pick-${bracket}`}
              className={`min-h-11 shrink-0 rounded-lg px-3 text-sm font-semibold ${picked === bracket ? "bg-accent text-accent-foreground" : "bg-elevated text-foreground"}`}
              onClick={() => setPicked(bracket)}
            >
              {housingBracketLabel(bracket)}
            </button>
          ))}
        </div>
      ) : null}

      {state.none ? (
        <p
          className="mt-3 rounded-lg border border-border bg-elevated px-3 py-2 text-sm text-muted-foreground"
          data-testid="housing-bracket-legacy"
        >
          This save was made before housing by bracket was recorded, so the lines start from the
          next year. This year&rsquo;s table below is up to date.
        </p>
      ) : null}

      <div className="books-split mt-3 grid gap-4">
        <div className="min-w-0">
          <div
            className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-subtle"
            data-testid="housing-bracket-legend"
          >
            {view === "availability" ? (
              <>
                {HOUSING_VIEW_ORDER.map((bracket) => (
                  <span key={bracket} className="inline-flex items-center gap-2">
                    <span
                      className="inline-block h-0.5 w-4"
                      style={{ background: HOUSING_BRACKET_COLOR[bracket] }}
                    />
                    {housingBracketLabel(bracket)}
                  </span>
                ))}
                <span className="inline-flex items-center gap-2">
                  <span className="inline-block w-4 border-b border-dashed border-foreground" />
                  100% enough homes
                </span>
              </>
            ) : (
              <>
                <span className="inline-flex items-center gap-2">
                  <span className="inline-block h-0.5 w-4" style={{ background: pickedColor }} />
                  Homes available
                </span>
                <span className="inline-flex items-center gap-2">
                  <span className="inline-block w-4 border-b border-dashed border-muted-foreground" />
                  People needing one
                </span>
              </>
            )}
          </div>

          <div className="mt-2 h-48 min-w-0" data-testid="housing-bracket-chart">
            {mounted && !state.none ? (
              <ResponsiveContainer width="100%" height="100%">
                {view === "availability" ? (
                  <LineChart data={availRows} margin={{ top: 8, right: 4, left: 0, bottom: 0 }}>
                    <CartesianGrid vertical={false} stroke="var(--color-border)" />
                    <XAxis
                      dataKey="year"
                      tick={{ fill: "var(--color-subtle)", fontSize: 12 }}
                      tickLine={false}
                      axisLine={false}
                      minTickGap={18}
                    />
                    <YAxis
                      width={48}
                      domain={[0, top]}
                      allowDataOverflow
                      tickCount={5}
                      tick={{ fill: "var(--color-subtle)", fontSize: 12 }}
                      axisLine={false}
                      tickLine={false}
                      tickFormatter={(n: number) =>
                        n >= HOUSING_AVAIL_CAP ? `${HOUSING_AVAIL_CAP}%+` : `${Math.round(n)}%`
                      }
                    />
                    <Tooltip
                      content={(props) => (
                        <AvailabilityTip
                          active={props.active}
                          label={props.label}
                          payload={props.payload as TipItem[] | undefined}
                        />
                      )}
                      cursor={{ stroke: "var(--color-border)" }}
                      wrapperStyle={{
                        background: "transparent",
                        border: "none",
                        padding: 0,
                        boxShadow: "none",
                      }}
                    />
                    <ReferenceLine
                      y={100}
                      stroke="var(--color-foreground)"
                      strokeOpacity={0.6}
                      strokeDasharray="4 4"
                    />
                    {HOUSING_VIEW_ORDER.map((bracket) => (
                      <Line
                        key={bracket}
                        type="linear"
                        dataKey={bracket}
                        name={housingBracketLabel(bracket)}
                        stroke={HOUSING_BRACKET_COLOR[bracket]}
                        strokeWidth={2}
                        dot={availRows.length === 1 ? { r: 3.5 } : false}
                        isAnimationActive={!quiet}
                      />
                    ))}
                  </LineChart>
                ) : (
                  <LineChart data={supplyRows} margin={{ top: 8, right: 4, left: 0, bottom: 0 }}>
                    <CartesianGrid vertical={false} stroke="var(--color-border)" />
                    <XAxis
                      dataKey="year"
                      tick={{ fill: "var(--color-subtle)", fontSize: 12 }}
                      tickLine={false}
                      axisLine={false}
                      minTickGap={18}
                    />
                    <YAxis
                      width={48}
                      domain={[supplyBottom, supplyTop]}
                      tickCount={4}
                      tick={{ fill: "var(--color-subtle)", fontSize: 12 }}
                      axisLine={false}
                      tickLine={false}
                      tickFormatter={(n: number) => formatInt(n)}
                    />
                    <Tooltip
                      content={(props) => (
                        <SupplyTip
                          active={props.active}
                          label={props.label}
                          payload={props.payload as TipItem[] | undefined}
                          bracket={picked}
                        />
                      )}
                      cursor={{ stroke: "var(--color-border)" }}
                      wrapperStyle={{
                        background: "transparent",
                        border: "none",
                        padding: 0,
                        boxShadow: "none",
                      }}
                    />
                    <Line
                      type="linear"
                      dataKey="demand"
                      name="People needing one"
                      stroke="var(--color-muted-foreground)"
                      strokeWidth={2}
                      strokeDasharray="5 4"
                      dot={supplyRows.length === 1 ? { r: 3.5 } : false}
                      isAnimationActive={!quiet}
                    />
                    <Line
                      type="linear"
                      dataKey="available"
                      name="Homes available"
                      stroke={pickedColor}
                      strokeWidth={2}
                      dot={supplyRows.length === 1 ? { r: 3.5 } : false}
                      isAnimationActive={!quiet}
                    />
                  </LineChart>
                )}
              </ResponsiveContainer>
            ) : null}
          </div>
          {state.skippedEarlier && state.startYear != null ? (
            <p className="mt-2 text-xs text-subtle" data-testid="housing-bracket-partial">
              The lines start in Year {state.startYear}. Earlier years were saved before housing by
              bracket was recorded.
            </p>
          ) : null}
        </div>
        <HousingTable ledger={ledger} />
      </div>
    </div>
  );
}
