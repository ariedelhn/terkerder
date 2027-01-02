import { Hammer, PauseCircle, Sparkles, X } from "lucide-react";
import { tr, useTr } from "@/lib/i18n";
import {
  crewsSummary,
  homebuildCrews,
  utilityAutopilotRollouts,
  INDUSTRY_MODEL,
  PRIVATE_INDUSTRY_IDS,
  PUBLIC_INDUSTRY_IDS,
  sectorDef,
  ROLLOUT_YEARS,
  SERVICES,
  siteMachinesActive,
  TECHS,
  type BuildProject,
  type Ledger,
  type SectorId,
  type ServiceId,
} from "@/lib/sim/engine";
import { POWER_TYPES } from "@/lib/sim/energy";
import { formatMarks } from "@/lib/sim/format";

/** Format a year duration or remaining time cleanly for players (e.g. "1 yr", "1.5 yrs", "2 yrs"). */
export function formatYears(n: number): string {
  const rounded = Math.round(n * 2) / 2;
  const label = Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
  return `${label} ${rounded === 1 ? "yr" : "yrs"}`;
}

/** True when the last closed year paused construction due to cash shortfall. */
export function buildsPaused(ledger: Ledger): boolean {
  const projects = ledger.projects ?? [];
  if (!ledger.hasClosedYear || projects.length === 0) return false;
  if (ledger.spend.construction > 0) return false;
  const hadAusterity = ledger.events.some(
    (e) => e.year === ledger.year && e.label === "Austerity",
  );
  return hadAusterity && projects.some((p) => p.startedYear < ledger.year);
}

/** Plain name for a BuildProject. */
export function projectLabel(project: BuildProject): string {
  if (project.kind === "power") {
    const type = POWER_TYPES[project.powerKind ?? "oil"];
    return project.auto ? `Automated ${type.name.toLowerCase()}` : type.name;
  }
  const def = SERVICES.find((s) => s.id === project.kind);
  const name = def ? def.name.toLowerCase() : project.kind;
  return project.auto
    ? `Automated ${name} plant`
    : `${name.charAt(0).toUpperCase() + name.slice(1)} plant`;
}

/** Estimated years left for a project given current Build crew speed. */
export function yearsRemaining(project: BuildProject, speed: number): number {
  const left = Math.max(0, project.years - project.progress);
  if (left <= 0) return 0;
  return Math.max(0.5, Math.ceil((left / Math.max(0.25, speed)) * 2) / 2);
}

/** Plain-language incoming capacity notice for a utility service card. */
export function incomingNotice(ledger: Ledger, id: ServiceId): string | null {
  const list = (ledger.projects ?? []).filter((p) => p.kind === id);
  if (list.length === 0) return null;
  const { speed } = crewsSummary(ledger);
  const soonest = Math.min(...list.map((p) => yearsRemaining(p, speed)));
  const when = soonest <= 1 ? "next year" : `in ${formatYears(soonest)}`;
  if (list.length === 1) {
    return `${projectLabel(list[0]!)} arriving ${when}`;
  }
  if (id === "power") {
    return `${list.length} power builds underway · next arriving ${when}`;
  }
  const def = SERVICES.find((s) => s.id === id);
  const name = def ? def.name.toLowerCase() : id;
  return `${list.length} ${name} plants underway · next arriving ${when}`;
}

