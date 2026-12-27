import { type Ledger } from "@/lib/sim/engine";
import { formatMarks } from "@/lib/sim/format";
export function Outlay({ ledger }: { ledger: Ledger }) {
  const rows = [
    ["Standing services", ledger.spend.standing],
    ["Police", ledger.spend.police ?? 0],
    ["Jobless stipend", ledger.spend.stipend],
    ["Citizen dividend", ledger.spend.dividend],
    ["Public works", ledger.spend.works],
    ["Retraining", ledger.spend.retrain],
    ["Firms paid · retraining", ledger.firmPaid?.retrain ?? 0],
    ["Firms paid · dividend", ledger.firmPaid?.dividend ?? 0],
    ["Home building", ledger.spend.homes ?? 0],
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
      aria-label="Last closed year"
    >
      <h3 className="font-sans text-sm font-medium text-muted-foreground">
        Last closed year · crypto coins
      </h3>
      {(ledger.automationTax ?? 0) > 0 ? (
        <p className="mt-2 text-sm tabular-nums text-muted-foreground" data-testid="automation-tax-note">
          Tax income includes <span className="text-ok">{formatMarks(ledger.automationTax ?? 0)}</span> of
          automation tax from taxed industries.
        </p>
      ) : null}
      <dl className="mt-3 flex flex-col gap-3">
        {rows.map(([label, amount]) => (
          <div key={String(label)} className="flex items-baseline justify-between gap-3 text-base">
            <dt>{label}</dt>
            <dd className="tabular-nums text-muted-foreground">{formatMarks(amount as number)}</dd>
          </div>
        ))}
        <div className="flex items-baseline justify-between gap-3 border-t border-border pt-3 text-base font-semibold">
          <dt>Balance</dt>
          <dd className={`tabular-nums ${balance < 0 ? "text-danger" : "text-foreground"}`}>
            {formatMarks(balance)}
          </dd>
        </div>
      </dl>
      {(ledger.firmPaid?.retrain ?? 0) + (ledger.firmPaid?.dividend ?? 0) > 0 ? (
        <p className="mt-3 text-sm text-muted-foreground">
          Firm payments come out of machine profit, not the reserve.
        </p>
      ) : null}
    </section>
  );
}
