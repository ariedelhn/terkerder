import {
  asUtilitiesAuto,
  plantJobs,
  BASE_POP,
  UTILITY_AUTOPILOT_FEE,
  UTILITY_AUTOPILOT_SETUP,
  UTILITY_IDS,
  type Ledger,
  type ServiceId,
  type UtilityAutoChoice,
} from "@/lib/sim/engine";
import { useTr } from "@/lib/i18n";
import { formatMarks } from "@/lib/sim/format";

const NAMES: Record<ServiceId, string> = { power: "Power", water: "Water", waste: "Waste" };

const OPTIONS: readonly { id: UtilityAutoChoice; label: string }[] = [
  { id: "manual", label: "Manual" },
  { id: "auto", label: "Autopilot" },
];

function crewNote(id: ServiceId): string {
  return id === "power"
    ? "Power plant crews count as Energy jobs."
    : `${NAMES[id]} plant crews count as Government jobs.`;
}

/** Status lines for one utility's autopilot row. */
function autopilotRowText(
  ledger: Ledger,
  id: ServiceId,
): { status: string; pending: string | null; tone: "muted" | "warn" | "ok" } {
  const row = asUtilitiesAuto(ledger.utilitiesAuto)[id];
  const cola = (ledger.priceIndex ?? 100) / 100;
  const scale = (ledger.population / BASE_POP) * cola;
  const setup = formatMarks(Math.round(UTILITY_AUTOPILOT_SETUP * scale));
  const fee = formatMarks(Math.round(UTILITY_AUTOPILOT_FEE * scale));
  const jobs = plantJobs(id, ledger.works[id], ledger.energy);
  let status: string;
  let tone: "muted" | "warn" | "ok" = "muted";
  if (row.phase === "manual") {
    status = `Manual · setup ${setup} + 1-year rollout · then 1/10th plant crew and half upkeep · ${crewNote(id)}`;
  } else if (row.phase === "rolling") {
    status = `Rolling out · 1-year rollout in progress · setup ${setup} · 1 Build crew · goes live next year`;
    tone = "warn";
  } else {
    const paused =
      id === "power" && row.cleanHeld
        ? "Holding off clean builds and oil replacement: reserve too low"
        : row.paused === "reserve"
        ? "Paused: reserve too low"
        : row.paused === "crews"
          ? "Waiting for a free Build crew"
          : "active";
    status = `Live · ${paused} · fee ${fee}/yr · ${jobs} plant jobs · builds automated plants to keep 15% spare`;
    tone = row.paused || (id === "power" && row.cleanHeld) ? "warn" : "ok";
  }
  let pending: string | null = null;
  if (row.choice !== (row.phase === "manual" ? "manual" : "auto")) {
    if (row.phase === "manual") pending = "Next year: Rolling out · applies when the year advances";
    else if (row.phase === "rolling")
      pending = "Next year: Manual · rollout cancelled when the year advances (setup not refunded)";
    else pending = "Next year: Manual · applies when the year advances (automated plants stay automated)";
  } else if (row.phase === "rolling" && row.choice === "auto") {
    pending = null;
  }
  return { status, pending, tone };
}

export function UtilitiesAutopilotCard({
  ledger,
  onChoice,
}: {
  ledger: Ledger;
  onChoice: (id: ServiceId, choice: UtilityAutoChoice) => void;
}) {
  const tr = useTr();
  const book = asUtilitiesAuto(ledger.utilitiesAuto);
  return (
    <section
      aria-label={tr("Utilities autopilot")}
      data-testid="utilities-autopilot"
      data-nav-target="city.autopilot"
      className="rounded-xl border border-border bg-card px-4 py-4"
    >
      <h3 className="font-sans text-lg font-semibold">{tr("Utilities autopilot")}</h3>
      <p className="mt-1 text-sm text-muted-foreground">
        {tr("A city program for each utility. Turning it on starts a 1-year rollout; it goes live the year after. Once live it runs the plants automated and builds new ones to keep supply ahead of demand.")}
      </p>
      <div className="mt-3 flex flex-col gap-3">
        {UTILITY_IDS.map((id) => {
          const row = book[id];
          const text = autopilotRowText(ledger, id);
          return (
            <div
              key={id}
              data-testid={`autopilot-row-${id}`}
              className="rounded-lg border border-border bg-background/60 px-3 py-2.5"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-base font-semibold">{tr(NAMES[id])}</p>
                <span
                  className={`text-xs font-medium ${
                    row.phase === "on" ? "text-ok" : row.phase === "rolling" ? "text-warn" : "text-subtle"
                  }`}
                  data-testid={`autopilot-phase-${id}`}
                >
                  {tr(row.phase === "on" ? "Live" : row.phase === "rolling" ? "Rolling out" : "Manual")}
                </span>
              </div>
              <div
                role="radiogroup"
                aria-label={tr(`${NAMES[id]} autopilot`)}
                data-testid={`autopilot-${id}`}
                className="mt-2 grid grid-cols-2 gap-1 rounded-xl border border-border bg-background/60 p-1"
              >
                {OPTIONS.map((option) => {
                  const selected = row.choice === option.id;
                  return (
                    <button
                      key={option.id}
                      type="button"
                      role="radio"
                      aria-checked={selected}
                      data-testid={`autopilot-${id}-${option.id}`}
                      className={`min-h-11 min-w-0 rounded-lg px-1 text-sm font-semibold ${
                        selected ? "bg-accent text-accent-foreground" : "text-foreground/85 hover:bg-elevated"
                      }`}
                      onClick={() => onChoice(id, option.id)}
                    >
                      {tr(option.label)}
                    </button>
                  );
                })}
              </div>
              <p
                className={`mt-2 text-xs tabular-nums ${
                  text.tone === "ok" ? "text-ok" : text.tone === "warn" ? "text-warn" : "text-muted-foreground"
                }`}
                data-testid={`autopilot-status-${id}`}
              >
                {tr(text.status)}
              </p>
              {text.pending ? (
                <p className="mt-1 text-xs font-medium text-warn" data-testid={`autopilot-pending-${id}`}>
                  {tr(text.pending)}
                </p>
              ) : null}
            </div>
          );
        })}
      </div>
    </section>
  );
}

/** Shown in place of the manual build buttons while a utility's autopilot is live. */
export function AutopilotBuildsNote({ id }: { id: ServiceId }) {
  const tr = useTr();
  return (
    <p
      className="mt-4 rounded-xl border border-border bg-background/60 px-3 py-3 text-sm text-muted-foreground"
      data-testid={`autopilot-builds-${id}`}
    >
      {tr(`Autopilot manages ${NAMES[id].toLowerCase()} builds: it queues automated plants when spare capacity falls below 15%. Switch ${NAMES[id]} back to Manual above to build by hand again.`)}
    </p>
  );
}
