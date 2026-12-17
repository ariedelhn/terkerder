import { sectorDef, TECHS, type Ledger, type TechId } from "@/lib/sim/engine";
import { SECTOR_ICON, SECTOR_TEXT } from "./styles";
export function TechList({ ledger, onToggle }: { ledger: Ledger; onToggle: (id: TechId) => void }) {
  return (
    <div className="flex flex-col gap-3">
      <p className="text-sm text-muted-foreground">
        A machine makes ten times the goods of one worker. That abundance holds prices down, and a
        profit appears. Firms, the city, or the residents can own that profit. The workers who were
        fired do not get the cheaper goods unless a stipend, a dividend, or resident ownership pays
        them. Retraining moves people into other work over several years. The machines also hire a
        small crew to tend them, and they use more power.
      </p>
      <div className="overflow-hidden rounded-xl border border-border bg-card">
        {TECHS.map((tech, index) => {
          const state = ledger.techs[tech.id] ?? { on: false, activeYears: 0 };
          const live = state.activeYears > 0;
          const staged = state.on && !live;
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
                  {live
                    ? `In use · year ${state.activeYears}`
                    : staged
                      ? "Staged · tap to cancel"
                      : "Tap to stage"}
                </span>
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
