import { useTr } from "@/lib/i18n";

import {
  DIVIDEND_PRESETS,
  DIVIDEND_STEP,
  DIVIDEND_MAX,
  STIPEND_PRESETS,
  STIPEND_STEP,
  STIPEND_MAX,
  dividendAmountOf,
  stipendAmountOf,
  supportViewOf,
  welfareTrap,
  CITIZEN_PAYOUT,
  type Ledger,
  type Policies,
  type SupportPreset,
} from "@/lib/sim/engine";
import { formatInt, formatMarks } from "@/lib/sim/format";

function pct(part: number, whole: number): string {
  if (!(whole > 0)) return "0%";
  return Math.round((part / whole) * 100) + "%";
}

function AmountControl({
  title,
  who,
  amount,
  presets,
  step,
  max,
  basket,
  estimate,
  note,
  testId,
  navTarget,
  onChange,
}: {
  title: string;
  who: string;
  amount: number;
  presets: readonly SupportPreset[];
  step: number;
  max: number;
  basket: number;
  estimate: number;
  note?: string;
  testId: string;
  navTarget?: string;
  onChange: (amount: number) => void;
}) {
  const tr = useTr();
  const set = (next: number) => onChange(Math.max(0, Math.min(max, Math.round(next))));
  return (
    <div className="border-b border-border px-4 py-4 last:border-b-0" data-testid={testId} data-nav-target={navTarget}>
      <div className="flex items-baseline justify-between gap-2">
        <p className="text-lg font-semibold">{tr(title)}</p>
        <p className="text-sm text-muted-foreground">{tr(who)}</p>
      </div>
      <div className="mt-2 grid grid-cols-5 gap-1.5" role="group" aria-label={tr(title + " presets")}>
        {presets.map((preset) => {
          const pressed = preset.amount === amount;
          return (
            <button
              key={preset.id}
              type="button"
              aria-pressed={pressed}
              data-testid={testId + "-" + preset.id}
              className={"min-h-14 rounded-lg px-1 py-1.5 " + (pressed ? "bg-accent text-accent-foreground" : "border border-border bg-card text-foreground")}
              onClick={() => set(preset.amount)}
            >
              <span className="block text-sm font-semibold">{tr(preset.label)}</span>
              <span className={"block text-xs " + (pressed ? "text-accent-foreground" : "text-muted-foreground")}>
                {preset.amount === 0 ? "0" : pct(preset.amount, basket)}
              </span>
            </button>
          );
        })}
      </div>
      <div className="mt-2 flex items-center gap-2">
        <button
          type="button"
          aria-label={tr("Lower " + tr(title).toLowerCase() + " by " + formatInt(step))}
          data-testid={testId + "-minus"}
          className="min-h-11 min-w-14 rounded-lg border border-border bg-card text-xl font-semibold disabled:opacity-40"
          disabled={amount <= 0}
          onClick={() => set(amount - step)}
        >
          −
        </button>
        <p className="flex-1 text-center text-base font-semibold tabular-nums" data-testid={testId + "-amount"}>
          {formatInt(amount)}
          <span className="block text-xs font-normal text-muted-foreground">
            {tr("coins a year")} · {tr(pct(amount, basket) + " of cost of living")}
          </span>
        </p>
        <button
          type="button"
          aria-label={tr("Raise " + tr(title).toLowerCase() + " by " + formatInt(step))}
          data-testid={testId + "-plus"}
          className="min-h-11 min-w-14 rounded-lg border border-border bg-card text-xl font-semibold disabled:opacity-40"
          disabled={amount >= max}
          onClick={() => set(amount + step)}
        >
          +
        </button>
      </div>
      <p className="mt-2 text-sm text-muted-foreground" data-testid={testId + "-preview"}>
        {amount > 0
          ? tr(formatInt(amount) + " a year (" + pct(amount, basket) + " of the " + formatInt(basket) + " cost of living)") + " · " + tr("about " + formatMarks(estimate) + " a year at today's count.")
          : tr("Off. Nothing is paid.")}
        {note ? " " + tr(note) : ""}
      </p>
    </div>
  );
}

