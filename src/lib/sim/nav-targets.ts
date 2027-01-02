/**
 * Typed registry of every actionable panel, section, and control in Terkerder.
 *
 * Used by:
 * - AI advisor system prompts (compact list of valid `go:<id>` link targets)
 * - `chat-markdown.ts` (validates `go:<id>` links; unknown IDs render as plain text)
 * - `dashboard.tsx` (`navigateTo(id)` opens the right window/tab, triggers sub-tab
 *   switches, expands collapsed `<details>`, scrolls to and pulses `[data-nav-target]`)
 * - Rule-based advisor cards (`advisor-tip-links.ts`)
 */

export type NavPanelId =
  | "overview"
  | "advisors"
  | "chronicle"
  | "sectors"
  | "city"
  | "policy"
  | "technology"
  | "research"
  | "people"
  | "figures"
  | "charts"
  | "expenses";

export type NavPowerKind = "oil" | "solar" | "tidal" | "wind";

export type NavChartChipId =
  | "unemployment"
  | "stability"
  | "books"
  | "treasury"
  | "inflation"
  | "homePrice"
  | "housingBracket"
  | "demand"
  | "pollution"
  | "crime"
  | "utilityCover"
  | "debtService"
  | "costOfLiving"
  | "realWage";

export type NavSubAction =
  | { kind: "power-kind"; value: NavPowerKind }
  | { kind: "books-side"; value: "income" | "expenses" }
  | { kind: "chart-chip"; value: NavChartChipId };

export interface NavTargetDef {
  readonly id: string;
  readonly label: string;
  readonly panel: NavPanelId;
  readonly parentId?: string;
  readonly subAction?: NavSubAction;
}

