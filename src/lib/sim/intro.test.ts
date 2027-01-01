import test from "node:test";
import assert from "node:assert/strict";
import {
  INTRO_PENDING_KEY,
  INTRO_SLIDES,
  INTRO_START_STABILITY,
  SAVE_KEY,
  hasSavedCity,
  isIntroPending,
  setIntroPending,
  shouldShowIntroOnLoad,
  shouldShowIntroOnNewGame,
  clampSlide,
} from "./intro.ts";
import { OPEN_STABILITY, openingState } from "./engine.ts";

function makeMemoryStorage(initial: Record<string, string> = {}) {
  const map = new Map<string, string>(Object.entries(initial));
  return {
    map,
    getItem(key: string) {
      return map.has(key) ? map.get(key)! : null;
    },
    setItem(key: string, value: string) {
      map.set(key, value);
    },
    removeItem(key: string) {
      map.delete(key);
    },
  };
}

test("intro marker key is separate from the vesper-ledger-v1 save key", () => {
  assert.notEqual(INTRO_PENDING_KEY, "vesper-ledger-v1");
  assert.equal(SAVE_KEY, "vesper-ledger-v1");
});

test("intro uses the game's actual starting stability", () => {
  assert.equal(INTRO_START_STABILITY, OPEN_STABILITY);
  for (const charter of ["census", "safety", "docks"] as const) {
    assert.equal(openingState(charter).stability, INTRO_START_STABILITY);
  }
  const text = INTRO_SLIDES.flatMap((s) => s.lines).join(" ");
  assert.ok(text.includes(`stability at ${OPEN_STABILITY}`));
});

test("a brand-new city with no save shows the intro on load", () => {
  const local = makeMemoryStorage();
  const session = makeMemoryStorage();
  assert.equal(hasSavedCity(local), false);
  assert.equal(shouldShowIntroOnLoad(isIntroPending(session), hasSavedCity(local)), true);
});

test("loading an existing save does not show the intro", () => {
  const local = makeMemoryStorage({ "vesper-ledger-v1": "{}" });
  assert.equal(hasSavedCity(local), true);
  assert.equal(shouldShowIntroOnLoad(false, hasSavedCity(local)), false);
});

test("an intro interrupted by a reload resumes, even though auto-save wrote a city", () => {
  const session = makeMemoryStorage();
  setIntroPending(true, session);
  assert.equal(isIntroPending(session), true);
  assert.equal(shouldShowIntroOnLoad(isIntroPending(session), true), true);
  setIntroPending(false, session);
  assert.equal(isIntroPending(session), false);
  assert.equal(shouldShowIntroOnLoad(isIntroPending(session), true), false);
});

test("every new game plays the intro, even after it was seen or skipped before", () => {
  assert.equal(shouldShowIntroOnNewGame(), true);
  // Closing the intro clears the marker but never suppresses the next new game.
  const session = makeMemoryStorage();
  setIntroPending(true, session);
  setIntroPending(false, session);
  assert.equal(shouldShowIntroOnNewGame(), true);
});

test("the intro marker never touches the save", () => {
  const local = makeMemoryStorage({ "vesper-ledger-v1": "{\"year\":12}" });
  const session = makeMemoryStorage();
  setIntroPending(true, session);
  setIntroPending(false, session);
  assert.equal(local.getItem("vesper-ledger-v1"), "{\"year\":12}");
  assert.equal(local.map.has(INTRO_PENDING_KEY), false);
});

test("blocked storage does not throw", () => {
  const broken = {
    getItem() {
      throw new Error("blocked");
    },
    setItem() {
      throw new Error("blocked");
    },
    removeItem() {
      throw new Error("blocked");
    },
  };
  assert.equal(isIntroPending(broken), false);
  assert.equal(hasSavedCity(broken), false);
  assert.doesNotThrow(() => setIntroPending(true, broken));
  assert.equal(isIntroPending(null), false);
});

test("intro has 5 story cards, each with art, and the index stays in range", () => {
  assert.equal(INTRO_SLIDES.length, 5);
  assert.deepEqual(
    INTRO_SLIDES.map((s) => s.art),
    ["election", "dawn", "protest", "desk", "advisors"],
  );
  assert.equal(clampSlide(-3), 0);
  assert.equal(clampSlide(9), 4);
  assert.equal(clampSlide(2), 2);
});

test("intro copy is second person and gender-neutral", () => {
  const text = INTRO_SLIDES.flatMap((s) => [s.title, s.kicker, s.imageAlt, ...s.lines]).join(" ");
  assert.doesNotMatch(text, /\b(he|she|him|her|his|hers|himself|herself)\b/i);
  assert.doesNotMatch(text, /\b(I|me|my|mine|myself|we|us|our|ours|ourselves)\b/i);
  for (const i of [0, 2, 4]) {
    assert.match(INTRO_SLIDES[i]!.lines.join(" "), /\b(you|your|yours|yourself)\b/i);
  }
  assert.equal(INTRO_SLIDES[2]!.kicker, "Your job");
  assert.equal(INTRO_SLIDES[4]!.kicker, "Your advisors");
  assert.equal(INTRO_SLIDES[4]!.title, "Your advisors");
});
