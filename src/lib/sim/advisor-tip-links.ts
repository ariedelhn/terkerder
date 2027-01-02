/**
 * Converts plain-text rule-based advisor tips (from src/lib/sim/advisors.ts)
 * into Markdown with `go:<id>` in-game navigation links so the Advisors panel
 * works the same way even without an AI API key.
 *
 * Keeps `advisors(ledger)` pure plain text so existing tests and snapshots stay intact.
 */
import type { NavTargetId } from "./nav-targets.ts";

const TIP_LINK_RULES: readonly [RegExp, NavTargetId][] = [
  [/\bResidential Arcology\b/i, "city.mega.arcology"],
  [/\bFusion Core\b/i, "city.mega.fusion"],
  [/\bAutomated Logistics Hub\b/i, "city.mega.logistics"],
  [/\bCivic Commons Spire\b/i, "city.mega.spire"],
  [/\bUtilities autopilot\b/i, "city.autopilot"],
  [/\bSolar farms?\b/i, "research.solar"],
  [/\bTidal turbines?\b/i, "research.tidal"],
  [/\bOffshore wind\b/i, "research.wind"],
  [/\bGrid batteries\b/i, "research.batteries"],
  [/\bLong-life plants\b/i, "research.upkeep"],
  [/\bLarge plants\b/i, "research.large"],
  [/\bEfficient water and waste\b/i, "research.works"],
  [/\bHome building\b/i, "policy.homebuild"],
  [/\bCulture & Leisure\b/i, "policy.culture"],
  [/\bPublic works office\b/i, "policy.works-office"],
  [/\bPublic hiring\b/i, "policy.public-hiring"],
  [/\bPublic works\b/i, "policy.works"],
  [/\bJobless stipend\b/i, "policy.stipend"],
  [/\bCitizen dividend\b/i, "policy.dividend"],
  [/\bUniversal dividend\b/i, "policy.dividend"],
  [/\bWage floor\b/i, "policy.wage-floor"],
  [/\bRetraining\b/i, "policy.retrain"],
  [/\bStrong police\b/i, "policy.police"],
  [/\bPolice\b/, "policy.police"],
  [/\bCrime chart\b/i, "charts.crime"],
  [/\bBorrow in City\b/i, "city.loans"],
  [/\bPolicy\b/, "policy"],
  [/\bResearch\b/, "research"],
  [/\bChronicle\b/, "chronicle"],
  [/\bBooks\b/, "books"],
  [/\bServices\b/, "city"],
  [/\bCity\b/, "city"],
  [/\bTechnology\b/, "auto"],
  [/\bstipend\b/i, "policy.stipend"],
  [/\bdividend\b/i, "policy.dividend"],
  [/\bloans?\b/i, "city.loans"],
];

interface MatchSpan {
  start: number;
  end: number;
  text: string;
  target: NavTargetId;
}

/**
 * Wraps recognized in-game action/panel phrases in `[text](go:<id>)` links.
 * Non-overlapping, at most one link per target ID per tip.
 */
export function linkifyAdvisorTip(tip: string): string {
  const spans: MatchSpan[] = [];
  const usedTargets = new Set<NavTargetId>();

  for (const [pattern, target] of TIP_LINK_RULES) {
    if (usedTargets.has(target)) continue;
    const match = pattern.exec(tip);
    if (!match || match.index == null) continue;
    const start = match.index;
    const end = start + match[0].length;
    const overlaps = spans.some((s) => start < s.end && end > s.start);
    if (overlaps) continue;
    spans.push({ start, end, text: match[0], target });
    usedTargets.add(target);
  }

  if (spans.length === 0) return tip;
  spans.sort((a, b) => a.start - b.start);

  let out = "";
  let cursor = 0;
  for (const span of spans) {
    out += tip.slice(cursor, span.start);
    out += `[${span.text}](go:${span.target})`;
    cursor = span.end;
  }
  out += tip.slice(cursor);
  return out;
}
