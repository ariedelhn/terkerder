import type { IndustryPoint } from "@/lib/sim/industry-charts";
import { formatInt } from "@/lib/sim/format";

const EXPECTED = "var(--color-ok)";
const ACTUAL = "var(--color-danger)";
const OUTPUT = "var(--color-gold)";

function pathOf(points: { x: number; y: number }[]): string {
  return points
    .filter((p) => Number.isFinite(p.x) && Number.isFinite(p.y))
    .map((p, i) => `${i === 0 ? "M" : "L"}${p.x.toFixed(1)} ${p.y.toFixed(1)}`)
    .join(" ");
}

function niceMax(n: number): number {
  if (!Number.isFinite(n) || n <= 0) return 1;
  const mag = 10 ** Math.floor(Math.log10(n));
  const steps = [1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10];
  for (const s of steps) if (s * mag >= n) return s * mag;
  return 10 * mag;
}

function shortNum(n: number): string {
  if (n >= 1000) return `${Math.round(n / 100) / 10}k`;
  return String(Math.round(n));
}

/**
 * SVG chart of expected jobs without automation vs actual human jobs, plus optional output
 * (indexed to the first year = 100, right axis). Handles 0 or 1 points without broken paths.
 */
export function IndustryJobsChart({
  points,
  size = "full",
  showOutput = false,
  label,
}: {
  points: IndustryPoint[];
  size?: "mini" | "full";
  showOutput?: boolean;
  label: string;
}) {
  const mini = size === "mini";
  const W = mini ? 320 : 440;
  const H = mini ? 84 : 230;
  const left = mini ? 4 : 40;
  const right = mini ? 4 : showOutput ? 40 : 10;
  const top = mini ? 6 : 12;
  const bottom = mini ? 6 : 24;
  const iw = W - left - right;
  const ih = H - top - bottom;

  if (points.length === 0) {
    return (
      <div
        className={`flex items-center justify-center rounded-lg border border-dashed border-border text-center text-xs text-subtle ${mini ? "h-16 px-2" : "h-48 px-4"}`}
        data-testid={mini ? "industry-mini-empty" : "industry-chart-empty"}
      >
        {mini ? "Chart starts after the first year closes" : "No yearly data yet. The chart starts once a year closes with industry jobs tracked."}
      </div>
    );
  }

  const years = points.map((p) => p.year);
  const y0 = Math.min(...years);
  const y1 = Math.max(...years);
  const span = Math.max(1, y1 - y0);
  const xOf = (year: number) =>
    points.length === 1 ? left + iw / 2 : left + ((year - y0) / span) * iw;

  const jobMax = niceMax(Math.max(...points.map((p) => Math.max(p.expected, p.actual))) * 1.05);
  const yOf = (v: number) => top + ih - (Math.max(0, v) / jobMax) * ih;

  const base = points[0]!.output;
  const indexed = points.map((p) => (base > 0 ? (p.output / base) * 100 : 100));
  const outMax = niceMax(Math.max(120, ...indexed) * 1.05);
  const outMin = Math.min(80, ...indexed);
  const outLo = Math.max(0, Math.floor(outMin / 20) * 20 - 0);
  const oyOf = (v: number) => top + ih - ((v - outLo) / Math.max(1, outMax - outLo)) * ih;

  const expected = points.map((p) => ({ x: xOf(p.year), y: yOf(p.expected) }));
  const actual = points.map((p) => ({ x: xOf(p.year), y: yOf(p.actual) }));
  const output = points.map((p, i) => ({ x: xOf(p.year), y: oyOf(indexed[i]!) }));
  const single = points.length === 1;
  const last = points[points.length - 1]!;
  const sw = mini ? 1.75 : 2.25;

  const ticks = mini ? [] : [0, 0.5, 1].map((f) => f * jobMax);
  const xTicks = mini
    ? []
    : single
      ? [y0]
      : [...new Set([y0, Math.round((y0 + y1) / 2), y1])];

  return (
    <svg
      viewBox={`0 0 ${W} ${H}`}
      className="block h-auto w-full"
      role="img"
      aria-label={`${label}: expected jobs without automation ${formatInt(last.expected)}, actual jobs ${formatInt(last.actual)}, year ${last.year}`}
      data-testid={mini ? "industry-mini-chart" : "industry-chart"}
      preserveAspectRatio="xMidYMid meet"
    >
      {ticks.map((t) => (
        <g key={t}>
          <line x1={left} x2={W - right} y1={yOf(t)} y2={yOf(t)} stroke="var(--color-border)" strokeWidth={1} />
          <text x={left - 5} y={yOf(t) + 4} textAnchor="end" fontSize={11} fill="var(--color-subtle)">
            {shortNum(t)}
          </text>
        </g>
      ))}
      {showOutput && !mini
        ? [outLo, (outLo + outMax) / 2, outMax].map((t) => (
            <text key={`o${t}`} x={W - right + 5} y={oyOf(t) + 4} textAnchor="start" fontSize={11} fill={OUTPUT}>
              {Math.round(t)}
            </text>
          ))
        : null}
      {xTicks.map((t) => (
        <text
          key={`x${t}`}
          x={xOf(t)}
          y={H - 6}
          textAnchor={single ? "middle" : t === y0 ? "start" : t === y1 ? "end" : "middle"}
          fontSize={11}
          fill="var(--color-subtle)"
        >
          {t}
        </text>
      ))}
      {showOutput && !single ? (
        <path d={pathOf(output)} fill="none" stroke={OUTPUT} strokeWidth={mini ? 1.25 : 1.75} strokeDasharray="4 3" />
      ) : null}
      {!single ? (
        <>
          <path d={pathOf(expected)} fill="none" stroke={EXPECTED} strokeWidth={sw} strokeLinejoin="round" />
          <path d={pathOf(actual)} fill="none" stroke={ACTUAL} strokeWidth={sw} strokeLinejoin="round" />
        </>
      ) : null}
      <circle cx={expected[expected.length - 1]!.x} cy={expected[expected.length - 1]!.y} r={mini ? 2.5 : 3.5} fill={EXPECTED} />
      <circle cx={actual[actual.length - 1]!.x} cy={actual[actual.length - 1]!.y} r={mini ? 2.5 : 3.5} fill={ACTUAL} />
      {showOutput ? (
        <circle cx={output[output.length - 1]!.x} cy={output[output.length - 1]!.y} r={mini ? 2 : 3} fill={OUTPUT} />
      ) : null}
    </svg>
  );
}

export function IndustryLegend({ output = false }: { output?: boolean }) {
  return (
    <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-subtle">
      <span className="inline-flex items-center gap-1.5">
        <span className="inline-block h-0.5 w-4 bg-ok" />
        Expected without automation
      </span>
      <span className="inline-flex items-center gap-1.5">
        <span className="inline-block h-0.5 w-4 bg-danger" />
        Actual jobs
      </span>
      {output ? (
        <span className="inline-flex items-center gap-1.5">
          <span className="inline-block w-4 border-b-2 border-dashed border-gold" />
          Output (first year = 100)
        </span>
      ) : null}
    </div>
  );
}
