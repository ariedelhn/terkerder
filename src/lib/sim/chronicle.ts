/**
 * The city historian: a backward-looking narrative built only from the ledger.
 * Prose is generated, never stored, so it stays deterministic and old saves still load.
 * Nothing here is called from advance(); the engine stays pure.
 */
import { CHARTERS, type CharterId, type Ledger, type ServiceCover, type StatuteEvent, type YearMark } from "./engine.ts";
import { isGameOver, protestTier, type ProtestTier } from "./events.ts";
import { formatInt, formatMarks, formatPct } from "./format.ts";

export const HISTORIAN_NAME = "Emilio Calderón";
export const HISTORIAN_ROLE = "City historian";

export type HistorianStatus = "calm" | "watch" | "alert";

export type ChronicleSection = {
  id: string;
  title: string;
  from: number;
  to: number;
  paragraphs: string[];
};

export type Chronicle = {
  historian: { name: string; role: string };
  preface: string;
  highlight: string;
  status: HistorianStatus;
  thin: boolean;
  sections: ChronicleSection[];
};

const pct0 = (n: number) => `${Math.round(n * 100)}%`;

function hash(seed: string): number {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function pick<T>(seed: string, options: readonly T[]): T {
  return options[hash(seed) % options.length]!;
}

function yearsWord(n: number): string {
  if (n === 1) return "A year";
  if (n === 2) return "Two years";
  if (n === 3) return "Three years";
  return `${n} years`;
}

function listOf(items: string[]): string {
  if (items.length === 1) return items[0]!;
  if (items.length === 2) return `${items[0]} and ${items[1]}`;
  return `${items.slice(0, -1).join(", ")}, and ${items[items.length - 1]}`;
}

type YearFacts = {
  year: number;
  mark: YearMark | null;
  labels: string[];
  covers: ServiceCover | null;
  protest: boolean | null;
};

function markByYear(history: readonly YearMark[]): Map<number, YearMark> {
  const map = new Map<number, YearMark>();
  for (const mark of history) map.set(mark.year, mark);
  return map;
}

function eventsByYear(events: readonly StatuteEvent[]): Map<number, string[]> {
  const map = new Map<number, string[]>();
  for (const event of events) {
    const list = map.get(event.year) ?? [];
    list.push(event.label);
    map.set(event.year, list);
  }
  return map;
}

function waveLine(label: string): number | null {
  const match = /^Protest wave · below (\d+)$/.exec(label);
  return match ? Number(match[1]) : null;
}

function shortCovers(covers: ServiceCover | null): { id: "power" | "water" | "waste"; cover: number }[] {
  if (!covers) return [];
  return (["power", "water", "waste"] as const)
    .map((id) => ({ id, cover: covers[id] }))
    .filter((row) => row.cover < 1);
}

function inferCharter(ledger: Ledger, byYear: Map<number, string[]>): CharterId | null {
  const bulletin = ledger.bulletin ?? "";
  if (bulletin.includes("Freight automation is staged")) return "docks";
  if (bulletin.includes("High tax, a stipend, and public works are staged")) return "safety";
  if (bulletin.includes("Nothing is automated")) return "census";
  const year2 = byYear.get(2) ?? [];
  if (year2.some((label) => label === "Gates opened") && year2.some((label) => label.includes("Automation began · Transport"))) {
    return "docks";
  }
  if (year2.some((label) => label === "Jobless stipend began") && year2.some((label) => label === "Public works began")) {
    return "safety";
  }
  if (ledger.year === 1) {
    const p = ledger.policies;
    if (p.gates === "open" && p.tax === "low") return "docks";
    if (p.stipend && p.works && p.tax === "high") return "safety";
    if (p.gates === "steady" && p.tax === "mid" && p.aiLevy) return "census";
  }
  // A book that starts at year 1, without a safety or docks statute, is the ordinary census charter.
  if ((ledger.history[0]?.year ?? ledger.year) === 1) return "census";
  return null;
}

function yearsInView(ledger: Ledger, marks: Map<number, YearMark>, byYear: Map<number, string[]>): number[] {
  const years = new Set<number>();
  for (const year of marks.keys()) years.add(year);
  for (const year of byYear.keys()) years.add(year);
  years.add(ledger.year);
  if (ledger.history[0]) years.add(ledger.history[0].year);
  return [...years].filter((year) => year >= 1).sort((a, b) => a - b);
}

function factsFor(ledger: Ledger, year: number, marks: Map<number, YearMark>, byYear: Map<number, string[]>): YearFacts {
  const mark = marks.get(year) ?? (year === ledger.year ? snapshotLike(ledger) : null);
  const covers = mark?.covers ?? (year === ledger.year && ledger.covers ? ledger.covers : null);
  const protest =
    mark?.protest ??
    (year === ledger.year ? Boolean(ledger.protest || (ledger.unrest?.wave && ledger.unrest.wave.yearsLeft > 0)) : null);
  return { year, mark, labels: byYear.get(year) ?? [], covers, protest };
}

function snapshotLike(ledger: Ledger): YearMark {
  return {
    year: ledger.year,
    unemployment: ledger.unemployment,
    avgWage: ledger.avgWage,
    taxRevenue: ledger.taxRevenue,
    spending: ledger.spending,
    stability: ledger.stability,
    population: ledger.population,
    treasury: ledger.treasury,
    employed: ledger.employed,
    laborForce: ledger.laborForce,
    covers: ledger.covers,
    protest: ledger.protest,
    aiJobs: ledger.jobs?.aiJobs,
    publicJobs: ledger.jobs?.publicJobs,
    homePrice: ledger.history.at(-1)?.homePrice,
  };
}

type Kind =
  | "tax"
  | "gates"
  | "dividend"
  | "stipend"
  | "wave"
  | "protest"
  | "curfew"
  | "blackout"
  | "water"
  | "waste"
  | "plant"
  | "police"
  | "homes"
  | "automation"
  | "levy"
  | "offramp"
  | "ownership"
  | "hiring"
  | "works"
  | "retrain"
  | "wage"
  | "austerity"
  | "research"
  | "other";

function kindOf(label: string): Kind {
  if (label.startsWith("Protest wave")) {
    const line = waveLine(label);
    return line != null && protestTier(line) === 4 ? "curfew" : "wave";
  }
  if (label === "Protest") return "protest";
  if (label.startsWith("Loan repayments passed")) return "other";
  if (label.startsWith("Loan repayments building up")) return "other";
  if (/tax/i.test(label)) return "tax";
  if (label.startsWith("Gates ")) return "gates";
  if (label.startsWith("Citizen dividend")) return "dividend";
  if (label.startsWith("Jobless stipend")) return "stipend";
  if (label.includes("plant") || /opened|Oil plant closed/.test(label)) return "plant";
  if (label.startsWith("Police")) return "police";
  if (label.startsWith("Home building") || label.startsWith("Big home building")) return "homes";
  if (label.startsWith("Automation began")) return "automation";
  if (label.startsWith("AI levy")) return "levy";
  if (label.startsWith("Firms fund the off-ramp") || label.startsWith("Firms stopped funding the off-ramp")) return "offramp";
  if (label.startsWith("Machine profits")) return "ownership";
  if (label.startsWith("Public hiring") || label.startsWith("Big public hiring")) return "hiring";
  if (label.startsWith("Public works")) return "works";
  if (label.startsWith("Retraining")) return "retrain";
  if (label.startsWith("Wage floor")) return "wage";
  if (label === "Austerity") return "austerity";
  if (label.startsWith("Research done")) return "research";
  return "other";
}

const MAJOR: ReadonlySet<Kind> = new Set(["tax", "gates", "dividend", "stipend", "wave", "curfew", "blackout", "water", "waste", "ownership"]);

function yearKinds(facts: YearFacts): Kind[] {
  const kinds = facts.labels.map(kindOf);
  for (const row of shortCovers(facts.covers)) {
    if (row.cover >= 0.95) continue;
    kinds.push(row.id === "power" ? "blackout" : row.id);
  }
  return kinds;
}

function isMajorYear(facts: YearFacts): boolean {
  return yearKinds(facts).some((kind) => MAJOR.has(kind));
}

function foundingParagraphs(ledger: Ledger, charter: CharterId | null, first: YearFacts, thin: boolean, seed: string): string[] {
  const mark = first.mark;
  const people = mark ? `${formatInt(mark.population)} residents` : "the first residents";
  const work = mark ? `unemployment was ${formatPct(mark.unemployment)}` : "the clerks were still adding the columns";
  const reserve = mark ? `the reserve held ${formatMarks(mark.treasury)}` : "the reserve was recorded, if not always explained";
  const stab = mark ? `stability stood at ${Math.round(mark.stability)}` : null;
  const named = charter ? CHARTERS.find((item) => item.id === charter) : null;
  const opening = named
    ? pick(seed + "open", [
        `In the first year the clerks counted heads and called it a city-state. The founding charter was the ${named.name.toLowerCase()}: ${named.detail.replace(/\.$/, "")}. There were ${people}; ${work}, and ${reserve}.${stab ? ` ${stab[0].toUpperCase()}${stab.slice(1)}.` : ""} I do not forecast; I only keep the book.`,
        `Year 1 opened under the ${named.name.toLowerCase()} charter. ${named.detail} The census found ${people}; ${work}, and ${reserve}. A historian, arriving this early, has little to interpret and much to copy down.`,
        `They named the place a city-state in year 1 and signed what they called the ${named.name.toLowerCase()} charter. ${named.detail} There were ${people}; ${work}, and ${reserve}.${stab ? ` ${stab[0].toUpperCase()}${stab.slice(1)}.` : ""} The ink, as they say, was still wet.`,
      ])
    : pick(seed + "open-unknown", [
        `In the first year the clerks counted ${people}. ${work[0].toUpperCase()}${work.slice(1)}, and ${reserve}. The founding charter itself was not kept with the later ledgers, so I begin with the figures I have.`,
        `Year 1 is in the book as a census of ${people}. ${work[0].toUpperCase()}${work.slice(1)}, and ${reserve}. What name they gave the charter, I cannot say with certainty.`,
      ]);
  const paragraphs = [opening];
  if (thin) {
    paragraphs.push(
      pick(seed + "thin", [
        "I should be honest: the earlier records are thin. I can follow the official figures, but many of the debates were never written down.",
        "The early ledgers are thinner than a professor would like. Where a statute or a blackout was not recorded, I will not invent one.",
        "Some pages from the early years are missing or were never kept. I will tell you what the surviving figures and statutes still show, and I will say when I cannot.",
      ]),
    );
  }
  return paragraphs;
}

function narrateTaxes(year: number, labels: string[], seed: string): string | null {
  const parsed = labels
    .map((label) => /^(Middle-income tax|High-income tax|Low-income tax|Middle-class tax|Tax on the wealthy|Tax on the poor|Heavy industry tax|Commerce tax|Tech tax) (raised|cut) to (low|mid|high)$/.exec(label))
    .filter((row): row is RegExpExecArray => row != null)
    .map((row) => ({ name: row[1]!.toLowerCase(), verb: row[2]!, to: row[3]! }));
  if (parsed.length === 0) return null;
  const sameVerb = parsed.every((row) => row.verb === parsed[0]!.verb);
  const sameTo = parsed.every((row) => row.to === parsed[0]!.to);
  const names = listOf(parsed.map((row) => `the ${row.name}`));
  if (sameVerb && sameTo) {
    const verb = parsed[0]!.verb === "raised" ? "raised" : "cut";
    return pick(seed, [
      `In year ${year} ${names} ${parsed.length > 1 ? "were" : "was"} ${verb} to ${parsed[0]!.to}. Revenue moves quickly when the rate does; tempers, a little more slowly.`,
      `Year ${year} ${verb} ${names} to ${parsed[0]!.to}. I have rarely seen a tax change that was only about money.`,
    ]);
  }
  return `In year ${year}, ${listOf(parsed.map((row) => `the ${row.name} was ${row.verb} to ${row.to}`))}.`;
}

const LOAN_TAKEN = /^Emergency loans? taken · (?:(\d+) loans · )?([\d.]+)m · repay ([\d.]+)m a year for (\d+) years$/;
function isLoanTakenLabel(label: string): boolean {
  return LOAN_TAKEN.test(label);
}

/**
 * Emergency loans in consecutive years are told as one stretch, ending in its last year,
 * so a long run of borrowing does not fill the chronicle with one line per year.
 */
function narrateLoanRun(all: YearFacts[], year: number): string | null {
  const has = (y: number) => all.some((row) => row.year === y && row.labels.some(isLoanTakenLabel));
  if (has(year + 1)) return null;
  let from = year;
  while (has(from - 1)) from -= 1;
  if (from === year) {
    const label = all.find((row) => row.year === year)!.labels.find(isLoanTakenLabel)!;
    return narrateLabel(year, label, `${year}:${label}`);
  }
  let count = 0;
  let amount = 0;
  let yearly = 0;
  let term = 10;
  for (const row of all) {
    if (row.year < from || row.year > year) continue;
    for (const label of row.labels) {
      const m = LOAN_TAKEN.exec(label);
      if (!m) continue;
      count += m[1] ? Number(m[1]) : 1;
      amount += Number(m[2]);
      yearly += Number(m[3]);
      term = Number(m[4]);
    }
  }
  return `From year ${from} to year ${year}, the treasury took ${count} emergency loans, ${amount.toFixed(1)}m in all, adding ${yearly.toFixed(1)}m a year of repayments, each loan repaid over ${term} years. Borrowing of this kind is automatic when the reserve runs dry, and easy to miss.`;
}

function narrateLabel(year: number, label: string, seed: string): string | null {
  const line = waveLine(label);
  if (line != null) {
    const tier: ProtestTier = protestTier(line);
    if (tier === 1) {
      return pick(seed, [
        `In year ${year}, stability slipped below ${line}, and Harbor Avenue filled with marchers. A protest wave is not an argument; it is a receipt.`,
        `Year ${year} crossed the line at ${line}. The peaceful sort of protest, if a full avenue can be called peaceful: banners, a long walk, and a city that had to listen.`,
        `Below ${line} in year ${year}, the first protest wave of this stretch began. The ledgers call it a line; the street called it overdue.`,
      ]);
    }
    if (tier === 2) {
      return pick(seed, [
        `In year ${year} stability fell below ${line}, and a general strike followed. Carts became barricades; shops and offices worked around the blockades.`,
        `Year ${year} broke the line at ${line}. Strikes spread, and for a time the ordinary business of the city had to pick its way around them.`,
      ]);
    }
    if (tier === 3) {
      return pick(seed, [
        `Year ${year} fell below ${line}, and the protests turned into riots downtown. Some shops closed after the looting; the damage is in the books, not only in the glass.`,
        `Below ${line} in year ${year}, the streets went from anger to breakage. A city can survive a riot, but it does not forget the bill.`,
      ]);
    }
    return pick(seed, [
      `In year ${year}, stability fell below ${line} and a curfew closed the city after dark. The official phrase was a state of emergency; the unofficial one was that people stayed inside.`,
      `Year ${year} crossed ${line}, and the city went dark under curfew. Emergency powers are easy to name and hard to live under.`,
    ]);
  }
  if (label === "Protest") {
    return pick(seed, [
      `A protest was noted in year ${year}, though it did not open a new wave of blockades.`,
      `Year ${year} recorded a protest on the books. The ledgers are brief; the street, I suspect, was not.`,
    ]);
  }
  const tax = /^(Middle-income tax|High-income tax|Low-income tax|Middle-class tax|Tax on the wealthy|Tax on the poor|Heavy industry tax|Commerce tax|Tech tax) (raised|cut) to (low|mid|high)$/.exec(label);
  if (tax) {
    const verb = tax[2] === "raised" ? pick(seed + "v", ["raised", "increased", "put up"]) : pick(seed + "v", ["cut", "lowered", "brought down"]);
    return pick(seed, [
      `In year ${year} the ${tax[1]!.toLowerCase()} was ${verb} to ${tax[3]}. Revenue moves quickly when the rate does; tempers, a little more slowly.`,
      `Year ${year} ${verb} the ${tax[1]!.toLowerCase()} to ${tax[3]}. I have rarely seen a tax change that was only about money.`,
    ]);
  }
  if (label === "Gates opened") {
    return pick(seed, [
      `Year ${year} opened the gates. Newcomers arrived faster than some of the clerks would have liked, and the docks took notice first.`,
      `In year ${year} the council opened the gates. A city that opens its harbor is making a bet on work, and on the room to house it.`,
    ]);
  }
  if (label === "Gates tightened") {
    return `In year ${year} the gates were tightened. Fewer newcomers came, and those already settling had a little more room to breathe.`;
  }
  if (label === "Gates steadied") {
    return `Year ${year} set the gates back to a steady pace, neither wide open nor shut.`;
  }
  if (label === "Citizen dividend began") {
    return pick(seed, [
      `In year ${year} the council began a citizen dividend — a payment to every resident. Even a cynical chamber will share the surplus, once it can afford to.`,
      `Year ${year} started the citizen dividend, a universal payment to every resident. The machines had been earning; the people, at last, were to see some of it.`,
    ]);
  }
  if (label === "Citizen dividend ended") {
    return `In year ${year} the citizen dividend ended. What had been a payment to every resident was written back out of the budget.`;
  }
  if (label === "Jobless stipend began") {
    return pick(seed, [
      `Year ${year} began a jobless stipend for those out of work. It is not quite a payment to every resident, but it is a floor under the ones who need it most.`,
      `In year ${year} the jobless stipend began. A city that can afford to catch its unemployed usually decides, in the end, that it should.`,
    ]);
  }
  if (label === "Jobless stipend ended") {
    return `The jobless stipend ended in year ${year}.`;
  }
  if (label === "Police force strengthened") {
    return `In year ${year} the police budget was strengthened. Stronger patrols shorten a protest wave, at a cost in coin and a little goodwill.`;
  }
  if (label === "Police budget cut") {
    return `Year ${year} cut the police budget. The streets were left a little thinner.`;
  }
  if (label === "Police back to normal") {
    return `In year ${year} the police budget returned to its ordinary level.`;
  }
  if (label === "Home building began" || label === "Big home building began") {
    const scale = label.startsWith("Big") ? "a large" : "a";
    return pick(seed, [
      `Year ${year} began ${scale} city home-building program. Rents, left alone, have a talent for outrunning wages.`,
      `In year ${year} the city itself started building homes${label.startsWith("Big") ? " in earnest" : ""}. A housing crunch is easier to describe than to finish.`,
    ]);
  }
  if (label === "Home building ended") {
    return `City home building ended in year ${year}.`;
  }
  if (label.startsWith("Automation began")) {
    const sector = label.split("·")[1]?.trim() ?? "an industry";
    return pick(seed, [
      `In year ${year} automation began in ${sector}. The machines do not vote, but they do change who does.`,
      `Year ${year} switched on automation in ${sector}. Output tends to rise; so does the question of who keeps the profit.`,
    ]);
  }
  if (label === "AI levy began") {
    return `Year ${year} put the AI levy on, slowing how fast firms handed work to machines.`;
  }
  if (label === "Firms fund the off-ramp") {
    return `In year ${year}, firms began funding the off-ramp: they kept adopting machines at full pace, and paid part of the machine profit into retraining and a dividend themselves.`;
  }
  if (label === "Firms stopped funding the off-ramp") {
    return `In year ${year}, firms stopped funding the off-ramp.`;
  }
  if (label === "AI levy ended") {
    return pick(seed, [
      `In year ${year} the AI levy was switched off. Firms were left to adopt the machines at their own pace, and to keep more of what those machines earned.`,
      `Year ${year} ended the AI levy. The firms, as they will, began to hurry.`,
    ]);
  }
  if (label.startsWith("Machine profits to ")) {
    const who = label.slice("Machine profits to ".length);
    return `In year ${year} the council assigned the machine profits to ${who}. Who keeps the surplus is, in the long run, who the city is for.`;
  }
  if (label === "Austerity") {
    return `Year ${year} brought austerity: the books required cuts, and the cuts were made.`;
  }
  if (label.startsWith("Research done")) {
    return `In year ${year}, ${label.replace("Research done · ", "").toLowerCase()} research was finished.`;
  }
  if (label.endsWith(" opened") || label === "Oil plant closed") {
    return pick(seed, [
      `${label} in year ${year}. The plants are not scenery; they are what keep the lights, the taps, and the streets in order.`,
      `Year ${year} recorded a change in the works: ${label.toLowerCase()}.`,
    ]);
  }
  if (
    label.startsWith("Public hiring") ||
    label.startsWith("Big public hiring") ||
    label.startsWith("Public works") ||
    label.startsWith("Retraining") ||
    label.startsWith("Wage floor")
  ) {
    return `In year ${year}, ${label[0]!.toLowerCase()}${label.slice(1)}.`;
  }
  const loan = /^Emergency loans? taken · (?:(\d+) loans · )?([\d.]+m) · repay ([\d.]+m) a year for (\d+) years$/.exec(label);
  if (loan) {
    const count = loan[1] ? Number(loan[1]) : 1;
    return count === 1
      ? `In year ${year} the treasury took an emergency loan of ${loan[2]}, to be repaid at ${loan[3]} a year for ${loan[4]} years. Borrowing of this kind is automatic when the reserve runs dry, and easy to miss.`
      : `In year ${year} the treasury took ${count} emergency loans, ${loan[2]} in all, to be repaid at ${loan[3]} a year for ${loan[4]} years. Borrowing of this kind is automatic when the reserve runs dry, and easy to miss.`;
  }
  const cap = /^Emergency loan limit reached · (\d+) loans$/.exec(label);
  if (cap) {
    return `In year ${year} the city reached its limit of ${cap[1]} loans. From here, any shortfall the budget cannot cut falls straight onto the reserve.`;
  }
  const early = /^Loan repayments building up · (\d+) loans · ([\d.]+m) a year · (\d+)% of tax revenue$/.exec(label);
  if (early) {
    return `In year ${year}, the city held ${early[1]} loans, and the repayments now owed came to ${early[2]} a year, ${early[3]}% of tax revenue. The treasurer flagged the debt early, while there was still time to slow the borrowing.`;
  }
  const warn = /^Loan repayments passed 15% of tax revenue · (\d+)% of tax revenue$/.exec(label);
  if (warn) {
    return `In year ${year}, loan repayments took ${warn[1]}% of tax revenue. The treasurer warned that debt payments of this size leave little room for anything else.`;
  }
  if (label === "Power autopilot holding off clean builds: reserve too low") {
    return `In year ${year}, the power autopilot held off on clean plants to replace oil, because the reserve was too low. The oil plants kept running.`;
  }
  if (label === "Power autopilot started 1 cheap solar farm below the reserve floor") {
    return `In year ${year}, the power autopilot started 1 cheap solar farm, paid from cash on hand even though the reserve was below its usual floor.`;
  }
  return `In year ${year}, ${label[0]!.toLowerCase()}${label.slice(1)}.`;
}

function narrateShortfall(year: number, covers: ServiceCover, seed: string, prior: ServiceCover | null = null): string | null {
  const short = shortCovers(covers);
  if (short.length === 0) return null;
  const priorShort = shortCovers(prior);
  const continuing = short.every((row) => priorShort.some((p) => p.id === row.id)) && priorShort.length > 0;
  if (continuing) {
    const bits = short.map((row) =>
      row.id === "power"
        ? `plants still at ${pct0(row.cover)} of demand`
        : row.id === "water"
          ? `water still at ${pct0(row.cover)}`
          : `waste still at ${pct0(row.cover)}`,
    );
    return pick(seed + "c", [
      `The shortages continued in year ${year}, with ${listOf(bits)}.`,
      `Year ${year} had not yet repaired the shortfall: ${listOf(bits)}.`,
    ]);
  }
  const power = short.find((row) => row.id === "power");
  const water = short.find((row) => row.id === "water");
  const waste = short.find((row) => row.id === "waste");
  const parts: string[] = [];
  if (power) {
    parts.push(
      power.cover < 0.9
        ? pick(seed + "p", [
            `the lights failed, and the plants covered only ${pct0(power.cover)} of demand`,
            `blackouts spread across the grid; plants covered only ${pct0(power.cover)} of what the city asked`,
            `the city ran short of power, with plants at ${pct0(power.cover)} of demand`,
          ])
        : `the grid ran a little short of power, at ${pct0(power.cover)} of demand`,
    );
  }
  if (water) {
    parts.push(
      water.cover < 0.9
        ? `water had to be rationed, at ${pct0(water.cover)} of need`
        : `the water works ran a little short, at ${pct0(water.cover)} of need`,
    );
  }
  if (waste) {
    parts.push(
      waste.cover < 0.9
        ? `the garbage went uncollected in places, with waste plants at ${pct0(waste.cover)} of demand`
        : `waste collection ran a little short, at ${pct0(waste.cover)} of demand`,
    );
  }
  const body = listOf(parts);
  return pick(seed + "s", [
    `In year ${year}, ${body}. A shortfall of this kind is felt before it is admitted.`,
    `Year ${year} brought shortages: ${body}. I have found that people forgive many policies, and very few dark nights.`,
  ]);
}

/** "Eased" reads like good news; at high unemployment say "fell" / "fallen" instead. */
const HIGH_UNEMPLOYMENT = 0.1;
function unemploymentFellWord(unemployment: number): string {
  return unemployment >= HIGH_UNEMPLOYMENT ? "fell" : "eased";
}
function unemploymentFallenWord(unemployment: number): string {
  return unemployment >= HIGH_UNEMPLOYMENT ? "fallen" : "eased";
}

function figureLine(facts: YearFacts, prior: YearFacts | null, _seed: string): string | null {
  const mark = facts.mark;
  if (!mark) return null;
  const bits: string[] = [];
  if (prior?.mark) {
    const du = mark.unemployment - prior.mark.unemployment;
    const ds = mark.stability - prior.mark.stability;
    const dt = mark.treasury - prior.mark.treasury;
    if (Math.abs(ds) >= 4) {
      bits.push(`Stability ${ds < 0 ? "fell" : "rose"} to ${Math.round(mark.stability)}.`);
    }
    if (Math.abs(du) >= 0.02) {
      bits.push(`Unemployment ${du > 0 ? "rose" : unemploymentFellWord(mark.unemployment)} to ${formatPct(mark.unemployment)}.`);
    }
    if (prior.mark.treasury >= 0 && mark.treasury < 0) {
      bits.push(`The reserve turned overdrawn, at ${formatMarks(mark.treasury)}.`);
    } else if (prior.mark.treasury < 0 && mark.treasury >= 0) {
      bits.push(`The reserve climbed back into surplus, at ${formatMarks(mark.treasury)}.`);
    } else if (Math.abs(dt) > 40_000_000) {
      bits.push(`The reserve ${dt < 0 ? "shrank" : "grew"} to ${formatMarks(mark.treasury)}.`);
    }
    if (prior.mark.homePrice != null && mark.homePrice != null && mark.homePrice - prior.mark.homePrice >= 12) {
      bits.push(`Home prices jumped to ${Math.round(mark.homePrice)}, a housing crunch in all but name.`);
    } else if (mark.homePrice != null && mark.homePrice >= 125 && (prior.mark.homePrice == null || prior.mark.homePrice < 125)) {
      bits.push(`Home prices reached ${Math.round(mark.homePrice)}, and rents began to bite.`);
    }
    if (prior.mark.aiJobs != null && mark.aiJobs != null && mark.aiJobs - prior.mark.aiJobs >= 1500) {
      bits.push(`Firms handed another ${formatInt(mark.aiJobs - prior.mark.aiJobs)} jobs to machines.`);
    }
  }
  if (bits.length === 0) return null;
  return bits.join(" ");
}

function followUp(
  eventYear: number,
  label: string,
  later: YearFacts,
  earlier: YearFacts,
  seed: string,
): string | null {
  const lag = later.year - eventYear;
  if (lag < 1 || lag > 3 || !later.mark || !earlier.mark) return null;
  if (label === "Gates opened") {
    if (later.mark.unemployment <= earlier.mark.unemployment - 0.008) {
      return pick(seed, [
        `${yearsWord(lag)} after the gates opened, the docks were hiring again.`,
        `${yearsWord(lag)} after the gates opened, unemployment had ${unemploymentFallenWord(later.mark.unemployment)} to ${formatPct(later.mark.unemployment)}. The bet on newcomers was, for the moment, paying.`,
      ]);
    }
    if (later.mark.unemployment >= earlier.mark.unemployment + 0.015) {
      return `${yearsWord(lag)} after the gates opened, more people were still looking for work than before. An open harbor is a promise, not a guarantee.`;
    }
  }
  if (label === "Citizen dividend began") {
    if (later.mark.stability >= earlier.mark.stability + 2) {
      return pick(seed, [
        `After the dividend began, the streets quieted. Stability had risen to ${Math.round(later.mark.stability)}.`,
        `${yearsWord(lag)} after the dividend began, the streets quieted. Stability stood at ${Math.round(later.mark.stability)}. A payment to every resident will not solve every quarrel, but it does take the edge off some of them.`,
      ]);
    }
  }
  if (label === "Jobless stipend began" && later.mark.stability >= earlier.mark.stability + 2) {
    return `After the stipend began, the city steadied a little; stability had risen to ${Math.round(later.mark.stability)}.`;
  }
  if (/tax/.test(label) && /raised/.test(label) && later.mark.stability <= earlier.mark.stability - 3) {
    return `${yearsWord(lag)} after that tax was raised, stability had slipped to ${Math.round(later.mark.stability)}. The revenue arrived; so did the argument.`;
  }
  if ((label.includes("plant opened") || label.includes("plants") && label.includes("opened")) && earlier.covers && later.covers) {
    const was = shortCovers(earlier.covers);
    const now = shortCovers(later.covers);
    if (was.some((row) => row.id === "power") && !now.some((row) => row.id === "power")) {
      return `${yearsWord(lag)} after the new plant opened, the blackouts ended.`;
    }
  }
  return null;
}

type Era = { from: number; to: number; years: YearFacts[] };

function splitEras(years: YearFacts[]): Era[] {
  if (years.length === 0) return [];
  const eras: Era[] = [];
  let current: YearFacts[] = [years[0]!];
  for (let i = 1; i < years.length; i++) {
    const facts = years[i]!;
    const startFounding = current[0]!.year <= 1;
    const span = current[current.length - 1]!.year - current[0]!.year;
    const leavingMajor = isMajorYear(current[current.length - 1]!) && !isMajorYear(facts);
    const cut =
      (startFounding && facts.year > 1) || isMajorYear(facts) || leavingMajor || span >= 3;
    if (cut && current.length) {
      eras.push({ from: current[0]!.year, to: current[current.length - 1]!.year, years: current });
      current = [facts];
    } else {
      current.push(facts);
    }
  }
  if (current.length) eras.push({ from: current[0]!.year, to: current[current.length - 1]!.year, years: current });
  return eras;
}

function eraTitle(era: Era, seed: string, founding: boolean, fallen: boolean): string {
  if (founding && era.from <= 1 && era.to <= 1) {
    return pick(seed, ["The founding charter", "Year 1: the opening census", "The first page"]);
  }
  if (fallen && era.to === era.years[era.years.length - 1]!.year) {
    return pick(seed, [`The fall (year ${era.to})`, `Year ${era.to}: the last entry`]);
  }
  const kinds = era.years.flatMap(yearKinds);
  const has = (kind: Kind) => kinds.includes(kind);
  if (era.from === era.to) {
    if (has("curfew")) return `The curfew (year ${era.from})`;
    if (has("wave")) return pick(seed, [`The protest (year ${era.from})`, `Year ${era.from}: the streets`]);
    if (has("dividend")) return pick(seed, [`The dividend (year ${era.from})`, `Year ${era.from}: a payment to all`]);
    if (has("stipend")) return `The stipend (year ${era.from})`;
    if (has("blackout")) return pick(seed, [`The blackout (year ${era.from})`, `Year ${era.from}: the dark nights`]);
    if (has("gates")) {
      const gateLabels = era.years.flatMap((facts) => facts.labels).filter((label) => label.startsWith("Gates "));
      if (gateLabels.includes("Gates opened")) {
        return pick(seed, [`The opened gates (year ${era.from})`, `Year ${era.from}`]);
      }
      if (gateLabels.includes("Gates tightened")) return `The tightened gates (year ${era.from})`;
      return `Year ${era.from}: the gates`;
    }
    if (has("tax")) return `Year ${era.from}: the tax`;
    return `Year ${era.from}`;
  }
  if (has("dividend") || has("stipend")) return `The payout (${era.from}–${era.to})`;
  if (has("wave") || has("curfew")) return `The unrest (${era.from}–${era.to})`;
  if (has("blackout")) return `The short years (${era.from}–${era.to})`;
  if (kinds.length === 0) return pick(seed, [`A quieter stretch (${era.from}–${era.to})`, `Years ${era.from}–${era.to}`]);
  return `Years ${era.from}–${era.to}`;
}

function writeEra(
  era: Era,
  all: YearFacts[],
  seed: string,
  opts: { founding: boolean; thin: boolean; fallen: boolean; charter: CharterId | null; ledger: Ledger; usedFollow: Set<string> },
): ChronicleSection {
  const paragraphs: string[] = [];
  if (opts.founding) {
    paragraphs.push(...foundingParagraphs(opts.ledger, opts.charter, era.years[0]!, opts.thin && era.from <= 2, seed + "found"));
  }
  const usedFollow = opts.usedFollow;
  for (const facts of era.years) {
    if (opts.founding && facts.year <= 1 && facts.labels.length === 0 && shortCovers(facts.covers).length === 0) continue;
    const lines: string[] = [];
    const prior = all.find((row) => row.year === facts.year - 1) ?? null;
    const shortfall = facts.covers ? narrateShortfall(facts.year, facts.covers, `${seed}:${facts.year}:short`, prior?.covers ?? null) : null;
    if (shortfall) lines.push(shortfall);
    const taxes = facts.labels.filter((label) => kindOf(label) === "tax");
    // Older books logged "AI levy ended" beside the off-ramp, which reads as if firms kept more profit.
    const fundedOfframp = facts.labels.includes("Firms fund the off-ramp");
    const otherLabels = facts.labels.filter(
      (label) =>
        kindOf(label) !== "tax" &&
        !(label === "Protest" && facts.labels.some((item) => item.startsWith("Protest wave"))) &&
        !(label === "AI levy ended" && fundedOfframp),
    );
    if (taxes.length > 1) {
      const combined = narrateTaxes(facts.year, taxes, `${seed}:${facts.year}:taxes`);
      if (combined) lines.push(combined);
    } else if (taxes.length === 1) {
      const text = narrateLabel(facts.year, taxes[0]!, `${seed}:${facts.year}:${taxes[0]}`);
      if (text) lines.push(text);
    }
    for (const label of otherLabels) {
      if (isLoanTakenLabel(label)) {
        const text = narrateLoanRun(all, facts.year);
        if (text) lines.push(text);
        continue;
      }
      const text = narrateLabel(facts.year, label, `${seed}:${facts.year}:${label}`);
      if (text) lines.push(text);
    }
    const figures = figureLine(facts, prior, `${seed}:${facts.year}:fig`);
    if (figures) lines.push(figures);
    if (facts.mark?.homePrice != null && facts.mark.homePrice >= 130 && !lines.some((line) => /housing crunch|home prices/.test(line))) {
      lines.push(`By year ${facts.year}, the home price index had reached ${Math.round(facts.mark.homePrice)}. A housing crunch of that size is felt in every rent book.`);
    }
    // Follow-ups that come due in this year.
    for (const earlier of all) {
      if (earlier.year >= facts.year) break;
      for (const label of earlier.labels) {
        const kind = kindOf(label) === "tax" ? "tax" : label;
        const key = `${earlier.year}:${kind}`;
        if (usedFollow.has(key)) continue;
        const text = followUp(earlier.year, label, facts, earlier, `${seed}:fu:${key}`);
        if (text) {
          usedFollow.add(key);
          lines.push(text);
        }
      }
    }
    // Peak unemployment, mentioned once.
    if (facts.mark && facts.mark.unemployment >= 0.12) {
      const peak = Math.max(...all.map((row) => row.mark?.unemployment ?? 0));
      if (Math.abs(facts.mark.unemployment - peak) < 0.0005 && facts.year === Math.max(...all.filter((row) => (row.mark?.unemployment ?? 0) === peak).map((row) => row.year))) {
        lines.push(`Unemployment peaked at ${formatPct(facts.mark.unemployment)} in year ${facts.year}. A number like that does not stay in the tables; it stays in the households.`);
      }
    }
    for (const line of lines) {
      if (!paragraphs.includes(line)) paragraphs.push(line);
    }
  }
  if (paragraphs.length === 0) {
    const first = era.years[0]!;
    const last = era.years[era.years.length - 1]!;
    const fromStab = first.mark ? Math.round(first.mark.stability) : null;
    const toStab = last.mark ? Math.round(last.mark.stability) : null;
    const span = era.from === era.to ? `Year ${era.from}` : `Years ${era.from} through ${era.to}`;
    const spanAlt = era.from === era.to ? `year ${era.from}` : `years ${era.from}–${era.to}`;
    paragraphs.push(
      pick(seed + "quiet", [
        fromStab != null && toStab != null
          ? `${span} passed with little for a historian to underline. The statutes held. Stability moved from ${fromStab} to ${toStab}, as figures will, without a new argument in the chamber.`
          : `${span} passed quietly enough. The statutes held, and the clerks kept their columns.`,
        `I find little in ${spanAlt} that wants a new heading. The city worked, argued, and paid its bills. That, too, is history.`,
      ]),
    );
  }
  if (opts.fallen && era.to === opts.ledger.year) {
    paragraphs.push(
      pick(seed + "fall", [
        `In year ${opts.ledger.year}, stability reached zero. What the ledgers called a city, the night called a meal. The undead took the steps of city hall, and a pigeon, I am told, assumed the chair. I close the book here; there is no year after this one.`,
        `Year ${opts.ledger.year} is the last entry. Stability fell to zero, and the zombie horde climbed the steps of city hall. The council was, regrettably, eaten. I have no further years to write.`,
      ]),
    );
  }
  return {
    id: `era-${era.from}-${era.to}`,
    title: eraTitle(era, seed + "title", opts.founding, opts.fallen && era.to === opts.ledger.year),
    from: era.from,
    to: era.to,
    paragraphs,
  };
}

function presentPage(ledger: Ledger, seed: string, fallen: boolean): ChronicleSection | null {
  if (fallen || ledger.year <= 1 || !ledger.hasClosedYear) return null;
  const covers = shortCovers(ledger.covers ?? null);
  const shortNote =
    covers.length > 0
      ? ` ${covers.map((row) => `${row.id} at ${pct0(row.cover)}`).join(", ")} still ran short.`
      : "";
  const text = pick(seed, [
    `As of year ${ledger.year}, I leave the city here: ${formatInt(ledger.population)} residents, unemployment ${formatPct(ledger.unemployment)}, stability ${Math.round(ledger.stability)}, reserve ${formatMarks(ledger.treasury)}.${shortNote} The next page, if there is one, will be written after the year closes.`,
    `I stop at year ${ledger.year}. The latest books show ${formatInt(ledger.population)} people, ${formatPct(ledger.unemployment)} out of work, stability at ${Math.round(ledger.stability)}, and a reserve of ${formatMarks(ledger.treasury)}.${shortNote} A historian's job is to wait for the rest.`,
  ]);
  return {
    id: "present",
    title: pick(seed + "t", ["The present page", `As of year ${ledger.year}`]),
    from: ledger.year,
    to: ledger.year,
    paragraphs: [text],
  };
}

function highlightOf(ledger: Ledger, sections: ChronicleSection[], facts: YearFacts[], fallen: boolean, thin: boolean, seed: string): string {
  if (fallen) {
    return `I have closed the chronicle at year ${ledger.year}: stability reached zero, and the city fell to the horde.`;
  }
  const recent = facts.filter((row) => row.year >= ledger.year - 2);
  const pickLine = (kind: Kind, words: RegExp): string | null => {
    for (const section of sections) {
      if (section.to < ledger.year - 3 && section.id !== "present") continue;
      const hit = section.paragraphs.find((p) => words.test(p));
      if (hit) {
        const sentence = hit.split(/(?<=\.)\s+/)[0] ?? hit;
        return sentence.length > 220 ? `${sentence.slice(0, 200).trim()}…` : sentence;
      }
    }
    return null;
  };
  if (recent.some((row) => yearKinds(row).includes("curfew"))) {
    return pickLine("curfew", /curfew/) ?? `A curfew closed the city in year ${ledger.year}. I have written what the ledgers show.`;
  }
  if (recent.some((row) => yearKinds(row).includes("wave"))) {
    return (
      pickLine("wave", /protest wave|Harbor Avenue|general strike|riots/) ??
      `A protest wave broke in recent years. The chronicle has the year and the line.`
    );
  }
  if (recent.some((row) => yearKinds(row).includes("blackout"))) {
    const cover = recent.map((row) => row.covers?.power).find((n) => n != null && n < 1);
    return cover != null
      ? pick(seed, [
          `The lights failed recently: plants covered only ${pct0(cover)} of demand. I have put the blackouts in the chronicle.`,
          `I have been writing about the blackouts. The plants covered only ${pct0(cover)} of demand.`,
        ])
      : "The city has been running short of power. The chronicle has the year it began.";
  }
  if (recent.some((row) => yearKinds(row).includes("dividend"))) {
    return pick(seed, [
      "This year, or the one just before, the city began a citizen dividend — a payment to every resident. I will write what followed.",
      "The citizen dividend has entered the chronicle: a universal payment, begun once the books could bear it.",
    ]);
  }
  if (recent.some((row) => yearKinds(row).includes("stipend"))) {
    return "A jobless stipend was recently begun. The chronicle now follows what it did to the streets.";
  }
  if (recent.some((row) => yearKinds(row).includes("tax"))) {
    return pickLine("tax", /tax was |raised the |cut the |tax to /) ?? "A tax was recently changed. I have recorded the year and the rate.";
  }
  if (recent.some((row) => yearKinds(row).includes("gates"))) {
    return pickLine("gates", /gates/) ?? "The gates were recently changed. The next years will show whether the docks were hiring.";
  }
  if (ledger.year <= 1) {
    return pick(seed, [
      "In the first year there is little yet to tell; the charter is still wet ink.",
      "Year 1 is an opening census. I have copied the charter; the story will have to wait for the years that follow.",
    ]);
  }
  if (thin) {
    return "The earlier records are thin, but I can still tell what the surviving figures show.";
  }
  return pick(seed, [
    `As of year ${ledger.year}, I have kept the story up to date: stability ${Math.round(ledger.stability)}, unemployment ${formatPct(ledger.unemployment)}.`,
    `The chronicle now runs through year ${ledger.year}. I look back, not ahead; the next argument is not yet history.`,
  ]);
}

function historianStatus(ledger: Ledger, facts: YearFacts[], fallen: boolean, thin: boolean): HistorianStatus {
  if (fallen) return "alert";
  const recent = facts.filter((row) => row.year >= ledger.year - 1);
  if (recent.some((row) => yearKinds(row).some((kind) => kind === "curfew" || kind === "wave" || kind === "blackout"))) return "watch";
  if (thin && ledger.year >= 8) return "watch";
  return "calm";
}

export function writeChronicle(ledger: Ledger): Chronicle {
  const history = ledger.history ?? [];
  const events = ledger.events ?? [];
  const marks = markByYear(history);
  const byYear = eventsByYear(events);
  const charter = inferCharter(ledger, byYear);
  const yearList = yearsInView(ledger, marks, byYear);
  const facts = yearList.map((year) => factsFor(ledger, year, marks, byYear));
  const earliest = history[0]?.year ?? ledger.year;
  const thin =
    earliest > 1 ||
    (ledger.year >= 6 && events.length === 0) ||
    (ledger.year >= 8 && history.every((mark) => mark.covers == null) && !facts.some((row) => shortCovers(row.covers).length > 0));
  const fallen = isGameOver(ledger);
  const seed = `terkerder:chronicle:${ledger.year}:${history.length}:${events.map((e) => e.label).join("|")}`;
  const eras = splitEras(facts);
  const usedFollow = new Set<string>();
  const sections: ChronicleSection[] = eras.map((era, index) =>
    writeEra(era, facts, `${seed}:era${index}`, {
      founding: index === 0,
      thin,
      fallen,
      charter,
      ledger,
      usedFollow,
    }),
  );
  const present = presentPage(ledger, seed + "now", fallen);
  if (present) sections.push(present);
  if (sections.length === 0) {
    sections.push({
      id: "empty",
      title: "A thin book",
      from: ledger.year,
      to: ledger.year,
      paragraphs: [
        "The ledgers I was handed are almost empty. I can say only that a city stood here, and that someone asked a historian to look back.",
      ],
    });
  }
  const preface = thin
    ? "I do not forecast. I only tell you what already happened, and I must add that some of the earlier records are thin."
    : "I do not forecast. I only tell you what already happened.";
  return {
    historian: { name: HISTORIAN_NAME, role: HISTORIAN_ROLE },
    preface,
    highlight: highlightOf(ledger, sections, facts, fallen, thin, seed + "hi"),
    status: historianStatus(ledger, facts, fallen, thin),
    thin,
    sections,
  };
}

export const CITY_NAME = "Terkerder";

export type ChronicleFile = {
  title: string;
  filename: string;
  mime: string;
  text: string;
};

/** A filesystem-safe city name for export filenames. */
export function chronicleSlug(city: string): string {
  const slug = city
    .normalize("NFKD")
    .replace(/[^\w\s-]/g, "")
    .trim()
    .toLowerCase()
    .replace(/[\s_]+/g, "-");
  return slug || "city";
}

export function chronicleFilename(year: number, city = CITY_NAME): string {
  return `terkerder-chronicle-${chronicleSlug(city)}-year${year}.md`;
}

export function formatExportDate(now: Date): string {
  return new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Tegucigalpa",
    year: "numeric",
    month: "long",
    day: "numeric",
  }).format(now);
}

/**
 * The downloadable chronicle. Chapter titles and paragraphs come from
 * writeChronicle, so the file matches the Chronicle tab exactly.
 */
export function formatChronicleExport(
  ledger: Ledger,
  options: { now?: Date; city?: string; book?: Chronicle } = {},
): ChronicleFile {
  const book = options.book ?? writeChronicle(ledger);
  const city = options.city ?? CITY_NAME;
  const now = options.now ?? new Date();
  const title = `The Chronicle of ${city} — as told by Professor ${book.historian.name}`;
  const lines: string[] = [
    `# ${title}`,
    "",
    `Exported ${formatExportDate(now)} · Year ${ledger.year}`,
    "",
    book.preface,
    "",
  ];
  for (const section of book.sections) {
    lines.push(`## ${section.title}`, "");
    for (const paragraph of section.paragraphs) {
      lines.push(paragraph, "");
    }
  }
  return {
    title,
    filename: chronicleFilename(ledger.year, city),
    mime: "text/markdown;charset=utf-8",
    text: lines.join("\n").trim() + "\n",
  };
}
