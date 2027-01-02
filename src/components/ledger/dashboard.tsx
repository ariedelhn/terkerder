import { memo, useCallback, useEffect, useRef, useState } from "react";
import { ArrowRight, ChevronDown, Menu, MessageSquareText, RotateCcw, Volume2, VolumeX, X } from "lucide-react";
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
import {
  clampLayoutToBounds,
  clearWindowLayout,
  closeWindowInLayout,
  defaultWindowLayout,
  focusWindowInLayout,
  loadWindowLayout,
  moveResizeWindowInLayout,
  openWindowInLayout,
  saveWindowLayout,
  setWindowDockInLayout,
  toggleMinimizeInLayout,
  topmostOpenWindowId,
  type DockSide,
  type PlayfieldBounds,
  type WindowId,
  type WindowLayout,
  type WindowRect,
} from "@/lib/sim/window-layout";
import { Trends } from "@/components/ledger/trends";
import { LanguagePicker } from "@/components/ledger/language-picker";
import { GraphicsPicker } from "@/components/ledger/graphics-picker";
import {
  stabilityWordLabel,
  translateSaveNote,
  useT,
  type MessageKey,
} from "@/lib/i18n";
import { CityMap } from "@/components/ledger/city-map";
import { CityOverviewSummary } from "@/components/ledger/city-overview";
import { TileReadoutBody } from "@/components/ledger/tile-readout";
import { buildCityMap } from "@/lib/sim/city-map";
import { inspectTile } from "@/lib/sim/tile-inspect";
import { Advisors } from "@/components/ledger/story";
import { AdvisorChatPanel, BoltClippyPopup, BoltKeyGuideModal } from "@/components/ledger/advisor-chat";
import type { AdvisorId } from "@/lib/sim/advisors";
import {
  hasActiveAiKey,
  isBoltClippySessionDismissed,
  loadBoltClippyPref,
  markBoltClippySessionDismissed,
  saveBoltClippyPref,
  type BoltClippyPref,
} from "@/lib/sim/advisor-ai";
import { Chronicle } from "@/components/ledger/chronicle";
import { useGame } from "./use-game";
import { Modals } from "./modals";
import { DesktopWindowLayer } from "./desktop-windows";
import { IntroCutscene } from "./intro-cutscene";
import {
  isIntroPending,
  setIntroPending,
  shouldShowIntroOnLoad,
  shouldShowIntroOnNewGame,
} from "@/lib/sim/intro";
import { useDesktopMode } from "./use-desktop-mode";
import { Metric, TabButton } from "./panels/shared";
import type { Tab } from "./panels/tabs";
import { getNavTarget, isNavTargetId, type NavRequest, type NavTargetId } from "@/lib/sim/nav-targets";
import { ADVISOR_PERSONAS } from "@/lib/sim/advisor-ai";
import { Ages } from "./panels/people";
import { AiFigures, ServiceMeters, UtilityShortNote } from "./panels/figures";
import { Expenses } from "./panels/expenses";
import { SectorList } from "./panels/sectors";
import { CityList, ResearchList } from "./panels/services";
import { PolicyList } from "./panels/policy";
import { TechList } from "./panels/technology";

const MemoCityMap = memo(CityMap);

const menuItems: { id: Tab; label: string }[] = [
  { id: "advisors", label: "advisors" },
  { id: "chronicle", label: "chronicle" },
  { id: "sectors", label: "sectors" },
  { id: "city", label: "city" },
  { id: "policy", label: "policy" },
  { id: "technology", label: "technology" },
  { id: "research", label: "research" },
  { id: "people", label: "people" },
  { id: "figures", label: "figures" },
  { id: "charts", label: "charts" },
  { id: "expenses", label: "expenses" },
];

const desktopPanelItems: { id: Exclude<WindowId, "menu" | "advisor-chat">; label: string }[] = [
  { id: "overview", label: "overview" },
  ...menuItems,
];

const FALLBACK_BOUNDS: PlayfieldBounds = { width: 1280, height: 720 };