/** Policy tab: cost of living, and the stipend and dividend the player sets. */
export function SupportControls({
  ledger,
  onPolicy,
}: {
  ledger: Ledger;
  onPolicy: <K extends keyof Policies>(key: K, value: Policies[K]) => void;
}) {
  const tr = useTr();
  const view = supportViewOf(ledger);
  const basket = view.basket.total;
  const cola = Math.max(0.1, (ledger.priceIndex ?? 100) / 100);
  const unemployed = Math.max(0, ledger.laborForce - ledger.employed);
  const stipend = stipendAmountOf(ledger.policies);
  const dividend = dividendAmountOf(ledger.policies);
  const ratio = view.ratio;
  const coverage =
    ratio > 1.001
      ? "is above the cost of living by " + pct(view.joblessSupport - basket, basket)
      : ratio >= 0.999
        ? "about equal to the cost of living"
        : "covers " + pct(view.joblessSupport, basket) + " of the cost of living";
  return (
    <div className="overflow-hidden rounded-xl border border-border bg-card" data-testid="support-controls">
      <div className="border-b border-border bg-elevated px-4 py-3" data-testid="cost-of-living">
        <div className="flex items-baseline justify-between gap-2">
          <p className="text-lg font-semibold">{tr("Cost of living")}</p>
          <p className="text-lg font-semibold tabular-nums" data-testid="cost-of-living-total">
            {formatInt(basket)}
            <span className="text-xs font-normal text-muted-foreground"> {tr("/person/yr")}</span>
          </p>
        </div>
        <ul className="mt-2 grid grid-cols-1 gap-0.5 text-sm" data-testid="cost-of-living-parts">
          {view.basket.parts.map((part) => (
            <li key={part.key} className="flex items-center justify-between gap-2">
              <span className="text-muted-foreground">
                {tr(part.label)}
                {part.key === "healthcare" && view.pollution > 105 ? " " + tr("(raised by pollution)") : ""}
              </span>
              <span className="tabular-nums">{formatInt(part.amount)}</span>
            </li>
          ))}
        </ul>
        <p className="mt-2 text-sm" data-testid="support-coverage">
          {tr(`A jobless person gets ${formatInt(view.stipend)} stipend + ${formatInt(view.dividend)} dividend =`)}{" "}
          <span className="font-semibold">{formatInt(view.joblessSupport)}</span>{tr(", which")} {tr(coverage)}.
        </p>
        {(() => {
          const trap = welfareTrap({
            stipend: view.stipend,
            dividend: view.dividend,
            basket: view.basket.total,
            train: 0,
          });
          const trained = welfareTrap({
            stipend: view.stipend,
            dividend: view.dividend,
            basket: view.basket.total,
            train: 1,
          });
          if (trap.totalDrag <= 0) return null;
          const pp = (n: number) => (n * 100).toFixed(1);
          return (
            <p className="mt-1 text-sm text-muted-foreground" data-testid="workforce-drag">
              {tr(`Workforce drag: about ${pp(trap.totalDrag)}% of working-age people step back from work`)}
              {trap.quitDrag > 0 ? tr(" (including some who quit)") : ""}.
              {" "}
              {ledger.policies.retrain
                ? tr("Retraining cuts this to about " + pp(trained.totalDrag) + "% once fully running.")
                : tr("Retraining would cut this to about " + pp(trained.totalDrag) + "%.")}
            </p>
          );
        })()}
        {view.overpayInflation > 0 ? (
          <p className="mt-1 text-sm text-warn" data-testid="support-overpay">
            {tr(`Paying above the cost of living adds about ${(view.overpayInflation * 100).toFixed(1)}% inflation a year and buys no extra stability.`)}
          </p>
        ) : null}
        {view.healthSurcharge > 0 ? (
          <p className="mt-1 text-sm text-muted-foreground" data-testid="health-surcharge">
            {tr(`Pollution (index ${Math.round(view.pollution)}) adds ${pct(view.healthSurcharge, 1)} to city clinic and public health costs.`)}
          </p>
        ) : null}
      </div>
      <AmountControl
        title="Jobless stipend"
        navTarget="policy.stipend"
        who="per unemployed person"
        amount={stipend}
        presets={STIPEND_PRESETS}
        step={STIPEND_STEP}
        max={STIPEND_MAX}
        basket={basket}
        estimate={unemployed * stipend * cola}
        testId="stipend"
        onChange={(amount) => onPolicy("stipendAmount", amount)}
      />
      <AmountControl
        title="Citizen dividend"
        navTarget="policy.dividend"
        who="per resident"
        amount={dividend}
        presets={DIVIDEND_PRESETS}
        step={DIVIDEND_STEP}
        max={DIVIDEND_MAX}
        basket={basket}
        estimate={ledger.population * dividend * cola}
        note={
          ledger.policies.ownership === "citizens"
            ? "Residents also receive " + Math.round(CITIZEN_PAYOUT * 100) + "% of machine profit."
            : "Paid from taxes. It does not grow when the machines do."
        }
        testId="dividend"
        onChange={(amount) => onPolicy("dividendAmount", amount)}
      />
    </div>
  );
}