export const NAV_TARGETS = [
  // Top-level panels / windows
  { id: "overview", label: "Overview", panel: "overview" },
  { id: "policy", label: "Policy", panel: "policy" },
  { id: "auto", label: "Auto", panel: "technology" },
  { id: "city", label: "City", panel: "city" },
  { id: "research", label: "Research", panel: "research" },
  { id: "books", label: "Books", panel: "expenses" },
  { id: "charts", label: "Charts", panel: "charts" },
  { id: "jobs", label: "Jobs", panel: "sectors" },
  { id: "people", label: "People", panel: "people" },
  { id: "figures", label: "Figures", panel: "figures" },
  { id: "chronicle", label: "Chronicle", panel: "chronicle" },
  { id: "advisors", label: "Advisors", panel: "advisors" },

  // Policy controls
  { id: "policy.income-tax", label: "Income tax", panel: "policy", parentId: "policy" },
  { id: "policy.income-tax.high", label: "High income tax", panel: "policy", parentId: "policy.income-tax" },
  { id: "policy.income-tax.middle", label: "Middle income tax", panel: "policy", parentId: "policy.income-tax" },
  { id: "policy.income-tax.low", label: "Low income tax", panel: "policy", parentId: "policy.income-tax" },
  { id: "policy.industry-tax", label: "Industry taxes", panel: "policy", parentId: "policy" },
  { id: "policy.industry-tax.heavy", label: "Heavy industry and polluters tax", panel: "policy", parentId: "policy.industry-tax" },
  { id: "policy.industry-tax.commerce", label: "Commerce and shops tax", panel: "policy", parentId: "policy.industry-tax" },
  { id: "policy.industry-tax.tech", label: "Tech and AI firms tax", panel: "policy", parentId: "policy.industry-tax" },
  { id: "policy.gates", label: "Gates", panel: "policy", parentId: "policy" },
  { id: "policy.homebuild", label: "Home building", panel: "policy", parentId: "policy" },
  { id: "policy.culture", label: "Culture & Leisure", panel: "policy", parentId: "policy" },
  { id: "policy.works-office", label: "Public works office", panel: "policy", parentId: "policy" },
  { id: "policy.police", label: "Police", panel: "policy", parentId: "policy" },
  { id: "policy.stipend", label: "Jobless stipend", panel: "policy", parentId: "policy" },
  { id: "policy.dividend", label: "Citizen dividend", panel: "policy", parentId: "policy" },
  { id: "policy.works", label: "Public works", panel: "policy", parentId: "policy" },
  { id: "policy.retrain", label: "Retraining", panel: "policy", parentId: "policy" },
  { id: "policy.wage-floor", label: "Wage floor", panel: "policy", parentId: "policy" },
  { id: "policy.public-hiring", label: "Public hiring for displaced workers", panel: "policy", parentId: "policy" },
  { id: "policy.firm-deal", label: "What firms do about the jobs their AI takes", panel: "policy", parentId: "policy" },
  { id: "policy.ownership", label: "Who owns the machine profits", panel: "policy", parentId: "policy" },

  // Auto (Technology) per-sector automation stances
  { id: "auto.housing", label: "Auto: Housing", panel: "technology", parentId: "auto" },
  { id: "auto.transport", label: "Auto: Transportation", panel: "technology", parentId: "auto" },
  { id: "auto.food", label: "Auto: Food chain", panel: "technology", parentId: "auto" },
  { id: "auto.energy", label: "Auto: Energy", panel: "technology", parentId: "auto" },
  { id: "auto.services", label: "Auto: Services", panel: "technology", parentId: "auto" },
  { id: "auto.office", label: "Auto: Office work", panel: "technology", parentId: "auto" },
  { id: "auto.government", label: "Auto: Government", panel: "technology", parentId: "auto" },
  { id: "auto.health", label: "Auto: Health", panel: "technology", parentId: "auto" },
  { id: "auto.education", label: "Auto: Education", panel: "technology", parentId: "auto" },
  { id: "auto.law", label: "Auto: Law enforcement", panel: "technology", parentId: "auto" },

  // City panel: utilities, power plant tabs, mega-buildings, loans
  { id: "city.autopilot", label: "Utilities autopilot", panel: "city", parentId: "city" },
  { id: "city.power", label: "Power", panel: "city", parentId: "city" },
  { id: "city.power.oil", label: "Power: Oil plant", panel: "city", parentId: "city.power", subAction: { kind: "power-kind", value: "oil" } },
  { id: "city.power.solar", label: "Power: Solar farm", panel: "city", parentId: "city.power", subAction: { kind: "power-kind", value: "solar" } },
  { id: "city.power.tidal", label: "Power: Tidal station", panel: "city", parentId: "city.power", subAction: { kind: "power-kind", value: "tidal" } },
  { id: "city.power.wind", label: "Power: Offshore wind farm", panel: "city", parentId: "city.power", subAction: { kind: "power-kind", value: "wind" } },
  { id: "city.water", label: "Water", panel: "city", parentId: "city" },
  { id: "city.waste", label: "Waste", panel: "city", parentId: "city" },
  { id: "city.megabuildings", label: "Mega-buildings", panel: "city", parentId: "city" },
  { id: "city.mega.arcology", label: "Residential Arcology", panel: "city", parentId: "city.megabuildings" },
  { id: "city.mega.fusion", label: "Fusion Core", panel: "city", parentId: "city.megabuildings" },
  { id: "city.mega.logistics", label: "Automated Logistics Hub", panel: "city", parentId: "city.megabuildings" },
  { id: "city.mega.spire", label: "Civic Commons Spire", panel: "city", parentId: "city.megabuildings" },
  { id: "city.loans", label: "Loans", panel: "city", parentId: "city" },

  // Research items
  { id: "research.solar", label: "Research: Solar farms", panel: "research", parentId: "research" },
  { id: "research.upkeep", label: "Research: Long-life plants", panel: "research", parentId: "research" },
  { id: "research.batteries", label: "Research: Grid batteries", panel: "research", parentId: "research" },
  { id: "research.wind", label: "Research: Offshore wind", panel: "research", parentId: "research" },
  { id: "research.large", label: "Research: Large plants", panel: "research", parentId: "research" },
  { id: "research.tidal", label: "Research: Tidal turbines", panel: "research", parentId: "research" },
  { id: "research.works", label: "Research: Efficient water and waste", panel: "research", parentId: "research" },

  // Books
  { id: "books.income", label: "Books: Income", panel: "expenses", parentId: "books", subAction: { kind: "books-side", value: "income" } },
  { id: "books.expenses", label: "Books: Expenses", panel: "expenses", parentId: "books", subAction: { kind: "books-side", value: "expenses" } },
  { id: "books.utilities", label: "Utility bills", panel: "expenses", parentId: "books" },

  // Charts
  { id: "charts.unemployment", label: "Chart: Unemployment", panel: "charts", parentId: "charts", subAction: { kind: "chart-chip", value: "unemployment" } },
  { id: "charts.stability", label: "Chart: Stability", panel: "charts", parentId: "charts", subAction: { kind: "chart-chip", value: "stability" } },
  { id: "charts.books", label: "Chart: Books", panel: "charts", parentId: "charts", subAction: { kind: "chart-chip", value: "books" } },
  { id: "charts.treasury", label: "Chart: Reserve", panel: "charts", parentId: "charts", subAction: { kind: "chart-chip", value: "treasury" } },
  { id: "charts.inflation", label: "Chart: Inflation", panel: "charts", parentId: "charts", subAction: { kind: "chart-chip", value: "inflation" } },
  { id: "charts.home-price", label: "Chart: Home prices", panel: "charts", parentId: "charts", subAction: { kind: "chart-chip", value: "homePrice" } },
  { id: "charts.housing-bracket", label: "Chart: Housing by bracket", panel: "charts", parentId: "charts", subAction: { kind: "chart-chip", value: "housingBracket" } },
  { id: "charts.demand", label: "Chart: Supply & demand", panel: "charts", parentId: "charts", subAction: { kind: "chart-chip", value: "demand" } },
  { id: "charts.pollution", label: "Chart: Pollution", panel: "charts", parentId: "charts", subAction: { kind: "chart-chip", value: "pollution" } },
  { id: "charts.crime", label: "Chart: Crime", panel: "charts", parentId: "charts", subAction: { kind: "chart-chip", value: "crime" } },
  { id: "charts.utility-cover", label: "Chart: Utility cover", panel: "charts", parentId: "charts", subAction: { kind: "chart-chip", value: "utilityCover" } },
  { id: "charts.debt-service", label: "Chart: Debt-service ratio", panel: "charts", parentId: "charts", subAction: { kind: "chart-chip", value: "debtService" } },
  { id: "charts.cost-of-living", label: "Chart: Cost of living", panel: "charts", parentId: "charts", subAction: { kind: "chart-chip", value: "costOfLiving" } },
  { id: "charts.real-wage", label: "Chart: Real wage", panel: "charts", parentId: "charts", subAction: { kind: "chart-chip", value: "realWage" } },
] as const satisfies readonly NavTargetDef[];

