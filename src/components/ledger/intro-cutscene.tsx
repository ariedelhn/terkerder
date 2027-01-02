import { useEffect, useRef, useState } from "react";
import { ArrowLeft, ArrowRight } from "lucide-react";
import { playClick } from "@/lib/sim/sound";
import { useT } from "@/lib/i18n";
import { setIntroAudioCard, startIntroAudio, stopIntroAudio } from "@/lib/sim/intro-audio";
import { INTRO_SLIDES, INTRO_SLIDE_COUNT, clampSlide, type IntroArt } from "@/lib/sim/intro";
import { HISTORIAN_NAME, HISTORIAN_ROLE } from "@/lib/sim/chronicle";
import { URBAN_PLANNER_NAME, URBAN_PLANNER_ROLE } from "@/lib/sim/advisors";
import electionArt from "@/assets/art/intro-election.webp";
import dawnArt from "@/assets/art/intro-ai-dawn.webp";
import deskArt from "@/assets/art/intro-desk.webp";
import protestArt from "@/assets/art/protest-tier2.webp";
import stabilityFace from "@/assets/art/advisor-stability.webp";
import urbanFace from "@/assets/art/advisor-urban.webp";
import robotFace from "@/assets/art/advisor-robot.webp";
import energyFace from "@/assets/art/advisor-energy.webp";
import treasuryFace from "@/assets/art/advisor-treasury.webp";
import historianFace from "@/assets/art/advisor-historian.webp";

const SCENE: Record<Exclude<IntroArt, "advisors">, string> = {
  election: electionArt,
  dawn: dawnArt,
  protest: protestArt,
  desk: deskArt,
};

/** Slow drift direction per card, so neighbouring cards don't pan the same way. */
const DRIFT: Record<IntroArt, string> = {
  election: "intro-drift-left",
  dawn: "intro-drift-right",
  protest: "intro-drift-left",
  desk: "intro-drift-in",
  advisors: "intro-drift-right",
};

const ADVISORS = [
  { name: "Marisol Reyes", role: "Stability chief", face: stabilityFace },
  { name: "B0-LT “Bolt”", role: "Automation droid", face: robotFace },
  { name: "Tomás Brandt", role: "Energy chief", face: energyFace },
  { name: "Felix Moreau", role: "Treasurer", face: treasuryFace },
  { name: URBAN_PLANNER_NAME, role: URBAN_PLANNER_ROLE, face: urbanFace },
  { name: HISTORIAN_NAME, role: HISTORIAN_ROLE, face: historianFace },
];

const WATCH = [
  { label: "Energy", where: "Overview · Power" },
  { label: "Water", where: "Overview" },
  { label: "Waste", where: "Overview" },
  { label: "Unemployment", where: "Overview" },
  { label: "Stability", where: "Top bar" },
];

/**
 * New-game intro: story cards in the same frame as the protest and game-over cutscenes.
 * Each picture drifts slowly (Ken Burns); the text sits in the card below it.
 * Sits above everything, including the desktop windows and the Advance year bar.
 */
