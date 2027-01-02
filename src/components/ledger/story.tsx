import { ArrowRight, BookOpen, FolderOpen, KeyRound, RotateCcw, Sparkles, X } from "lucide-react";
import { hasActiveAiKey, loadAiConfig, loadApiKey, maskApiKey, providerDisplayName } from "@/lib/sim/advisor-ai";
import { AskAdvisorButton, BOLT_ONBOARDING_LINE } from "./advisor-chat";
import { linkifyAdvisorTip } from "@/lib/sim/advisor-tip-links";
import { MarkdownText } from "@/lib/sim/chat-markdown";
import type { NavTargetId } from "@/lib/sim/nav-targets";
import type { Ledger } from "@/lib/sim/engine";
import { advisors, type Advisor, type AdvisorId, type AdvisorStatus } from "@/lib/sim/advisors";
import { finalTally, type ProtestDispatch, type ProtestTier } from "@/lib/sim/events";
import { formatInt, formatMarks, formatPct } from "@/lib/sim/format";
import tier1 from "@/assets/art/protest-tier1.webp";
import tier2 from "@/assets/art/protest-tier2.webp";
import tier3 from "@/assets/art/protest-tier3.webp";
import tier4 from "@/assets/art/protest-tier4.webp";
import zombies from "@/assets/art/gameover-zombie.webp";
import stabilityFace from "@/assets/art/advisor-stability.webp";
import urbanFace from "@/assets/art/advisor-urban.webp";
import robotFace from "@/assets/art/advisor-robot.webp";
import energyFace from "@/assets/art/advisor-energy.webp";
import treasuryFace from "@/assets/art/advisor-treasury.webp";
import historianFace from "@/assets/art/advisor-historian.webp";

const TIER_ART: Record<ProtestTier, { src: string; alt: string }> = {
  1: { src: tier1, alt: "Crowds march peacefully down Harbor Avenue with banners." },
  2: { src: tier2, alt: "Strikers behind barricades of carts and burning bins." },
  3: { src: tier3, alt: "An overturned truck, riot police, and a smashed shop window." },
  4: { src: tier4, alt: "Empty barricades and smoke under a night curfew." },
};

const TIER_TONE: Record<ProtestTier, string> = {
  1: "text-gold",
  2: "text-coral",
  3: "text-danger",
  4: "text-danger",
};

const FACE: Record<AdvisorId, string> = {
  stability: stabilityFace,
  urban: urbanFace,
  robot: robotFace,
  energy: energyFace,
  treasury: treasuryFace,
  historian: historianFace,
};

const BADGE: Record<AdvisorStatus, { label: string; className: string }> = {
  calm: { label: "Calm", className: "bg-ok/20 text-ok border-ok/40" },
  watch: { label: "Watch", className: "bg-warn/20 text-warn border-warn/40" },
  alert: { label: "Alert", className: "bg-danger/20 text-danger border-danger/50" },
};