/** Compact Build crews bar shown at the top of the City and Technology panels. */
export function CrewsBar({ ledger }: { ledger: Ledger }) {
  const tr = useTr();
  const crews = crewsSummary(ledger);
  const overloaded = crews.over > 0;
  const paused = buildsPaused(ledger);
  const machines = siteMachinesActive(ledger.techs);
  const pct = Math.min(100, Math.round((crews.used / Math.max(1, crews.available)) * 100));
  const extraPct = Math.round((crews.costMultiplier - 1) * 100);
  const speedPct = Math.round(crews.speed * 100);

  const sources: string[] = [tr(`Base ${crews.breakdown.base}`)];
  if (crews.breakdown.population > 0) sources.push(tr(`Pop +${crews.breakdown.population}`));
  if (crews.breakdown.works > 0) sources.push(tr(`Public works +${crews.breakdown.works}`));
  if (crews.breakdown.retrain > 0) sources.push(tr(`Retraining +${crews.breakdown.retrain}`));
  if (crews.breakdown.office > 0) sources.push(tr(`Office +${crews.breakdown.office}`));
  if (crews.breakdown.techs > 0) sources.push(tr(`Tech +${crews.breakdown.techs}`));

  const uses: string[] = [];
  if (crews.bySource.plants > 0) uses.push(tr(`Plants ${crews.bySource.plants}`));
  if (crews.bySource.rollouts > 0) uses.push(tr(`Rollouts ${crews.bySource.rollouts}`));
  if (crews.bySource.homebuild > 0) uses.push(tr(`Homes ${crews.bySource.homebuild}`));
  if ((crews.bySource.culture ?? 0) > 0) uses.push(tr(`Culture setup ${crews.bySource.culture}`));

  return (
    <section
      aria-label={tr("Build crews")}
      data-testid="crews-bar"
      className={`rounded-xl border px-4 py-3 ${
        overloaded
          ? "border-warn/50 bg-warn/10"
          : paused
            ? "border-danger/50 bg-danger/10"
            : "border-border bg-card"
      }`}
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Hammer
            className={`size-4 shrink-0 ${overloaded ? "text-warn" : "text-accent"}`}
            strokeWidth={1.75}
            aria-hidden="true"
          />
          <h3 className="font-sans text-base font-semibold">{tr("Build crews")}</h3>
        </div>
        <span
          data-testid="crews-count"
          className={`text-sm font-semibold tabular-nums ${
            overloaded ? "text-warn" : "text-foreground"
          }`}
        >
          {crews.used} / {tr(`${crews.available} used`)}
        </span>
      </div>

      <div
        className="mt-2 h-2 w-full overflow-hidden rounded-full bg-white/10"
        role="progressbar"
        aria-valuenow={crews.used}
        aria-valuemin={0}
        aria-valuemax={crews.available}
        aria-label={tr("Build crews used")}
      >
        <div
          className={`h-full rounded-full transition-all ${overloaded ? "bg-warn" : "bg-accent"}`}
          style={{ width: `${pct}%` }}
        />
      </div>

      <p
        className={`mt-2 text-sm ${overloaded || crews.protestSlowdown > 0 ? "font-medium text-warn" : "text-muted-foreground"}`}
        data-testid="crews-status"
      >
        {overloaded
          ? tr(`Overloaded by ${crews.over} crew${crews.over === 1 ? "" : "s"}`) + " · " + tr(`+${extraPct}% build cost and ${speedPct}% build speed.`)
          : paused
            ? tr("Builds paused last year — short on cash. Progress is saved.")
            : crews.protestSlowdown > 0
              ? tr(`Protests slowed construction by ${Math.round(crews.protestSlowdown * 100)}% this year.`)
              : tr("Public works teams on schedule · normal build cost.")}
      </p>
      {overloaded && crews.protestSlowdown > 0 ? (
        <p className="mt-1 text-xs font-medium text-warn" data-testid="crews-protest-slowdown">
          {tr(`Protests slowed construction by ${Math.round(crews.protestSlowdown * 100)}% this year.`)}
        </p>
      ) : null}

      {machines ? (
        <p
          className="mt-1.5 inline-flex items-center gap-1 rounded-md bg-ok/15 px-2 py-0.5 text-xs font-medium text-ok"
          data-testid="site-machines-badge"
        >
          <Sparkles className="size-3.5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
          {tr("Site machines active · half time & half cost on new utility builds")}
        </p>
      ) : null}

      <p className="mt-2 text-xs text-subtle tabular-nums">
        {sources.join(" · ")}
        {uses.length > 0 ? ` — ${tr("Using:")} ${uses.join(" · ")}` : ""}
      </p>
    </section>
  );
}

