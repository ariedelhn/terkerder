import { useTr } from "@/lib/i18n";
import { type Ledger } from "@/lib/sim/engine";
import { formatMarks } from "@/lib/sim/format";
import {
  demandHint,
  demandOf,
  pct,
  privateSoldShare,
  soldTone,
} from "@/lib/sim/demand-view";
export function Outlay({ ledger }: { ledger: Ledger }) {
  const tr = useTr();
  const rows = [
    ["Standing services", ledger.spend.standing],
    ["Police", ledger.spend.police ?? 0],
    ["Jobless stipend", ledger.spend.stipend],
    ["Citizen dividend", ledger.spend.dividend],
    ["Public works", ledger.spend.works],
    ["Retraining", ledger.spend.retrain - (ledger.spend.retrainSetup ?? 0)],
    ["Retraining setup", ledger.spend.retrainSetup ?? 0],
    ["Firms paid · retraining", ledger.firmPaid?.retrain ?? 0],
    ["Firms paid · dividend", ledger.firmPaid?.dividend ?? 0],
    ["Home building", ledger.spend.homes ?? 0],
    ["Culture & Leisure", ledger.spend.culture ?? 0],
    ["Public hiring", ledger.spend.publicJobs ?? 0],
    ["Automation subsidies", ledger.spend.automationSubsidies ?? 0],
    ["Utilities autopilot", ledger.spend.utilitiesAuto ?? 0],
    ["Loan interest", ledger.spend.interest],
    ["Loan principal", ledger.spend.principal],
  ].filter((row, index) => index === 0 || (row[1] as number) > 0);
  const balance = ledger.taxRevenue - ledger.spending;
  return (
    <section
      className="rounded-xl border border-border bg-card px-4 py-4"
      aria-label={tr("Last closed year")}
    >
      <h3 className="font-sans text-sm font-medium text-muted-foreground">
        {tr("Last closed year · crypto coins")}
      </h3>
      {(ledger.automationTax ?? 0) > 0 ? (
        <p className="mt-2 text-sm tabular-nums text-muted-foreground" data-testid="automation-tax-note">
          {tr(`Tax income includes ${formatMarks(ledger.automationTax ?? 0)} of automation tax from taxed industries.`)}
        </p>
      ) : null}
      <dl className="mt-3 flex flex-col gap-3">
        {rows.map(([label, amount]) => (
          <div key={String(label)} className="flex items-baseline justify-between gap-3 text-base">
            <dt>{tr(String(label))}</dt>
            <dd className="tabular-nums text-muted-foreground">{formatMarks(amount as number)}</dd>
          </div>
        ))}
        <div className="flex items-baseline justify-between gap-3 border-t border-border pt-3 text-base font-semibold">
          <dt>{tr("Balance")}</dt>
          <dd className={`tabular-nums ${balance < 0 ? "text-danger" : "text-foreground"}`}>
            {formatMarks(balance)}
          </dd>
        </div>
      </dl>
      {(ledger.firmPaid?.retrain ?? 0) + (ledger.firmPaid?.dividend ?? 0) > 0 ? (
        <p className="mt-3 text-sm text-muted-foreground">
          {tr("Firm payments come out of machine profit, not the reserve.")}
        </p>
      ) : null}
    </section>
  );
}

const TONE_TEXT = { ok: "text-ok", warn: "text-warn", bad: "text-danger" } as const;

/** Policy row: household spending power and the share of private output that was sold. */
export function DemandRow({ ledger }: { ledger: Ledger }) {
  const tr = useTr();
  const book = demandOf(ledger);
  const sold = privateSoldShare(book);
  const powerTone = book.spendPower < 0.75 ? "bad" : book.spendPower < 0.9 ? "warn" : "ok";
  const savings = ledger.spend.civicSavings ?? 0;
  return (
    <section
      className="rounded-xl border border-border bg-card px-4 py-4"
      aria-label={tr("Demand")}
      data-testid="policy-demand"
    >
      <h3 className="font-sans text-sm font-medium text-muted-foreground">{tr("Demand · last closed year")}</h3>
      <dl className="mt-3 grid grid-cols-2 gap-3">
        <div className="min-w-0">
          <dt className="text-sm text-muted-foreground">{tr("Spending power")}</dt>
          <dd className={`font-sans text-2xl font-semibold tabular-nums ${TONE_TEXT[powerTone]}`} data-testid="demand-power">
            {pct(book.spendPower)}
          </dd>
        </div>
        <div className="min-w-0">
          <dt className="text-sm text-muted-foreground">{tr("Private output sold")}</dt>
          <dd className={`font-sans text-2xl font-semibold tabular-nums ${TONE_TEXT[soldTone(sold)]}`} data-testid="demand-sold">
            {pct(sold)}
          </dd>
        </div>
      </dl>
      <p className="mt-2 text-sm text-muted-foreground" data-testid="demand-hint">
        {tr(demandHint(book))}
      </p>
      {savings > 0 ? (
        <p className="mt-1 text-sm tabular-nums text-muted-foreground" data-testid="demand-civic-savings">
          {tr(`Automated city services saved ${formatMarks(savings)} of cost.`)}
        </p>
      ) : null}
      <p className="mt-1 text-xs text-subtle">
        {tr("Spending power is last year's household income per resident, compared with the founding (100%).")}
      </p>
    </section>
  );
}
