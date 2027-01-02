import { useEffect, useState } from "react";
import { getNavTarget, type NavRequest } from "@/lib/sim/nav-targets";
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
import { megaUpkeepBill, serviceBill, type Ledger } from "@/lib/sim/engine";
import { fuelBill } from "@/lib/sim/energy";
import { formatMarks } from "@/lib/sim/format";
import {
  expenseBreakdown,
  expenseSeries,
  formatShare,
  incomeBreakdown,
  incomeSeries,
  type BooksLine,
  type BooksSeries,
  type Breakdown,
  type IncomeView,
} from "@/lib/sim/books-view";

type Side = "income" | "expenses";

function useQuietMotion(): boolean {
  const [quiet, setQuiet] = useState(false);
  useEffect(() => {
    const media = window.matchMedia("(prefers-reduced-motion: reduce)");
    const apply = () => setQuiet(media.matches);
    apply();
    media.addEventListener("change", apply);
    return () => media.removeEventListener("change", apply);
  }, []);
  return quiet;
}

function axisMarks(n: number): string {
  const abs = Math.abs(n);
  const sign = n < 0 ? "−" : "";
  if (abs >= 1_000_000_000)
    return sign + (abs / 1_000_000_000).toFixed(abs >= 10_000_000_000 ? 0 : 1) + "b";
  if (abs >= 1_000_000) return sign + Math.round(abs / 1_000_000) + "m";
  if (abs >= 1_000) return sign + Math.round(abs / 1_000) + "k";
  return sign + Math.round(abs);
}

function Swatch({ line }: { line: BooksLine }) {
  return (
    <span
      aria-hidden="true"
      className="inline-block w-4 shrink-0"
      style={
        line.dashed
          ? { borderTop: "2px dashed " + line.color }
          : { height: 3, borderRadius: 2, background: line.color }
      }
    />
  );
}

