import { SECTORS, asShortYears, utilityShortPain } from "@/lib/sim/engine";
import { formatMarks } from "@/lib/sim/format";
import { dealOf, FIRM_AI, jobsGap, serviceOutlook, SERVICES, type Ledger } from "@/lib/sim/engine";
import { formatInt, formatPct } from "@/lib/sim/format";
import { SERVICE_ICON, SERVICE_TONE } from "./styles";
import { gaugePosition } from "./gauge";
export function UtilityShortNote({ ledger }: { ledger: Ledger }) {
  const pain = utilityShortPain(ledger.covers, asShortYears(ledger.shortYears));
  if (pain.total <= 0) return null;
  const bits: string[] = [];
  if (pain.power > 0) {
    bits.push(
      `Rolling blackouts: power is at ${Math.round(ledger.covers.power * 100)}%, costing about ${pain.power.toFixed(1)} stability`,
    );
  }
  if (pain.water > 0) {
    bits.push(
      `Water rationing: plants cover ${Math.round(ledger.covers.water * 100)}%, costing about ${pain.water.toFixed(1)} stability and straining health`,
    );
  }
  if (pain.waste > 0) {
    bits.push(
      `Garbage is piling up: waste plants cover ${Math.round(ledger.covers.waste * 100)}%, fouling the air and costing about ${pain.waste.toFixed(1)} stability`,
    );
  }
  const last = bits.length > 1 ? bits.pop() : null;
  const text = last ? `${bits.join(". ")}. ${last}` : bits[0];
  return (
    <p className="mt-2 text-sm text-warn" data-testid="utility-short-note">
      {text}. The longer a shortfall lasts, the more it costs. Stage a plant in City.
    </p>
  );
}

export function ServiceMeters({ ledger, onOpen }: { ledger: Ledger; onOpen: () => void }) {
  return (
    <div className="grid grid-cols-3 gap-2" aria-label="City services">
      {SERVICES.map((def) => {
        const look = serviceOutlook(ledger, def.id);
        const tone = SERVICE_TONE[def.id];
        const Icon = SERVICE_ICON[def.id];
        const cover = ledger.hasClosedYear ? ledger.covers[def.id] : look.cover;
        const nextPct = Math.round(Math.min(look.nextCover, 1.5) * 100);
        const marker = gaugePosition(cover);
        return (
          <button
            key={def.id}
            type="button"
            onClick={onOpen}
            className="min-h-24 rounded-xl border border-border bg-card px-2 py-2 text-left"
          >
            <span className={`flex items-center gap-1 text-sm ${tone.text}`}>
              <Icon className="size-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
              {def.name}
            </span>
            <span
              className={`mt-1 block text-lg font-semibold tabular-nums ${cover < 1 ? "text-warn" : tone.text}`}
            >
              {Math.round(Math.min(cover, 1.5) * 100)}%
            </span>
            <span
              className={`block text-sm tabular-nums ${nextPct < 100 ? "text-warn" : "text-subtle"}`}
            >
              Next year {nextPct}%
            </span>
            <span className="relative mt-2 block h-4" aria-hidden="true">
              <span
                className="absolute top-0 size-0 -translate-x-1/2 border-x-[5px] border-t-[6px] border-x-transparent border-t-foreground"
                style={{ left: `${marker}%` }}
              />
              <span
                className="absolute right-0 bottom-0 left-0 h-1.5 rounded-full"
                style={{
                  background:
                    "linear-gradient(to right, var(--color-danger) 0%, var(--color-warn) 34%, var(--color-ok) 68%, var(--color-ok) 100%)",
                }}
              />
            </span>
          </button>
        );
      })}
    </div>
  );
}

