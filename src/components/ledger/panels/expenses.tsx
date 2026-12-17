import { serviceBill, type Ledger } from "@/lib/sim/engine";
import { fuelBill } from "@/lib/sim/energy";
import { formatMarks } from "@/lib/sim/format";

export function Expenses({ ledger }: { ledger: Ledger }) {
  const bill = serviceBill(ledger.works, ledger.energy);
  const fuel = fuelBill(ledger.energy);
  const rows = [...ledger.history].reverse().filter((mark) => typeof mark.powerCost === "number");
  return (
    <section
      className="rounded-xl border border-border bg-card px-4 py-4"
      aria-label="Utility expenses"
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
        <div className="flex items-baseline justify-between gap-3 border-t border-border pt-3 font-semibold">
          <dt>This year</dt>
          <dd className="tabular-nums">{formatMarks(bill.power + bill.water + bill.waste)}</dd>
        </div>
      </dl>
      {rows.length > 1 ? (
        <div className="mt-4 flex flex-col gap-3">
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
      ) : (
        <p className="mt-4 text-sm text-muted-foreground">
          Earlier years were not split this way. New years will be.
        </p>
      )}
    </section>
  );
}