function Segmented<T extends string>({
  label,
  value,
  options,
  onChange,
  testid,
}: {
  label: string;
  value: T;
  options: { id: T; label: string; navTarget?: string }[];
  onChange: (id: T) => void;
  testid: string;
}) {
  return (
    <div
      className="grid gap-1 rounded-xl bg-elevated p-1"
      style={{ gridTemplateColumns: "repeat(" + options.length + ", minmax(0, 1fr))" }}
      role="radiogroup"
      aria-label={label}
      data-testid={testid}
    >
      {options.map((option) => {
        const selected = option.id === value;
        return (
          <button
            key={option.id}
            type="button"
            role="radio"
            aria-checked={selected}
            data-testid={testid + "-" + option.id}
            data-nav-target={option.navTarget}
            className={
              "min-h-11 rounded-lg px-3 text-sm font-semibold " +
              (selected ? "bg-accent text-accent-foreground" : "text-foreground")
            }
            onClick={() => onChange(option.id)}
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
}

function BooksTip({
  active,
  payload,
  label,
  lines,
}: {
  active?: boolean;
  payload?: { dataKey?: string | number; value?: number }[];
  label?: string | number;
  lines: BooksLine[];
}) {
  if (!active || !payload?.length) return null;
  return (
    <div className="rounded-lg border border-border bg-card px-3 py-2 text-xs shadow-lg">
      <p className="font-medium text-muted-foreground">Year {label}</p>
      {lines.map((line) => {
        const item = payload.find((p) => p.dataKey === line.key);
        if (!item || typeof item.value !== "number") return null;
        return (
          <p key={line.key} className="mt-0.5 flex items-center gap-2 tabular-nums">
            <Swatch line={line} />
            <span className="text-muted-foreground">{line.label}</span>
            <span className="ml-auto pl-2">{formatMarks(item.value)}</span>
          </p>
        );
      })}
    </div>
  );
}

function BooksChart({
  series,
  mounted,
  quiet,
  highlight,
  onHighlight,
  testid,
  label,
  negativeNote,
}: {
  series: BooksSeries;
  mounted: boolean;
  quiet: boolean;
  highlight: string | null;
  onHighlight: (key: string | null) => void;
  testid: string;
  label: string;
  negativeNote: string;
}) {
  return (
    <div className="min-w-0" data-testid={testid}>
      {series.rows.length > 0 ? (
        <div className="h-56 min-w-0 sm:h-64">
          {mounted ? (
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={series.rows} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                <CartesianGrid vertical={false} stroke="var(--color-border)" />
                <XAxis
                  dataKey="year"
                  tick={{ fill: "var(--color-subtle)", fontSize: 12 }}
                  tickLine={false}
                  axisLine={false}
                  minTickGap={24}
                />
                <YAxis
                  tick={{ fill: "var(--color-subtle)", fontSize: 12 }}
                  tickLine={false}
                  axisLine={false}
                  width={48}
                  tickFormatter={axisMarks}
                  domain={series.hasNegative ? ["auto", "auto"] : [0, "auto"]}
                />
                <Tooltip
                  content={<BooksTip lines={series.lines} />}
                  cursor={{ stroke: "var(--color-border)" }}
                />
                {series.hasNegative ? (
                  <ReferenceLine
                    y={0}
                    stroke="var(--color-muted-foreground)"
                    strokeDasharray="3 3"
                  />
                ) : null}
                {series.lines.map((line) => {
                  const dim = highlight != null && highlight !== line.key;
                  return (
                    <Line
                      key={line.key}
                      type="monotone"
                      dataKey={line.key}
                      stroke={line.color}
                      strokeWidth={highlight === line.key ? 3 : 2}
                      strokeOpacity={dim ? 0.2 : 1}
                      strokeDasharray={line.dashed ? "6 4" : undefined}
                      dot={series.rows.length === 1 ? { r: 3 } : false}
                      isAnimationActive={!quiet}
                    />
                  );
                })}
              </LineChart>
            </ResponsiveContainer>
          ) : null}
        </div>
      ) : (
        <p className="mt-3 text-sm text-muted-foreground" data-testid={testid + "-empty"}>
          The lines start once a year closes with this breakdown recorded.
        </p>
      )}
      <ul
        className="mt-2 flex flex-wrap gap-x-3 gap-y-1"
        aria-label={label + " legend"}
        data-testid={testid + "-legend"}
      >
        {series.lines.map((line) => {
          const active = highlight === line.key;
          return (
            <li key={line.key}>
              <button
                type="button"
                aria-pressed={active}
                data-testid={"legend-" + line.key}
                className={
                  "inline-flex min-h-8 items-center gap-1.5 rounded-md px-1 text-xs " +
                  (highlight != null && !active ? "text-subtle" : "text-muted-foreground")
                }
                onClick={() => onHighlight(active ? null : line.key)}
              >
                <Swatch line={line} />
                {line.label}
              </button>
            </li>
          );
        })}
      </ul>
      {series.skippedEarlier ? (
        <p className="mt-2 text-xs text-subtle" data-testid={testid + "-legacy"}>
          Earlier years were not split this way. The lines start in Year {series.startYear}.
        </p>
      ) : null}
      {series.hasNegative ? (
        <p className="mt-1 text-xs text-subtle" data-testid={testid + "-negative"}>
          {negativeNote}
        </p>
      ) : null}
    </div>
  );
}

function BreakdownList({
  breakdown,
  title,
  totalLabel,
  highlight,
  testid,
}: {
  breakdown: Breakdown | null;
  title: string;
  totalLabel: string;
  highlight: string | null;
  testid: string;
}) {
  if (!breakdown) {
    return (
      <section className="min-w-0 rounded-lg border border-border px-3 py-3" aria-label={title}>
        <h3 className="font-sans text-sm font-medium text-muted-foreground">{title}</h3>
        <p className="mt-2 text-sm text-muted-foreground">No breakdown recorded yet.</p>
      </section>
    );
  }
  return (
    <section
      className="min-w-0 rounded-lg border border-border px-3 py-3"
      aria-label={title}
      data-testid={testid}
    >
      <h3 className="font-sans text-sm font-medium text-muted-foreground">
        {title} · Year {breakdown.year}
      </h3>
      <dl className="mt-2 flex flex-col gap-2">
        {breakdown.rows.map((row) => (
          <div
            key={row.key}
            data-testid={testid + "-" + row.key}
            className={
              "grid grid-cols-[minmax(0,1fr)_auto_3.25rem] items-baseline gap-x-2 text-sm " +
              (highlight != null && highlight !== row.key ? "opacity-50" : "")
            }
          >
            <dt className="flex min-w-0 items-center gap-2">
              <Swatch line={row} />
              <span className="min-w-0">{row.label}</span>
            </dt>
            <dd className={"text-right tabular-nums " + (row.amount < 0 ? "text-danger" : "")}>
              {formatMarks(row.amount)}
            </dd>
            <dd className="text-right tabular-nums text-muted-foreground">
              {formatShare(row.share)}
            </dd>
          </div>
        ))}
        <div className="grid grid-cols-[minmax(0,1fr)_auto_3.25rem] items-baseline gap-x-2 border-t border-border pt-2 text-sm font-semibold">
          <dt>{totalLabel}</dt>
          <dd className="text-right tabular-nums" data-testid={testid + "-total"}>
            {formatMarks(breakdown.total)}
          </dd>
          <dd className="text-right tabular-nums text-muted-foreground">
            {breakdown.total !== 0 ? "100%" : "—"}
          </dd>
        </div>
      </dl>
    </section>
  );
}

function UtilityBills({ ledger }: { ledger: Ledger }) {
  const bill = serviceBill(ledger.works, ledger.energy);
  const fuel = fuelBill(ledger.energy);
  const megaUpkeep = ledger.spend.megaUpkeep ?? megaUpkeepBill(ledger.mega, ledger.policies, false);
  const rows = [...ledger.history].reverse().filter((mark) => typeof mark.powerCost === "number");
  return (
    <section
      className="rounded-xl border border-border bg-card px-4 py-4"
      aria-label="Utility expenses"
      data-testid="books-utilities"
      data-nav-target="books.utilities"
    >
      <h2 className="font-sans text-lg font-semibold">Utility bills</h2>
      <p className="mt-1 text-sm text-muted-foreground">
        What the plants cost to run each year, at census prices. Staffed plants cost the full rate.
        Automated plants cost half to keep up. Oil plants also burn imported fuel.
      </p>
      <dl className="mt-4 flex flex-col gap-3 text-base">
        <div className="flex items-baseline justify-between gap-3">
          <dt className="text-gold">Electricity</dt>
          <dd className="tabular-nums">{formatMarks(bill.power)}</dd>
        </div>
        {fuel > 0 ? (
          <div className="flex items-baseline justify-between gap-3 text-sm text-muted-foreground">
            <dt>of which imported oil</dt>
            <dd className="tabular-nums">{formatMarks(fuel)}</dd>
          </div>
        ) : null}
        <div className="flex items-baseline justify-between gap-3">
          <dt className="text-water">Water</dt>
          <dd className="tabular-nums">{formatMarks(bill.water)}</dd>
        </div>
        <div className="flex items-baseline justify-between gap-3">
          <dt className="text-waste">Waste</dt>
          <dd className="tabular-nums">{formatMarks(bill.waste)}</dd>
        </div>
        {megaUpkeep > 0 ? (
          <div className="flex items-baseline justify-between gap-3" data-testid="books-mega-upkeep">
            <dt className="text-violet">Mega-buildings upkeep</dt>
            <dd className="tabular-nums">{formatMarks(megaUpkeep)}</dd>
          </div>
        ) : null}
        <div className="flex items-baseline justify-between gap-3 border-t border-border pt-3 font-semibold">
          <dt>This year</dt>
          <dd className="tabular-nums">{formatMarks(bill.power + bill.water + bill.waste + megaUpkeep)}</dd>
        </div>
      </dl>
      {rows.length > 1 ? (
        <details className="mt-4 border-t border-border pt-3">
          <summary className="min-h-8 cursor-pointer text-sm font-medium text-muted-foreground">
            Earlier years ({rows.length})
          </summary>
          <div className="mt-2 flex flex-col gap-3">
            {rows.map((mark) => (
              <article key={mark.year} className="border-t border-border pt-3">
                <p className="text-sm font-medium text-muted-foreground">Year {mark.year}</p>
                <p className="mt-1 text-sm tabular-nums">
                  Electricity {formatMarks(mark.powerCost ?? 0)} · Water{" "}
                  {formatMarks(mark.waterCost ?? 0)} · Waste {formatMarks(mark.wasteCost ?? 0)}
                </p>
              </article>
            ))}
          </div>
        </details>
      ) : (
        <p className="mt-4 text-sm text-muted-foreground">
          Earlier years were not split this way. New years will be.
        </p>
      )}
    </section>
  );
}

/** Books tab (roadmap #8): income and spending, year on year, by source. */
export function Expenses({ ledger, navRequest }: { ledger: Ledger; navRequest?: NavRequest | null }) {
  const [side, setSide] = useState<Side>("income");
  const [view, setView] = useState<IncomeView>("bracket");
  const [highlight, setHighlight] = useState<string | null>(null);
  const [mounted, setMounted] = useState(false);
  const quiet = useQuietMotion();
  useEffect(() => setMounted(true), []);
  useEffect(() => {
    if (!navRequest) return;
    const target = getNavTarget(navRequest.id);
    if ("subAction" in target && target.subAction.kind === "books-side") {
      setSide(target.subAction.value);
      setHighlight(null);
    }
  }, [navRequest]);

  const income = side === "income";
  const series = income ? incomeSeries(ledger.history, view) : expenseSeries(ledger.history);
  const breakdown = income
    ? incomeBreakdown(ledger.history, view)
    : expenseBreakdown(ledger.history);
  const balance = ledger.taxRevenue - ledger.spending;

  return (
    <div className="flex flex-col gap-4" data-testid="books-tab" data-nav-target="books">
      <section className="rounded-xl border border-border bg-card px-4 py-4" aria-label="Books">
        <div className="flex items-baseline justify-between gap-3">
          <h2 className="font-sans text-lg font-semibold">Books</h2>
          <p className="text-sm text-subtle tabular-nums">Year {ledger.year}</p>
        </div>
        <p className="mt-1 text-sm tabular-nums text-muted-foreground" data-testid="books-summary">
          <span className="text-ok">Income {formatMarks(ledger.taxRevenue)}</span>
          {" · "}
          <span className="text-danger">Expenses {formatMarks(ledger.spending)}</span>
          {" · "}
          <span className={balance < 0 ? "text-danger" : "text-foreground"}>
            Balance {formatMarks(balance)}
          </span>
        </p>
        <div className="mt-3">
          <Segmented
            label="Income or expenses"
            value={side}
            options={[
              { id: "income", label: "Income", navTarget: "books.income" },
              { id: "expenses", label: "Expenses", navTarget: "books.expenses" },
            ]}
            onChange={(id) => {
              setSide(id);
              setHighlight(null);
            }}
            testid="books-side"
          />
        </div>
        {income ? (
          <div className="mt-2">
            <Segmented
              label="How to split income"
              value={view}
              options={[
                { id: "bracket", label: "By wealth bracket" },
                { id: "industry", label: "By industry" },
              ]}
              onChange={(id) => {
                setView(id);
                setHighlight(null);
              }}
              testid="books-income-view"
            />
          </div>
        ) : null}
        <p className="mt-3 text-sm text-muted-foreground">
          {income
            ? view === "bracket"
              ? "Wage income tax from each wealth bracket, year by year. The dashed line is business and automation taxes."
              : "Tax income by industry, year by year, in nominal coins. Heavy industry and Commerce & shops include their workers' income tax, their share of the ownership profit tax, and their own industry tax (Standard adds nothing, High adds 4% of pay, Low pays back 2%). Automation tax is collected only from industries set to Tax on the Technology panel."
            : "Spending by group, year by year, in nominal coins. Utilities are net of automated city-service savings."}
        </p>
        <div className="books-split mt-3 grid gap-4">
          <BooksChart
            series={series}
            mounted={mounted}
            quiet={quiet}
            highlight={highlight}
            onHighlight={setHighlight}
            testid={income ? "books-income-chart" : "books-expense-chart"}
            label={income ? "Income" : "Expenses"}
            negativeNote={
              income
                ? "Below the dotted zero line, a low tax is paying out as a subsidy."
                : "Below the dotted zero line, automated city services saved more than the utilities cost to run."
            }
          />
          <BreakdownList
            breakdown={breakdown}
            title={
              income
                ? view === "bracket"
                  ? "Income by wealth bracket"
                  : "Income by industry"
                : "Spending by group"
            }
            totalLabel={income ? "Total income" : "Total spending"}
            highlight={highlight}
            testid={income ? "books-income-list" : "books-expense-list"}
          />
        </div>
      </section>
      {income ? null : <UtilityBills ledger={ledger} />}
    </div>
  );
}
