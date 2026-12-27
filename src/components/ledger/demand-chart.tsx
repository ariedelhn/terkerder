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
import { demandChartRows, demandOf, pct, privateSoldShare } from "@/lib/sim/demand-view";

const POWER = "var(--color-water)";
const SOLD = "var(--color-gold)";

function DemandTip({ active, payload, label }: { active?: boolean; payload?: { dataKey?: string | number; value?: number | string }[]; label?: string | number }) {
  if (!active || !payload?.length) return null;
  const power = payload.find((item) => item.dataKey === "power")?.value;
  const sold = payload.find((item) => item.dataKey === "sold")?.value;
  return (
    <div className="rounded-lg border border-border bg-elevated px-3 py-2 text-sm text-foreground">
      <p className="font-medium">Year {label}</p>
      {typeof power === "number" ? <p className="tabular-nums text-water">Spending power {Math.round(power)}%</p> : null}
      {typeof sold === "number" ? <p className="tabular-nums text-gold">Private output sold {Math.round(sold)}%</p> : null}
    </div>
  );
}

/** Demand & spending power over the years, from the yearly demand history. */
export function DemandChart({ ledger, mounted, quiet }: { ledger: Ledger; mounted: boolean; quiet: boolean }) {
  const rows = demandChartRows(ledger.history ?? []);
  const drawn = rows.filter((row) => row.power != null);
  const book = demandOf(ledger);
  const values = drawn.flatMap((row) => [row.power ?? 100, row.sold ?? 100]);
  const lo = values.length ? Math.min(...values) : 0;
  const hi = values.length ? Math.max(...values) : 100;
  const domain: [number, number] = [Math.max(0, Math.floor((lo - 8) / 10) * 10), Math.ceil((Math.max(hi, 100) + 6) / 10) * 10];
  return (
    <div className="mt-3 min-w-0" data-testid="demand-chart-view">
      {ledger.hasClosedYear ? (
        <p className="font-sans text-2xl font-semibold tabular-nums" data-testid="demand-chart-value">
          <span className="text-water">{pct(book.spendPower)}</span>
          <span className="text-muted-foreground"> / </span>
          <span className="text-gold">{pct(privateSoldShare(book))}</span>
          <span className="text-base font-medium text-muted-foreground"> spending power / sold</span>
        </p>
      ) : null}
      <p className="mt-2 text-sm text-muted-foreground" data-testid="demand-chart-note">
        Blue is household spending power: last year's income per resident against the founding (100%).
        Gold is the share of private output value that firms earned, after unsold surplus, exports at a
        discount, and glut discounts. When gold falls, machines are making more than buyers take.
        {drawn.length === 0 ? " The lines start once a year closes with demand recorded." : ""}
      </p>
      <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-sm text-subtle">
        <span className="inline-flex items-center gap-2">
          <span className="inline-block h-0.5 w-4" style={{ background: POWER }} />
          Spending power
        </span>
        <span className="inline-flex items-center gap-2">
          <span className="inline-block h-0.5 w-4" style={{ background: SOLD }} />
          Private output sold
        </span>
      </div>
      <div className="mt-2 h-48 min-w-0" data-testid="demand-chart">
        {mounted && drawn.length > 0 ? (
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={rows} margin={{ top: 8, right: 4, left: 0, bottom: 0 }}>
              <CartesianGrid vertical={false} stroke="var(--color-border)" />
              <XAxis dataKey="year" tick={{ fill: "var(--color-subtle)", fontSize: 12 }} tickLine={false} axisLine={false} minTickGap={24} />
              <YAxis
                domain={domain}
                tick={{ fill: "var(--color-subtle)", fontSize: 12 }}
                tickLine={false}
                axisLine={false}
                width={44}
                tickFormatter={(v: number) => Math.round(v) + "%"}
              />
              <Tooltip content={<DemandTip />} />
              <ReferenceLine y={100} stroke="var(--color-border)" strokeDasharray="3 3" />
              <Line type="monotone" dataKey="power" stroke={POWER} strokeWidth={2} dot={false} connectNulls={false} isAnimationActive={!quiet} />
              <Line type="monotone" dataKey="sold" stroke={SOLD} strokeWidth={2} dot={false} connectNulls={false} isAnimationActive={!quiet} />
            </LineChart>
          </ResponsiveContainer>
        ) : null}
      </div>
    </div>
  );
}
