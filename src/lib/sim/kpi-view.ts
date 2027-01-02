/**
 * Roadmap #10, Step B: view helpers for the Charts tab.
 * - "Why it moved": the yearly stability breakdown (Step A) turned into plain-English helps and hurts.
 * - Hidden KPI charts: Pollution, Real wage, Crime, Utility cover, Income replacement %, Debt-service ratio.
 * - Chart chip groups so phones rarely scroll the chip bar.
 * Reads saved history only; nothing here feeds back into the simulation.
 */
import type { StabilityBreakdown, StabilityDriverKey, YearMark } from "./engine.ts";

export const STABILITY_DRIVER_KEYS: readonly StabilityDriverKey[] = [
  "goods",
  "programs",
  "unemployment",
  "youthDesk",
  "pollution",
  "housingShortage",
  "crowdingRent",
  "newcomerStrain",
  "inflation",
  "debtLoans",
  "taxes",
  "crime",
  "outages",
  "protest",
  "realWage",
  "gates",
  "techShock",
  "recovery",
  "police",
  "other",
];

export const STABILITY_DRIVER_LABEL: Record<StabilityDriverKey, string> = {
  goods: "Cheaper goods from automation",
  programs: "Public works & retraining",
  unemployment: "Unemployment",
  youthDesk: "Youth & desk joblessness",
  pollution: "Air pollution",
  housingShortage: "Housing shortage",
  crowdingRent: "Crowding & rent",
  newcomerStrain: "Newcomers settling in",
  inflation: "Prices & inflation",
  debtLoans: "Debt & loans",
  taxes: "Taxes",
  crime: "Crime",
  outages: "Utility shortages",
  protest: "Protest waves",
  realWage: "Falling real wages",
  gates: "Open gates",
  techShock: "New-tech shock",
  recovery: "Healthy-city recovery",
  police: "Police",
  other: "Other",
};

/** Parts smaller than this (in stability points) are folded into "Other small effects". */
export const SMALL_EFFECT = 0.05;

/** How many helps and how many hurts show before "Show all". */
export const WHY_TOP_COUNT = 3;

export type WhyRow = {
  key: StabilityDriverKey | "small";
  label: string;
  value: number;
};

export type ClampKind = "cap100" | "floor0" | "yearly" | "rounding";

export type ClampLine = {
  kind: ClampKind;
  label: string;
  value: number;
};

export type WhyMoved =
  | {
      kind: "empty";
      year: number | null;
      message: string;
    }
  | {
      kind: "data";
      year: number;
      from: number;
      to: number;
      change: number;
      helps: WhyRow[];
      hurts: WhyRow[];
      small: WhyRow | null;
      clamp: ClampLine | null;
    };

export const WHY_EMPTY_OLD =
  "Breakdown starts from the year this version was saved. Advance a year to see why stability moved.";
export const WHY_EMPTY_YEAR =
  "No breakdown for this year. It was saved before this version started recording why stability moved.";
export const WHY_EMPTY_OPENING =
  "Year 1 is the opening census, before any year has passed, so there is nothing to explain yet.";

function round2(n: number): number {
  return Math.round(n * 100) / 100 || 0;
}

/** Signed stability points with one decimal, e.g. +6.5 or −2.9. */
export function formatPoints1(n: number): string {
  const r = Math.round(n * 10) / 10;
  if (Math.abs(r) < 0.05) return "0.0";
  return `${r > 0 ? "+" : "−"}${Math.abs(r).toFixed(1)}`;
}

/**
 * The clamp line. Step A's clamp also carries integer rounding (stability is stored whole),
 * so a clamp within half a point while stability sits between 1 and 99 is rounding, not a cap.
 */
export function clampLineOf(bd: StabilityBreakdown): ClampLine | null {
  const clamp = bd.clamp;
  if (Math.abs(clamp) < 0.005) return null;
  const raw = bd.from + bd.parts.reduce((sum, part) => sum + part.value, 0);
  if (bd.to >= 100 && raw > 100.005)
    return { kind: "cap100", label: "Held at the 100 cap", value: clamp };
  if (bd.to <= 0 && raw < -0.005)
    return { kind: "floor0", label: "Held at the 0 floor", value: clamp };
  if (Math.abs(clamp) <= 0.5 + 1e-9)
    return { kind: "rounding", label: "Rounding to whole points", value: clamp };
  return { kind: "yearly", label: "Limited by the yearly cap", value: clamp };
}

/** Years that carry a stability breakdown, ascending. */
export function breakdownYears(history: readonly YearMark[] | undefined): number[] {
  return (history ?? []).filter((mark) => mark.stabilityBreakdown != null).map((mark) => mark.year);
}

