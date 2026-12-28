import { useEffect, useRef, useState } from "react";
import { ArrowRight, ChevronDown, Menu, Volume2, VolumeX, X } from "lucide-react";
import {
  playClick,
  setAmbienceVolume,
  setEffectsVolume,
  setSoundEnabled,
  useSoundSettings,
} from "@/lib/sim/sound";
import {
  housingPressure,
  homePrice,
  jobsGap,
  pollutionIndex,
  programCosts,
  rentPain,
  serviceOutlook,
  crewsSummary,
  SERVICES,
} from "@/lib/sim/engine";
import {
  formatInt,
  formatMarks,
  formatPct,
  formatSignedMarks,
  formatSignedInt,
  formatSignedPct,
  formatSignedPoints,
  formatSignedPp,
  stabilityWord,
} from "@/lib/sim/format";
import { Trends } from "@/components/ledger/trends";
import { CityMap, MapSummary, UnrestBanner } from "@/components/ledger/city-map";
import { Advisors } from "@/components/ledger/story";
import { Chronicle } from "@/components/ledger/chronicle";
import { useGame } from "./use-game";
import { Modals } from "./modals";
import { Metric, TabButton } from "./panels/shared";
import { SERVICE_ICON } from "./panels/styles";
import type { Tab } from "./panels/tabs";
import { Ages } from "./panels/people";
import { AiFigures, ServiceMeters, UtilityShortNote } from "./panels/figures";
import { Expenses } from "./panels/expenses";
import { SectorList } from "./panels/sectors";
import { CityList, ResearchList } from "./panels/services";
import { buildsPaused } from "./panels/crews";
import { PolicyList } from "./panels/policy";
import { TechList } from "./panels/technology";

const menuItems: { id: Tab; label: string }[] = [
  { id: "advisors", label: "Advisors" },
  { id: "chronicle", label: "Chronicle" },
  { id: "sectors", label: "Jobs" },
  { id: "city", label: "City" },
  { id: "policy", label: "Policy" },
  { id: "technology", label: "Auto" },
  { id: "research", label: "Research" },
  { id: "people", label: "People" },
  { id: "figures", label: "Figures" },
  { id: "charts", label: "Charts" },
  { id: "expenses", label: "Books" },
];

