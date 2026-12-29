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
import type { Ledger } from "@/lib/sim/engine";
import {
  KPI_SPECS,
  formatKpi,
  kpiDomain,
  kpiHistoryState,
  kpiRows,
  type KpiId,
} from "@/lib/sim/kpi-view";

type TipItem = { dataKey?: string | number; value?: number | string };

function KpiTip({
  active,
  payload,
  label,
  id,
}: {
  active?: boolean;
  payload?: TipItem[];
  label?: string | number;
  id: KpiId;
}) {
  if (!active || !payload?.length) return null;
  const spec = KPI_SPECS[id];
  return (
    <div className="rounded-lg border border-border bg-elevated px-3 py-2 text-sm text-foreground">
      <p className="font-medium">Year {label}</p>
      {spec.lines.map((line) => {
        const value = payload.find((item) => item.dataKey === line.key)?.value;
        return typeof value === "number" ? (
          <p key={line.key} className="tabular-nums" style={{ color: line.color }}>
            {line.label} {formatKpi(id, value)}
          </p>
        ) : null;
      })}
    </div>
  );
}

/** Charts tab: one hidden KPI (roadmap #10) as a line chart with its threshold line. */
export function KpiChart({
  ledger,
  id,
  mounted,
  quiet,
}: {
  ledger: Ledger;
  id: KpiId;
  mounted: boolean;
  quiet: boolean;
}) {
  const spec = KPI_SPECS[id];
  const history = ledger.history ?? [];
  const rows = kpiRows(history, id);
  const state = kpiHistoryState(history, id);
  const last = rows.length > 0 ? rows[rows.length - 1]! : null;
  const domain = kpiDomain(rows, id);
  const multi = spec.lines.length > 1;

  return (
    <div className="min-w-0" data-testid={`kpi-view-${id}`}>
      {last ? (
        <p className="mt-1 font-sans text-2xl font-semibold tabular-nums" data-testid="kpi-value">
          {spec.lines.map((line, index) => (
            <span key={line.key}>
              {index > 0 ? <span className="text-muted-foreground"> / </span> : null}
              <span style={{ color: line.color }}>{formatKpi(id, last[line.key] ?? 0)}</span>
            </span>
          ))}
          {multi ? (
            <span className="block text-base font-medium text-muted-foreground">
              {spec.lines.map((line) => line.label.toLowerCase()).join(" / ")}
            </span>
          ) : null}
        </p>
      ) : null}
      <p className="mt-2 text-sm text-muted-foreground" data-testid="kpi-note">
        {spec.note}
      </p>

      {state.none ? (
        <p
          className="mt-3 rounded-lg border border-border bg-elevated px-3 py-2 text-sm text-muted-foreground"
          data-testid="kpi-legacy"
        >
          {spec.legacyNote}
        </p>
      ) : null}

      <div
        className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-sm text-subtle"
        data-testid="kpi-legend"
      >
        {spec.lines.map((line) => (
          <span key={line.key} className="inline-flex items-center gap-2">
            <span className="inline-block h-0.5 w-4" style={{ background: line.color }} />
            {line.label}
          </span>
        ))}
        {spec.reference ? (
          <span className="inline-flex items-center gap-2">
            <span className="inline-block w-4 border-b border-dashed border-foreground" />
            {spec.reference.label}
          </span>
        ) : null}
      </div>

      <div className="mt-2 h-48 min-w-0" data-testid="kpi-chart">
        {mounted && rows.length > 0 ? (
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={rows} margin={{ top: 8, right: 4, left: 0, bottom: 0 }}>
              <CartesianGrid vertical={false} stroke="var(--color-border)" />
              <XAxis
                dataKey="year"
                tick={{ fill: "var(--color-subtle)", fontSize: 12 }}
                axisLine={false}
                tickLine={false}
                minTickGap={18}
              />
              <YAxis
                width={48}
                domain={domain}
                allowDataOverflow
                tickCount={4}
                tick={{ fill: "var(--color-subtle)", fontSize: 12 }}
                axisLine={false}
                tickLine={false}
                tickFormatter={(n: number) => formatKpi(id, n)}
              />
              <Tooltip
                content={(props) => (
                  <KpiTip
                    active={props.active}
                    label={props.label}
                    payload={props.payload as TipItem[] | undefined}
                    id={id}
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
              {spec.reference ? (
                <ReferenceLine
                  y={spec.reference.value}
                  stroke="var(--color-foreground)"
                  strokeOpacity={0.55}
                  strokeDasharray="3 3"
                  strokeWidth={1.25}
                />
              ) : null}
              {spec.lines.map((line) => (
                <Line
                  key={line.key}
                  type="linear"
                  dataKey={line.key}
                  name={line.label}
                  stroke={line.color}
                  strokeWidth={2}
                  dot={rows.length === 1 ? { r: 3.5 } : false}
                  activeDot={{ r: 4, fill: line.color, stroke: "var(--color-background)" }}
                  isAnimationActive={!quiet}
                />
              ))}
            </LineChart>
          </ResponsiveContainer>
        ) : (
          <div className="h-full" />
        )}
      </div>

      {state.skippedEarlier && state.startYear != null ? (
        <p className="mt-2 text-xs text-subtle" data-testid="kpi-partial">
          The line{multi ? "s start" : " starts"} in Year {state.startYear}. Earlier years were
          saved before {spec.label.toLowerCase()} was recorded.
        </p>
      ) : null}
    </div>
  );
}