/**
 * Build the "Why it moved" view for one year. `year` null means the latest year.
 * A requested year that is not in history falls back to the latest year.
 */
export function whyMoved(history: readonly YearMark[] | undefined, year: number | null): WhyMoved {
  const marks = history ?? [];
  if (marks.length === 0) return { kind: "empty", year: null, message: WHY_EMPTY_OLD };
  const latest = marks[marks.length - 1]!;
  const mark = (year == null ? undefined : marks.find((item) => item.year === year)) ?? latest;
  const bd = mark.stabilityBreakdown;
  if (!bd) {
    const anyRecorded = marks.some((item) => item.stabilityBreakdown != null);
    const message =
      mark.year === 1 && marks[0]!.year === 1
        ? WHY_EMPTY_OPENING
        : anyRecorded
          ? WHY_EMPTY_YEAR
          : WHY_EMPTY_OLD;
    return { kind: "empty", year: mark.year, message };
  }
  const helps: WhyRow[] = [];
  const hurts: WhyRow[] = [];
  let smallSum = 0;
  let smallCount = 0;
  for (const part of bd.parts) {
    if (Math.abs(part.value) < SMALL_EFFECT) {
      smallSum += part.value;
      smallCount += 1;
      continue;
    }
    const row: WhyRow = {
      key: part.key,
      label: STABILITY_DRIVER_LABEL[part.key] ?? part.key,
      value: part.value,
    };
    if (part.value > 0) helps.push(row);
    else hurts.push(row);
  }
  helps.sort((a, b) => b.value - a.value);
  hurts.sort((a, b) => a.value - b.value);
  const small: WhyRow | null =
    smallCount > 0 ? { key: "small", label: "Other small effects", value: round2(smallSum) } : null;
  return {
    kind: "data",
    year: mark.year,
    from: bd.from,
    to: bd.to,
    change: bd.to - bd.from,
    helps,
    hurts,
    small,
    clamp: clampLineOf(bd),
  };
}

// ---------------------------------------------------------------------------
// Hidden KPI charts
// ---------------------------------------------------------------------------

export type KpiId =
    | "pollution"
  | "realWage"
  | "crime"
  | "utilityCover"
  | "incomeReplacement"
  | "debtService"
  | "costOfLiving";

export const KPI_IDS: readonly KpiId[] = [
  "pollution",
  "realWage",
  "crime",
  "utilityCover",
  "incomeReplacement",
  "debtService",
  "costOfLiving",
];

export function isKpiId(id: string): id is KpiId {
  return (KPI_IDS as readonly string[]).includes(id);
}

export type KpiLine = { key: string; label: string; color: string };

export type KpiSpec = {
  id: KpiId;
  label: string;
  lines: readonly KpiLine[];
  /** Dotted reference line, if any. */
  reference: { value: number; label: string } | null;
  note: string;
  /** What older saves are told when no year has this KPI recorded. */
  legacyNote: string;
};

