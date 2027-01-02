import { type Ledger } from "@/lib/sim/engine";
import { formatInt } from "@/lib/sim/format";
import { share } from "./styles";
export function Ages({ ledger }: { ledger: Ledger }) {
  const ages = ledger.ages;
  const city = Math.max(1, ledger.population);
  const bands = [
    { label: "Children", count: ages.children, looking: ages.looking.children, bar: "bg-water" },
    { label: "Teens", count: ages.teens, looking: ages.looking.teens, bar: "bg-accent" },
    { label: "Adults", count: ages.adults, looking: ages.looking.adults, bar: "bg-gold" },
    { label: "Seniors", count: ages.seniors, looking: ages.looking.seniors, bar: "bg-violet" },
  ];
  const activeTotal = bands.reduce((sum, band) => sum + band.looking, 0);
  const unemployed = Math.max(0, ledger.laborForce - ledger.employed);
  return (
    <section data-nav-target="people"
      className="rounded-xl border border-border bg-card px-4 py-4"
      aria-label="Economically active"
      data-testid="ages"
    >
      <h2 className="font-sans text-sm font-medium text-muted-foreground">Economically active</h2>
      <p
        className="mt-1 font-sans text-metric font-semibold tabular-nums"
        data-testid="active-total"
      >
        {formatInt(activeTotal)}
      </p>
      <p className="mt-1 text-sm text-subtle">
        {share(activeTotal, city)} of residents are looking for work.
      </p>
      <ul className="mt-4 flex flex-col gap-4">
        {bands.map((band) => {
          const lookingShare = band.count > 0 ? band.looking / band.count : 0;
          const notLooking = band.count - band.looking;
          return (
            <li key={band.label}>
              <div className="flex items-baseline justify-between gap-3">
                <p className="text-base font-semibold">{band.label}</p>
                <p className="text-sm tabular-nums text-muted-foreground">
                  {share(band.count, city)} of the city
                </p>
              </div>
              <p className="text-sm tabular-nums text-subtle">{formatInt(band.count)} people</p>
              <div
                className="mt-2 flex h-3 overflow-hidden rounded-full bg-border"
                aria-hidden="true"
              >
                <span
                  className={`h-full ${band.bar}`}
                  style={{ width: `${lookingShare * 100}%` }}
                />
              </div>
              <div className="mt-2 flex items-baseline justify-between gap-3 text-sm">
                <span className="tabular-nums">
                  Looking {share(band.looking, band.count)}
                  <span className="text-subtle"> · {formatInt(band.looking)}</span>
                </span>
                <span className="tabular-nums text-muted-foreground">
                  Not looking {share(notLooking, band.count)}
                </span>
              </div>
            </li>
          );
        })}
      </ul>
      <p className="mt-4 text-sm text-muted-foreground">
        {formatInt(unemployed)} of the {formatInt(activeTotal)} looking do not have a job. That is
        the unemployment rate. Adults take the layoffs. Teens are hired into the new work. Seniors
        leave instead of queueing.
      </p>
      {ledger.transition.tenders > 0 ? (
        <p className="mt-2 text-sm text-muted-foreground">
          {formatInt(ledger.transition.laidOff)} adults are still out of the automated industries.
          {ledger.transition.retraining > 0
            ? ` ${formatInt(ledger.transition.retraining)} are moving into other work.`
            : " Retraining is off, so almost nobody is moving."}
          {` ${formatInt(ledger.transition.tenders)} jobs exist only to tend the machines.`}
        </p>
      ) : null}
    </section>
  );
}
