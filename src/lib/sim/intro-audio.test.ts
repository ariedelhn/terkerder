import test from "node:test";
import assert from "node:assert/strict";
import { INTRO_CARD_SCENES, introSceneForCard } from "./intro-audio.ts";
import { INTRO_SLIDES } from "./intro.ts";

test("intro cards map to cheer, industry, protest, then the normal city soundscape", () => {
  assert.equal(INTRO_SLIDES.length, 5);
  assert.deepEqual([...INTRO_CARD_SCENES], ["cheer", "industry", "protest", "city", "city"]);
  assert.deepEqual(
    INTRO_SLIDES.map((_, i) => introSceneForCard(i)),
    ["cheer", "industry", "protest", "city", "city"],
  );
});

test("card index outside the range clamps to the first or last scene", () => {
  assert.equal(introSceneForCard(-2), "cheer");
  assert.equal(introSceneForCard(12), "city");
});
