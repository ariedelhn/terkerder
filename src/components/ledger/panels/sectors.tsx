import { useTr } from "@/lib/i18n";
import { SECTORS, utilityJobs } from "@/lib/sim/engine";
import { automationLabel, type Ledger } from "@/lib/sim/engine";
import { formatInt, formatSignedInt } from "@/lib/sim/format";
import { SECTOR_BAR, SECTOR_ICON, SECTOR_TEXT } from "./styles";
export function SectorList({ ledger }: { ledger: Ledger }) {
  const tr = useTr();
  return (
    <section data-nav-target="jobs"
      className="overflow-hidden rounded-xl border border-border bg-card"
      aria-label={tr("Job sectors")}
    >
      {SECTORS.map((sector, index) => {
        const snap = ledger.sectors.find((item) => item.id === sector.id);
        const employed = snap?.employed ?? 0;
        const wage = snap?.wage ?? sector.baseWage;
        const delta = snap?.prevEmployed == null ? null : employed - snap.prevEmployed;
        const share = ledger.employed > 0 ? employed / ledger.employed : 0;
        const Icon = SECTOR_ICON[sector.id];
        return (
          <article
            key={sector.id}
            className={`px-4 py-4 ${index < SECTORS.length - 1 ? "border-b border-border" : ""}`}
          >
            <div className="flex items-start gap-3">
              <Icon
                className={`mt-1 size-6 shrink-0 ${SECTOR_TEXT[sector.id]}`}
                strokeWidth={1.75}
                aria-hidden="true"
              />
              <div className="min-w-0 flex-1">
                <h3 className="font-sans text-lg font-semibold">{tr(sector.name)}</h3>
                <p className="text-sm text-muted-foreground">{tr(sector.detail)}</p>
                <p className="mt-3 font-sans text-2xl font-semibold tabular-nums">
                  {formatInt(employed)}
                </p>
                <p className="text-sm text-subtle">
                  {tr("employed")} · {formatInt(wage)} {tr("crypto coins")}
                  {(snap?.automatons ?? 0) > 0
                    ? ` · ${tr(`${formatInt(snap?.automatons ?? 0)} machines`)}`
                    : ""}
                  {delta != null && Math.abs(delta) >= 1 ? (
                    <span className="text-muted-foreground">
                      {" "}
                      · {tr(`${formatSignedInt(delta)} this year`)}
                    </span>
                  ) : null}
                </p>
                <p className="mt-2 text-sm text-muted-foreground">
                  {tr(automationLabel(sector.id, ledger.techs, ledger.ai.adoption))}
                </p>
                <div
                  className="meter mt-3 h-1.5 overflow-hidden rounded-full bg-border"
                  aria-hidden="true"
                >
                  <span
                    className={`block h-full ${SECTOR_BAR[sector.id]}`}
                    style={{ width: `${Math.round(share * 100)}%` }}
                  />
                </div>
              </div>
            </div>
          </article>
        );
      })}
      <article className="border-t border-border px-4 py-4">
        <h3 className="font-sans text-lg font-semibold">{tr("City plants")}</h3>
        <p className="text-sm text-muted-foreground">
          {tr("Government jobs at the power, water, and waste plants.")}
        </p>
        <p className="mt-3 font-sans text-2xl font-semibold tabular-nums">
          {formatInt(utilityJobs(ledger.works))}
        </p>
        <p className="text-sm text-subtle">
          {tr("employed")} · {tr("a staffed plant hires a full crew, an automated plant about a tenth")}
        </p>
      </article>
    </section>
  );
}