export const KPI_SPECS: Record<KpiId, KpiSpec> = {
  pollution: {
    id: "pollution",
    label: "Pollution",
    lines: [{ key: "pollution", label: "Pollution", color: "var(--color-coral)" }],
    reference: { value: 105, label: "105 dirty air starts hurting" },
    note: "Air pollution index, 100 at the opening census. Above the dotted 105 line, dirty air costs stability. Burning more oil raises it; retiring oil plants for solar or tidal lowers it.",
    legacyNote:
      "This save was made before pollution was recorded, so the line starts from the next year.",
  },
  realWage: {
    id: "realWage",
    label: "Real wage",
    lines: [{ key: "realWage", label: "Real wage", color: "var(--color-gold)" }],
    reference: null,
    note: "What a wage buys after prices, in census crypto coins. A drop of more than 3% in a year costs stability.",
    legacyNote:
      "This save was made before real wages were recorded, so the line starts from the next year.",
  },
  crime: {
    id: "crime",
    label: "Crime",
    lines: [{ key: "crime", label: "Crime", color: "var(--color-danger)" }],
    reference: { value: 22, label: "22 crime starts hurting" },
    note: "Crime index, 0 to 100. Above the dotted 22 line, crime costs stability each year, and the higher it climbs the more it costs. It also caps stability: above 22, stability cannot stay above about 100 − (crime − 22) × 0.65 (about 75 at crime 60), and falls toward that cap by up to 8 a year.",
    legacyNote:
      "This save was made before crime was recorded, so the line starts from the next year.",
  },
  utilityCover: {
    id: "utilityCover",
    label: "Utility cover",
    lines: [
      { key: "power", label: "Power", color: "var(--color-gold)" },
      { key: "water", label: "Water", color: "var(--color-water)" },
      { key: "waste", label: "Waste", color: "var(--color-ok)" },
    ],
    reference: { value: 100, label: "100% fully covered" },
    note: "How much of the city's power, water and waste demand its plants cover. Below the dotted 100% line, shortages cost stability.",
    legacyNote:
      "This save was made before utility cover was recorded, so the lines start from the next year.",
  },
  incomeReplacement: {
    id: "incomeReplacement",
    label: "Income replacement %",
    lines: [
      { key: "incomeReplacement", label: "Income replacement", color: "var(--color-violet)" },
    ],
    reference: { value: 55, label: "55% full relief" },
    note: "Share of lost income that stipends, dividends, retraining and public jobs replace. At the dotted 55% line, support fully offsets joblessness, and cheaper goods keep their full stability bonus.",
    legacyNote:
      "This save was made before income replacement was recorded, so the line starts from the next year.",
  },
  costOfLiving: {
    id: "costOfLiving",
    label: "Cost of living",
    lines: [
      { key: "livingBasket", label: "Cost of living", color: "var(--color-warn)" },
      { key: "joblessSupport", label: "Stipend + dividend (jobless person)", color: "var(--color-violet)" },
    ],
    reference: null,
    note: "What one person needs for a year (housing, food, transport, recreation, healthcare) compared with the stipend and dividend a jobless person gets, in census coins. When support falls short, joblessness hurts stability more. When it goes above the cost of living, prices rise faster and stability gains nothing extra.",
    legacyNote:
      "This save was made before the cost of living was recorded, so the lines start from the next year.",
  },
  debtService: {
    id: "debtService",
    label: "Debt-service ratio",
    lines: [{ key: "debtService", label: "Debt payments ÷ tax", color: "var(--color-accent)" }],
    reference: { value: 30, label: "30% penalty starts" },
    note: "Loan interest and principal paid this year, as a share of tax revenue. Above the dotted 30% line, debt payments cost stability.",
    legacyNote:
      "This save was made before spending groups were recorded, so the line starts from the next year.",
  },
};

/**
 * Debt payments ÷ tax revenue, in percent. Same rule as the engine's debt penalty:
 * with no tax revenue, any debt payment counts as 100%. Null when spending groups were not recorded.
 */
export function debtServiceRatio(
  mark: Pick<YearMark, "spendGroups" | "taxRevenue">,
): number | null {
  if (!mark.spendGroups) return null;
  const debt = Math.max(0, mark.spendGroups.debt ?? 0);
  if (!(mark.taxRevenue > 0)) return debt > 0 ? 100 : 0;
  return (debt / mark.taxRevenue) * 100;
}

export type KpiRow = { year: number } & Record<string, number>;

function kpiValues(mark: YearMark, id: KpiId): Record<string, number> | null {
  switch (id) {
    case "pollution":
      return mark.pollution == null ? null : { pollution: mark.pollution };
    case "realWage":
      return mark.realWage == null ? null : { realWage: mark.realWage };
    case "crime":
      return mark.crime == null ? null : { crime: mark.crime };
    case "utilityCover":
      return mark.covers == null
        ? null
        : {
            power: mark.covers.power * 100,
            water: mark.covers.water * 100,
            waste: mark.covers.waste * 100,
          };
    case "incomeReplacement":
      return mark.incomeReplacement == null
        ? null
        : { incomeReplacement: mark.incomeReplacement * 100 };
    case "costOfLiving":
      return mark.livingBasket == null || mark.joblessSupport == null
        ? null
        : { livingBasket: mark.livingBasket, joblessSupport: mark.joblessSupport };
    case "debtService": {
      const ratio = debtServiceRatio(mark);
      return ratio == null ? null : { debtService: ratio };
    }
  }
}

/** Chart rows for one KPI. Years saved before it was recorded are skipped. */
export function kpiRows(history: readonly YearMark[] | undefined, id: KpiId): KpiRow[] {
  const rows: KpiRow[] = [];
  for (const mark of history ?? []) {
    const values = kpiValues(mark, id);
    if (values) rows.push({ year: mark.year, ...values });
  }
  return rows;
}

export type KpiHistoryState = {
  recorded: number;
  none: boolean;
  skippedEarlier: boolean;
  startYear: number | null;
};

