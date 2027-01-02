/**
 * Advisor "stay in your lane" rules.
 *
 * Each AI advisor owns a set of in-game navigation targets. Action links
 * (go:<id>) outside an advisor's lane are rewritten, on the client, into a
 * referral to the colleague who owns that topic: [Ask Felix](go:advisor-treasury).
 * Rule-based tips (advisor-tip-links.ts) are not filtered.
 */
import type { AdvisorId } from "./advisors.ts";
import { isNavTargetId, type NavTargetId } from "./nav-targets.ts";

export interface AdvisorLane {
  topics: string;
  own: readonly NavTargetId[];
}

/** Panels anyone may link (read-only overviews, not policy levers). */
export const SHARED_NAV_TARGETS: readonly NavTargetId[] = ["overview", "advisors", "people", "figures"];

export const ADVISOR_LANES: Record<AdvisorId, AdvisorLane> = {
  stability: {
    topics: "social stability, protests, public mood, politics, policing, crime, cost-of-living anger",
    own: ["policy.police", "charts.stability", "charts.crime", "charts.cost-of-living"],
  },
  urban: {
    topics: "housing per bracket, home prices and rents, Gates, Home building, Culture & Leisure, public works, zoning, transport, city services",
    own: [
      "city",
      "policy.gates",
      "policy.homebuild",
      "policy.culture",
      "policy.works",
      "policy.works-office",
      "auto.housing",
      "auto.transport",
      "city.megabuildings",
      "city.mega.arcology",
      "city.mega.spire",
      "charts.home-price",
      "charts.housing-bracket",
    ],
  },
  robot: {
    topics: "automation and firm AI, Auto sector stances, job displacement, unemployment, retraining, public hiring, wage floor, machine ownership, firm AI deal, demand cutbacks",
    own: [
      "auto",
      "auto.housing",
      "auto.transport",
      "auto.food",
      "auto.energy",
      "auto.services",
      "auto.office",
      "auto.government",
      "auto.health",
      "auto.education",
      "auto.law",
      "policy.retrain",
      "policy.public-hiring",
      "policy.wage-floor",
      "policy.firm-deal",
      "policy.ownership",
      "city.mega.logistics",
      "jobs",
      "charts.unemployment",
      "charts.demand",
      "charts.real-wage",
    ],
  },
  energy: {
    topics: "power plants (oil, solar, tidal, offshore wind), grid, energy research, utilities and autopilot, water, waste, pollution",
    own: [
      "city.autopilot",
      "city.power",
      "city.power.oil",
      "city.power.solar",
      "city.power.tidal",
      "city.power.wind",
      "city.water",
      "city.waste",
      "city.mega.fusion",
      "research",
      "research.solar",
      "research.upkeep",
      "research.batteries",
      "research.wind",
      "research.large",
      "research.tidal",
      "research.works",
      "books.utilities",
      "charts.pollution",
      "charts.utility-cover",
    ],
  },
  treasury: {
    topics: "taxes (income and industry), budget, the Books, reserve, deficit, loans and debt, stipend, dividend, inflation from payouts",
    own: [
      "books",
      "books.income",
      "books.expenses",
      "policy.income-tax",
      "policy.income-tax.high",
      "policy.income-tax.middle",
      "policy.income-tax.low",
      "policy.industry-tax",
      "policy.industry-tax.heavy",
      "policy.industry-tax.commerce",
      "policy.industry-tax.tech",
      "policy.stipend",
      "policy.dividend",
      "city.loans",
      "charts.treasury",
      "charts.books",
      "charts.inflation",
      "charts.debt-service",
    ],
  },
  historian: {
    topics: "the city's history, the Chronicle, past trends and charts over the years, turning points, lessons from earlier years",
    own: [
      "chronicle",
      "charts",
      "charts.unemployment",
      "charts.stability",
      "charts.books",
      "charts.treasury",
      "charts.inflation",
      "charts.home-price",
      "charts.housing-bracket",
      "charts.demand",
      "charts.pollution",
      "charts.crime",
      "charts.utility-cover",
      "charts.debt-service",
      "charts.cost-of-living",
      "charts.real-wage",
    ],
  },
};

