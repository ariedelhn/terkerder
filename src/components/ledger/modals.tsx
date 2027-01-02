import { RotateCcw } from "lucide-react";
import { CHARTERS } from "@/lib/sim/engine";
import { formatMarks, formatSignedMarks, stabilityWord } from "@/lib/sim/format";
import { GameOverScreen, ProtestCutscene } from "@/components/ledger/story";
import type { Game } from "./use-game";
import { useT } from "@/lib/i18n";
import { liveCurrentSave, overwriteTarget } from "@/lib/sim/save-current";
import { useEffect, useRef } from "react";

/** Restart, save, load, the "Simulating" overlay, the protest story and the game-over screen. */
export function Modals({ game, stability, word }: { game: Game; stability: number; word: string }) {
  return (
    <>
      {game.confirming ? (
        <div
          className="safe-top safe-bottom fixed inset-0 z-30 flex flex-col bg-[#10141c] px-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="restart-title"
        >
          <div className="modal-col mx-auto flex w-full max-w-md flex-1 flex-col">
            <h2 id="restart-title" className="pt-6 text-3xl font-medium tracking-tight">
              New game
            </h2>
            <p className="mt-2 text-base text-muted-foreground">
              This does not delete your saves. The city you are playing is replaced. Pick a
              charter.
            </p>
            <div className="mt-6 flex flex-col gap-3">
              {CHARTERS.map((charter) => (
                <button
                  key={charter.id}
                  type="button"
                  className="min-h-24 rounded-xl border border-border bg-card px-4 py-4 text-left"
                  onClick={() => game.startCharter(charter.id)}
                >
                  <span className="block text-lg font-semibold">{charter.name}</span>
                  <span className="mt-1 block text-sm text-muted-foreground">{charter.detail}</span>
                </button>
              ))}
            </div>
            <button
              type="button"
              className="mt-auto mb-3 min-h-14 rounded-xl bg-accent text-base font-semibold text-accent-foreground"
              onClick={() => game.setConfirming(false)}
            >
              Keep this year
            </button>
          </div>
        </div>
      ) : null}

      {game.simulating ? (
        <div
          className="fixed inset-0 z-40 flex items-center justify-center bg-[#10141c]/85 px-6"
          role="status"
          aria-live="polite"
        >
          <div className="w-full max-w-sm rounded-2xl border border-accent/40 bg-card px-6 py-10 text-center">
            <p className="font-display text-2xl text-gold">Simulating city-state</p>
            <p
              className="mt-4 text-4xl font-semibold tracking-widest text-accent"
              aria-hidden="true"
            >
              <span className="sim-dot">.</span>
              <span className="sim-dot">.</span>
              <span className="sim-dot">.</span>
            </p>
          </div>
        </div>
      ) : null}

      {game.dispatch && !game.simulating && !game.fallen ? (
        <ProtestCutscene
          dispatch={game.dispatch.story}
          year={game.dispatch.year}
          onClose={game.dismissProtest}
        />
      ) : null}

      {game.fallen &&
      game.ready &&
      !game.ruinsOpen &&
      !game.simulating &&
      !game.confirming &&
      !game.savesOpen ? (
        <GameOverScreen
          ledger={game.ledger}
          onNewGame={() => game.setConfirming(true)}
          onLoad={game.openSaves}
          onInspect={() => game.setRuinsOpen(true)}
        />
      ) : null}

      {game.namingSave ? (
        <SaveDialog game={game} stability={stability} word={word} />
      ) : null}

      {game.savesOpen ? (
        <div
          className="safe-top safe-bottom fixed inset-0 z-30 flex flex-col overflow-hidden bg-[#10141c] px-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="saves-title"
          data-testid="load-screen"
        >
          <div className="modal-col mx-auto flex h-full min-h-0 w-full max-w-md flex-col">
            <div className="flex shrink-0 items-start justify-between gap-3 pt-4">
              <h2 id="saves-title" className="text-3xl font-medium tracking-tight">
                Load game
              </h2>
              <button
                type="button"
                className="min-h-11 shrink-0 rounded-xl border border-border px-4 text-base font-semibold"
                data-testid="load-back"
                onClick={game.closeSaves}
              >
                Back
              </button>
            </div>
            <p className="mt-2 shrink-0 text-base text-muted-foreground">
              {game.saves.length} of 8. Load one to put the city back, or start a new game. The city
              you are playing is not changed until you load.
            </p>
            <div
              className="mt-4 flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto overscroll-contain pb-3"
              data-testid="load-list"
            >
              {game.saves.length === 0 ? (
                <p className="rounded-xl border border-border bg-card px-4 py-4 text-base text-muted-foreground">
                  No saves yet. Use Save game before you try something risky.
                </p>
              ) : (
                game.saves.map((slot) => (
                  <article
                    key={slot.id}
                    className="rounded-xl border border-border bg-card px-4 py-4"
                    data-testid="save-slot"
                  >
                    <p className="text-lg font-semibold">{slot.note || `Year ${slot.year}`}</p>
                    {slot.note ? (
                      <p className="text-sm text-muted-foreground">Year {slot.year}</p>
                    ) : null}
                    <p className="mt-1 text-base tabular-nums">
                      Reserve {formatMarks(slot.reserve)}
                    </p>
                    <p className="text-base tabular-nums">
                      This year {slot.net == null ? "not closed" : formatSignedMarks(slot.net)}
                    </p>
                    <p className="text-base tabular-nums">
                      Stability {slot.stability}
                      <span className="text-muted-foreground">
                        {" "}
                        · {stabilityWord(slot.stability)}
                      </span>
                    </p>
                    {game.pendingLoad === slot.id ? (
                      <div className="mt-3 grid grid-cols-2 gap-2">
                        <button
                          type="button"
                          className="min-h-14 rounded-xl bg-accent text-base font-semibold text-accent-foreground"
                          onClick={() => game.loadSlot(slot)}
                        >
                          Load it
                        </button>
                        <button
                          type="button"
                          className="min-h-14 rounded-xl border border-border text-base font-semibold"
                          onClick={() => game.setPendingLoad(null)}
                        >
                          Cancel
                        </button>
                      </div>
                    ) : (
                      <div className="mt-3 grid grid-cols-2 gap-2">
                        <button
                          type="button"
                          className="min-h-14 rounded-xl bg-accent text-base font-semibold text-accent-foreground"
                          onClick={() => game.setPendingLoad(slot.id)}
                        >
                          Load
                        </button>
                        <button
                          type="button"
                          className="min-h-14 rounded-xl border border-border text-base font-semibold"
                          onClick={() => game.deleteSlot(slot.id)}
                        >
                          Delete
                        </button>
                      </div>
                    )}
                  </article>
                ))
              )}
            </div>
            <div className="shrink-0 pt-2">
              <button
                type="button"
                className="min-h-14 w-full rounded-xl border border-border bg-card text-base font-semibold"
                onClick={() => {
                  game.closeSaves();
                  game.setConfirming(true);
                }}
              >
                <span className="inline-flex items-center justify-center gap-2">
                  <RotateCcw className="size-5" strokeWidth={1.75} aria-hidden="true" />
                  New game
                </span>
              </button>
              <button
                type="button"
                className="mt-2 mb-3 min-h-14 w-full rounded-xl bg-accent text-base font-semibold text-accent-foreground"
                data-testid="load-back-footer"
                onClick={game.closeSaves}
              >
                Back to the city
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </>
  );
}

/** Save dialog: suggests the save this game is on, confirms before overwriting, and allows saving as new. */
function SaveDialog({ game, stability, word }: { game: Game; stability: number; word: string }) {
  const { t } = useT();
  const inputRef = useRef<HTMLInputElement | null>(null);
  const live = liveCurrentSave(game.saves, game.currentSave);
  const target = overwriteTarget(game.saves, game.saveLabel, game.currentSave);
  const asking = target != null && game.overwriteAsk === target.id;
  const suggested = live != null && game.saveLabel.trim() === live.name;

  useEffect(() => {
    const input = inputRef.current;
    if (!input) return;
    input.focus();
    if (input.value) input.select();
  }, []);

  return (
    <div
      className="safe-top safe-bottom fixed inset-0 z-30 flex flex-col bg-[#10141c] px-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="save-title"
    >
      <div className="modal-col mx-auto flex w-full max-w-md flex-1 flex-col">
        <h2 id="save-title" className="pt-6 text-3xl font-medium tracking-tight">
          {t("save.title")}
        </h2>
        <p className="mt-2 text-base text-muted-foreground">{t("save.nameHint")}</p>
        {live ? (
          <div
            className="mt-4 rounded-xl border border-accent/50 bg-accent/10 px-4 py-3"
            data-testid="save-current"
          >
            <p className="text-base font-semibold">{t("save.playing", { label: live.name })}</p>
            {!suggested ? (
              <button
                type="button"
                className="mt-2 min-h-11 rounded-lg border border-accent/60 px-3 text-sm font-semibold"
                data-testid="save-use-current"
                onClick={() => {
                  game.setSaveLabel(live.name);
                  inputRef.current?.focus();
                }}
              >
                {t("save.useCurrent", { label: live.name })}
              </button>
            ) : null}
          </div>
        ) : null}
        <label className="mt-4 block text-sm font-medium text-muted-foreground" htmlFor="save-label">
          {t("save.nameLabel")}
          {suggested ? (
            <span className="ml-2 rounded-full bg-accent/25 px-2 py-0.5 text-xs font-semibold text-foreground" data-testid="save-suggested">
              {t("save.suggested")}
            </span>
          ) : null}
        </label>
        <input
          ref={inputRef}
          id="save-label"
          value={game.saveLabel}
          maxLength={20}
          autoComplete="off"
          enterKeyHint="done"
          placeholder={t("save.placeholder")}
          className={
            "mt-2 min-h-14 w-full rounded-xl border bg-card px-4 text-lg text-foreground " +
            (suggested ? "border-accent" : "border-border")
          }
          onChange={(event) => game.setSaveLabel(event.target.value.slice(0, 20))}
        />
        <p className="mt-2 text-right text-sm tabular-nums text-muted-foreground">{game.saveLabel.length}/20</p>
        {target ? (
          <p className="mt-1 rounded-xl border border-warn/50 bg-warn/10 px-4 py-3 text-base" data-testid="save-overwrite-note">
            {t("save.willOverwrite", { label: target.note, n: target.year })}
          </p>
        ) : game.saveLabel.trim() ? (
          <p className="mt-1 text-sm text-muted-foreground" data-testid="save-new-note">
            {t("save.willBeNew")}
          </p>
        ) : null}
        {live && !target ? (
          <p className="mt-1 text-sm text-muted-foreground">{t("save.asNewHint", { label: live.name })}</p>
        ) : null}
        <div className="mt-4 rounded-xl border border-border bg-card px-4 py-4 text-base tabular-nums">
          <p>{t("save.year", { n: game.ledger.year })}</p>
          <p>{t("save.reserve", { m: formatMarks(game.ledger.treasury) })}</p>
          <p>
            {t("save.thisYear")}{" "}
            {game.ledger.hasClosedYear
              ? formatSignedMarks(game.ledger.taxRevenue - game.ledger.spending)
              : t("save.notClosed")}
          </p>
          <p>
            {t("save.stability", { n: stability })}
            <span className="text-muted-foreground"> · {word}</span>
          </p>
        </div>
        {asking && target ? (
          <div className="mt-auto rounded-xl border border-warn/60 bg-card px-4 py-4" role="alertdialog" data-testid="save-overwrite-confirm">
            <p className="text-lg font-semibold">{t("save.confirmTitle", { label: target.note })}</p>
            <p className="mt-1 text-sm text-muted-foreground">
              {t("save.confirmBody", { n: target.year, now: game.ledger.year })}
            </p>
            <div className="mt-3 grid grid-cols-2 gap-2">
              <button
                type="button"
                className="min-h-14 rounded-xl bg-accent text-base font-semibold text-accent-foreground"
                data-testid="save-overwrite-yes"
                onClick={game.saveCheckpoint}
              >
                {t("save.confirmYes")}
              </button>
              <button
                type="button"
                className="min-h-14 rounded-xl border border-border text-base font-semibold"
                onClick={() => game.setOverwriteAsk(null)}
              >
                {t("save.cancel")}
              </button>
            </div>
          </div>
        ) : (
          <>
            <button
              type="button"
              className="mt-auto min-h-14 rounded-xl bg-accent text-base font-semibold text-accent-foreground"
              data-testid="save-submit"
              onClick={game.saveCheckpoint}
            >
              {target ? t("save.overwriteButton", { label: target.note }) : t("save.title")}
            </button>
            {live && suggested ? (
              <button
                type="button"
                className="mt-2 min-h-14 rounded-xl border border-border text-base font-semibold"
                data-testid="save-as-new"
                onClick={() => {
                  game.setSaveLabel("");
                  inputRef.current?.focus();
                }}
              >
                {t("save.asNew")}
              </button>
            ) : null}
            <button
              type="button"
              className="mt-2 mb-3 min-h-14 rounded-xl border border-border text-base font-semibold"
              onClick={game.closeSaveDialog}
            >
              {t("save.cancel")}
            </button>
          </>
        )}
      </div>
    </div>
  );
}