export function ProtestCutscene({ dispatch, year, onClose }: { dispatch: ProtestDispatch; year: number; onClose: () => void }) {
  const art = TIER_ART[dispatch.tier];
  const lines = dispatch.punished
    ? [
        `Stability fell below ${dispatch.line} in year ${year}.`,
        `Blockades will cost about ${formatPct(dispatch.outputHit)} of shop, office, freight, and building output each year.`,
        dispatch.shopsClosed > 0.0005
          ? `${formatPct(dispatch.shopsClosed)} of shop jobs closed by looting. Shops reopen as the wave ends.`
          : null,
        `Expected to last ${dispatch.years} year${dispatch.years === 1 ? "" : "s"}${
          dispatch.police === "strong"
            ? " with strong police on the streets"
            : dispatch.police === "low"
              ? " with a thin police budget"
              : ""
        }.`,
      ]
    : [
        `Stability fell below ${dispatch.line} in year ${year}.`,
        "The last protests have not yet settled, so this does not start a new wave of blockades.",
      ];
  const shown = lines.filter((line): line is string => line != null);
  return (
    <div
      className="safe-top safe-bottom fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-[#0b0e14]/92 px-3 py-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="protest-title"
      data-testid="protest-cutscene"
    >
      <div className="rise w-full max-w-md overflow-hidden rounded-2xl border border-border bg-[#151b25]">
        <img src={art.src} alt={art.alt} className="block aspect-video w-full object-cover" />
        <div className="px-4 pt-4 pb-4">
          <p className={`text-sm font-semibold tracking-wide uppercase ${TIER_TONE[dispatch.tier]}`}>
            Breaking · {dispatch.kicker}
          </p>
          <h2 id="protest-title" className="font-display mt-1 text-2xl leading-tight">
            {dispatch.title}
          </h2>
          <ul className="mt-3 flex flex-col gap-1.5 text-base text-muted-foreground">
            {shown.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
          <button
            type="button"
            className="mt-4 flex min-h-14 w-full items-center justify-center gap-2 rounded-xl bg-accent text-base font-semibold text-accent-foreground"
            onClick={onClose}
            data-testid="protest-continue"
          >
            Back to the city
            <ArrowRight className="size-5" strokeWidth={1.75} aria-hidden="true" />
          </button>
        </div>
      </div>
    </div>
  );
}

export function GameOverScreen({
  ledger,
  onNewGame,
  onLoad,
  onInspect,
}: {
  ledger: Ledger;
  onNewGame: () => void;
  onLoad: () => void;
  onInspect: () => void;
}) {
  const tally = finalTally(ledger);
  const rows: [string, string][] = [
    ["Years survived", formatInt(tally.yearsSurvived)],
    ["Peak population", formatInt(tally.peakPopulation)],
    ["Unemployment at the end", formatPct(tally.unemployment)],
    ["Protest waves", formatInt(tally.protestWaves)],
    [tally.treasury < 0 ? "Reserve (overdrawn)" : "Reserve", formatMarks(tally.treasury)],
    ["Debt", tally.debt > 0 ? formatMarks(tally.debt) : "none"],
  ];
  return (
    <div
      className="safe-top safe-bottom fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-[#0b0e14]/95 px-3 py-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="gameover-title"
      data-testid="game-over"
    >
      <div className="rise w-full max-w-md overflow-hidden rounded-2xl border border-danger/50 bg-[#151b25]">
        <img
          src={zombies}
          alt="A pyramid of zombies climbs the city hall steps while a pigeon watches."
          className="block aspect-video w-full object-cover"
        />
        <div className="px-4 pt-4 pb-4">
          <p className="text-sm font-semibold tracking-wide text-danger uppercase">Game over · Stability 0</p>
          <h2 id="gameover-title" className="font-display mt-1 text-3xl leading-tight">
            City falls to the horde
          </h2>
          <p className="mt-2 text-base text-muted-foreground">
            With order gone, the undead took city hall in year {tally.finalYear}. The council has been, regrettably, eaten. A pigeon is now in charge.
          </p>
          <dl className="mt-4 grid grid-cols-2 gap-2">
            {rows.map(([label, value]) => (
              <div key={label} className="rounded-xl border border-border bg-card px-3 py-2">
                <dt className="text-xs text-muted-foreground">{label}</dt>
                <dd className="text-lg font-semibold tabular-nums">{value}</dd>
              </div>
            ))}
          </dl>
          <button
            type="button"
            className="mt-4 flex min-h-14 w-full items-center justify-center gap-2 rounded-xl bg-accent text-base font-semibold text-accent-foreground"
            onClick={onNewGame}
            data-testid="gameover-new"
          >
            <RotateCcw className="size-5" strokeWidth={1.75} aria-hidden="true" />
            Start a new game
          </button>
          <button
            type="button"
            className="mt-2 flex min-h-14 w-full items-center justify-center gap-2 rounded-xl border border-border bg-card text-base font-semibold"
            onClick={onLoad}
            data-testid="gameover-load"
          >
            <FolderOpen className="size-5" strokeWidth={1.75} aria-hidden="true" />
            Load a saved game
          </button>
          <button
            type="button"
            className="mt-2 flex min-h-12 w-full items-center justify-center gap-2 rounded-xl text-sm font-semibold text-muted-foreground"
            onClick={onInspect}
            data-testid="gameover-inspect"
          >
            <X className="size-4" strokeWidth={1.75} aria-hidden="true" />
            Look over the ruins
          </button>
        </div>
      </div>
    </div>
  );
}

export function Advisors({
  ledger,
  aiVersion = 0,
  bannerDismissed = false,
  onDismissBanner,
  onAskAdvisor,
  onOpenKeyGuide,
  onOpenChronicle,
  onNavigate,
}: {
  ledger: Ledger;
  aiVersion?: number;
  bannerDismissed?: boolean;
  onDismissBanner?: () => void;
  onAskAdvisor?: (id: AdvisorId) => void;
  onOpenKeyGuide?: () => void;
  onOpenChronicle: () => void;
  onNavigate?: (id: NavTargetId) => void;
}) {
  void aiVersion;
  const list = advisors(ledger);
  const keyReady = hasActiveAiKey();
  const cfg = loadAiConfig();
  const savedKey = loadApiKey(cfg.provider);

  return (
    <section aria-label="Advisors" className="flex flex-col gap-3" data-testid="advisors" data-nav-target="advisors">
      <p className="text-sm text-muted-foreground">
        Your cabinet reads this year&rsquo;s books. The historian looks back.
      </p>

      {keyReady ? (
        <div
          className="flex items-center justify-between gap-2 rounded-xl border border-ok/35 bg-ok/10 px-3 py-2 text-xs"
          data-testid="advisors-ai-active"
        >
          <span className="text-ok">
            AI chat on · {providerDisplayName(cfg.provider)} ({maskApiKey(savedKey)})
          </span>
          {onOpenKeyGuide ? (
            <button
              type="button"
              data-testid="advisors-manage-key"
              className="inline-flex items-center gap-1 rounded-lg border border-white/15 bg-background/60 px-2.5 py-1 font-semibold text-foreground hover:border-accent/50"
              onClick={onOpenKeyGuide}
            >
              <KeyRound className="size-3.5" aria-hidden="true" />
              Key
            </button>
          ) : null}
        </div>
      ) : !bannerDismissed && onOpenKeyGuide ? (
        <div
          className="flex items-start gap-3 rounded-xl border border-accent/45 bg-accent/10 p-3"
          data-testid="bolt-onboarding-card"
        >
          <img
            src={robotFace}
            alt="Bolt"
            width={48}
            height={48}
            className="size-12 shrink-0 rounded-xl border border-accent/50 object-cover"
          />
          <div className="min-w-0 flex-1">
            <p className="text-xs font-semibold tracking-wide text-accent uppercase">
              B0-LT &ldquo;Bolt&rdquo;
            </p>
            <p className="mt-0.5 text-sm text-foreground">{BOLT_ONBOARDING_LINE}</p>
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <button
                type="button"
                data-testid="bolt-onboarding-open"
                className="inline-flex items-center gap-1.5 rounded-lg bg-accent px-3 py-1.5 text-xs font-semibold text-accent-foreground"
                onClick={onOpenKeyGuide}
              >
                <Sparkles className="size-3.5" aria-hidden="true" />
                Show me
              </button>
              {onDismissBanner ? (
                <button
                  type="button"
                  data-testid="bolt-onboarding-dismiss"
                  className="rounded-lg px-2 py-1.5 text-xs font-semibold text-muted-foreground hover:text-foreground"
                  onClick={onDismissBanner}
                >
                  Not now
                </button>
              ) : null}
            </div>
          </div>
        </div>
      ) : onOpenKeyGuide ? (
        <button
          type="button"
          data-testid="advisors-setup-key-compact"
          className="flex items-center justify-center gap-1.5 rounded-xl border border-white/15 bg-card px-3 py-2 text-xs font-semibold text-muted-foreground hover:border-accent/50 hover:text-foreground"
          onClick={onOpenKeyGuide}
        >
          <Sparkles className="size-3.5 text-accent" aria-hidden="true" />
          Enable AI advisor chat (free Gemini key or BYOK)
        </button>
      ) : null}

      {list.map((advisor) => (
        <AdvisorCard
          key={advisor.id}
          advisor={advisor}
          hasKey={keyReady}
          onAsk={onAskAdvisor ? () => onAskAdvisor(advisor.id) : undefined}
          onOpenChronicle={advisor.id === "historian" ? onOpenChronicle : undefined}
          onNavigate={onNavigate}
        />
      ))}
    </section>
  );
}

function AdvisorCard({ advisor, hasKey, onAsk, onOpenChronicle, onNavigate }: { advisor: Advisor; hasKey?: boolean; onAsk?: () => void; onOpenChronicle?: () => void; onNavigate?: (id: NavTargetId) => void }) {
  const badge =
    advisor.id === "stability" && advisor.status === "calm"
      ? { ...BADGE.calm, label: "Stable" }
      : advisor.id === "historian" && advisor.status === "calm"
        ? { ...BADGE.calm, label: "Record" }
        : advisor.id === "historian" && advisor.status === "alert"
          ? { ...BADGE.alert, label: "Closed" }
          : BADGE[advisor.status];
  return (
    <article className="rounded-xl border border-border bg-card px-3 py-3" data-testid={`advisor-${advisor.id}`}>
      <div className="flex items-center gap-3">
        <img
          src={FACE[advisor.id]}
          alt=""
          width={64}
          height={64}
          className="size-16 shrink-0 rounded-xl border border-border object-cover"
        />
        <div className="min-w-0 flex-1">
          <p className="truncate text-lg font-semibold">{advisor.name}</p>
          <p className="text-sm text-muted-foreground">{advisor.role}</p>
        </div>
        <span className={`shrink-0 rounded-full border px-2.5 py-1 text-xs font-semibold ${badge.className}`}>
          {badge.label}
        </span>
      </div>
      <ul className="mt-3 flex flex-col gap-2 text-base">
        {advisor.tips.map((tip) => (
          <li key={tip} className="border-l-2 border-accent/50 pl-3">
            <MarkdownText text={linkifyAdvisorTip(tip)} onNavigate={onNavigate} />
          </li>
        ))}
      </ul>
      {onAsk ? (
        <AskAdvisorButton advisorId={advisor.id} hasKey={Boolean(hasKey)} onClick={onAsk} />
      ) : null}
      {onOpenChronicle ? (
        <button
          type="button"
          className="mt-2 flex min-h-12 w-full items-center justify-center gap-2 rounded-xl border border-border bg-background text-base font-semibold"
          onClick={onOpenChronicle}
          data-testid="historian-open"
        >
          <BookOpen className="size-4" strokeWidth={1.75} aria-hidden="true" />
          Read the chronicle
        </button>
      ) : null}
    </article>
  );
}