export function kpiHistoryState(
  history: readonly YearMark[] | undefined,
  id: KpiId,
): KpiHistoryState {
  const marks = history ?? [];
  const rows = kpiRows(marks, id);
  return {
    recorded: rows.length,
    none: rows.length === 0,
    skippedEarlier: rows.length > 0 && rows.length < marks.length,
    startYear: rows.length > 0 ? rows[0]!.year : null,
  };
}

/** Format a KPI value for the headline, axis and tooltip. */
export function formatKpi(id: KpiId, n: number): string {
  if (id === "utilityCover" || id === "incomeReplacement" || id === "debtService") {
    return `${Math.round(n)}%`;
  }
  return String(Math.round(n));
}

/** Y-axis domain that always includes the reference line and 0 where sensible. */
export function kpiDomain(rows: readonly KpiRow[], id: KpiId): [number, number] {
  const spec = KPI_SPECS[id];
  const keys = spec.lines.map((line) => line.key);
  const nums = rows.flatMap((row) => keys.map((key) => row[key] ?? 0));
  if (spec.reference) nums.push(spec.reference.value);
  if (nums.length === 0) return [0, 1];
  let min = Math.min(...nums);
  const max = Math.max(...nums);
  // Ratios start at 0 so shares read naturally; index lines (pollution, crime, real wage) zoom to their range.
  if (id === "utilityCover" || id === "incomeReplacement" || id === "debtService")
    min = Math.min(min, 0);
  if (min === max) return [min - 1, max + 1];
  const span = max - min;
  let bottom = min === 0 ? 0 : min - span * 0.12;
  // Pollution and crime never go below 0, so don't draw a negative axis.
  if ((id === "pollution" || id === "crime") && bottom < 0) bottom = 0;
  return [bottom, max + span * 0.15];
}

// ---------------------------------------------------------------------------
// Chart chip groups
// ---------------------------------------------------------------------------

export type ChartGroupId = "jobs" | "money" | "prices" | "health";

/** Every chart chip in the Charts tab, including the special views. */
export type ChartChipId =
  | "unemployment"
  | "population"
  | "employed"
  | "jobsGap"
  | "youth"
  | "industryJobs"
  | "avgWage"
  | "realWage"
  | "taxRevenue"
  | "treasury"
  | "reserveChange"
  | "books"
  | "profit"
  | "incomeReplacement"
  | "debtService"
  | "costOfLiving"
  | "priceIndex"
  | "homePrice"
  | "housingBracket"
  | "inflation"
  | "demand"
  | "stability"
  | "pollution"
  | "crime"
  | "utilityCover";

export type ChartGroup = {
  id: ChartGroupId;
  label: string;
  chips: readonly { id: ChartChipId; label: string }[];
};

export const CHART_GROUPS: readonly ChartGroup[] = [
  {
    id: "jobs",
    label: "Jobs & people",
    chips: [
      { id: "unemployment", label: "Unemployment" },
      { id: "population", label: "People" },
      { id: "employed", label: "Jobs" },
      { id: "jobsGap", label: "Missing jobs" },
      { id: "youth", label: "Youth jobless" },
      { id: "industryJobs", label: "Jobs by industry" },
      { id: "avgWage", label: "Wages" },
      { id: "realWage", label: "Real wage" },
    ],
  },
  {
    id: "money",
    label: "Money",
    chips: [
      { id: "taxRevenue", label: "Tax" },
      { id: "treasury", label: "Reserve" },
      { id: "reserveChange", label: "Reserve change" },
      { id: "books", label: "Books" },
      { id: "profit", label: "Profit" },
      { id: "incomeReplacement", label: "Income replacement %" },
      { id: "debtService", label: "Debt-service ratio" },
    ],
  },
  {
    id: "prices",
    label: "Prices & homes",
    chips: [
      { id: "priceIndex", label: "Prices" },
      { id: "homePrice", label: "Home prices" },
      { id: "housingBracket", label: "Housing by bracket" },
      { id: "inflation", label: "Inflation" },
      { id: "demand", label: "Demand & spending power" },
      { id: "costOfLiving", label: "Cost of living" },
    ],
  },
  {
    id: "health",
    label: "City health",
    chips: [
      { id: "stability", label: "Stability" },
      { id: "pollution", label: "Pollution" },
      { id: "crime", label: "Crime" },
      { id: "utilityCover", label: "Utility cover" },
    ],
  },
];

export function groupOfChip(chip: ChartChipId): ChartGroupId {
  for (const group of CHART_GROUPS) {
    if (group.chips.some((item) => item.id === chip)) return group.id;
  }
  return "jobs";
}