export type NavTargetId = (typeof NAV_TARGETS)[number]["id"];

export interface NavRequest {
  id: NavTargetId;
  nonce: number;
}

const TARGET_MAP: Record<string, (typeof NAV_TARGETS)[number]> = Object.fromEntries(
  NAV_TARGETS.map((entry) => [entry.id, entry]),
);

export const NAV_TARGET_IDS: readonly NavTargetId[] = NAV_TARGETS.map((t) => t.id);

export function isNavTargetId(value: unknown): value is NavTargetId {
  return typeof value === "string" && Object.prototype.hasOwnProperty.call(TARGET_MAP, value);
}

export function getNavTarget(id: NavTargetId): (typeof NAV_TARGETS)[number] {
  return TARGET_MAP[id]!;
}

/** Map a Trends chart chip ID back to its NavTargetId if registered. */
const CHART_CHIP_TO_NAV: Partial<Record<NavChartChipId, NavTargetId>> = Object.fromEntries(
  NAV_TARGETS.filter(
    (t): t is Extract<(typeof NAV_TARGETS)[number], { subAction: { kind: "chart-chip" } }> =>
      "subAction" in t && t.subAction.kind === "chart-chip",
  ).map((t) => [t.subAction.value, t.id]),
);

export function navTargetIdForChartChip(chipId: string): NavTargetId | undefined {
  return CHART_CHIP_TO_NAV[chipId as NavChartChipId];
}

/** Compact registry list formatted for the AI advisor system prompt. */
export function formatNavTargetsForPrompt(): string {
  return NAV_TARGETS.map((t) => `- ${t.id} (${t.label})`).join("\n");
}
