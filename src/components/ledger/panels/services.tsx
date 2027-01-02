import { useEffect, useState } from "react";
import { useTr } from "@/lib/i18n";
import { getNavTarget, type NavRequest } from "@/lib/sim/nav-targets";
import { Zap } from "lucide-react";
import {
  canStageCrews,
  crewsSummary,
  dueThisYear,
  OVERLOAD_COST_STEP,
  projectSpec,
  siteMachinesActive,
  interestRemaining,
  LOAN_SIZE,
  LOAN_TERM,
  nextLoanRate,
  PLANT_CREW,
  plantJobs,
  serviceBill,
  serviceOutlook,
  SERVICES,
  MEGA_DEFS,
  MEGA_IDS,
  asMega,
  megaSpec,
  megaUnlocked,
  type Ledger,
  type MegaId,
  type ServiceId,
} from "@/lib/sim/engine";
import {
  fuelBill,
  kindUnlocked,
  MAX_TIDAL,
  oilCount,
  oilShare,
  plantCrew,
  plantFuel,
  plantMw,
  plantUpkeep,
  POWER_KINDS,
  POWER_TYPES,
  powerUpkeep,
  RESEARCH,
  researchDef,
  researchStatus,
  retireTarget,
  stageRoom,
  tidalCount,
  windCount,
  MAX_WIND,
  upkeepFactor,
  worksFactor,
  type PowerKind,
  type ResearchId,
} from "@/lib/sim/energy";
import { formatMarks } from "@/lib/sim/format";
import { SERVICE_ICON, SERVICE_TONE } from "./styles";
import { formatService } from "./service-format";
import { CrewsBar, formatYears, incomingNotice, ProjectsList } from "./crews";
import {
  AutopilotBuildsNote,
  UtilitiesAutopilotCard,
} from "./autopilot-card";
import { asUtilitiesAuto } from "@/lib/sim/engine";

