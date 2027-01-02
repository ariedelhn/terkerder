import {
  PRIVATE_INDUSTRY_IDS,
  PUBLIC_INDUSTRY_IDS,
  SECTORS,
  type Ledger,
  type PrivateIndustryId,
  type PrivateStance,
  type PublicIndustryId,
  type PublicStance,
  type SectorId,
} from "@/lib/sim/engine";
import {
  industryBookOf,
  industryLineMoney,
  industrySeries,
  industryStatus,
} from "@/lib/sim/industry-charts";
import { formatInt, formatMarks } from "@/lib/sim/format";
import { CrewsBar } from "./crews";
import { IndustryJobsChart, IndustryLegend } from "@/components/ledger/industry-chart";
import { SECTOR_ICON, SECTOR_TEXT } from "./styles";
import { DemandBadge } from "@/components/ledger/demand-badge";

const PRIVATE_OPTIONS: readonly { id: PrivateStance; label: string }[] = [
  { id: "tax", label: "Tax" },
  { id: "neutral", label: "Neutral" },
  { id: "subsidize", label: "Subsidize" },
];
const PUBLIC_OPTIONS: readonly { id: PublicStance; label: string }[] = [
  { id: "hold", label: "Hold" },
  { id: "modernize", label: "Modernize" },
];