export function AiFigures({ ledger }: { ledger: Ledger }) {
  const jobs = ledger.jobs;
  const adoption = ledger.ai.adoption;
  const gap = jobsGap(ledger.history);
  const office = adoption.office ?? 0;
  const firmSectors = SECTORS.filter((sector) => FIRM_AI[sector.id].ceiling > 0);
  const firmShare =
    firmSectors.reduce((sum, sector) => {
      const snap = ledger.sectors.find((item) => item.id === sector.id);
      return sum + (adoption[sector.id] ?? 0) * ((snap?.employed ?? 0) + (snap?.automatons ?? 0));
    }, 0) /
    Math.max(
      1,
      firmSectors.reduce((sum, sector) => {
        const snap = ledger.sectors.find((item) => item.id === sector.id);
        return sum + (snap?.employed ?? 0) + (snap?.automatons ?? 0);
      }, 0),
    );
  const deal = dealOf(ledger.policies);
  const owner =
    deal === "offramp"
      ? "Firms keep full pace and pay 40% of machine profit into retraining and a dividend. That money does not come from the reserve."
      : ledger.policies.ownership === "firms"
        ? deal === "levy"
          ? "The levy is on: firms adopt at half pace and pay extra tax on the profit."
          : "Hands off: firms keep the profit and adopt at full pace."
        : ledger.policies.ownership === "city"
          ? "The city takes much of the profit, so firms adopt a little slower."
          : "Residents share the profit, so firms adopt slower.";
  return (
    <section
      className="mt-4 rounded-xl border border-border bg-card px-4 py-4"
      aria-label="AI at work"
      data-testid="ai-figures"
    >
      <h2 className="font-sans text-sm font-medium text-muted-foreground">AI at work</h2>
      <p className="mt-1 text-sm text-muted-foreground">
        Firms hand work to AI on their own, desk jobs first. Few people are fired: firms just stop
        replacing the people who leave, and stop hiring new graduates. {owner}
      </p>
      <dl className="mt-3 flex flex-col gap-2 text-base">
        <div className="flex items-baseline justify-between gap-3">
          <dt>Office work done by AI</dt>
          <dd className="tabular-nums text-accent" data-testid="ai-office">
            {formatPct(office)}
          </dd>
        </div>
        <div className="flex items-baseline justify-between gap-3">
          <dt>Private work done by firms&apos; AI</dt>
          <dd className="tabular-nums">{formatPct(firmShare)}</dd>
        </div>
        <div className="flex items-baseline justify-between gap-3">
          <dt>Jobs firms gave to AI</dt>
          <dd className="tabular-nums">{formatInt(jobs.aiJobs)}</dd>
        </div>
        <div className="flex items-baseline justify-between gap-3">
          <dt>Openings left unfilled this year</dt>
          <dd className="tabular-nums" data-testid="ai-frozen">
            {formatInt(jobs.frozen)}
          </dd>
        </div>
        <div className="flex items-baseline justify-between gap-3">
          <dt>Young people without a job</dt>
          <dd className="tabular-nums">
            {formatInt(jobs.youthUnemployed)} of {formatInt(jobs.youthLooking)}
          </dd>
        </div>
        <div className="flex items-baseline justify-between gap-3">
          <dt>Desk workers still jobless</dt>
          <dd
            className={`tabular-nums ${jobs.officeJobless > ledger.laborForce * 0.02 ? "text-warn" : ""}`}
          >
            {formatInt(jobs.officeJobless)}
          </dd>
        </div>
        <div className="flex items-baseline justify-between gap-3">
          <dt>Desk workers now in shops and services</dt>
          <dd className="tabular-nums">{formatInt(jobs.downshift)}</dd>
        </div>
        <div className="flex items-baseline justify-between gap-3">
          <dt>Extra public jobs</dt>
          <dd className="tabular-nums">
            {formatInt(jobs.publicJobs)}
            {ledger.spend.publicJobs > 0 ? ` · ${formatMarks(ledger.spend.publicJobs)}/yr` : ""}
          </dd>
        </div>
        {gap ? (
          <div className="flex items-baseline justify-between gap-3 border-t border-border pt-2">
            <dt>Jobs expected from output</dt>
            <dd className="tabular-nums">
              {formatInt(gap.expected)} vs {formatInt(gap.actual)}
            </dd>
          </div>
        ) : null}
      </dl>
      <p className="mt-2 text-sm text-subtle">
        Desk workers who lose out crowd into shop work and push that pay down. Jobless desk workers
        and shut-out young people weigh on stability more than other unemployment.
      </p>
    </section>
  );
}