export function Dashboard() {
  const game = useGame();
  const { t, lang } = useT();
  const sound = useSoundSettings();
  const desktopMode = useDesktopMode();
  const { ledger, tab } = game;
  const [menuOpen, setMenuOpen] = useState(false);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [pickedTile, setPickedTile] = useState<{ x: number; y: number } | null>(null);
  const [chatAdvisorId, setChatAdvisorId] = useState<AdvisorId>("robot");
  const [mobileChatOpen, setMobileChatOpen] = useState(false);
  const [chatReturnAdvisor, setChatReturnAdvisor] = useState<AdvisorId | null>(null);
  const [navRequest, setNavRequest] = useState<NavRequest | null>(null);
  const navNonceRef = useRef(0);
  const [keyGuideOpen, setKeyGuideOpen] = useState(false);
  const [pendingChatAdvisor, setPendingChatAdvisor] = useState<AdvisorId | null>(null);
  const [aiVersion, setAiVersion] = useState(0);
  const [clippyPref, setClippyPref] = useState<BoltClippyPref>(() => loadBoltClippyPref());
  const [clippySessionDismissed, setClippySessionDismissed] = useState<boolean>(() =>
    isBoltClippySessionDismissed(),
  );
  const [introOpen, setIntroOpen] = useState(false);
  const introBootCheckedRef = useRef(false);
  const introNewGameSeenRef = useRef(0);
  const rootRef = useRef<HTMLDivElement>(null);
  const headerRef = useRef<HTMLElement>(null);
  const footerRef = useRef<HTMLElement>(null);
  const playfieldRef = useRef<HTMLDivElement>(null);

  const [playfieldBounds, setPlayfieldBounds] = useState<PlayfieldBounds>(FALLBACK_BOUNDS);
  const [windowLayout, setWindowLayout] = useState<WindowLayout>(() =>
    defaultWindowLayout(FALLBACK_BOUNDS),
  );
  const layoutHydratedRef = useRef(false);

  // New-game intro: play on a brand-new city (or resume one interrupted by a reload), never when a save loads.
  useEffect(() => {
    if (!game.ready || game.savedOnLoad == null || introBootCheckedRef.current) return;
    introBootCheckedRef.current = true;
    introNewGameSeenRef.current = 0;
    if (shouldShowIntroOnLoad(isIntroPending(), game.savedOnLoad)) {
      setIntroPending(true);
      setIntroOpen(true);
    }
  }, [game.ready, game.savedOnLoad]);

  // A new game started from the charter picker (one of the three presets): always play the intro.
  useEffect(() => {
    if (!introBootCheckedRef.current) return;
    if (game.newGameCount === introNewGameSeenRef.current) return;
    introNewGameSeenRef.current = game.newGameCount;
    if (shouldShowIntroOnNewGame()) {
      setIntroPending(true);
      setIntroOpen(true);
    }
  }, [game.newGameCount]);

  const closeIntro = useCallback(() => {
    setIntroPending(false);
    setIntroOpen(false);
  }, []);

  const replayIntro = useCallback(() => {
    playClick();
    setMenuOpen(false);
    setSheetOpen(false);
    setIntroPending(true);
    setIntroOpen(true);
  }, []);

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

  // Track playfield dimensions and keep desktop windows clamped inside the viewport on resize.
  useEffect(() => {
    const el = playfieldRef.current;
    if (!el) return;
    const updateBounds = () => {
      const width = el.clientWidth;
      const height = el.clientHeight;
      if (width <= 0 || height <= 0) return;
      const next = { width, height };
      setPlayfieldBounds((prev) =>
        prev.width === next.width && prev.height === next.height ? prev : next,
      );
      if (layoutHydratedRef.current) {
        setWindowLayout((prev) => clampLayoutToBounds(prev, next));
      }
    };
    updateBounds();
    const ro = new ResizeObserver(updateBounds);
    ro.observe(el);
    window.addEventListener("resize", updateBounds);
    return () => {
      ro.disconnect();
      window.removeEventListener("resize", updateBounds);
    };
  }, []);

  // Hydrate saved desktop window layout once desktop mode is active.
  useEffect(() => {
    if (!desktopMode || layoutHydratedRef.current) return;
    const el = playfieldRef.current;
    const bounds =
      el && el.clientWidth > 0 && el.clientHeight > 0
        ? { width: el.clientWidth, height: el.clientHeight }
        : playfieldBounds;
    setPlayfieldBounds(bounds);
    setWindowLayout(loadWindowLayout(bounds));
    layoutHydratedRef.current = true;
  }, [desktopMode, playfieldBounds]);

  // Persist desktop window layout changes to localStorage.
  useEffect(() => {
    if (!desktopMode || !layoutHydratedRef.current) return;
    saveWindowLayout(windowLayout);
  }, [desktopMode, windowLayout]);

  const openDesktopWindow = useCallback(
    (id: WindowId) => {
      setWindowLayout((prev) => openWindowInLayout(prev, id, playfieldBounds));
    },
    [playfieldBounds],
  );

  const closeDesktopWindow = useCallback((id: WindowId) => {
    {
              if (id === "inspect") setPickedTile(null);
              setWindowLayout((prev) => closeWindowInLayout(prev, id));
            };
  }, []);

  const toggleDesktopMinimize = useCallback((id: WindowId) => {
    setWindowLayout((prev) => toggleMinimizeInLayout(prev, id));
  }, []);

  const focusDesktopWindow = useCallback((id: WindowId) => {
    setWindowLayout((prev) => focusWindowInLayout(prev, id));
  }, []);

  const commitDesktopRect = useCallback(
    (id: WindowId, rect: WindowRect) => {
      setWindowLayout((prev) => moveResizeWindowInLayout(prev, id, rect, playfieldBounds));
    },
    [playfieldBounds],
  );

  const setDesktopDock = useCallback(
    (id: WindowId, dock: DockSide) => {
      setWindowLayout((prev) => setWindowDockInLayout(prev, id, dock, playfieldBounds));
    },
    [playfieldBounds],
  );

  const resetDesktopLayout = useCallback(() => {
    playClick();
    clearWindowLayout();
    setWindowLayout(defaultWindowLayout(playfieldBounds));
  }, [playfieldBounds]);

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.key !== "Escape" || introOpen) return;
      if (keyGuideOpen) {
        setKeyGuideOpen(false);
        return;
      }
      if (!desktopMode && mobileChatOpen) {
        setMobileChatOpen(false);
        return;
      }
      if (desktopMode) {
        if (sheetOpen) setSheetOpen(false);
        else {
          const topId = topmostOpenWindowId(windowLayout);
          if (topId) closeDesktopWindow(topId);
        }
        return;
      }
      if (menuOpen) setMenuOpen(false);
      else if (sheetOpen) setSheetOpen(false);
      else if (tab) game.setTab(null);
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [desktopMode, menuOpen, sheetOpen, tab, game, windowLayout, closeDesktopWindow, introOpen]);

  const costs = programCosts(ledger.population, Math.max(0, ledger.laborForce - ledger.employed));
  const stability = Math.round(ledger.stability);
  const word = stabilityWordLabel(stabilityWord(stability), lang);
  const priorMark = ledger.history.length >= 2 ? ledger.history[ledger.history.length - 2] : null;
  const reserveChange = priorMark ? ledger.treasury - priorMark.treasury : null;
  const gapNow = jobsGap(ledger.history);

  const panelTitle = tab ? t(("nav." + tab) as MessageKey) : "";
  const pickDesktopPanel = (next: Exclude<WindowId, "menu">) => {
    playClick();
    openDesktopWindow(next);
    setSheetOpen(false);
  };

  const navigateTo = useCallback(
    (id: NavTargetId) => {
      if (!isNavTargetId(id)) return;
      const target = getNavTarget(id);
      playClick();
      if (desktopMode) {
        setSheetOpen(false);
        openDesktopWindow(target.panel);
      } else {
        if (mobileChatOpen) {
          setChatReturnAdvisor(chatAdvisorId);
          setMobileChatOpen(false);
        }
        setMenuOpen(false);
        if (target.panel === "overview") {
          setSheetOpen(true);
        } else {
          setSheetOpen(false);
          game.selectTab(target.panel);
        }
      }
      navNonceRef.current += 1;
      setNavRequest({ id, nonce: navNonceRef.current });
    },
    [desktopMode, openDesktopWindow, mobileChatOpen, chatAdvisorId, game],
  );

  useEffect(() => {
    if (!navRequest) return;
    const target = getNavTarget(navRequest.id);
    const candidates: string[] = [target.id];
    if ("parentId" in target && target.parentId) candidates.push(target.parentId);
    candidates.push(target.panel);

    let cleanupTimer: number | null = null;
    let pulsedEl: HTMLElement | null = null;

    const timer = window.setTimeout(() => {
      let found: HTMLElement | null = null;
      for (const candidate of candidates) {
        const el = document.querySelector<HTMLElement>(`[data-nav-target="${candidate}"]`);
        if (el) {
          found = el;
          break;
        }
      }
      if (!found) return;
      let ancestor: HTMLElement | null = found;
      while (ancestor) {
        if (ancestor.tagName === "DETAILS") {
          (ancestor as HTMLDetailsElement).open = true;
        }
        ancestor = ancestor.parentElement;
      }
      found.scrollIntoView({ behavior: "smooth", block: "center" });
      found.classList.remove("nav-target-pulse");
      void found.offsetWidth;
      found.classList.add("nav-target-pulse");
      pulsedEl = found;
      cleanupTimer = window.setTimeout(() => {
        found?.classList.remove("nav-target-pulse");
      }, 2400);
    }, 60);

    return () => {
      window.clearTimeout(timer);
      if (cleanupTimer != null) window.clearTimeout(cleanupTimer);
      pulsedEl?.classList.remove("nav-target-pulse");
    };
  }, [navRequest]);

  const pickScreen = (next: Tab) => {
    playClick();
    if (desktopMode) {
      openDesktopWindow(next);
      setSheetOpen(false);
      return;
    }
    game.selectTab(next);
    setMenuOpen(false);
    setSheetOpen(false);
  };

  const topmostWindowId = desktopMode ? topmostOpenWindowId(windowLayout) : null;
  const menuWinOpen = desktopMode
    ? windowLayout.windows.menu.open && !windowLayout.windows.menu.minimized
    : menuOpen;

  const renderSoundSettings = () => (
    <section
      aria-label={t("sound.settings")}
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
          {t("sound.title")}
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
          {sound.enabled ? t("sound.on") : t("sound.off")}
        </button>
      </div>

      <div className="mt-3 flex flex-col gap-2.5 text-sm">
        <label className="flex flex-col gap-1">
          <span className="flex items-center justify-between text-muted-foreground">
            <span>{t("sound.ambience")}</span>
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
            aria-label={t("sound.ambienceVolume")}
            data-testid="sound-ambience-slider"
            className="h-2 w-full cursor-pointer accent-[#3ecfb2]"
            onChange={(e) => setAmbienceVolume(Number(e.target.value) / 100)}
          />
        </label>
        <label className="flex flex-col gap-1">
          <span className="flex items-center justify-between text-muted-foreground">
            <span>{t("sound.effects")}</span>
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
            aria-label={t("sound.effectsVolume")}
            data-testid="sound-effects-slider"
            className="h-2 w-full cursor-pointer accent-[#3ecfb2]"
            onChange={(e) => setEffectsVolume(Number(e.target.value) / 100)}
          />
        </label>
      </div>
    </section>
  );

  const renderTabBody = (screen: Tab) => (
    <>
      {screen === "figures" ? (
        <>
          <section
            aria-label="City accounts"
            data-nav-target="figures"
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
                game.ledger.deltas.avgWage == null ? null : formatSignedInt(game.ledger.deltas.avgWage)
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
              unit={game.ledger.hasClosedYear ? "in prices this year" : "the going rate"}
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
              tone={gapNow && gapNow.gap > game.ledger.laborForce * 0.05 ? "danger" : "default"}
            />
          </section>
          <AiFigures ledger={game.ledger} />
          <div className="mt-4">
            <ServiceMeters ledger={game.ledger} onOpen={() => pickScreen("city")} />
            <UtilityShortNote ledger={game.ledger} />
          </div>
          <section
            className="mt-4 rounded-xl border border-border bg-card px-4 py-4"
            aria-label={t("reserve.title")}
          >
            <p className="text-sm font-medium text-muted-foreground">
              {game.ledger.treasury < 0 ? t("reserve.overdrawn") : t("reserve.title")}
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
                {t("reserve.lastYear", { delta: formatSignedMarks(reserveChange) })}
              </p>
            ) : null}
            <p className="mt-2 text-sm text-muted-foreground tabular-nums">
              {t("reserve.working", { working: formatInt(game.ledger.employed), looking: formatInt(game.ledger.laborForce) })}
              {game.ledger.debt > 0 ? ` · ${t("reserve.debt", { amount: formatMarks(game.ledger.debt) })}` : ""}
            </p>
            <p className="mt-2 text-sm text-muted-foreground">
              Prices {Math.round(game.ledger.priceIndex)}, {formatSignedPct(game.ledger.inflation)}.
              A wage buys {formatInt(game.ledger.realWage)} crypto coins of goods.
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
              {rentPain(homePrice(game.ledger)) > 0 ? ". Rent pain is costing stability." : "."}
            </p>
          </section>
        </>
      ) : null}
      {screen === "advisors" ? (
        <Advisors
          ledger={game.ledger}
          aiVersion={aiVersion}
          bannerDismissed={clippyPref.onboardingBannerDismissed}
          onDismissBanner={dismissOnboardingBanner}
          onAskAdvisor={openAdvisorChat}
          onOpenKeyGuide={openKeyGuide}
          onOpenChronicle={() => pickScreen("chronicle")}
          onNavigate={navigateTo}
        />
      ) : null}
      {screen === "chronicle" ? <Chronicle ledger={game.ledger} /> : null}
      {screen === "people" ? <Ages ledger={game.ledger} /> : null}
      {screen === "charts" ? <Trends ledger={game.ledger} navRequest={navRequest} /> : null}
      {screen === "expenses" ? <Expenses ledger={game.ledger} navRequest={navRequest} /> : null}
      {screen === "sectors" ? <SectorList ledger={game.ledger} /> : null}
      {screen === "city" ? (
        <CityList
          ledger={game.ledger}
          onStage={game.stage}
          onStagePower={game.stagePowerPlant}
          onStageMega={game.stageMegaProject}
          onCancelMega={game.cancelMegaProject}
          onCancelProject={game.cancel}
          onRetire={game.retire}
          onOpenResearch={() => pickScreen("research")}
          onBorrow={game.takeLoan}
          onPrepay={game.repayLoan}
          onAutopilot={game.setAutopilot}
          navRequest={navRequest}
        />
      ) : null}
      {screen === "policy" ? (
        <PolicyList ledger={game.ledger} costs={costs} onPolicy={game.setPolicy} />
      ) : null}
      {screen === "research" ? (
        <ResearchList
          ledger={game.ledger}
          onPick={game.pickResearch}
          onOpenCity={() => pickScreen("city")}
        />
      ) : null}
      {screen === "technology" ? (
        <TechList
          ledger={game.ledger}
          onPrivateStance={game.setPrivateStance}
          onPublicStance={game.setCivicStance}
        />
      ) : null}
    </>
  );

  const renderDesktopWindowContent = (id: WindowId) => {
    if (id === "menu") {
      return (
        <div className="flex flex-col gap-2" data-testid="desktop-menu-content">
          <GraphicsPicker />
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              className="min-h-10 rounded-xl border border-accent/40 bg-accent/55 px-3 text-left text-sm font-semibold text-foreground/90"
              onClick={() => {
                playClick();
                game.setSaveLabel("");
                game.setNamingSave(true);
              }}
            >
              {t("menu.save")}
            </button>
            <button
              type="button"
              className="min-h-10 rounded-xl border border-white/15 bg-[#10141c]/55 px-3 text-left text-sm font-semibold text-foreground/85"
              onClick={() => {
                playClick();
                game.openSaves();
              }}
            >
              {t("menu.load")}
            </button>
          </div>

          <p className="pt-1 text-xs font-medium tracking-wide text-subtle uppercase">
            {t("menu.panels")}
          </p>
          <div className="grid grid-cols-2 gap-1.5">
            {desktopPanelItems.map((item) => {
              const label = t(("nav." + item.id) as MessageKey);
              const win = windowLayout.windows[item.id];
              const active = win.open && !win.minimized;
              const minimized = win.open && win.minimized;
              return (
                <button
                  key={item.id}
                  type="button"
                  data-testid={"menu-open-" + item.id}
                  onClick={() => pickDesktopPanel(item.id)}
                  className={
                    "flex min-h-10 items-center justify-between rounded-xl border px-3 text-left text-sm font-semibold transition-colors " +
                    (active
                      ? "border-accent/60 bg-accent/20 text-accent"
                      : minimized
                        ? "border-accent/30 bg-[#10141c]/70 text-foreground/85"
                        : "border-white/15 bg-[#10141c]/55 text-foreground/85 hover:bg-white/10")
                  }
                >
                  <span className="truncate">{label}</span>
                  {active ? (
                    <span className="size-1.5 shrink-0 rounded-full bg-accent" aria-hidden="true" />
                  ) : minimized ? (
                    <span
                      className="size-1.5 shrink-0 rounded-full border border-accent"
                      aria-hidden="true"
                    />
                  ) : null}
                </button>
              );
            })}
          </div>

          <button
            type="button"
            className="mt-1 min-h-10 rounded-xl border border-white/15 bg-[#10141c]/55 px-3 text-left text-sm font-semibold text-foreground/85 transition-colors hover:bg-white/10"
            data-testid="menu-replay-intro"
            onClick={replayIntro}
          >
            {t("menu.replayIntro")}
          </button>

          <button
            type="button"
            className="mt-1 flex min-h-10 items-center justify-center gap-2 rounded-xl border border-white/15 bg-[#10141c]/60 px-3 text-sm font-semibold text-muted-foreground transition-colors hover:bg-white/10 hover:text-foreground"
            data-testid="menu-reset-layout"
            onClick={resetDesktopLayout}
          >
            <RotateCcw className="size-3.5" strokeWidth={1.75} aria-hidden="true" />
            {t("menu.resetLayout")}
          </button>

          <LanguagePicker />
                    {renderSoundSettings()}
        </div>
      );
    }

    if (id === "overview") {
      return <CityOverviewSummary ledger={game.ledger} reserveChange={reserveChange} />;
    }

    if (id === "advisor-chat") {
      return (
        <div className="flex h-full min-h-0 flex-col">
          <AdvisorChatPanel
            advisorId={chatAdvisorId}
            ledger={game.ledger}
            aiVersion={aiVersion}
            onSelectAdvisor={setChatAdvisorId}
            onOpenKeyGuide={openKeyGuide}
            onNavigate={navigateTo}
          />
        </div>
      );
    }

    if (id === "inspect") {
      if (!pickedTile) {
        return (
          <p className="text-sm text-muted-foreground">
            {t("inspect.hint")}
          </p>
        );
      }
      const mapModel = buildCityMap(game.ledger);
      const tile = mapModel.tiles[pickedTile.y * mapModel.width + pickedTile.x];
      if (!tile) return null;
      return <TileReadoutBody info={inspectTile(tile, mapModel, game.ledger)} />;
    }

    return (
      <div className="flex flex-col gap-3.5">
        <p
          className="rise text-sm text-foreground/95"
          data-testid={"bulletin-" + id}
          aria-live="polite"
          key={"note-" + id + "-" + game.ledger.year}
        >
          {game.ledger.bulletin}
        </p>
        {renderTabBody(id)}
        <p className="text-xs text-subtle">
          {t("panel.switchesNote")}
        </p>
      </div>
    );
  };


  const aiKeyReady = hasActiveAiKey();
  void aiVersion;

  const openAdvisorChat = useCallback(
    (id: AdvisorId) => {
      if (!hasActiveAiKey()) {
        setPendingChatAdvisor(id);
        setKeyGuideOpen(true);
        return;
      }
      setChatAdvisorId(id);
      setMenuOpen(false);
      setSheetOpen(false);
      if (desktopMode) {
        setWindowLayout((prev) => openWindowInLayout(prev, "advisor-chat", playfieldBounds));
      } else {
        setMobileChatOpen(true);
      }
    },
    [desktopMode, playfieldBounds],
  );

  const openKeyGuide = useCallback(() => {
    setPendingChatAdvisor(null);
    setKeyGuideOpen(true);
  }, []);

  const handleKeyChanged = useCallback(() => {
    setAiVersion((v) => v + 1);
    if (hasActiveAiKey() && pendingChatAdvisor) {
      const target = pendingChatAdvisor;
      setPendingChatAdvisor(null);
      setKeyGuideOpen(false);
      setChatAdvisorId(target);
      if (desktopMode) {
        setWindowLayout((prev) => openWindowInLayout(prev, "advisor-chat", playfieldBounds));
      } else {
        setMobileChatOpen(true);
      }
    }
  }, [desktopMode, pendingChatAdvisor, playfieldBounds]);

  const dismissOnboardingBanner = useCallback(() => {
    const next: BoltClippyPref = { ...clippyPref, onboardingBannerDismissed: true };
    setClippyPref(next);
    saveBoltClippyPref(next);
  }, [clippyPref]);

  const snoozeClippy = useCallback(() => {
    markBoltClippySessionDismissed();
    setClippySessionDismissed(true);
    const next: BoltClippyPref = {
      ...clippyPref,
      snoozedUntilYear: game.ledger.year + 5,
    };
    setClippyPref(next);
    saveBoltClippyPref(next);
  }, [clippyPref, game.ledger.year]);

  const dismissClippyForever = useCallback(() => {
    markBoltClippySessionDismissed();
    setClippySessionDismissed(true);
    const next: BoltClippyPref = {
      ...clippyPref,
      dismissedForever: true,
      onboardingBannerDismissed: true,
    };
    setClippyPref(next);
    saveBoltClippyPref(next);
  }, [clippyPref]);

  const chatWindowOpen = desktopMode ? windowLayout.windows["advisor-chat"].open && !windowLayout.windows["advisor-chat"].minimized : mobileChatOpen;
  const showBoltClippy =
    !introOpen &&
    !keyGuideOpen &&
    !game.fallen &&
    !chatWindowOpen &&
    !clippySessionDismissed &&
    (aiKeyReady
      ? game.ledger.year >= 5 && game.ledger.year % 5 === 0
      : !clippyPref.dismissedForever && game.ledger.year >= clippyPref.snoozedUntilYear);

  const boltTipText = (() => {
    const net = game.ledger.hasClosedYear ? game.ledger.taxRevenue - game.ledger.spending : 0;
    if (game.ledger.stability < 55) {
      return "Stability is getting shaky — want to ask Marisol or me how to cool things down?";
    }
    if (net < -15_000_000) {
      return `The city lost ${formatMarks(Math.abs(net))} last year. Ask Felix or me where the leak is!`;
    }
    return "Your cabinet is live! Ask me anything about jobs, automation, or the books.";
  })();

  const handlePickTile = useCallback(
    (tile: { x: number; y: number } | null) => {
      setPickedTile(tile);
      if (!desktopMode) return;
      if (tile) {
        setWindowLayout((prev) => openWindowInLayout(prev, "inspect", playfieldBounds));
      } else {
        setWindowLayout((prev) => closeWindowInLayout(prev, "inspect"));
      }
    },
    [desktopMode, playfieldBounds],
  );

  return (
    <div
      ref={rootRef}
      className="fixed inset-0 overflow-hidden bg-[#0c1218]"
      data-testid="game-root"
      data-desktop-windows={desktopMode ? "true" : undefined}
    >
      <MemoCityMap
        ledger={game.ledger}
        covered={desktopMode ? false : menuOpen || sheetOpen || game.tab !== null}
        picked={pickedTile}
        onPickTile={handlePickTile}
        hideReadout={desktopMode}
      />
      <div className="pointer-events-none relative z-10 mx-auto flex h-dvh w-full flex-col">
        <header
          ref={headerRef}
          className="safe-top pointer-events-auto relative z-20 shrink-0 border-b border-white/10 bg-[#0c1218]/75 px-3 pb-2 backdrop-blur-sm"
          data-testid="status-bar"
        >
          <div className="hud-col mx-auto flex w-full max-w-md items-center gap-2">
            <button
              type="button"
              className={
                "min-h-12 min-w-0 rounded-xl px-1 text-left " +
                (desktopMode ? "shrink-0 pr-2" : "flex-1")
              }
              aria-expanded={sheetOpen}
              aria-controls="status-sheet"
              aria-label={t("top.statusDetails")}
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
                  {t("top.year", { n: game.ledger.year })}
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
                  <span className="text-muted-foreground"> {t("top.reserve")}</span>
                </span>
                <span className={stability < 35 ? "text-danger" : "text-foreground"}>
                  {t("top.stability", { n: stability })}
                  <span className="text-muted-foreground"> · {word}</span>
                </span>
              </span>
            </button>

            {desktopMode ? (
              <nav
                aria-label={t("top.openPanels")}
                className="flex min-w-0 flex-1 items-center gap-1 overflow-x-auto px-1"
                data-testid="desktop-panel-bar"
              >
                {desktopPanelItems.map((item) => {
                  const label = t(("nav." + item.id) as MessageKey);
                  const win = windowLayout.windows[item.id];
                  const isOpen = win.open && !win.minimized;
                  const isMin = win.open && win.minimized;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      data-testid={"nav-window-" + item.id}
                      aria-pressed={isOpen}
                      className={
                        "shrink-0 rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition-colors " +
                        (isOpen
                          ? "border-accent/60 bg-accent/20 text-accent"
                          : isMin
                            ? "border-accent/30 bg-[#10141c]/70 text-foreground/85"
                            : "border-white/10 bg-[#10141c]/55 text-muted-foreground hover:border-white/25 hover:text-foreground")
                      }
                      onClick={() => pickDesktopPanel(item.id)}
                    >
                      {label}
                    </button>
                  );
                })}
              </nav>
            ) : null}

            {desktopMode ? (
              <button
                type="button"
                className="flex h-10 shrink-0 items-center gap-1.5 rounded-xl border border-white/15 bg-[#10141c]/60 px-2.5 text-xs font-semibold text-muted-foreground transition-colors hover:border-white/25 hover:text-foreground"
                aria-label={t("top.resetLayout")}
                title={t("top.resetLayout")}
                data-testid="reset-layout"
                onClick={resetDesktopLayout}
              >
                <RotateCcw className="size-3.5" strokeWidth={1.75} aria-hidden="true" />
                <span className="hidden xl:inline">{t("top.resetLayoutShort")}</span>
              </button>
            ) : null}

            <button
              type="button"
              className={
                "flex h-12 shrink-0 items-center justify-center gap-1.5 rounded-xl border px-2.5 text-xs font-semibold transition-colors " +
                ((desktopMode
                  ? windowLayout.windows.advisors.open && !windowLayout.windows.advisors.minimized
                  : game.tab === "advisors")
                  ? "border-accent/55 bg-accent/20 text-accent"
                  : "border-white/15 bg-[#10141c]/60 text-foreground/90 hover:border-white/25")
              }
              aria-label={t("top.openAdvisors")}
              title={t("nav.advisors")}
              data-testid="advisors-shortcut"
              onClick={() => {
                playClick();
                setSheetOpen(false);
                setMenuOpen(false);
                if (desktopMode) {
                  openDesktopWindow("advisors");
                } else {
                  setMobileChatOpen(false);
                  game.setTab(game.tab === "advisors" ? null : "advisors");
                }
              }}
            >
              <MessageSquareText className="size-4.5" strokeWidth={1.75} aria-hidden="true" />
              <span className="hidden sm:inline">{t("nav.advisors")}</span>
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
              aria-label={sound.enabled ? t("top.soundOff") : t("top.soundOn")}
              title={sound.enabled ? t("top.soundIsOn") : t("top.soundIsOff")}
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
              className={
                "flex size-12 shrink-0 items-center justify-center rounded-xl border transition-colors " +
                (desktopMode && menuWinOpen
                  ? "border-accent/55 bg-accent/20 text-accent"
                  : "border-white/15 bg-[#10141c]/60")
              }
              aria-expanded={menuWinOpen}
              aria-controls={desktopMode ? undefined : "city-menu"}
              aria-label={menuWinOpen ? t("top.closeMenu") : t("top.openMenu")}
              title={desktopMode ? t("top.toggleMenu") : undefined}
              data-testid="menu-toggle"
              onClick={() => {
                playClick();
                if (desktopMode) {
                  setSheetOpen(false);
                  if (menuWinOpen) closeDesktopWindow("menu");
                  else openDesktopWindow("menu");
                  return;
                }
                setMenuOpen((open) => !open);
                setSheetOpen(false);
              }}
            >
              {menuWinOpen && !desktopMode ? (
                <X className="size-6" strokeWidth={1.75} aria-hidden="true" />
              ) : (
                <Menu className="size-6" strokeWidth={1.75} aria-hidden="true" />
              )}
            </button>
          </div>
        </header>

        <div ref={playfieldRef} className="relative z-10 min-h-0 flex-1">
          {sheetOpen ? (
            <div
              className="sheet-scrim pointer-events-auto absolute inset-0 z-[950] overflow-y-auto overscroll-contain bg-black/45"
              data-testid="status-sheet-scrim"
              onClick={(event) => {
                if (event.target === event.currentTarget) setSheetOpen(false);
              }}
            >
              <section
                id="status-sheet"
                aria-label="City status"
                className="status-sheet mx-auto flex w-full max-w-md flex-col gap-2 border-b border-white/10 bg-[#0c1218]/90 px-4 py-3 backdrop-blur-md"
                data-testid="status-sheet"
              >
                <CityOverviewSummary ledger={game.ledger} reserveChange={reserveChange} />
                <div className="flex items-center justify-end gap-2">
                  {chatReturnAdvisor && !desktopMode ? (
                    <button
                      type="button"
                      data-testid="back-to-advisor-chat-sheet"
                      className="min-h-10 rounded-xl border border-accent/45 bg-accent/15 px-3 text-xs font-semibold text-accent"
                      onClick={() => {
                        playClick();
                        setSheetOpen(false);
                        setChatAdvisorId(chatReturnAdvisor);
                        setChatReturnAdvisor(null);
                        setMobileChatOpen(true);
                      }}
                    >
                      ← Back to {ADVISOR_PERSONAS[chatReturnAdvisor].shortName}
                    </button>
                  ) : null}
                  <button
                    type="button"
                    className="min-h-10 rounded-lg px-3 text-sm font-semibold text-muted-foreground"
                    onClick={() => setSheetOpen(false)}
                  >
                    Close details
                  </button>
                </div>
              </section>
            </div>
          ) : null}

          {desktopMode ? (
            <DesktopWindowLayer
              layout={windowLayout}
              bounds={playfieldBounds}
              topmostId={topmostWindowId}
              renderContent={renderDesktopWindowContent}
              onFocus={focusDesktopWindow}
              onClose={closeDesktopWindow}
              onToggleMinimize={toggleDesktopMinimize}
              onCommitRect={commitDesktopRect}
              onSetDock={setDesktopDock}
            />
          ) : (
            <>
              {menuOpen ? (
                <nav
                  id="city-menu"
                  className="menu-scrim pointer-events-auto absolute inset-0 overflow-y-auto overscroll-contain bg-black/45"
                  aria-label={t("menu.title")}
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
                    <GraphicsPicker />
                    <button
                      type="button"
                      className="min-h-12 rounded-xl border border-accent/40 bg-accent/55 px-4 text-left text-base font-semibold text-foreground/85"
                      onClick={() => {
                        setMenuOpen(false);
                        game.setSaveLabel("");
                        game.setNamingSave(true);
                      }}
                    >
                      {t("menu.save")}
                    </button>
                    <button
                      type="button"
                      className="min-h-12 rounded-xl border border-white/15 bg-[#10141c]/55 px-4 text-left text-base font-semibold text-foreground/85"
                      onClick={() => {
                        setMenuOpen(false);
                        game.openSaves();
                      }}
                    >
                      {t("menu.load")}
                    </button>
                    <button
                      type="button"
                      className="min-h-12 rounded-xl border border-white/15 bg-[#10141c]/55 px-3 text-left px-4 text-base font-semibold text-foreground/85 transition-colors hover:bg-white/10"
                      data-testid="menu-replay-intro"
                      onClick={replayIntro}
                    >
                      {t("menu.replayIntro")}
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
                          label={t(("nav." + item.id) as MessageKey)}
                        />
                      ))}
                    </div>

                    <LanguagePicker />
                    {renderSoundSettings()}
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
                    <div className="flex items-center gap-1.5">
                      {chatReturnAdvisor ? (
                        <button
                          type="button"
                          data-testid="back-to-advisor-chat"
                          className="flex min-h-9 items-center gap-1 rounded-xl border border-accent/45 bg-accent/15 px-2.5 text-xs font-semibold text-accent"
                          onClick={() => {
                            playClick();
                            setChatAdvisorId(chatReturnAdvisor);
                            setChatReturnAdvisor(null);
                            setMobileChatOpen(true);
                          }}
                        >
                          ← {ADVISOR_PERSONAS[chatReturnAdvisor].shortName}
                        </button>
                      ) : null}
                      <button
                      type="button"
                      className="flex size-11 items-center justify-center rounded-xl border border-white/15 bg-white/5"
                      aria-label={t("panel.close", { name: panelTitle })}
                      data-testid="panel-close"
                      onClick={() => {
                        playClick();
                        game.setTab(null);
                      }}
                    >
                      <X className="size-5" strokeWidth={1.75} aria-hidden="true" />
                    </button>
                    </div>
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

                    <div id="ledger-panel" className="ledger-panel">
                      {renderTabBody(game.tab)}
                    </div>

                    <p className="text-sm text-subtle">
                      {t("panel.switchesNote")}
                    </p>
                  </main>
                </section>
              ) : null}

              {mobileChatOpen ? (
                <section
                  className="screen-panel pointer-events-auto absolute inset-x-2 top-2 bottom-2 z-40 mx-auto flex max-w-md flex-col overflow-hidden rounded-2xl border border-white/15 bg-[#0c1218] shadow-2xl"
                  aria-label={t("chat.title")}
                  data-testid="advisor-chat-sheet"
                >
                  <div className="flex shrink-0 items-center justify-between gap-2 border-b border-white/10 px-4 py-1.5">
                    <h2 className="text-lg font-semibold">{t("chat.title")}</h2>
                    <button
                      type="button"
                      className="flex size-11 items-center justify-center rounded-xl border border-white/15 bg-white/5"
                      aria-label={t("chat.close")}
                      data-testid="advisor-chat-sheet-close"
                      onClick={() => {
                        playClick();
                        setMobileChatOpen(false);
                      }}
                    >
                      <X className="size-5" strokeWidth={1.75} aria-hidden="true" />
                    </button>
                  </div>
                  <div className="flex min-h-0 flex-1 flex-col p-3">
                    <AdvisorChatPanel
                      advisorId={chatAdvisorId}
                      ledger={game.ledger}
                      aiVersion={aiVersion}
                      onSelectAdvisor={setChatAdvisorId}
                      onOpenKeyGuide={openKeyGuide}
                      onNavigate={navigateTo}
                    />
                  </div>
                </section>
              ) : null}
            </>
          )}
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
              disabled={game.simulating || game.fallen || introOpen}
              onClick={game.advanceYear}
            >
              <span className="text-lg font-semibold">
                {game.fallen ? t("advance.fallen") : t("advance")}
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
                {t("advance.finalTally")}
              </button>
            ) : null}
            {game.saveNote ? (
              <p className="text-center text-sm text-muted-foreground">{translateSaveNote(game.saveNote, lang)}</p>
            ) : null}
          </div>
        </footer>
      </div>

      {showBoltClippy ? (
        <BoltClippyPopup
          hasKey={aiKeyReady}
          tipText={boltTipText}
          onPrimary={() => {
            playClick();
            if (aiKeyReady) {
              markBoltClippySessionDismissed();
              setClippySessionDismissed(true);
              openAdvisorChat("robot");
            } else {
              openKeyGuide();
            }
          }}
          onSnooze={snoozeClippy}
          onDismissForever={dismissClippyForever}
        />
      ) : null}

      {keyGuideOpen ? (
        <BoltKeyGuideModal
          onClose={() => {
            setKeyGuideOpen(false);
            setPendingChatAdvisor(null);
          }}
          onKeyChanged={handleKeyChanged}
        />
      ) : null}

      {introOpen ? <IntroCutscene onClose={closeIntro} /> : null}

      <Modals game={game} stability={stability} word={word} />
    </div>
  );
}
