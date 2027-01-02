import {
  crewsSummary,
  serviceOutlook,
  SERVICES,
  type Ledger,
} from "@/lib/sim/engine";
import {
  formatInt,
  formatMarks,
  formatPct,
  formatSignedMarks,
  formatSignedPct,
} from "@/lib/sim/format";
import { MapSummary, UnrestBanner } from "@/components/ledger/city-map";
import { buildsPaused } from "./panels/crews";
import { SERVICE_ICON } from "./panels/styles";

export function CityOverviewSummary({
  ledger,
  reserveChange,
}: {
  ledger: Ledger;
  reserveChange: number | null;
}) {
  const c = crewsSummary(ledger);
  const paused = buildsPaused(ledger);

  return (
    <div data-nav-target="overview" className="flex flex-col gap-2" data-testid="city-overview-summary">
      <p className="text-sm tabular-nums text-muted-foreground">
        {formatInt(ledger.population)} residents
        {reserveChange != null ? (
          <span className={reserveChange < 0 ? "text-danger" : "text-ok"}>
            {" · "}
            {formatSignedMarks(reserveChange)} last year
          </span>
        ) : null}
      </p>
      <p className="text-sm tabular-nums">
        {ledger.hasClosedYear ? (
          <>
            <span className="text-ok">Income {formatMarks(ledger.taxRevenue)}</span>
            <span className="text-muted-foreground"> · </span>
            <span
              className={
                ledger.spending > ledger.taxRevenue ? "text-danger" : "text-foreground"
              }
            >
              Expenses {formatMarks(ledger.spending)}
            </span>
          </>
        ) : (
          <span className="text-muted-foreground">
            Income and expenses close with the year
          </span>
        )}
      </p>
      <p className="flex flex-wrap gap-x-3 gap-y-0.5 text-sm tabular-nums">
        {SERVICES.map((def) => {
          const nextCover = serviceOutlook(ledger, def.id).nextCover;
          const pct = Math.round(nextCover * 100);
          const Icon = SERVICE_ICON[def.id];
          return (
            <span
              key={def.id}
              className={
                "inline-flex items-center gap-1 " + (nextCover < 1 ? "text-warn" : "text-ok")
              }
            >
              <Icon className="size-3.5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
              {def.name} {pct}% next
            </span>
          );
        })}
      </p>
      {c.over > 0 ? (
        <p className="text-sm font-medium text-warn tabular-nums" data-testid="status-crews">
          Build crews overloaded ({c.used}/{c.available}) · +
          {Math.round((c.costMultiplier - 1) * 100)}% build cost,{" "}
          {Math.round(c.speed * 100)}% speed
        </p>
      ) : paused ? (
        <p className="text-sm font-medium text-warn tabular-nums" data-testid="status-crews">
          Projects paused last year — short on cash
        </p>
      ) : null}
      <p className="text-sm tabular-nums">
        <span className={ledger.unemployment > 0.12 ? "text-warn" : "text-foreground"}>
          Unemployment {formatPct(ledger.unemployment)}
        </span>
        <span className="text-muted-foreground"> · </span>
        <span
          className={
            ledger.inflation > 0.04 || ledger.priceIndex > 110
              ? "text-warn"
              : ledger.inflation < -0.01
                ? "text-ok"
                : "text-foreground"
          }
        >
          Prices {Math.round(ledger.priceIndex)} · {formatSignedPct(ledger.inflation)}
        </span>
      </p>
      <UnrestBanner ledger={ledger} />
      <MapSummary ledger={ledger} />
      <p className="text-sm text-foreground" data-testid="overview-bulletin">
        {ledger.bulletin}
      </p>
    </div>
  );
}
