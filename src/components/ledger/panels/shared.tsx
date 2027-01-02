import type { Tab } from "./tabs";
import { useTr } from "@/lib/i18n";
export function Metric({
  label,
  value,
  unit,
  delta,
  testId,
  tone = "default",
  meter,
}: {
  label: string;
  value: string;
  unit?: string;
  delta: string | null;
  testId: string;
  tone?: "default" | "danger" | "ok" | "gold" | "water" | "coral";
  meter?: number;
}) {
  const tr = useTr();
  const color =
    tone === "danger"
      ? "text-danger"
      : tone === "ok"
        ? "text-ok"
        : tone === "gold"
          ? "text-gold"
          : tone === "water"
            ? "text-water"
            : tone === "coral"
              ? "text-coral"
              : "text-foreground";
  const showDelta = delta != null && delta !== "0" && delta !== "0.0 pp";
  return (
    <article className="rounded-xl border border-border bg-card px-4 py-4">
      <h2 className="font-sans text-sm font-medium text-muted-foreground">{tr(label)}</h2>
      <p
        className={`mt-2 font-sans text-metric font-semibold tabular-nums ${color}`}
        data-testid={testId}
      >
        {value}
      </p>
      {unit ? (
        <p className="mt-1 text-sm text-subtle">{tr(unit)}</p>
      ) : (
        <p className="mt-1 text-sm text-subtle">{tr("of the labor force")}</p>
      )}
      {showDelta ? (
        <p className="mt-2 text-sm tabular-nums text-muted-foreground">{delta}</p>
      ) : null}
      {meter != null ? (
        <div className="meter mt-3 h-1.5 overflow-hidden rounded-full bg-border" aria-hidden="true">
          <span
            className={`block h-full ${tone === "danger" ? "bg-danger" : tone === "ok" ? "bg-ok" : tone === "water" ? "bg-water" : "bg-foreground"}`}
            style={{ width: `${Math.max(0, Math.min(100, meter))}%` }}
          />
        </div>
      ) : null}
    </article>
  );
}

export function TabButton({
  id,
  label,
  current,
  onSelect,
}: {
  id: Tab;
  label: string;
  current: Tab | null;
  onSelect: (tab: Tab) => void;
}) {
  const selected = current === id;
  return (
    <button
      type="button"
      role="tab"
      aria-selected={selected}
      className={
        "min-h-12 rounded-xl border px-1 text-sm font-semibold text-foreground/85 " +
        (selected ? "border-accent/60 bg-accent/45" : "border-white/15 bg-[#10141c]/55")
      }
      onClick={() => onSelect(id)}
    >
      {label}
    </button>
  );
}
