import assert from "node:assert/strict";
import test from "node:test";
import {
  liveCurrentSave,
  overwriteTarget,
  parseCurrentSave,
} from "./save-current.ts";

const saves = [
  { id: "a", note: "Adopter 2.3", year: 120 },
  { id: "b", note: "Adopter 2.2", year: 112 },
  { id: "c", note: "adopter 2.2", year: 90 },
  { id: "d", note: "", year: 5 },
];

test("stored current save is parsed, and damaged values are ignored", () => {
  assert.deepEqual(parseCurrentSave(JSON.stringify({ id: "b", name: "Adopter 2.2" })), { id: "b", name: "Adopter 2.2" });
  assert.equal(parseCurrentSave(null), null);
  assert.equal(parseCurrentSave("not json"), null);
  assert.equal(parseCurrentSave(JSON.stringify({ id: "b" })), null);
  assert.equal(parseCurrentSave(JSON.stringify({ id: "b", name: "  " })), null);
});

test("the current save is suggested only while its slot still exists", () => {
  assert.deepEqual(liveCurrentSave(saves, { id: "b", name: "old name" }), { id: "b", name: "Adopter 2.2", year: 112 });
  assert.equal(liveCurrentSave(saves, { id: "gone", name: "Adopter 2.2" }), null);
  assert.equal(liveCurrentSave(saves, null), null);
  assert.equal(liveCurrentSave(saves, { id: "d", name: "x" }), null);
});

test("saving under an existing name targets that slot; a new or blank name does not", () => {
  const current = { id: "b", name: "Adopter 2.2" };
  assert.equal(overwriteTarget(saves, "Adopter 2.2", current)?.id, "b");
  assert.equal(overwriteTarget(saves, "  ADOPTER 2.2 ", null)?.id, "b");
  assert.equal(overwriteTarget(saves, "Adopter 2.3", current)?.id, "a");
  assert.equal(overwriteTarget(saves, "Adopter 2.4", current), null);
  assert.equal(overwriteTarget(saves, "", current), null);
  // Same name on two slots, and the game is not on either: newest (first) wins.
  assert.equal(overwriteTarget(saves, "adopter 2.2", { id: "c", name: "adopter 2.2" })?.id, "c");
});
