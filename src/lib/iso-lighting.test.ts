import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  LIGHTING_PROFILES,
  parseTimeOfDayChoice,
  resolveMapStyle,
  tintHex,
} from "../components/ledger/iso-lighting.ts";

describe("iso-lighting", () => {
  it("cycles Auto cleanly across years: Morning -> Day -> Evening -> Night", () => {
    assert.equal(resolveMapStyle("auto", 1), "morning");
    assert.equal(resolveMapStyle("auto", 2), "day");
    assert.equal(resolveMapStyle("auto", 3), "evening");
    assert.equal(resolveMapStyle("auto", 4), "night");
    assert.equal(resolveMapStyle("auto", 5), "morning");
    assert.equal(resolveMapStyle("auto", 51), "evening");
  });

  it("honors explicit time-of-day choices regardless of year", () => {
    assert.equal(resolveMapStyle("classic", 51), "classic");
    assert.equal(resolveMapStyle("morning", 51), "morning");
    assert.equal(resolveMapStyle("day", 51), "day");
    assert.equal(resolveMapStyle("evening", 1), "evening");
    assert.equal(resolveMapStyle("night", 2), "night");
  });

  it("parses valid choices case-insensitively and rejects unknown values", () => {
    assert.equal(parseTimeOfDayChoice("Auto"), "auto");
    assert.equal(parseTimeOfDayChoice(" EVENING "), "evening");
    assert.equal(parseTimeOfDayChoice("classic"), "classic");
    assert.equal(parseTimeOfDayChoice("sunset"), null);
    assert.equal(parseTimeOfDayChoice(""), null);
    assert.equal(parseTimeOfDayChoice(null), null);
  });

  it("flips sun side and cast shadow direction between Morning and Evening", () => {
    const m = LIGHTING_PROFILES.morning;
    const d = LIGHTING_PROFILES.day;
    const e = LIGHTING_PROFILES.evening;
    const n = LIGHTING_PROFILES.night;

    assert.equal(m.sunSide, "right");
    assert.equal(e.sunSide, "left");
    assert.ok(m.shadowDx < -0.8, "Morning casts long shadows left");
    assert.ok(e.shadowDx > 0.8, "Evening casts long shadows right");
    assert.ok(Math.abs(d.shadowDx) < Math.abs(e.shadowDx) * 0.5, "Midday shadows are short");
    assert.equal(n.emissiveStrength, 1, "Night enables full window emissive glow");
    assert.equal(LIGHTING_PROFILES.classic.isOverhaul, false);
  });

  it("tints hex colors with clamping and directional contrast", () => {
    const wall = "#d9cbb0";
    const mLeft = tintHex(wall, LIGHTING_PROFILES.morning.left, "t:ml");
    const mRight = tintHex(wall, LIGHTING_PROFILES.morning.right, "t:mr");
    const eLeft = tintHex(wall, LIGHTING_PROFILES.evening.left, "t:el");
    const eRight = tintHex(wall, LIGHTING_PROFILES.evening.right, "t:er");

    assert.notEqual(mLeft, mRight);
    assert.notEqual(eLeft, eRight);
    // Morning right face should be brighter/warmer than left; Evening left face brighter/warmer than right
    const sumRgb = (s: string) => s.match(/\d+/g)!.map(Number).reduce((a, b) => a + b, 0);
    assert.ok(sumRgb(mRight) > sumRgb(mLeft), "Morning right face is lit");
    assert.ok(sumRgb(eLeft) > sumRgb(eRight), "Evening left face is lit");
  });
});
