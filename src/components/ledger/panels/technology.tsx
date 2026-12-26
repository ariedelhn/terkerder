import {
  crewsSummary,
  ROLLOUT_YEARS,
  sectorDef,
  TECHS,
  type Ledger,
  type TechId,
} from "@/lib/sim/engine";
import { CrewsBar } from "./crews";
import { SECTOR_ICON, SECTOR_TEXT } from "./styles";

export function TechList({
  ledger,
  onToggle,
}: {
  ledger: Ledger;
  onToggle: (id: TechId) => void;
}) {
  const crews = crewsSummary(ledger);
  return (
    <div className="flex flex-col gap-3">
      <CrewsBar ledger={ledger} />
      <p className="text-sm text-muted-foreground">
        Private companies fund these rollouts — they cost the city nothing, and each active rollout
        ties up 1 Build crew for permits, power hookups, and retraining over {ROLLOUT_YEARS} years.
        Once started, a rollout cannot be undone.
      </p>
      <div className="overflow-hidden rounded-xl border border-border bg-card">
        {TECHS.map((tech, index) => {
          const state = ledger.techs[tech.id] ?? { on: false, activeYears: 0 };
          const live = state.activeYears > 0;
          const finished = state.activeYears >= ROLLOUT_YEARS;
          const staged = state.on && !live;
          const wouldOverload = !state.on && crews.used + 1 > crews.available;
          const sector = sectorDef(tech.sectorId);
          const Icon = SECTOR_ICON[tech.sectorId];
          return (
            <button
              key={tech.id}
              type="button"
              aria-pressed={state.on}
              className={`flex w-full items-start gap-3 px-4 py-4 text-left ${index < TECHS.length - 1 ? "border-b border-border" : ""} ${state.on ? "bg-elevated" : "bg-card"}`}
              onClick={() => onToggle(tech.id)}
            >
              <Icon
                className={`mt-1 size-6 shrink-0 ${SECTOR_TEXT[tech.sectorId]}`}
                strokeWidth={1.75}
                aria-hidden="true"
              />
              <span className="min-w-0 flex-1">
                <span className="block text-lg font-semibold">{tech.name}</span>
                <span className="mt-1 block text-sm font-semibold text-foreground">
                  {finished
                    ? "Complete · 0 crews"
                    : live
                      ? `Rolling out · year ${state.activeYears} of ${ROLLOUT_YEARS} · 1 crew · no city cost`
                      : staged
                        ? "Staged · 1 crew · no city cost · tap to cancel"
                        : "Tap to stage · 1 crew · no city cost"}
                </span>
                {wouldOverload ? (
                  <span className="mt-0.5 block text-xs font-medium text-warn">
                    Would push Build crews over limit ({crews.used + 1}/{crews.available})
                  </span>
                ) : null}
                <span className="mt-2 block text-sm text-muted-foreground">{sector.name}</span>
                <span className="mt-1 block text-sm text-muted-foreground">{tech.detail}</span>
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
