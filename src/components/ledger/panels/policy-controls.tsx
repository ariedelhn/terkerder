import type { ReactNode } from "react";
import { type TaxBand } from "@/lib/sim/engine";
export function BandGroup({
  label,
  value,
  detail,
  onPick,
  navTarget,
}: {
  label: string;
  value: TaxBand;
  detail: (band: TaxBand) => string;
  onPick: (band: TaxBand) => void;
  navTarget?: string;
}) {
  return (
    <ChoiceGroup label={label} navTarget={navTarget}>
      {(["low", "mid", "high"] as const).map((band) => (
        <Choice
          key={band}
          pressed={value === band}
          title={band === "low" ? "Low" : band === "mid" ? "Mid" : "High"}
          detail={detail(band)}
          onClick={() => onPick(band)}
        />
      ))}
    </ChoiceGroup>
  );
}

export function ChoiceGroup({ label, navTarget, children }: { label: string; navTarget?: string; children: ReactNode }) {
  return (
    <fieldset className="min-w-0" data-nav-target={navTarget}>
      <legend className="mb-2 text-sm font-medium text-muted-foreground">{label}</legend>
      <div className="grid grid-cols-3 gap-2">{children}</div>
    </fieldset>
  );
}

export function Choice({
  pressed,
  title,
  detail,
  onClick,
}: {
  pressed: boolean;
  title: string;
  detail: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      aria-pressed={pressed}
      className={`min-h-16 rounded-lg px-2 py-2 ${pressed ? "bg-accent text-accent-foreground" : "border border-border bg-card text-foreground"}`}
      onClick={onClick}
    >
      <span className="block text-base font-semibold">{title}</span>
      <span
        className={`mt-0.5 block text-sm ${pressed ? "text-accent-foreground" : "text-muted-foreground"}`}
      >
        {detail}
      </span>
    </button>
  );
}

export function ToggleRow({
  title,
  detail,
  on,
  onToggle,
  last = false,
  navTarget,
}: {
  title: string;
  detail: string;
  on: boolean;
  onToggle: () => void;
  last?: boolean;
  navTarget?: string;
}) {
  return (
    <button
      type="button"
      aria-pressed={on}
      data-nav-target={navTarget}
      className={`flex min-h-20 w-full items-center gap-4 px-4 py-4 text-left ${last ? "" : "border-b border-border"}`}
      onClick={onToggle}
    >
      <span className="min-w-0 flex-1">
        <span className="block text-lg font-semibold">{title}</span>
        <span className="mt-1 block text-sm text-muted-foreground">{detail}</span>
      </span>
      <span
        className={`relative h-8 w-14 shrink-0 rounded-full ${on ? "bg-accent" : "bg-background"}`}
        aria-hidden="true"
      >
        <span
          className={`absolute top-1 size-6 rounded-full ${on ? "right-1 bg-accent-foreground" : "left-1 bg-foreground"}`}
        />
      </span>
    </button>
  );
}