function autopilotLive(ledger: Ledger, id: ServiceId): boolean {
  return asUtilitiesAuto(ledger.utilitiesAuto)[id].phase === "on";
}
import type { UtilityAutoChoice } from "@/lib/sim/engine";
export function CityList({
  ledger,
  onStage,
  onStagePower,
  onStageMega,
  onCancelMega,
  onCancelProject,
  onRetire,
  onOpenResearch,
  onBorrow,
  onPrepay,
  onAutopilot,
  navRequest,
}: {
  ledger: Ledger;
  onStage: (id: ServiceId, kind: "crew" | "auto") => void;
  onStagePower: (kind: PowerKind, mode: "crew" | "auto") => void;
  onStageMega?: (id: MegaId) => void;
  onCancelMega?: (id: MegaId) => void;
  onCancelProject?: (projectId: string) => void;
  onRetire: () => void;
  onOpenResearch: () => void;
  onBorrow: () => void;
  onPrepay: (id: string, amount: number) => void;
  onAutopilot?: (id: ServiceId, choice: UtilityAutoChoice) => void;
  navRequest?: NavRequest | null;
}) {
  const tr = useTr();
  const loans = ledger.loans ?? [];
  const nextRate = nextLoanRate(loans.length);
  const crews = crewsSummary(ledger);
  const cola = (ledger.priceIndex ?? 100) / 100;
  const machines = siteMachinesActive(ledger.techs);
  return (
    <div className="flex flex-col gap-3" data-nav-target="city">
      <CrewsBar ledger={ledger} />
      {onAutopilot ? <UtilitiesAutopilotCard ledger={ledger} onChoice={onAutopilot} /> : null}
      <ProjectsList ledger={ledger} onCancel={onCancelProject} />
      <p className="text-sm text-muted-foreground" data-testid="crime">
        {tr(`Crime is ${ledger.crime}.`)}{" "}
        {tr(
          ledger.protest
            ? "A protest is on. Firms are leaving."
            : "It climbs when people are out of work or a service runs short.",
        )}
      </p>
      {SERVICES.map((def) => {
        if (def.id === "power") {
          return (
            <PowerCard
              key={def.id}
              ledger={ledger}
              onStage={onStagePower}
              onRetire={onRetire}
              onOpenResearch={onOpenResearch}
              navRequest={navRequest}
            />
          );
        }
        const plant = ledger.works[def.id];
        const look = serviceOutlook(ledger, def.id);
        const tone = SERVICE_TONE[def.id];
        const used = look.capacity > 0 ? look.demand / look.capacity : 1;
        const nextPct = Math.round(Math.min(look.nextCover, 1.5) * 100);
        const Icon = SERVICE_ICON[def.id];
        const incoming = incomingNotice(ledger, def.id);
        const queuedHere = (ledger.projects ?? []).filter((p) => p.kind === def.id && p.progress === 0);
        const replacingCrews = queuedHere.reduce((sum, p) => sum + p.crews, 0);
        return (
          <article key={def.id} className="rounded-xl border border-border bg-card px-4 py-4" data-nav-target={`city.${def.id}`}>
            <div className="flex items-start gap-3">
              <Icon
                className={`mt-1 size-6 shrink-0 ${tone.text}`}
                strokeWidth={1.75}
                aria-hidden="true"
              />
              <div className="min-w-0 flex-1">
                <h3 className="font-sans text-lg font-semibold">{tr(def.name)}</h3>
                <p className="text-sm text-muted-foreground">{tr(def.detail)}</p>
                <p className="mt-3 text-base tabular-nums">
                  {tr(`Uses ${formatService(look.demand, def.unit)} this year`)}
                </p>
                <p className="text-sm text-muted-foreground tabular-nums">
                  {tr(`${Math.round(used * 100)}% of ${formatService(look.capacity, def.unit)} built`)}
                </p>
                <p
                  className={`mt-2 text-base font-semibold tabular-nums ${nextPct < 100 ? "text-warn" : "text-foreground"}`}
                >
                  {tr(`Next year ${formatService(look.nextDemand, def.unit)} · ${nextPct}% covered`)}
                </p>
                {incoming ? (
                  <p className="mt-1 text-sm font-medium text-accent" data-testid={`incoming-${def.id}`}>
                    {tr(incoming)}
                  </p>
                ) : null}
                <p className="text-sm text-subtle tabular-nums">
                  {tr(`${plantJobs(def.id, plant)} government jobs`)} · {tr(`${plant.plants} staffed`)} ·{" "}
                  {tr(`${plant.auto ?? 0} automated`)}
                  {plant.staged > 0 ? " · " + tr("one plant staged") : ""}
                  {" · "}
                  {tr(`${formatMarks(serviceBill(ledger.works, ledger.energy)[def.id])} crypto coins a year`)}
                </p>
              </div>
            </div>
            {autopilotLive(ledger, def.id) ? (
              <AutopilotBuildsNote id={def.id} />
            ) : (
            <div className="mt-4 flex flex-col gap-2">
              {(["crew", "auto"] as const).map((mode) => {
                const auto = mode === "auto";
                const active = plant.staged > 0 && plant.stagedAuto === auto;
                const spec = projectSpec(def.id, undefined, auto, ledger.techs);
                const yearlyBuild = (spec.totalCost / spec.years) * cola;
                const canFit = active || canStageCrews(ledger, spec.crews, replacingCrews);
                const nextUsed = crews.used - replacingCrews + spec.crews;
                const nextOver = Math.max(0, nextUsed - crews.available);
                const upkeep = def.yearlyCost * (auto ? 0.5 : 1) * upkeepFactor(ledger.energy) * cola;
                return (
                  <button
                    key={mode}
                    type="button"
                    data-testid={`stage-${def.id}-${mode}`}
                    disabled={!canFit}
                    className={`flex min-h-16 w-full flex-col items-center justify-center rounded-xl px-3 py-2 text-center ${
                      active
                        ? "bg-accent text-accent-foreground"
                        : !canFit
                          ? "border border-border bg-background/40 text-muted-foreground opacity-60"
                          : "border border-border bg-background text-foreground"
                    }`}
                    onClick={() => onStage(def.id, mode)}
                  >
                    <span className="text-base font-semibold">
                      {active
                        ? tr(`${auto ? "Automated" : "Staffed"} plant queued · tap to cancel`)
                        : tr(`${auto ? "Automated" : "Staffed"} · ${auto ? Math.round(PLANT_CREW[def.id] * 0.1) : PLANT_CREW[def.id]} jobs`)}
                    </span>
                    {active ? null : (
                      <>
                        <span className="text-sm tabular-nums">
                          {tr(formatYears(spec.years))} · {tr(`${spec.crews} crew${spec.crews === 1 ? "" : "s"}/yr`)} ·{" "}
                          {tr(`${formatMarks(yearlyBuild)}/yr` + (machines ? " (½ cost)" : ""))} · +
                          {formatService(def.plant * worksFactor(ledger.energy), def.unit)}
                        </span>
                        <span className="text-xs text-muted-foreground tabular-nums">
                          {tr(`Upkeep ${formatMarks(upkeep)}/yr`)}
                          {!canFit
                            ? " · " + tr("Crews at 2× limit")
                            : nextOver > 0
                              ? " · " + tr(`Pushes crews over (+${Math.min(90, Math.round(nextOver * OVERLOAD_COST_STEP * 100))}% cost)`)
                              : ""}
                        </span>
                      </>
                    )}
                  </button>
                );
              })}
            </div>
            )}
          </article>
        );
      })}


      <article
        className="rounded-xl border border-border bg-card px-4 py-4"
        data-testid="mega-buildings-section"
        data-nav-target="city.megabuildings"
      >
        <div className="flex items-baseline justify-between gap-2">
          <h3 className="font-sans text-lg font-semibold">{tr("Mega-buildings")}</h3>
          <span className="text-xs text-muted-foreground">
            {tr(megaSpec("arcology", ledger.techs).years < MEGA_DEFS.arcology.years ? "Site machines: ½ cost & time" : "Fixed map slots")}
          </span>
        </div>
        <p className="mt-1 text-sm text-muted-foreground">
          {tr("Late-game landmarks built on existing city slots. Heavy on Build crews and yearly upkeep, with real trade-offs.")}
        </p>
        <div className="mt-4 flex flex-col gap-3">
          {MEGA_IDS.map((id) => {
            const def = MEGA_DEFS[id];
            const mega = asMega(ledger.mega);
            const built = mega.built[id];
            const inFlight = mega.active.find((p) => p.id === id);
            const unlock = megaUnlocked(id, ledger);
            const spec = megaSpec(id, ledger.techs);
            const atCap = built >= def.cap;
            const canFit = canStageCrews(ledger, spec.crews);
            const paused = false;
            const canStart = !atCap && !inFlight && unlock.unlocked && canFit && !paused && Boolean(onStageMega);

            return (
              <div
                key={id}
                className="rounded-xl border border-border bg-elevated/40 px-3 py-3"
                data-testid={"mega-card-" + id}
                data-nav-target={`city.mega.${id}`}
              >
                <div className="flex items-baseline justify-between gap-2">
                  <p className="text-base font-semibold">{tr(def.name)}</p>
                  <span className="text-xs font-medium text-muted-foreground tabular-nums">
                    {tr(`${built}/${def.cap} built`)} · {tr(def.footprint)}
                  </span>
                </div>
                <p className="mt-1 text-sm text-foreground">{tr(def.benefit)}</p>
                <p className="mt-0.5 text-xs text-muted-foreground">{tr(def.tradeOff)}</p>
                <p className="mt-2 text-xs text-muted-foreground tabular-nums">
                  {formatMarks(spec.totalCost)} · {tr(`${spec.years} yr${spec.years === 1 ? "" : "s"}`)} ·{" "}
                  {tr(`${spec.crews} crews/yr`)} · {tr(`Upkeep ${formatMarks(def.upkeep)}/yr`)}
                  {def.powerDrawMw > 0 ? " · " + tr(`${def.powerDrawMw} MW draw`) : ""}
                </p>
                {inFlight ? (
                  <div className="mt-3">
                    <div className="flex items-center justify-between text-xs text-muted-foreground tabular-nums">
                      <span>
                        {tr(`Under construction · ${inFlight.progress.toFixed(1)} / ${inFlight.years} yrs`)}
                      </span>
                      {onCancelMega ? (
                        <button
                          type="button"
                          className="min-h-8 rounded-lg border border-border px-2.5 text-xs font-semibold text-foreground"
                          data-testid={"mega-cancel-" + id}
                          onClick={() => onCancelMega(id)}
                        >
                          {tr("Cancel")}
                        </button>
                      ) : null}
                    </div>
                    <div className="mt-1.5 h-2 w-full overflow-hidden rounded-full bg-border">
                      <div
                        className="h-full rounded-full bg-accent"
                        style={{
                          width: `${Math.min(100, Math.round((inFlight.progress / Math.max(0.5, inFlight.years)) * 100))}%`,
                        }}
                      />
                    </div>
                  </div>
                ) : (
                  <button
                    type="button"
                    disabled={!canStart}
                    data-testid={"mega-stage-" + id}
                    onClick={() => onStageMega?.(id)}
                    className={
                      "mt-3 min-h-11 w-full rounded-xl px-3 text-sm font-semibold " +
                      (canStart
                        ? "bg-accent text-accent-foreground"
                        : "bg-border/60 text-muted-foreground")
                    }
                  >
                    {atCap
                      ? tr("Built (max reached)")
                      : !unlock.unlocked
                        ? tr(`Locked · ${unlock.reason}`)
                        : paused
                          ? tr("Paused during austerity")
                          : !canFit
                            ? tr("Crews at 2× limit")
                            : tr(`Build ${def.name} · ${formatMarks(spec.totalCost)}`)}
                  </button>
                )}
              </div>
            );
          })}
        </div>
      </article>

      <article className="rounded-xl border border-border bg-card px-4 py-4" data-nav-target="city.loans">
        <h3 className="font-sans text-lg font-semibold">{tr("Loans")}</h3>
        <p className="mt-1 text-sm text-muted-foreground">
          {tr(`Each loan is ${formatMarks(LOAN_SIZE)} crypto coins for ${LOAN_TERM} years. The yearly bill pays interest and principal, so the balance falls. Early years are heavier on interest. A lump payment cuts the interest left.`)}
        </p>
        <p className="mt-3 font-sans text-2xl font-semibold tabular-nums">
          {formatMarks(ledger.debt)}
        </p>
        <p className="text-sm text-subtle">
          {loans.length === 0 ? tr("No loans") : tr(`${loans.length} open`)}
          {" · "}
          {tr(`next loan ${(nextRate * 100).toFixed(1)}%`)}
        </p>
        <button
          type="button"
          className="mt-4 min-h-14 w-full rounded-xl bg-accent px-3 text-base font-semibold text-accent-foreground"
          onClick={onBorrow}
        >
          {tr(`Borrow ${formatMarks(LOAN_SIZE)} · ${(nextRate * 100).toFixed(1)}%`)}
        </button>
        <div className="mt-4 flex flex-col gap-3">
          {loans.map((loan) => {
            const due = dueThisYear(loan);
            const left = interestRemaining(loan);
            const cash = Math.max(0, ledger.treasury);
            const chips = [10_000_000, 20_000_000, 40_000_000];
            return (
              <article key={loan.id} className="rounded-xl border border-border px-3 py-3">
                <p className="text-lg font-semibold">
                  {tr(`Loan ${loan.name} · ${(loan.rate * 100).toFixed(1)}%`)}
                </p>
                <p className="text-sm text-muted-foreground tabular-nums">
                  {tr(`Year ${loan.paid + 1} of ${loan.term}`)} · {tr(`balance ${formatMarks(loan.balance)}`)}
                </p>
                <p className="mt-2 text-base tabular-nums">
                  {tr(`This year ${formatMarks(due.interest)} interest`)} · {tr(`${formatMarks(due.principal)} principal`)}
                </p>
                <p className="text-sm text-subtle tabular-nums">
                  {tr(`Interest left on the schedule ${formatMarks(left)}`)}
                </p>
                <div className="mt-3 grid grid-cols-2 gap-2">
                  {chips.map((amount) => (
                    <button
                      key={amount}
                      type="button"
                      className="min-h-12 rounded-xl border border-border px-2 text-sm font-semibold disabled:opacity-40"
                      disabled={cash < amount || loan.balance < amount}
                      onClick={() => onPrepay(loan.id, amount)}
                    >
                      {tr(`Pay ${formatMarks(amount)}`)}
                    </button>
                  ))}
                  <button
                    type="button"
                    className="min-h-12 rounded-xl border border-border px-2 text-sm font-semibold disabled:opacity-40"
                    disabled={cash < loan.balance}
                    onClick={() => onPrepay(loan.id, loan.balance)}
                  >
                    {tr("Pay off")}
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      </article>
    </div>
  );
}

const KIND_TONE: Record<PowerKind, string> = {
  oil: "text-coral",
  solar: "text-water",
  tidal: "text-ok",
  wind: "text-sky-300",
};

export function PowerCard({
  ledger,
  onStage,
  onRetire,
  onOpenResearch,
  navRequest,
}: {
  ledger: Ledger;
  onStage: (kind: PowerKind, mode: "crew" | "auto") => void;
  onRetire: () => void;
  onOpenResearch: () => void;
  navRequest?: NavRequest | null;
}) {
  const tr = useTr();
  const energy = ledger.energy;
  const plant = ledger.works.power;
  const def = SERVICES.find((item) => item.id === "power")!;
  const look = serviceOutlook(ledger, "power");
  const [pick, setPick] = useState<PowerKind>(plant.staged > 0 ? energy.stagedKind : "oil");
  useEffect(() => {
    if (!navRequest) return;
    const target = getNavTarget(navRequest.id);
    if ("subAction" in target && target.subAction.kind === "power-kind") {
      setPick(target.subAction.value);
    }
  }, [navRequest]);
  const used = look.capacity > 0 ? look.demand / look.capacity : 1;
  const nextPct = Math.round(Math.min(look.nextCover, 1.5) * 100);
  const cola = ledger.priceIndex / 100;
  const type = POWER_TYPES[pick];
  const unlocked = kindUnlocked(energy, pick);
  const room = stageRoom(energy, pick);
  const fuel = fuelBill(energy);
  const share = oilShare(energy);
  const retiring = energy.retire > 0;
  const target = retireTarget(energy);
  const incoming = incomingNotice(ledger, "power");
  const crews = crewsSummary(ledger);
  const machines = siteMachinesActive(ledger.techs);
  const queuedPower = (ledger.projects ?? []).filter((p) => p.kind === "power" && p.progress === 0);
  const replacingCrews = queuedPower.reduce((sum, p) => sum + p.crews, 0);
  const mix = POWER_KINDS.map((kind) => {
    const row = energy.fleet[kind];
    return { kind, crew: row.crew, auto: row.auto, total: row.crew + row.auto };
  });
  const stagedHere = plant.staged > 0 && energy.stagedKind === pick;
  return (
    <article className="rounded-xl border border-border bg-card px-4 py-4" data-testid="power-card" data-nav-target="city.power">
      <div className="flex items-start gap-3">
        <Zap className="mt-1 size-6 shrink-0 text-gold" strokeWidth={1.75} aria-hidden="true" />
        <div className="min-w-0 flex-1">
          <h3 className="font-sans text-lg font-semibold">{tr("Power")}</h3>
          <p className="text-sm text-muted-foreground">
            {tr("A shortfall cuts shifts. The city opens on imported oil. Research unlocks solar, batteries, tidal, offshore wind, and bigger plants.")}
          </p>
          <p className="mt-3 text-base tabular-nums">
            {tr(`Uses ${formatService(look.demand, def.unit)} this year`)}
          </p>
          <p className="text-sm text-muted-foreground tabular-nums">
            {tr(`${Math.round(used * 100)}% of ${formatService(look.capacity, def.unit)} built`)}
          </p>
          <p
            className={`mt-2 text-base font-semibold tabular-nums ${nextPct < 100 ? "text-warn" : "text-foreground"}`}
          >
            {tr(`Next year ${formatService(look.nextDemand, def.unit)} · ${nextPct}% covered`)}
          </p>
          {incoming ? (
            <p className="mt-1 text-sm font-medium text-accent" data-testid="incoming-power">
              {tr(incoming)}
            </p>
          ) : null}
          <p className="mt-2 text-sm tabular-nums" data-testid="power-mix">
            {mix
              .filter((row) => row.total > 0 || row.kind === "oil")
              .map((row) => (
                <span key={row.kind} className={`mr-3 inline-block ${KIND_TONE[row.kind]}`}>
                  {tr(POWER_TYPES[row.kind].name)} ×{row.total}
                  {row.auto > 0 ? ` (${tr(`${row.auto} automated`)})` : ""}
                </span>
              ))}
          </p>
          <p className="text-sm text-subtle tabular-nums">
            {tr(`${plantJobs("power", plant, energy)} Energy jobs`)} ·{" "}
            {tr(`${formatMarks(serviceBill(ledger.works, energy).power * cola)} a year`)}
            {fuel > 0 ? ", " + tr(`${formatMarks(fuel * cola)} of it imported oil`) : ""}
          </p>
          <p className="text-sm text-subtle tabular-nums" data-testid="oil-price">
            {tr(`Oil price ${energy.oilPrice.toFixed(2)}× the census`)} · {tr(`oil makes ${Math.round(share * 100)}% of the power`)}
          </p>
        </div>
      </div>

      {autopilotLive(ledger, "power") ? (
        <AutopilotBuildsNote id="power" />
      ) : (
      <>
      <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4" role="tablist" aria-label={tr("Plant type")}>
        {POWER_KINDS.map((kind) => {
          const open = kindUnlocked(energy, kind);
          const selected = pick === kind;
          return (
            <button
              key={kind}
              type="button"
              role="tab"
              aria-selected={selected}
              data-testid={`power-kind-${kind}`}
              data-nav-target={`city.power.${kind}`}
              className={`min-h-12 rounded-lg px-1 text-sm font-semibold ${selected ? "bg-accent text-accent-foreground" : "border border-border bg-background text-foreground"} ${open ? "" : "opacity-60"}`}
              onClick={() => setPick(kind)}
            >
              {tr(POWER_TYPES[kind].name
                .replace(" plant", "")
                .replace(" farm", "")
                .replace(" station", "")
                .replace("Offshore wind farm", "Offshore wind"))}
              {open ? "" : " · " + tr("locked")}
            </button>
          );
        })}
      </div>
      <p className="mt-2 text-sm text-muted-foreground">{tr(type.detail)}</p>

      {!unlocked ? (
        <button
          type="button"
          className="mt-3 min-h-14 w-full rounded-xl border border-border bg-background px-3 text-base font-semibold"
          onClick={onOpenResearch}
        >
          {tr(`Needs ${researchDef(type.needs!).name} research · open Research`)}
        </button>
      ) : room <= 0 && !stagedHere ? (
        <p className="mt-3 text-sm text-warn">
          {pick === "wind"
            ? tr(`The sea has room for ${MAX_WIND} offshore wind farms. All are built.`)
            : tr(`The shore has room for ${MAX_TIDAL} tidal stations. All are built.`)}
        </p>
      ) : (
        <div className="mt-3 flex flex-col gap-2">
          {(["crew", "auto"] as const).map((mode) => {
            const auto = mode === "auto";
            const active = stagedHere && plant.stagedAuto === auto;
            const count = active ? plant.staged : 0;
            const upkeep = plantUpkeep(energy, pick, auto) + plantFuel(energy, pick, auto);
            const spec = projectSpec("power", pick, auto, ledger.techs);
            const yearlyBuild = (spec.totalCost / spec.years) * cola;
            const targetCount = active ? (count < room ? count + 1 : 0) : 1;
            const canAdd =
              targetCount === 0 || canStageCrews(ledger, spec.crews * targetCount, replacingCrews);
            const more = active && count < room && canAdd;
            const nextUsed =
              targetCount > 0 ? crews.used - replacingCrews + spec.crews * targetCount : crews.used - replacingCrews;
            const nextOver = targetCount > 0 ? Math.max(0, nextUsed - crews.available) : 0;
            return (
              <button
                key={mode}
                type="button"
                data-testid={`stage-${pick}-${mode}`}
                disabled={!active && !canAdd}
                className={`flex min-h-16 w-full flex-col items-center justify-center rounded-xl px-3 py-2 text-center ${
                  active
                    ? "bg-accent text-accent-foreground"
                    : !canAdd
                      ? "border border-border bg-background/40 text-muted-foreground opacity-60"
                      : "border border-border bg-background text-foreground"
                }`}
                onClick={() => onStage(pick, mode)}
              >
                <span className="text-base font-semibold">
                  {active
                    ? tr(`${count > 1 ? `${count} ${type.plural}` : type.name} queued`) + (auto ? " · " + tr("automated") : "") + " · " + tr(more ? "tap to add one" : "tap to cancel")
                    : tr(`${auto ? "Automated" : "Staffed"} ${type.name.toLowerCase()} · ${Math.round(plantCrew(pick, auto))} jobs`)}
                </span>
                <span className="text-sm tabular-nums">
                  {tr(formatYears(spec.years))} · {tr(`${spec.crews} crew${spec.crews === 1 ? "" : "s"}/yr`)} ·{" "}
                  {tr(`${formatMarks(yearlyBuild)}/yr` + (machines ? " (½ cost)" : ""))} · +
                  {formatService(plantMw(energy, pick, auto), def.unit)}
                </span>
                {!active ? (
                  <span className="text-xs text-muted-foreground tabular-nums">
                    {tr(`Upkeep ${formatMarks(upkeep * cola)}/yr`)}
                    {!canAdd
                      ? " · " + tr("Crews at 2× limit")
                      : nextOver > 0
                        ? " · " + tr(`Pushes crews over (+${Math.min(90, Math.round(nextOver * OVERLOAD_COST_STEP * 100))}% cost)`)
                        : ""}
                  </span>
                ) : null}
              </button>
            );
          })}
          {pick === "tidal" ? (
            <p className="text-sm text-subtle tabular-nums">
              {tr(`${tidalCount(energy)} of ${MAX_TIDAL} shore sites used.`)}
            </p>
          ) : null}
          {pick === "wind" ? (
            <p className="text-sm text-subtle tabular-nums" data-testid="wind-sites">
              {tr(`${windCount(energy)} of ${MAX_WIND} offshore sites used.`)}
            </p>
          ) : null}
        </div>
      )}

      </>
      )}

      {oilCount(energy) > 0 ? (
        <button
          type="button"
          data-testid="retire-oil"
          className={`mt-3 flex min-h-14 w-full flex-col items-center justify-center rounded-xl px-3 py-2 text-center ${retiring ? "bg-coral/80 text-background" : "border border-border bg-background text-foreground"}`}
          onClick={onRetire}
        >
          <span className="text-base font-semibold">
            {tr(retiring ? "Oil plant closes at year end · tap to keep it" : "Close an oil plant")}
          </span>
          {!retiring && target ? (
            <span className="text-sm">
              −{formatService(plantMw(energy, "oil", target.auto), def.unit)} ·{" "}
              {tr(
                `saves ${formatMarks(
                  (plantUpkeep(energy, "oil", target.auto) + plantFuel(energy, "oil", target.auto)) *
                    cola,
                )} a year`,
              )}{" "}
              · {tr(`${Math.round(plantCrew("oil", target.auto))} jobs lost`)}
            </span>
          ) : null}
        </button>
      ) : null}
    </article>
  );
}

export function ResearchList({
  ledger,
  onPick,
  onOpenCity,
}: {
  ledger: Ledger;
  onPick: (id: ResearchId | null) => void;
  onOpenCity: () => void;
}) {
  const tr = useTr();
  const energy = ledger.energy;
  const cola = ledger.priceIndex / 100;
  const fuel = fuelBill(energy);
  const share = oilShare(energy);
  const upkeep = powerUpkeep(energy);
  return (
    <section
      className="flex flex-col gap-3"
      aria-label={tr("Energy research")}
      data-testid="research-panel"
      data-nav-target="research"
    >
      <article className="rounded-xl border border-border bg-card px-4 py-4">
        <h2 className="font-sans text-lg font-semibold">{tr("Energy research")}</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          {tr("Fund one project at a time. It is paid when the year closes and takes a few years. Finished research unlocks new plants or upgrades every plant you already have.")}
        </p>
        <p className="mt-3 text-base tabular-nums">
          {tr(`Oil price ${energy.oilPrice.toFixed(2)}× the census`)} · {tr(`oil makes ${Math.round(share * 100)}% of the power`)}
        </p>
        <p className="text-sm text-subtle tabular-nums">
          {tr(`Power costs ${formatMarks((upkeep + fuel) * cola)} a year`)}
          {fuel > 0 ? ", " + tr(`${formatMarks(fuel * cola)} of it imported oil`) : ""}.
        </p>
        {energy.active ? (
          <p className="mt-2 text-sm font-semibold text-accent" data-testid="research-active">
            {tr(`Funding ${researchDef(energy.active).name}: ${energy.research[energy.active]} of ${researchDef(energy.active).years} years done.`)}
          </p>
        ) : (
          <p className="mt-2 text-sm text-subtle">{tr("Nothing is being researched.")}</p>
        )}
      </article>
      {RESEARCH.map((item) => {
        const status = researchStatus(energy, item.id);
        const done = energy.research[item.id] ?? 0;
        const tone =
          status === "done"
            ? "text-ok"
            : status === "active"
              ? "text-accent"
              : status === "open"
                ? "text-foreground"
                : "text-subtle";
        return (
          <article
            key={item.id}
            className={`rounded-xl border px-4 py-4 ${status === "active" ? "border-accent bg-card" : "border-border bg-card"}`}
            data-testid={`research-${item.id}`}
              data-nav-target={`research.${item.id}`}
            data-status={status}
          >
            <div className="flex items-baseline justify-between gap-3">
              <h3 className="font-sans text-lg font-semibold">{tr(item.name)}</h3>
              <span className={`text-sm font-semibold ${tone}`}>
                {status === "done"
                  ? tr("Done")
                  : status === "active"
                    ? tr(`Year ${done + 1} of ${item.years}`)
                    : status === "open"
                      ? done > 0
                        ? tr(`${done} of ${item.years} years, paused`)
                        : tr("Ready")
                      : tr("Locked")}
              </span>
            </div>
            <p className="mt-1 text-sm text-muted-foreground">{tr(item.unlocks)}</p>
            {status === "done" ? null : (
              <p className="mt-2 text-sm tabular-nums">
                {tr(`${formatMarks(item.cost * cola)} a year`)} · {tr(`${item.years} years`)} ·{" "}
                {tr(`${formatMarks(item.cost * item.years * cola)} in all`)}
              </p>
            )}
            {item.needs && status === "locked" ? (
              <p className="text-sm text-subtle">{tr(`Needs ${researchDef(item.needs).name} first.`)}</p>
            ) : null}
            <div
              className="mt-2 flex h-1.5 overflow-hidden rounded-full bg-border"
              aria-hidden="true"
            >
              <span
                className="h-full bg-accent"
                style={{ width: `${Math.min(1, done / item.years) * 100}%` }}
              />
            </div>
            {status === "open" || status === "active" ? (
              <button
                type="button"
                data-testid={`fund-${item.id}`}
                className={`mt-3 min-h-12 w-full rounded-xl px-3 text-base font-semibold ${status === "active" ? "border border-border bg-background" : "bg-accent text-accent-foreground"}`}
                onClick={() => onPick(status === "active" ? null : item.id)}
              >
                {status === "active"
                  ? tr("Stop funding")
                  : energy.active
                    ? tr("Fund this instead")
                    : tr("Fund this")}
              </button>
            ) : null}
            {status === "done" && (item.id === "solar" || item.id === "tidal" || item.id === "wind") ? (
              <button
                type="button"
                className="mt-3 min-h-12 w-full rounded-xl border border-border bg-background px-3 text-base font-semibold"
                onClick={onOpenCity}
              >
                {tr("Build in City")}
              </button>
            ) : null}
          </article>
        );
      })}
    </section>
  );
}