export function Dashboard() {
  const game = useGame();
  const sound = useSoundSettings();
  const { ledger, tab } = game;
  const [menuOpen, setMenuOpen] = useState(false);
  const [sheetOpen, setSheetOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const headerRef = useRef<HTMLElement>(null);
  const footerRef = useRef<HTMLElement>(null);

  // The map controls sit between the status bar and the Advance bar, so tell the map how tall they are.
  useEffect(() => {
    const root = rootRef.current;
    const header = headerRef.current;
    const footer = footerRef.current;
    if (!root || !header || !footer) return;
    const measure = () => {
      root.style.setProperty("--hud-top", header.offsetHeight + "px");
      root.style.setProperty("--hud-bottom", footer.offsetHeight + "px");
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(header);
    ro.observe(footer);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.key !== "Escape") return;
      if (menuOpen) setMenuOpen(false);
      else if (sheetOpen) setSheetOpen(false);
      else if (tab) game.setTab(null);
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [menuOpen, sheetOpen, tab, game]);

  const costs = programCosts(ledger.population, Math.max(0, ledger.laborForce - ledger.employed));
  const stability = Math.round(ledger.stability);
  const word = stabilityWord(stability);
  const priorMark = ledger.history.length >= 2 ? ledger.history[ledger.history.length - 2] : null;
  const reserveChange = priorMark ? ledger.treasury - priorMark.treasury : null;
  const gapNow = jobsGap(ledger.history);

  const panelTitle = menuItems.find((item) => item.id === tab)?.label ?? "";
  const pickScreen = (next: Tab) => {
    playClick();
    game.selectTab(next);
    setMenuOpen(false);
    setSheetOpen(false);
  };

  return (
    <div
      ref={rootRef}
      className="fixed inset-0 overflow-hidden bg-[#0c1218]"
      data-testid="game-root"
    >
      <CityMap ledger={game.ledger} covered={menuOpen || sheetOpen || game.tab !== null} />
      <div className="pointer-events-none relative z-10 mx-auto flex h-dvh w-full flex-col">
        <header
          ref={headerRef}
          className="safe-top pointer-events-auto relative z-20 shrink-0 border-b border-white/10 bg-[#0c1218]/70 px-3 pb-2"
          data-testid="status-bar"
        >
          <div className="hud-col mx-auto flex w-full max-w-md items-center gap-2">
            <button
              type="button"
              className="min-h-12 min-w-0 flex-1 rounded-xl px-1 text-left"
              aria-expanded={sheetOpen}
              aria-controls="status-sheet"
              aria-label="City status details"
              data-testid="status-toggle"
              onClick={() => {
                playClick();
                setSheetOpen((open) => !open);
                setMenuOpen(false);
              }}
            >
              <span className="flex items-baseline gap-2 tabular-nums">
                <span className="font-display text-lg font-medium text-gold">Terkerder</span>
                <span className="text-sm font-medium text-water" data-testid="year">
                  Year {game.ledger.year}
                </span>
                <ChevronDown
                  className={
                    "ml-auto size-4 shrink-0 self-center text-muted-foreground transition-transform " +
                    (sheetOpen ? "rotate-180" : "")
                  }
                  aria-hidden="true"
                />
              </span>
              <span
                className="flex items-baseline gap-x-3 text-sm tabular-nums"
                data-testid="status-line"
              >
                <span className={game.ledger.treasury < 0 ? "text-danger" : "text-accent"}>
                  {formatMarks(game.ledger.treasury)}
                  <span className="text-muted-foreground"> reserve</span>
                </span>
                <span className={stability < 35 ? "text-danger" : "text-foreground"}>
                  Stability {stability}
                  <span className="text-muted-foreground"> · {word}</span>
                </span>
              </span>
            </button>
            <button
              type="button"
              className={
                "flex size-12 shrink-0 items-center justify-center rounded-xl border transition-colors " +
                (sound.enabled
                  ? "border-accent/55 bg-accent/20 text-accent"
                  : "border-white/15 bg-[#10141c]/60 text-muted-foreground")
              }
              aria-pressed={sound.enabled}
              aria-label={sound.enabled ? "Turn sound off" : "Turn sound on"}
              title={sound.enabled ? "Sound on" : "Sound off"}
              data-testid="sound-toggle"
              onClick={() => {
                const next = !sound.enabled;
                setSoundEnabled(next);
                if (next) playClick();
              }}
            >
              {sound.enabled ? (
                <Volume2 className="size-5" strokeWidth={1.75} aria-hidden="true" />
              ) : (
                <VolumeX className="size-5" strokeWidth={1.75} aria-hidden="true" />
              )}
            </button>
            <button
              type="button"
              className="flex size-12 shrink-0 items-center justify-center rounded-xl border border-white/15 bg-[#10141c]/60"
              aria-expanded={menuOpen}
              aria-controls="city-menu"
              aria-label={menuOpen ? "Close menu" : "Open menu"}
              data-testid="menu-toggle"
              onClick={() => {
                playClick();
                setMenuOpen((open) => !open);
                setSheetOpen(false);
              }}
            >
              {menuOpen ? (
                <X className="size-6" strokeWidth={1.75} aria-hidden="true" />
              ) : (
                <Menu className="size-6" strokeWidth={1.75} aria-hidden="true" />
              )}
            </button>
          </div>
        </header>

        <div className="relative z-10 min-h-0 flex-1">
          {sheetOpen ? (
            <div
              className="sheet-scrim pointer-events-auto absolute inset-0 overflow-y-auto overscroll-contain bg-black/45"
              data-testid="status-sheet-scrim"
              onClick={(event) => {
                if (event.target === event.currentTarget) setSheetOpen(false);
              }}
            >
              <section
                id="status-sheet"
                aria-label="City status"
                className="status-sheet mx-auto flex w-full max-w-md flex-col gap-2 border-b border-white/10 bg-[#0c1218]/85 px-4 py-3"
                data-testid="status-sheet"
              >
                <p className="text-sm tabular-nums text-muted-foreground">
                  {formatInt(game.ledger.population)} residents
                  {reserveChange != null ? (
                    <span className={reserveChange < 0 ? "text-danger" : "text-ok"}>
                      {" · "}
                      {formatSignedMarks(reserveChange)} last year
                    </span>
                  ) : null}
                </p>
                <p className="text-sm tabular-nums">
                  {game.ledger.hasClosedYear ? (
                    <>
                      <span className="text-ok">Income {formatMarks(game.ledger.taxRevenue)}</span>
                      <span className="text-muted-foreground"> · </span>
                      <span
                        className={
                          game.ledger.spending > game.ledger.taxRevenue
                            ? "text-danger"
                            : "text-foreground"
                        }
                      >
                        Expenses {formatMarks(game.ledger.spending)}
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
                    const nextCover = serviceOutlook(game.ledger, def.id).nextCover;
                    const pct = Math.round(nextCover * 100);
                    const Icon = SERVICE_ICON[def.id];
                    return (
                      <span
                        key={def.id}
                        className={
                          "inline-flex items-center gap-1 " +
                          (nextCover < 1 ? "text-warn" : "text-ok")
                        }
                      >
                        <Icon className="size-3.5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                        {def.name} {pct}% next
                      </span>
                    );
                  })}
                </p>
                {(() => {
                  const c = crewsSummary(game.ledger);
                  const paused = buildsPaused(game.ledger);
                  if (c.over > 0) {
                    return (
                      <p className="text-sm font-medium text-warn tabular-nums" data-testid="status-crews">
                        Build crews overloaded ({c.used}/{c.available}) · +
                        {Math.round((c.costMultiplier - 1) * 100)}% build cost,{" "}
                        {Math.round(c.speed * 100)}% speed
                      </p>
                    );
                  }
                  if (paused) {
                    return (
                      <p className="text-sm font-medium text-warn" data-testid="status-crews">
                        Projects paused last year — short on cash
                      </p>
                    );
                  }
                  return null;
                })()}
                <p className="text-sm tabular-nums">
                  <span
                    className={game.ledger.unemployment > 0.12 ? "text-warn" : "text-foreground"}
                  >
                    Unemployment {formatPct(game.ledger.unemployment)}
                  </span>
                  <span className="text-muted-foreground"> · </span>
                  <span
                    className={
                      game.ledger.inflation > 0.04 || game.ledger.priceIndex > 110
                        ? "text-warn"
                        : game.ledger.inflation < -0.01
                          ? "text-ok"
                          : "text-foreground"
                    }
                  >
                    Prices {Math.round(game.ledger.priceIndex)} ·{" "}
                    {formatSignedPct(game.ledger.inflation)}
                  </span>
                </p>
                <UnrestBanner ledger={game.ledger} />
                <MapSummary ledger={game.ledger} />
                <p className="text-sm text-foreground">{game.ledger.bulletin}</p>
                <button
                  type="button"
                  className="min-h-10 self-end rounded-lg px-3 text-sm font-semibold text-muted-foreground"
                  onClick={() => setSheetOpen(false)}
                >
                  Close details
                </button>
              </section>
            </div>
          ) : null}

          {menuOpen ? (
            <nav
              id="city-menu"
              className="menu-scrim pointer-events-auto absolute inset-0 overflow-y-auto overscroll-contain bg-black/45"
              aria-label="City menu"
              data-testid="city-menu"
              onClick={(event) => {
                if (event.target === event.currentTarget) setMenuOpen(false);
              }}
            >
              <div
                className="menu-col mx-auto flex w-full max-w-md flex-col gap-2 px-4 pt-3 pb-6"
                onClick={(event) => {
                  if (event.target === event.currentTarget) setMenuOpen(false);
                }}
              >
                <button
                  type="button"
                  className="min-h-12 rounded-xl border border-accent/40 bg-accent/55 px-4 text-left text-base font-semibold text-foreground/85"
                  onClick={() => {
                    setMenuOpen(false);
                    game.setSaveLabel("");
                    game.setNamingSave(true);
                  }}
                >
                  Save game
                </button>
                <button
                  type="button"
                  className="min-h-12 rounded-xl border border-white/15 bg-[#10141c]/55 px-4 text-left text-base font-semibold text-foreground/85"
                  onClick={() => {
                    setMenuOpen(false);
                    game.openSaves();
                  }}
                >
                  Load game
                </button>
                <div
                  className="grid grid-cols-2 gap-2 pt-1"
                  onClick={(event) => {
                    if (event.target === event.currentTarget) setMenuOpen(false);
                  }}
                >
                  {menuItems.map((item) => (
                    <TabButton
                      key={item.id}
                      id={item.id}
                      current={game.tab}
                      onSelect={pickScreen}
                      label={item.label}
                    />
                  ))}
                </div>

                <section
                  aria-label="Sound settings"
                  className="mt-1 rounded-xl border border-white/15 bg-[#10141c]/70 p-3.5"
                  data-testid="sound-settings"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-2 text-sm font-semibold text-foreground">
                      {sound.enabled ? (
                        <Volume2 className="size-4 text-accent" strokeWidth={1.75} aria-hidden="true" />
                      ) : (
                        <VolumeX className="size-4 text-muted-foreground" strokeWidth={1.75} aria-hidden="true" />
                      )}
                      City soundscape
                    </span>
                    <button
                      type="button"
                      className={
                        "min-h-9 rounded-lg border px-3 text-sm font-semibold transition-colors " +
                        (sound.enabled
                          ? "border-accent/60 bg-accent/25 text-accent"
                          : "border-white/15 bg-white/5 text-muted-foreground")
                      }
                      aria-pressed={sound.enabled}
                      data-testid="sound-menu-toggle"
                      onClick={() => {
                        const next = !sound.enabled;
                        setSoundEnabled(next);
                        if (next) playClick();
                      }}
                    >
                      {sound.enabled ? "On" : "Off"}
                    </button>
                  </div>

                  <div className="mt-3 flex flex-col gap-2.5 text-sm">
                    <label className="flex flex-col gap-1">
                      <span className="flex items-center justify-between text-muted-foreground">
                        <span>Ambience (city, harbor, parks)</span>
                        <span className="tabular-nums text-foreground">
                          {Math.round(sound.ambience * 100)}%
                        </span>
                      </span>
                      <input
                        type="range"
                        min={0}
                        max={100}
                        step={5}
                        value={Math.round(sound.ambience * 100)}
                        aria-label="Ambience volume"
                        data-testid="sound-ambience-slider"
                        className="h-2 w-full cursor-pointer accent-[#3ecfb2]"
                        onChange={(e) => setAmbienceVolume(Number(e.target.value) / 100)}
                      />
                    </label>
                    <label className="flex flex-col gap-1">
                      <span className="flex items-center justify-between text-muted-foreground">
                        <span>Effects (buttons, events)</span>
                        <span className="tabular-nums text-foreground">
                          {Math.round(sound.effects * 100)}%
                        </span>
                      </span>
                      <input
                        type="range"
                        min={0}
                        max={100}
                        step={5}
                        value={Math.round(sound.effects * 100)}
                        aria-label="Effects volume"
                        data-testid="sound-effects-slider"
                        className="h-2 w-full cursor-pointer accent-[#3ecfb2]"
                        onChange={(e) => setEffectsVolume(Number(e.target.value) / 100)}
                      />
                    </label>
                  </div>
                </section>
              </div>
            </nav>
          ) : null}

          {game.tab && !menuOpen ? (
            <section
              className="screen-panel pointer-events-auto absolute inset-x-2 top-2 bottom-2 mx-auto flex max-w-md flex-col overflow-hidden rounded-2xl border border-white/15 bg-[#0c1218]/80 shadow-xl"
              aria-label={panelTitle}
              data-testid="screen-panel"
              data-books={game.tab === "expenses" ? "true" : undefined}
            >
              <div className="flex shrink-0 items-center justify-between gap-2 border-b border-white/10 px-4 py-1.5">
                <h2 className="text-lg font-semibold">{panelTitle}</h2>
                <button
                  type="button"
                  className="flex size-11 items-center justify-center rounded-xl border border-white/15 bg-white/5"
                  aria-label={"Close " + panelTitle}
                  data-testid="panel-close"
                  onClick={() => {
                    playClick();
                    game.setTab(null);
                  }}
                >
                  <X className="size-5" strokeWidth={1.75} aria-hidden="true" />
                </button>
              </div>
              <main className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto overscroll-contain px-4 pt-4 pb-4">
                <p
                  className="rise text-base text-foreground"
                  data-testid="bulletin"
                  aria-live="polite"
                  key={"note-" + game.ledger.year}
                >
                  {game.ledger.bulletin}
                </p>

                <div id="ledger-panel">
                  {game.tab === "figures" ? (
                    <>
                      <section
                        aria-label="City accounts"
                        className="grid grid-cols-2 gap-3"
                        key={game.ledger.year}
                      >
                        <Metric
                          label="Unemployment"
                          value={formatPct(game.ledger.unemployment)}
                          delta={
                            game.ledger.deltas.unemployment == null
                              ? null
                              : formatSignedPp(game.ledger.deltas.unemployment)
                          }
                          unit="of people looking for work"
                          testId="unemployment"
                          tone={game.ledger.unemployment > 0.15 ? "danger" : "coral"}
                        />
                        <Metric
                          label="Average wage"
                          value={formatInt(game.ledger.avgWage)}
                          unit="crypto coins"
                          delta={
                            game.ledger.deltas.avgWage == null
                              ? null
                              : formatSignedInt(game.ledger.deltas.avgWage)
                          }
                          testId="avg-wage"
                          tone="gold"
                        />
                        <Metric
                          label="Tax revenue"
                          value={formatMarks(game.ledger.taxRevenue)}
                          unit="crypto coins"
                          delta={
                            game.ledger.deltas.taxRevenue == null
                              ? null
                              : formatSignedMarks(game.ledger.deltas.taxRevenue)
                          }
                          testId="tax"
                          tone="ok"
                        />
                        <Metric
                          label="Stability"
                          value={String(stability)}
                          unit={word}
                          delta={
                            game.ledger.deltas.stability == null
                              ? null
                              : formatSignedPoints(game.ledger.deltas.stability)
                          }
                          testId="stability"
                          tone={stability < 35 ? "danger" : stability >= 80 ? "ok" : "water"}
                          meter={stability}
                        />
                        <Metric
                          label="Inflation"
                          value={formatSignedPct(game.ledger.inflation)}
                          unit={
                            game.ledger.hasClosedYear ? "in prices this year" : "the going rate"
                          }
                          delta={null}
                          testId="inflation"
                          tone={
                            game.ledger.inflation > 0.08
                              ? "danger"
                              : game.ledger.inflation > 0.04
                                ? "coral"
                                : game.ledger.inflation < -0.01
                                  ? "ok"
                                  : "default"
                          }
                        />
                        <Metric
                          label="Real wage"
                          value={formatInt(game.ledger.realWage)}
                          unit="crypto coins of goods"
                          delta={null}
                          testId="real-wage"
                          tone="gold"
                        />
                        <Metric
                          label="Youth unemployment"
                          value={formatPct(game.ledger.jobs.youthUnemployment)}
                          unit="of teens and early twenties looking"
                          delta={null}
                          testId="youth-unemployment"
                          tone={game.ledger.jobs.youthUnemployment > 0.3 ? "danger" : "coral"}
                        />
                        <Metric
                          label="Missing jobs"
                          value={gapNow ? formatInt(Math.max(0, gapNow.gap)) : "—"}
                          unit={
                            gapNow && gapNow.gap > 0
                              ? "fewer than output growth suggests"
                              : "none: jobs keep pace with output"
                          }
                          delta={null}
                          testId="jobs-gap"
                          tone={
                            gapNow && gapNow.gap > game.ledger.laborForce * 0.05
                              ? "danger"
                              : "default"
                          }
                        />
                      </section>
                      <AiFigures ledger={game.ledger} />
                      <div className="mt-4">
                        <ServiceMeters ledger={game.ledger} onOpen={() => game.selectTab("city")} />
                        <UtilityShortNote ledger={game.ledger} />
                      </div>
                      <section
                        className="mt-4 rounded-xl border border-border bg-card px-4 py-4"
                        aria-label="Reserve"
                      >
                        <p className="text-sm font-medium text-muted-foreground">
                          {game.ledger.treasury < 0 ? "Reserve overdrawn" : "Reserve"}
                        </p>
                        <p
                          className={`font-sans text-metric font-semibold tabular-nums ${game.ledger.treasury < 0 ? "text-danger" : "text-accent"}`}
                          data-testid="reserve"
                        >
                          {formatMarks(game.ledger.treasury)}
                        </p>
                        {reserveChange != null ? (
                          <p
                            className={`mt-1 text-base tabular-nums ${reserveChange < 0 ? "text-danger" : "text-ok"}`}
                          >
                            {formatSignedMarks(reserveChange)} last year
                          </p>
                        ) : null}
                        <p className="mt-2 text-sm text-muted-foreground tabular-nums">
                          {formatInt(game.ledger.employed)} working ·{" "}
                          {formatInt(game.ledger.laborForce)} looking
                          {game.ledger.debt > 0 ? ` · debt ${formatMarks(game.ledger.debt)}` : ""}
                        </p>
                        <p className="mt-2 text-sm text-muted-foreground">
                          Prices {Math.round(game.ledger.priceIndex)},{" "}
                          {formatSignedPct(game.ledger.inflation)}. A wage buys{" "}
                          {formatInt(game.ledger.realWage)} crypto coins of goods.
                          {game.ledger.profit > 0
                            ? ` Machine profit ${formatMarks(game.ledger.profit)}, held by ${game.ledger.policies.ownership}.`
                            : " No machine profit yet."}
                        </p>
                        <p
                          className={`mt-2 text-sm tabular-nums ${rentPain(homePrice(game.ledger)) > 0 ? "text-warn" : "text-muted-foreground"}`}
                          data-testid="home-price-figure"
                        >
                          Home prices {Math.round(homePrice(game.ledger))} · homes{" "}
                          {Math.round(housingPressure(game.ledger) * 100)}% full · air pollution{" "}
                          {Math.round(pollutionIndex(game.ledger))}
                          {rentPain(homePrice(game.ledger)) > 0
                            ? ". Rent pain is costing stability."
                            : "."}
                        </p>
                      </section>
                    </>
                  ) : null}
                  {game.tab === "advisors" ? (
                    <Advisors
                      ledger={game.ledger}
                      onOpenChronicle={() => game.selectTab("chronicle")}
                    />
                  ) : null}
                  {game.tab === "chronicle" ? <Chronicle ledger={game.ledger} /> : null}
                  {game.tab === "people" ? <Ages ledger={game.ledger} /> : null}
                  {game.tab === "charts" ? <Trends ledger={game.ledger} /> : null}
                  {game.tab === "expenses" ? <Expenses ledger={game.ledger} /> : null}
                  {game.tab === "sectors" ? <SectorList ledger={game.ledger} /> : null}
                  {game.tab === "city" ? (
                    <CityList
                      ledger={game.ledger}
                      onStage={game.stage}
                      onStagePower={game.stagePowerPlant}
                      onCancelProject={game.cancel}
                      onRetire={game.retire}
                      onOpenResearch={() => game.selectTab("research")}
                      onBorrow={game.takeLoan}
                      onPrepay={game.repayLoan}
                      onAutopilot={game.setAutopilot}
                    />
                  ) : null}
                  {game.tab === "policy" ? (
                    <PolicyList ledger={game.ledger} costs={costs} onPolicy={game.setPolicy} />
                  ) : null}
                  {game.tab === "research" ? (
                    <ResearchList
                      ledger={game.ledger}
                      onPick={game.pickResearch}
                      onOpenCity={() => game.selectTab("city")}
                    />
                  ) : null}
                  {game.tab === "technology" ? (
                    <TechList ledger={game.ledger} onPrivateStance={game.setPrivateStance}
                      onPublicStance={game.setCivicStance} />
                  ) : null}
                </div>

                <p className="text-sm text-subtle">
                  Switches apply when the year advances. Power, water, and waste do not grow on
                  their own.
                </p>
              </main>
            </section>
          ) : null}
        </div>

        <footer
          ref={footerRef}
          className="safe-bottom pointer-events-auto relative z-20 shrink-0 border-t border-white/10 bg-[#0c1218]/70"
        >
          <div className="hud-col footer-col mx-auto flex w-full max-w-md flex-col gap-2 px-4 py-2">
            <button
              type="button"
              className="flex min-h-16 items-center justify-center gap-2 rounded-xl bg-accent px-5 text-accent-foreground"
              data-testid="advance"
              disabled={game.simulating || game.fallen}
              onClick={game.advanceYear}
            >
              <span className="text-lg font-semibold">
                {game.fallen ? "The city has fallen" : "Advance year"}
              </span>
              <ArrowRight className="size-6" strokeWidth={1.75} aria-hidden="true" />
            </button>
            {game.fallen && game.ruinsOpen ? (
              <button
                type="button"
                className="min-h-12 rounded-xl border border-danger/50 text-base font-semibold text-danger"
                data-testid="gameover-reopen"
                onClick={() => game.setRuinsOpen(false)}
              >
                See the final tally
              </button>
            ) : null}
            {game.saveNote ? (
              <p className="text-center text-sm text-muted-foreground">{game.saveNote}</p>
            ) : null}
          </div>
        </footer>
      </div>

      <Modals game={game} stability={stability} word={word} />
    </div>
  );
}
