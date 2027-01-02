import test from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import {
  NAV_TARGETS,
  NAV_TARGET_IDS,
  formatNavTargetsForPrompt,
  getNavTarget,
  isNavTargetId,
  navTargetIdForChartChip,
} from "./nav-targets.ts";
import { linkifyAdvisorTip } from "./advisor-tip-links.ts";
import { safeNavTarget } from "./chat-markdown.ts";

function walkTsx(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walkTsx(full));
    else if (entry.name.endsWith(".tsx")) out.push(full);
  }
  return out;
}

test("NAV_TARGETS has unique IDs, non-empty labels, and valid parentIds", () => {
  const seen = new Set<string>();
  for (const entry of NAV_TARGETS) {
    assert.ok(!seen.has(entry.id), `Duplicate nav target id: ${entry.id}`);
    seen.add(entry.id);
    assert.ok(entry.label.trim().length > 0, `Empty label for ${entry.id}`);
    assert.ok(isNavTargetId(entry.id));
    assert.equal(getNavTarget(entry.id).id, entry.id);
    if ("parentId" in entry && entry.parentId) {
      assert.ok(isNavTargetId(entry.parentId), `Invalid parentId ${entry.parentId} on ${entry.id}`);
    }
  }
  assert.equal(seen.size, NAV_TARGET_IDS.length);
  assert.ok(NAV_TARGET_IDS.length >= 60, "Registry should cover all panels and controls");
});

test("every NAV_TARGETS id maps to a real data-nav-target in the UI source", () => {
  const uiFiles = walkTsx(join(process.cwd(), "src/components/ledger"));
  const combined = uiFiles.map((f) => readFileSync(f, "utf8")).join("\n");

  const hasDynamicAuto = combined.includes("data-nav-target={`auto.${id}`}");
  const hasDynamicPower = combined.includes("data-nav-target={`city.power.${kind}`}");
  const hasDynamicService = combined.includes("data-nav-target={`city.${def.id}`}");
  const hasDynamicMega = combined.includes("data-nav-target={`city.mega.${id}`}");
  const hasDynamicResearch = combined.includes("data-nav-target={`research.${item.id}`}");
  const hasDynamicChart = combined.includes("data-nav-target={navTargetIdForChartChip(chip.id)}");

  for (const entry of NAV_TARGETS) {
    const id = entry.id;
    const literalFound =
      combined.includes(`data-nav-target="${id}"`) ||
      combined.includes(`navTarget="${id}"`) ||
      combined.includes(`navTarget: "${id}"`) ||
      combined.includes(`"${id}"`);

    let dynamicFound = false;
    if (id.startsWith("auto.") && hasDynamicAuto) dynamicFound = true;
    if (id.startsWith("city.power.") && hasDynamicPower) dynamicFound = true;
    if ((id === "city.water" || id === "city.waste") && hasDynamicService) dynamicFound = true;
    if (id.startsWith("city.mega.") && hasDynamicMega) dynamicFound = true;
    if (id.startsWith("research.") && hasDynamicResearch) dynamicFound = true;
    if (id.startsWith("charts.") && hasDynamicChart && "subAction" in entry && entry.subAction.kind === "chart-chip") {
      assert.equal(navTargetIdForChartChip(entry.subAction.value), id);
      dynamicFound = true;
    }

    assert.ok(
      literalFound || dynamicFound,
      `Nav target "${id}" has no matching data-nav-target in src/components/ledger/**/*.tsx`,
    );
  }
});

test("formatNavTargetsForPrompt includes every id and label", () => {
  const formatted = formatNavTargetsForPrompt();
  for (const entry of NAV_TARGETS) {
    assert.ok(formatted.includes(`- ${entry.id} (${entry.label})`), `Missing ${entry.id} in prompt list`);
  }
});

test("linkifyAdvisorTip wraps known rule-based phrases in valid go: links without nesting", () => {
  const tip1 = "The reserve is overdrawn. Borrow in City or cut a program in Policy before next year.";
  const linked1 = linkifyAdvisorTip(tip1);
  assert.match(linked1, /\[Borrow in City\]\(go:city\.loans\)/);
  assert.match(linked1, /\[Policy\]\(go:policy\)/);

  const tip2 = "Finish Solar farms or Tidal turbines before you close oil plants, or enable Utilities autopilot.";
  const linked2 = linkifyAdvisorTip(tip2);
  assert.match(linked2, /\[Solar farms\]\(go:research\.solar\)/);
  assert.match(linked2, /\[Tidal turbines\]\(go:research\.tidal\)/);
  assert.match(linked2, /\[Utilities autopilot\]\(go:city\.autopilot\)/);

  // Every generated go: link resolves to a valid registered nav target
  for (const text of [linked1, linked2]) {
    for (const m of text.matchAll(/\]\((go:[^)]+)\)/g)) {
      assert.ok(safeNavTarget(m[1]!), `Generated invalid nav link: ${m[1]}`);
    }
  }
});