/** Who to send the player to when a target is outside the speaking advisor's lane. */
const PRIMARY_OWNER: Partial<Record<NavTargetId, AdvisorId>> = {
  policy: "treasury",
  "policy.police": "stability",
  "policy.gates": "urban",
  "policy.homebuild": "urban",
  "policy.culture": "urban",
  "policy.works": "urban",
  "policy.works-office": "urban",
  city: "urban",
  "city.megabuildings": "urban",
  "city.mega.arcology": "urban",
  "city.mega.spire": "urban",
  auto: "robot",
  "auto.housing": "robot",
  "auto.transport": "robot",
  "auto.food": "robot",
  "auto.energy": "energy",
  "auto.services": "robot",
  "auto.office": "robot",
  "auto.government": "robot",
  "auto.health": "robot",
  "auto.education": "robot",
  "auto.law": "robot",
  jobs: "robot",
  "policy.retrain": "robot",
  "policy.public-hiring": "robot",
  "policy.wage-floor": "robot",
  "policy.firm-deal": "robot",
  "policy.ownership": "robot",
  "city.mega.logistics": "robot",
  "charts.unemployment": "robot",
  "charts.demand": "robot",
  "charts.real-wage": "robot",
  "charts.stability": "stability",
  "charts.crime": "stability",
  "charts.cost-of-living": "stability",
  "charts.home-price": "urban",
  "charts.housing-bracket": "urban",
  "charts.pollution": "energy",
  "charts.utility-cover": "energy",
  chronicle: "historian",
  charts: "historian",
};

export function isNavTargetInLane(advisorId: AdvisorId, target: NavTargetId): boolean {
  if (SHARED_NAV_TARGETS.includes(target)) return true;
  return ADVISOR_LANES[advisorId].own.includes(target);
}

/** The colleague who owns a target, or null when nobody specific does. */
export function ownerOfNavTarget(target: NavTargetId): AdvisorId | null {
  const primary = PRIMARY_OWNER[target];
  if (primary) return primary;
  for (const id of Object.keys(ADVISOR_LANES) as AdvisorId[]) {
    if (id !== "historian" && ADVISOR_LANES[id].own.includes(target)) return id;
  }
  return null;
}

export const ADVISOR_SHORT_NAMES: Record<AdvisorId, string> = {
  stability: "Marisol",
  urban: "Elena",
  robot: "Bolt",
  energy: "Tomás",
  treasury: "Felix",
  historian: "Emilio",
};

const GO_LINK_RE = /\[([^\]\n]+)\]\(\s*go:([a-z0-9][a-z0-9.-]*)\s*\)/gi;

/**
 * Soft client check: rewrite action links outside the advisor's lane into a
 * referral to the owning colleague. Links already in lane, shared panels,
 * advisor referrals, and unknown IDs are left alone.
 */
export function enforceAdvisorLane(advisorId: AdvisorId, text: string): string {
  return text.replace(GO_LINK_RE, (whole, label: string, rawId: string) => {
    const id = rawId.toLowerCase();
    if (id.startsWith("advisor-")) return whole;
    if (!isNavTargetId(id)) return whole;
    if (isNavTargetInLane(advisorId, id)) return whole;
    const owner = ownerOfNavTarget(id);
    if (!owner || owner === advisorId) return label;
    return "[Ask " + ADVISOR_SHORT_NAMES[owner] + "](go:advisor-" + owner + ")";
  });
}

/** Prompt block describing every advisor's lane and the referral link format. */
export function formatLanesForPrompt(advisorId: AdvisorId): string {
  const lines = (Object.keys(ADVISOR_LANES) as AdvisorId[]).map((id) => {
    const mine = id === advisorId ? " (YOU)" : "";
    return "- " + ADVISOR_SHORT_NAMES[id] + mine + ": " + ADVISOR_LANES[id].topics + ". Referral link: [Ask " + ADVISOR_SHORT_NAMES[id] + "](go:advisor-" + id + ")";
  });
  const allowed = [...SHARED_NAV_TARGETS, ...ADVISOR_LANES[advisorId].own];
  return [
    "ADVISOR LANES (stay in yours):",
    ...lines,
    "",
    "YOUR ALLOWED ACTION LINK IDS (only link these go:<id> targets): " + allowed.join(", "),
    "Any other go:<id> target belongs to a colleague: do not recommend actions there; refer the player to that colleague with their referral link instead.",
  ].join("\n");
}
