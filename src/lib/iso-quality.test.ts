import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  GFX_QUALITY_STORAGE_KEY,
  autoStyleForLoad,
  isPhoneLike,
  parseGfxQuality,
  resolveDefaultGfxQuality,
  styleForQuality,
} from "../components/ledger/iso-quality.ts";

describe("graphics quality", () => {
  it("uses the new storage key", () => {
    assert.equal(GFX_QUALITY_STORAGE_KEY, "terkerder-gfx-quality-v1");
  });

  it("defaults phones and small screens to Medium, desktop to High", () => {
    assert.equal(isPhoneLike(true, 1440), true);
    assert.equal(isPhoneLike(false, 390), true);
    assert.equal(isPhoneLike(false, 1440), false);
    assert.equal(resolveDefaultGfxQuality(null, null, true), "medium");
    assert.equal(resolveDefaultGfxQuality(null, null, false), "high");
  });

  it("keeps a saved choice on any device (persistence)", () => {
    for (const q of ["low", "medium", "high"] as const) {
      assert.equal(resolveDefaultGfxQuality(q, null, true), q);
      assert.equal(resolveDefaultGfxQuality(q, "classic", false), q);
    }
    assert.equal(parseGfxQuality(" Medium "), "medium");
    assert.equal(parseGfxQuality("ultra"), null);
  });

  it("migrates an old saved Classic choice to Low", () => {
    assert.equal(resolveDefaultGfxQuality(null, "classic", false), "low");
    assert.equal(resolveDefaultGfxQuality(null, "classic", true), "low");
    assert.equal(resolveDefaultGfxQuality(null, "night", false), "high");
    assert.equal(resolveDefaultGfxQuality(null, "auto", true), "medium");
  });

  it("draws Classic on Low and the automatic cycle on Medium and High", () => {
    assert.equal(styleForQuality("low", "evening"), "classic");
    assert.equal(styleForQuality("medium", "evening"), "evening");
    assert.equal(styleForQuality("high", "night"), "night");
    assert.equal(styleForQuality("low", "night", "day"), "day");
    const seen = new Set([1, 2, 3, 4].map((y) => autoStyleForLoad(y, 0)));
    assert.equal(seen.size, 4);
    assert.notEqual(autoStyleForLoad(5, 0), autoStyleForLoad(5, 1));
  });
});