/** Projects in progress list: utility/power builds + active private automation rollouts. */
export function ProjectsList({
  ledger,
  onCancel,
}: {
  ledger: Ledger;
  onCancel?: (projectId: string) => void;
}) {
  const tr = useTr();
  const projects = ledger.projects ?? [];
  const book = ledger.industry;
  const rollouts = book
    ? []
    : TECHS.filter((t) => {
        const s = ledger.techs[t.id];
        return s?.on && s.activeYears < ROLLOUT_YEARS;
      });
  const industryRollouts: { id: SectorId; label: string; pct: number }[] = [];
  if (book) {
    for (const id of PRIVATE_INDUSTRY_IDS) {
      const a = book.adoption[id] ?? 0;
      if (book.stance[id] === "subsidize" && a < INDUSTRY_MODEL[id].deep - 0.005)
        industryRollouts.push({ id, label: tr(`${sectorDef(id).name} · subsidized automation`), pct: a / INDUSTRY_MODEL[id].deep });
    }
    for (const id of PUBLIC_INDUSTRY_IDS) {
      const a = book.adoption[id] ?? 0;
      if (book.civic[id] === "modernize" && a < INDUSTRY_MODEL[id].deep - 0.005)
        industryRollouts.push({ id, label: tr(`${sectorDef(id).name} · city modernization`), pct: a / INDUSTRY_MODEL[id].deep });
    }
  }
  const homesCrews = homebuildCrews(ledger.policies);
  const pilotRollouts = utilityAutopilotRollouts(ledger);

  if (
    projects.length === 0 &&
    rollouts.length === 0 &&
    industryRollouts.length === 0 &&
    homesCrews === 0 &&
    pilotRollouts.length === 0
  )
    return null;

  const crews = crewsSummary(ledger);
  const paused = buildsPaused(ledger);
  const machines = siteMachinesActive(ledger.techs);
  const cola = (ledger.priceIndex ?? 100) / 100;

  return (
    <section
      aria-label={tr("Projects in progress")}
      data-testid="projects-list"
      className="rounded-xl border border-border bg-card px-4 py-3"
    >
      <div className="flex items-center justify-between gap-2">
        <h3 className="font-sans text-base font-semibold">{tr("Projects in progress")}</h3>
        <span className="text-xs text-subtle tabular-nums">
          {tr(`${projects.length + rollouts.length + industryRollouts.length + pilotRollouts.length} active`)}
        </span>
      </div>

      <div className="mt-2.5 flex flex-col gap-2.5">
        {projects.map((p) => {
          const pct = Math.min(100, Math.round((p.progress / Math.max(0.1, p.years)) * 100));
          const left = yearsRemaining(p, crews.speed);
          const step = Math.min(Math.max(0, p.years - p.progress), crews.speed);
          const yearlyCost = Math.round(p.totalCost * (step / Math.max(0.1, p.years)) * crews.costMultiplier * cola);
          const isPaused = paused && p.startedYear < ledger.year;
          const isNew = p.progress === 0;
          return (
            <div
              key={p.id}
              data-testid={`project-${p.id}`}
              className="rounded-lg border border-border bg-background/60 px-3 py-2.5"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-semibold text-foreground">{tr(projectLabel(p))}</p>
                  <div className="mt-1 flex flex-wrap items-center gap-1.5">
                    {isPaused ? (
                      <span className="inline-flex items-center gap-1 rounded bg-warn/15 px-1.5 py-0.5 text-xs font-medium text-warn">
                        <PauseCircle className="size-3 shrink-0" aria-hidden="true" />
                        {tr("Paused · short on cash")}
                      </span>
                    ) : null}
                    {machines ? (
                      <span className="rounded bg-ok/15 px-1.5 py-0.5 text-xs font-medium text-ok">
                        {tr("Site machines · ½ time & cost")}
                      </span>
                    ) : null}
                  </div>
                </div>
                {onCancel ? (
                  <button
                    type="button"
                    aria-label={tr(`Cancel ${projectLabel(p)}`)}
                    className="inline-flex min-h-8 shrink-0 items-center gap-1 rounded-lg border border-border px-2 text-xs text-muted-foreground hover:text-foreground"
                    onClick={() => onCancel(p.id)}
                  >
                    <X className="size-3.5" aria-hidden="true" />
                    {tr("Cancel")}
                  </button>
                ) : null}
              </div>

              <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-white/10">
                <div
                  className={`h-full rounded-full ${isPaused ? "bg-warn" : "bg-accent"}`}
                  style={{ width: `${Math.max(isNew ? 8 : pct, 8)}%` }}
                />
              </div>

              <p className="mt-1.5 text-xs text-muted-foreground tabular-nums">
                {isNew ? tr("Starts next year") : tr(`${pct}% done`)} ·{" "}
                {left <= 1 ? tr("ready next year") : tr(`${formatYears(left)} left`)} ·{" "}
                {tr(`${p.crews} crew${p.crews === 1 ? "" : "s"}/yr`)} · {tr(`${formatMarks(yearlyCost)}/yr`)}
              </p>
            </div>
          );
        })}

        {rollouts.map((t) => {
          const st = ledger.techs[t.id];
          const done = st?.activeYears ?? 0;
          const left = Math.max(1, ROLLOUT_YEARS - done);
          const pct = Math.min(100, Math.round((done / ROLLOUT_YEARS) * 100));
          return (
            <div
              key={t.id}
              data-testid={`rollout-${t.id}`}
              className="rounded-lg border border-border bg-background/60 px-3 py-2.5"
            >
              <p className="text-sm font-semibold text-foreground">{tr(`${t.name} · private rollout`)}</p>
              <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-white/10">
                <div
                  className="h-full rounded-full bg-gold"
                  style={{ width: `${Math.max(done === 0 ? 8 : pct, 8)}%` }}
                />
              </div>
              <p className="mt-1.5 text-xs text-muted-foreground tabular-nums">
                {done === 0 ? tr("Starts next year") : tr(`Year ${done} of ${ROLLOUT_YEARS}`)} ·{" "}
                {tr(`${formatYears(left)} left`)} · {tr("1 crew")} · {tr("no city cost")}
              </p>
            </div>
          );
        })}

        {industryRollouts.map((r) => {
          const pct = Math.min(100, Math.round(r.pct * 100));
          return (
            <div
              key={r.id}
              data-testid={`industry-rollout-${r.id}`}
              className="rounded-lg border border-border bg-background/60 px-3 py-2.5"
            >
              <p className="text-sm font-semibold text-foreground">{tr(r.label)}</p>
              <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-white/10">
                <div className="h-full rounded-full bg-gold" style={{ width: `${Math.max(pct, 8)}%` }} />
              </div>
              <p className="mt-1.5 text-xs text-muted-foreground tabular-nums">
                {tr(`${pct}% of full rollout`)} · {tr("1 crew")}
              </p>
            </div>
          );
        })}

        {pilotRollouts.map((r) => (
          <div
            key={"autopilot-" + r.id}
            data-testid={"autopilot-rollout-" + r.id}
            className="rounded-lg border border-border bg-background/60 px-3 py-2.5"
          >
            <p className="text-sm font-semibold text-foreground">{tr(r.label)}</p>
            <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-white/10">
              <div className="h-full rounded-full bg-gold" style={{ width: "50%" }} />
            </div>
            <p className="mt-1.5 text-xs text-muted-foreground tabular-nums">
              {tr("Year 1 of 1 · goes live next year · 1 crew")}
            </p>
          </div>
        ))}

        {homesCrews > 0 ? (
          <p className="text-xs text-muted-foreground tabular-nums">
            {tr(`City home building is using ${homesCrews} crew${homesCrews === 1 ? "" : "s"}/yr.`)}
          </p>
        ) : null}
      </div>
    </section>
  );
}