function Segmented<T extends string>({
  label,
  value,
  options,
  onPick,
  testId,
}: {
  label: string;
  value: T;
  options: readonly { id: T; label: string }[];
  onPick: (id: T) => void;
  testId: string;
}) {
  return (
    <div
      role="radiogroup"
      aria-label={label}
      data-testid={testId}
      className={`grid gap-1 rounded-xl border border-border bg-background/60 p-1 ${options.length === 3 ? "grid-cols-3" : "grid-cols-2"}`}
    >
      {options.map((option) => {
        const selected = option.id === value;
        return (
          <button
            key={option.id}
            type="button"
            role="radio"
            aria-checked={selected}
            data-testid={`${testId}-${option.id}`}
            className={`min-h-11 min-w-0 rounded-lg px-1 text-sm font-semibold ${
              selected ? "bg-accent text-accent-foreground" : "text-foreground/85 hover:bg-elevated"
            }`}
            onClick={() => onPick(option.id)}
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
}

function IndustryCard({
  ledger,
  id,
  onPrivate,
  onPublic,
}: {
  ledger: Ledger;
  id: SectorId;
  onPrivate: (id: PrivateIndustryId, stance: PrivateStance) => void;
  onPublic: (id: PublicIndustryId, stance: PublicStance) => void;
}) {
  const sector = SECTORS.find((item) => item.id === id)!;
  const book = industryBookOf(ledger);
  const isPrivate = (PRIVATE_INDUSTRY_IDS as readonly SectorId[]).includes(id);
  const adoption = book.adoption[id] ?? 0;
  const status = industryStatus(ledger, id);
  const money = industryLineMoney(ledger, id);
  const points = industrySeries(ledger, id);
  const last = points.length > 0 ? points[points.length - 1]! : null;
  const Icon = SECTOR_ICON[id];
  const cutPlan = isPrivate ? ledger.cutback?.[id] : undefined;
  const cutLine =
    cutPlan && ((cutPlan.idle ?? 0) >= 0.02 || (cutPlan.jobCut ?? 0) >= 0.01)
      ? "Firms here are cutting output because buyers can't take what they could make: " +
        Math.round((cutPlan.idle ?? 0) * 100) +
        "% of capacity is idle" +
        ((cutPlan.jobCut ?? 0) >= 0.01
          ? ", and hiring is down about " + Math.round((cutPlan.jobCut ?? 0) * 100) + "%."
          : ". Workers are kept on for now.")
      : null;

  const moneyBits: string[] = [];
  if (money.tax > 0) moneyBits.push(`Automation tax +${formatMarks(money.tax)}/yr`);
  if (money.subsidy > 0) moneyBits.push(`Subsidy ${formatMarks(money.subsidy)}/yr`);
  if (money.modernization > 0) moneyBits.push(`Modernizing ${formatMarks(money.modernization)}/yr`);
  if (money.crew) moneyBits.push("1 Build crew");

  return (
    <article
      className="rounded-xl border border-border bg-card px-3 py-3"
      data-testid={`industry-card-${id}`}
      data-nav-target={`auto.${id}`}
      aria-label={`${sector.name} automation`}
    >
      <div className="flex items-start gap-2.5">
        <Icon className={`mt-0.5 size-5 shrink-0 ${SECTOR_TEXT[id]}`} strokeWidth={1.75} aria-hidden="true" />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <h3 className="font-sans text-base font-semibold">{sector.name}</h3>
            <span
              className={`rounded px-1.5 py-0.5 text-[11px] font-semibold uppercase tracking-wide ${
                isPrivate ? "bg-gold/15 text-gold" : "bg-water/15 text-water"
              }`}
            >
              {isPrivate ? "Private" : "City"}
            </span>
          </div>
          <div className="mt-1 flex flex-wrap items-center gap-1.5">
            <DemandBadge ledger={ledger} id={id} />
          </div>
          {cutLine ? (
            <p className="mt-1 text-xs text-warn" data-testid={"cutback-line-" + id}>
              {cutLine}
            </p>
          ) : null}
          <p className="mt-0.5 text-sm tabular-nums text-muted-foreground" data-testid={`industry-adoption-${id}`}>
            <span className="font-semibold text-foreground">{Math.round(adoption * 100)}% automated</span>
            {" · "}
            {status.text}
          </p>
          {status.pending ? (
            <p className="mt-0.5 text-xs font-medium text-warn" data-testid={`industry-pending-${id}`}>
              {status.pending} · applies when the year advances
            </p>
          ) : null}
        </div>
      </div>

      <div className="mt-2.5">
        {isPrivate ? (
          <Segmented
            label={`${sector.name} automation stance`}
            value={book.stance[id as PrivateIndustryId] ?? "neutral"}
            options={PRIVATE_OPTIONS}
            onPick={(stance) => onPrivate(id as PrivateIndustryId, stance)}
            testId={`stance-${id}`}
          />
        ) : (
          <Segmented
            label={`${sector.name} modernization`}
            value={book.civic[id as PublicIndustryId] ?? "hold"}
            options={PUBLIC_OPTIONS}
            onPick={(stance) => onPublic(id as PublicIndustryId, stance)}
            testId={`civic-${id}`}
          />
        )}
      </div>

      {moneyBits.length > 0 ? (
        <p className="mt-2 text-xs tabular-nums text-muted-foreground" data-testid={`industry-money-${id}`}>
          {moneyBits.join(" · ")}
        </p>
      ) : null}

      <div className="mt-2.5">
        <div className="mb-1 flex items-baseline justify-between gap-2 text-xs text-subtle tabular-nums">
          <span>Jobs: expected vs actual</span>
          {last ? (
            <span>
              <span className="text-ok">{formatInt(last.expected)}</span>
              {" / "}
              <span className="text-danger">{formatInt(last.actual)}</span>
            </span>
          ) : null}
        </div>
        <IndustryJobsChart points={points} size="mini" label={sector.name} />
      </div>
    </article>
  );
}

export function TechList({
  ledger,
  onPrivateStance,
  onPublicStance,
}: {
  ledger: Ledger;
  onPrivateStance: (id: PrivateIndustryId, stance: PrivateStance) => void;
  onPublicStance: (id: PublicIndustryId, stance: PublicStance) => void;
}) {
  const book = industryBookOf(ledger);
  const tax = ledger.automationTax ?? 0;
  const subsidies = ledger.spend.automationSubsidies ?? 0;
  const order = SECTORS.map((s) => s.id);
  const privates = order.filter((id) => (PRIVATE_INDUSTRY_IDS as readonly SectorId[]).includes(id));
  const publics = order.filter((id) => (PUBLIC_INDUSTRY_IDS as readonly SectorId[]).includes(id));
  const card = (id: SectorId) => (
    <IndustryCard key={id} ledger={ledger} id={id} onPrivate={onPrivateStance} onPublic={onPublicStance} />
  );
  void book;

  return (
    <div className="flex min-w-0 flex-col gap-3" data-testid="industry-auto" data-nav-target="auto">
      <CrewsBar ledger={ledger} />
      <p className="text-sm text-muted-foreground">
        Private industries bring in AI on their own. Tax slows it and earns the city money; Subsidize
        speeds it up and costs money and a Build crew. City services only automate when you choose
        Modernize.
      </p>
      {ledger.hasClosedYear && (tax > 0 || subsidies > 0) ? (
        <p className="text-sm tabular-nums text-muted-foreground" data-testid="industry-budget-line">
          Last closed year:{" "}
          {tax > 0 ? <span className="text-ok">automation tax +{formatMarks(tax)}</span> : null}
          {tax > 0 && subsidies > 0 ? " · " : null}
          {subsidies > 0 ? <span className="text-gold">subsidies and modernization −{formatMarks(subsidies)}</span> : null}
        </p>
      ) : null}
      <IndustryLegend />

      <h2 className="mt-1 font-sans text-sm font-semibold uppercase tracking-wide text-muted-foreground">
        Private industries
      </h2>
      <div className="flex flex-col gap-3">{privates.map(card)}</div>

      <h2 className="mt-1 font-sans text-sm font-semibold uppercase tracking-wide text-muted-foreground">
        City services
      </h2>
      <div className="flex flex-col gap-3">{publics.map(card)}</div>
    </div>
  );
}