export function IntroCutscene({ onClose }: { onClose: () => void }) {
  const [index, setIndex] = useState(0);
  const rootRef = useRef<HTMLDivElement>(null);
  const nextRef = useRef<HTMLButtonElement>(null);
  const slide = INTRO_SLIDES[index];
  const last = index === INTRO_SLIDE_COUNT - 1;

  const goNext = () => {
    if (last) {
      playClick();
      onClose();
    } else setIndex((i) => clampSlide(i + 1));
  };
  const goBack = () => setIndex((i) => clampSlide(i - 1));

  useEffect(() => {
    nextRef.current?.focus({ preventScroll: true });
  }, [index]);

  // Per-card intro sound; fades back to the normal city soundscape when the intro closes.
  useEffect(() => {
    startIntroAudio(0);
    return () => stopIntroAudio();
  }, []);

  useEffect(() => {
    setIntroAudioCard(index);
  }, [index]);

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        onClose();
        return;
      }
      if (event.key === "ArrowRight") {
        event.preventDefault();
        goNext();
        return;
      }
      if (event.key === "ArrowLeft") {
        event.preventDefault();
        goBack();
        return;
      }
      if (event.key === "Enter" || event.key === " ") {
        const target = event.target;
        // A focused button handles its own Enter/Space, so don't advance twice.
        if (target instanceof HTMLElement && rootRef.current?.contains(target) && target.tagName === "BUTTON") {
          return;
        }
        event.preventDefault();
        goNext();
        return;
      }
      if (event.key === "Tab") {
        // Keep keyboard focus inside the intro.
        const root = rootRef.current;
        if (!root) return;
        const focusable = Array.from(root.querySelectorAll<HTMLElement>("button:not([disabled])"));
        if (focusable.length === 0) return;
        const first = focusable[0];
        const lastEl = focusable[focusable.length - 1];
        const active = document.activeElement;
        if (event.shiftKey && (active === first || !root.contains(active))) {
          event.preventDefault();
          lastEl.focus();
        } else if (!event.shiftKey && (active === lastEl || !root.contains(active))) {
          event.preventDefault();
          first.focus();
        }
      }
    }
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  });

  return (
    <div
      ref={rootRef}
      className="safe-top safe-bottom fixed inset-0 z-[1100] flex items-center justify-center overflow-y-auto bg-[#0b0e14]/92 px-3 py-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="intro-title"
      data-testid="intro-cutscene"
      data-slide={slide.id}
      onClick={(event) => {
        // Tap on the dimmed city beside the card moves on.
        if (event.target === event.currentTarget) goNext();
      }}
    >
      <div
        key={slide.id}
        className="intro-card rise my-auto w-full max-w-md overflow-hidden rounded-2xl border border-border bg-[#151b25]"
      >
        <div className="relative aspect-video w-full overflow-hidden bg-[#0b0e14]" data-testid="intro-scene">
          {slide.art === "advisors" ? (
            <div
              className={`intro-drift ${DRIFT.advisors} flex h-full w-full items-center justify-center bg-[radial-gradient(ellipse_at_50%_0%,#22304a,#0f1520_70%)] px-3 py-2`}
            >
              <ul className="intro-advisors grid w-full grid-cols-3 gap-x-2 gap-y-1.5" data-testid="intro-advisors">
                {ADVISORS.map((advisor) => (
                  <li key={advisor.name} className="flex flex-col items-center text-center">
                    <img
                      src={advisor.face}
                      alt=""
                      className="intro-advisor-face aspect-square w-14 rounded-full border border-accent/40 object-cover"
                    />
                    <span className="intro-advisor-name mt-1 text-xs leading-tight font-semibold text-foreground">
                      {advisor.name}
                    </span>
                    <span className="intro-advisor-role text-[11px] leading-tight text-muted-foreground">{advisor.role}</span>
                  </li>
                ))}
              </ul>
            </div>
          ) : (
            <>
            <div
              className="intro-scene-backdrop"
              style={{ backgroundImage: `url(${SCENE[slide.art]})` }}
              aria-hidden="true"
            />
            <img
              src={SCENE[slide.art]}
              alt={slide.imageAlt}
              className={`intro-drift ${DRIFT[slide.art]} block h-full w-full object-cover`}
              draggable={false}
            />
            </>
          )}
        </div>

        <div className="intro-card-body px-4 pt-4 pb-4">
          <div className="flex items-center justify-between gap-2">
            <p className="intro-kicker text-sm font-semibold tracking-wide text-gold uppercase">{slide.kicker}</p>
            <button
              type="button"
              className="intro-skip min-h-9 rounded-lg px-2 text-sm font-semibold text-muted-foreground hover:text-foreground"
              data-testid="intro-skip"
              onClick={onClose}
            >
              Skip intro
            </button>
          </div>
          <h2 id="intro-title" className="intro-title font-display mt-1 text-2xl leading-tight">
            {slide.title}
          </h2>
          <div className="intro-lines mt-3 flex flex-col gap-1.5 text-base text-muted-foreground">
            {slide.lines.map((line, i) => (
              <p key={line} className="intro-line" style={{ animationDelay: `${120 + i * 240}ms` }}>
                {line}
              </p>
            ))}
          </div>

          {slide.id === "advisors" ? <IntroKeySteps /> : null}

          {slide.id === "desk" ? (
            <ul className="mt-3 flex flex-wrap gap-1.5" data-testid="intro-watch-list">
              {WATCH.map(({ label, where }) => (
                <li
                  key={label}
                  className="intro-chip rounded-lg border border-border bg-[#0f1520] px-2 py-1 text-sm text-foreground"
                >
                  {label} <span className="text-muted-foreground">· {where}</span>
                </li>
              ))}
            </ul>
          ) : null}

          <div className="intro-controls mt-4 flex items-center gap-2" data-intro-controls>
            <button
              type="button"
              className="flex min-h-12 items-center justify-center gap-1.5 rounded-xl border border-border bg-card px-3 text-sm font-semibold text-foreground/85 disabled:opacity-35"
              data-testid="intro-back"
              disabled={index === 0}
              onClick={goBack}
            >
              <ArrowLeft className="size-4" strokeWidth={1.75} aria-hidden="true" />
              Back
            </button>
            <div
              className="flex flex-1 items-center justify-center gap-1.5"
              aria-label={`Card ${index + 1} of ${INTRO_SLIDE_COUNT}`}
            >
              {INTRO_SLIDES.map((s, i) => (
                <span
                  key={s.id}
                  className={
                    "h-1.5 rounded-full transition-all " + (i === index ? "w-5 bg-accent" : "w-1.5 bg-white/25")
                  }
                  aria-hidden="true"
                />
              ))}
            </div>
            <button
              ref={nextRef}
              type="button"
              className="flex min-h-12 items-center justify-center gap-1.5 rounded-xl bg-accent px-4 text-base font-semibold whitespace-nowrap text-accent-foreground"
              data-testid="intro-next"
              onClick={goNext}
            >
              {last ? "Start governing" : "Next"}
              <ArrowRight className="size-5" strokeWidth={1.75} aria-hidden="true" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

/** Advisors card: how to connect a free Gemini key so the advisors can chat. */
function IntroKeySteps() {
  const { t } = useT();
  return (
    <div className="mt-3 rounded-xl border border-accent/40 bg-accent/10 px-3 py-2.5 text-sm" data-testid="intro-key-steps">
      <p className="font-semibold text-foreground">{t("introKey.title")}</p>
      <ol className="mt-1.5 list-decimal space-y-1 pl-5 text-muted-foreground">
        <li>
          {t("key.step1")}{" "}
          <a className="text-accent underline" href="https://aistudio.google.com/apikey" target="_blank" rel="noreferrer">
            aistudio.google.com/apikey
          </a>
        </li>
        <li>{t("key.step2")}</li>
        <li>
          {t("key.step3a")} <strong className="text-foreground">Create API key</strong> {t("key.step3b")}
        </li>
        <li>{t("introKey.step4")}</li>
      </ol>
      <p className="mt-1.5 text-xs text-muted-foreground">{t("introKey.note")}</p>
    </div>
  );
}
