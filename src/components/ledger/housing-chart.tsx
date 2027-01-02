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
  HOUSING_BRACKET_COLOR,
  HOUSING_BRACKET_TEXT,
  HOUSING_VIEW_ORDER,
  formatVacancy,
  housedAxisBottom,
  housingHistoryState,
  housingHousedRows,
  housingHousedTableRows,
  housingBracketLabel,
  housingSupplyRows,
  housingVacancyNow,
  vacancyWord,
  type HousingHousedRow,
} from "@/lib/sim/housing-view";

type TipItem = {
  dataKey?: string | number;
  value?: number | string;
  payload?: Record<string, unknown>;
};

const tipBox = "rounded-lg border border-border bg-elevated px-3 py-2 text-sm text-foreground";

function HousedTip({
  active,
  payload,
  label,
}: {
  active?: boolean;
  payload?: TipItem[];
  label?: string | number;
}) {
  if (!active || !payload?.length) return null;
  const row = payload[0]?.payload as HousingHousedRow | undefined;
  if (!row) return null;
  return (
    <div className={tipBox}>
      <p className="font-medium">Year {label}</p>
      {HOUSING_VIEW_ORDER.map((bracket) => (
        <p key={bracket} className={`tabular-nums ${HOUSING_BRACKET_TEXT[bracket]}`}>
          {housingBracketLabel(bracket)} {Math.round(row[bracket])}% housed
        </p>
      ))}
      <p className="tabular-nums text-subtle">Empty homes {formatVacancy(row.vacancy)} of all homes</p>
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
  const housed = payload.find((item) => item.dataKey === "housed")?.value;
  const demand = payload.find((item) => item.dataKey === "demand")?.value;
  return (
    <div className={tipBox}>
      <p className="font-medium">
        Year {label} · {housingBracketLabel(bracket)}
      </p>
      {typeof housed === "number" ? (
        <p className={`tabular-nums ${HOUSING_BRACKET_TEXT[bracket]}`}>
          Households with a home {formatInt(housed)}
        </p>
      ) : null}
      {typeof demand === "number" ? (
        <p className="tabular-nums">Households needing one {formatInt(demand)}</p>
      ) : null}
      {typeof housed === "number" && typeof demand === "number" && demand > housed ? (
        <p className="tabular-nums text-danger">Short by {formatInt(demand - housed)}</p>
      ) : null}
    </div>
  );
}

function HousingTable({ ledger }: { ledger: Ledger }) {
  const rows = housingHousedTableRows(ledger);
  const vacancy = housingVacancyNow(ledger);
  return (
    <div className="min-w-0" data-testid="housing-bracket-table">
      <h3 className="font-sans text-sm font-medium text-muted-foreground">
        This year · Year {ledger.year}
      </h3>
      <table className="mt-2 w-full table-fixed text-sm tabular-nums">
        <colgroup>
          <col className="w-[24%]" />
          <col className="w-[18%]" />
          <col className="w-[18%]" />
          <col className="w-[13%]" />
          <col className="w-[12%]" />
          <col className="w-[15%]" />
        </colgroup>
        <thead>
          <tr className="text-xs text-subtle">
            <th scope="col" className="pb-1 text-left font-medium">
              Bracket
            </th>
            <th scope="col" className="pb-1 pl-1 text-right font-medium leading-tight">
              Need a<br />home
            </th>
            <th scope="col" className="pb-1 pl-1 text-right font-medium leading-tight">
              Have a<br />home
            </th>
            <th scope="col" className="pb-1 text-right font-medium">
              Housed
            </th>
            <th scope="col" className="pb-1 text-right font-medium">
              Short
            </th>
            <th scope="col" className="pb-1 text-right font-medium leading-tight">
              Empty<br />homes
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
              <td className="py-1.5 text-right">{formatInt(row.housed)}</td>
              <td
                className={`py-1.5 text-right font-semibold ${row.housedPct < 99 ? "text-danger" : ""}`}
              >
                {Math.round(row.housedPct)}%
              </td>
              <td className={`py-1.5 text-right ${row.short > 0 ? "text-danger" : "text-subtle"}`}>
                {row.short > 0 ? formatInt(row.short) : "–"}
              </td>
              <td className="py-1.5 text-right text-muted-foreground">
                {formatInt(row.vacant)}
                <span className="block text-xs text-subtle">{formatVacancy(row.vacantPct)}</span>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <p
        className="mt-3 rounded-lg border border-border bg-elevated px-3 py-2 text-sm"
        data-testid="housing-vacancy"
      >
        <span className="font-semibold tabular-nums">Empty homes: {formatVacancy(vacancy.vacancyPct)}</span>{" "}
        <span className="text-muted-foreground">
          of the city&rsquo;s {formatInt(vacancy.stock)} homes ({formatInt(vacancy.vacant)} empty),{" "}
          {vacancyWord(vacancy.vacancyPct)}.
        </span>
      </p>
      <p className="mt-2 text-xs text-subtle">
        &ldquo;Need a home&rdquo; counts households; newcomers still settling count with Low income.
        Each income bracket only lives in homes of its own kind: High income in high-income homes,
        Middle income in middle-income homes, Low income in low-income (affordable) homes. Nobody moves
        into another bracket&rsquo;s homes, so one bracket can be short while another has empty homes.
        City home building reserves half its new homes for Low income.
      </p>
    </div>
  );
}

/** Charts tab: share of each income bracket with a home, city-wide empty homes, and homes vs households for one bracket. */
export function HousingBracketView({
  ledger,
  mounted,
  quiet,
}: {
  ledger: Ledger;
  mounted: boolean;
  quiet: boolean;
}) {
  const [view, setView] = useState<"housed" | "supply">("housed");
  const [picked, setPicked] = useState<Bracket>("poor");
  const history = ledger.history ?? [];
  const state = housingHistoryState(history);
  const housedRows = housingHousedRows(history);
  const supplyRows = housingSupplyRows(history, picked).map((row) => ({
    year: row.year,
    demand: row.demand,
    housed: Math.min(row.demand, row.available),
  }));
  const table = housingHousedTableRows(ledger);
  const vacancy = housingVacancyNow(ledger);
  const tightest = [...table].sort((a, b) => a.housedPct - b.housedPct)[0]!;
  const bottom = housedAxisBottom(housedRows);
  const supplyMax = supplyRows.reduce((max, row) => Math.max(max, row.housed, row.demand), 0);
  const supplyMin = supplyRows.reduce((min, row) => Math.min(min, row.housed, row.demand), supplyMax);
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
                className={row.housedPct < 99 ? "text-danger" : HOUSING_BRACKET_TEXT[bracket]}
              >
                {Math.round(row.housedPct)}%
              </span>
            </span>
          );
        })}
        <span className="text-base font-medium text-muted-foreground">
          {" "}
          high / middle / low income housed
        </span>
      </p>
      <p className="mt-1 text-sm" data-testid="housing-vacancy-headline">
        <span className="font-semibold tabular-nums">Empty homes: {formatVacancy(vacancy.vacancyPct)}</span>{" "}
        <span className="text-muted-foreground">city-wide</span>
      </p>
      <p className="mt-2 text-sm text-muted-foreground" data-testid="housing-bracket-note">
        {view === "housed"
          ? "Share of households in each income bracket that have a home of their own bracket’s kind. 100% means everyone in that bracket is housed; below 100% means a shortage. Each bracket only lives in its own kind of home, so one bracket can be short while another has empty homes. Low income feels a shortage first, because newcomers and people pushed down by unemployment add to Low income, and builders put up fewer low-income homes when prices are high."
          : `Households in ${housingBracketLabel(picked).toLowerCase()} with a home, against those who need one. When the colored line falls below the dashed line, that bracket is short.`}
        {tightest.housedPct < 99
          ? ` Right now ${tightest.label} households are the tightest, with ${Math.round(tightest.housedPct)}% housed.`
          : " Right now every bracket has enough homes."}
        {` Empty homes are ${formatVacancy(vacancy.vacancyPct)} of all homes, ${vacancyWord(vacancy.vacancyPct)}.`}
      </p>

      <div
        className="mt-3 grid grid-cols-2 gap-2"
        role="radiogroup"
        aria-label="Housing chart view"
      >
        {(
          [
            ["housed", "Housed %"],
            ["supply", "Homes vs. households"],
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
            {view === "housed" ? (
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
                  100% all housed
                </span>
              </>
            ) : (
              <>
                <span className="inline-flex items-center gap-2">
                  <span className="inline-block h-0.5 w-4" style={{ background: pickedColor }} />
                  Households with a home
                </span>
                <span className="inline-flex items-center gap-2">
                  <span className="inline-block w-4 border-b border-dashed border-muted-foreground" />
                  Households needing one
                </span>
              </>
            )}
          </div>

          <div className="mt-2 h-48 min-w-0" data-testid="housing-bracket-chart">
            {mounted && !state.none ? (
              <ResponsiveContainer width="100%" height="100%">
                {view === "housed" ? (
                  <LineChart data={housedRows} margin={{ top: 8, right: 4, left: 0, bottom: 0 }}>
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
                      domain={[bottom, 104]}
                      allowDataOverflow
                      tickCount={5}
                      tick={{ fill: "var(--color-subtle)", fontSize: 12 }}
                      axisLine={false}
                      tickLine={false}
                      tickFormatter={(n: number) => `${Math.round(n)}%`}
                    />
                    <Tooltip
                      content={(props) => (
                        <HousedTip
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
                        dot={housedRows.length === 1 ? { r: 3.5 } : false}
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
                      width={52}
                      domain={[supplyBottom, supplyTop]}
                      allowDataOverflow
                      tickCount={5}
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
                      name="Households needing one"
                      stroke="var(--color-muted-foreground)"
                      strokeWidth={2}
                      strokeDasharray="5 4"
                      dot={supplyRows.length === 1 ? { r: 3.5 } : false}
                      isAnimationActive={!quiet}
                    />
                    <Line
                      type="linear"
                      dataKey="housed"
                      name="Households with a home"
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
          {view === "housed" && housedRows.length > 0 ? (
            <div className="mt-3 min-w-0" data-testid="housing-vacancy-chart">
              <p className="text-sm text-subtle">Empty homes, % of all homes in the city</p>
              <div className="mt-1 h-24 min-w-0">
                {mounted ? (
                  <ResponsiveContainer width="100%" height="100%">
                    <LineChart data={housedRows} margin={{ top: 6, right: 4, left: 0, bottom: 0 }}>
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
                        domain={[0, (max: number) => Math.max(10, Math.ceil(max + 1))]}
                        tick={{ fill: "var(--color-subtle)", fontSize: 12 }}
                        axisLine={false}
                        tickLine={false}
                        tickFormatter={(n: number) => `${Math.round(n)}%`}
                      />
                      <Tooltip
                        content={(props) => {
                          const row = (props.payload as TipItem[] | undefined)?.[0]?.payload as
                            | HousingHousedRow
                            | undefined;
                          if (!props.active || !row) return null;
                          return (
                            <div className={tipBox}>
                              <p className="font-medium">Year {props.label}</p>
                              <p className="tabular-nums">Empty homes {formatVacancy(row.vacancy)}</p>
                            </div>
                          );
                        }}
                        cursor={{ stroke: "var(--color-border)" }}
                        wrapperStyle={{
                          background: "transparent",
                          border: "none",
                          padding: 0,
                          boxShadow: "none",
                        }}
                      />
                      <ReferenceLine y={7} stroke="var(--color-warn)" strokeDasharray="3 3" />
                      <ReferenceLine y={3} stroke="var(--color-warn)" strokeDasharray="3 3" />
                      <Line
                        type="linear"
                        dataKey="vacancy"
                        name="Empty homes"
                        stroke="var(--color-foreground)"
                        strokeWidth={2}
                        dot={housedRows.length === 1 ? { r: 3.5 } : false}
                        isAnimationActive={!quiet}
                      />
                    </LineChart>
                  </ResponsiveContainer>
                ) : null}
              </div>
              <p className="mt-1 text-xs text-subtle">
                Dashed lines mark 3% and 7%. Above 7%, prices drift down and private builders slow
                down. Below 3%, prices rise faster.
              </p>
            </div>
          ) : null}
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
