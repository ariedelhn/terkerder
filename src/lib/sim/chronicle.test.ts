import assert from "node:assert/strict";
import test from "node:test";
import { chronicleFilename, formatChronicleExport, formatExportDate, writeChronicle } from "./chronicle.ts";
import { historianAdvice } from "./advisors.ts";
import { advance, openingState, type Ledger, type YearMark } from "./engine.ts";
import { reviveLedger } from "./storage.ts";

function mark(year: number, extra: Partial<YearMark> = {}): YearMark {
  return {
    year,
    unemployment: 0.06,
    avgWage: 40_000,
    taxRevenue: 200_000_000,
    spending: 180_000_000,
    stability: 70,
    population: 72_000,
    treasury: 80_000_000,
    employed: 40_000,
    laborForce: 43_000,
    covers: { power: 1.1, water: 1.1, waste: 1.1 },
    protest: false,
    homePrice: 100,
    aiJobs: 0,
    ...extra,
  };
}

function told(city: Ledger): string {
  const book = writeChronicle(city);
  return book.sections.flatMap((section) => [section.title, ...section.paragraphs]).join("\n");
}

function storyCity(): Ledger {
  const base = advance(openingState());
  const history: YearMark[] = [
    mark(1, { stability: 72, unemployment: 0.055, treasury: 84_000_000 }),
    mark(2, { stability: 70, unemployment: 0.06 }),
    mark(3, { stability: 68, unemployment: 0.062 }),
    mark(4, { stability: 66, unemployment: 0.07, population: 74_000 }),
    mark(5, { stability: 64, unemployment: 0.068 }),
    mark(6, { stability: 62, unemployment: 0.08, protest: true }),
    mark(7, { stability: 60, unemployment: 0.09, covers: { power: 0.7, water: 1.1, waste: 1.08 }, protest: true }),
    mark(8, { stability: 63, unemployment: 0.085, covers: { power: 0.74, water: 1.08, waste: 1.06 } }),
    mark(9, { stability: 70, unemployment: 0.07, covers: { power: 0.95, water: 1.05, waste: 1.04 } }),
    mark(10, { stability: 74, unemployment: 0.055, treasury: 90_000_000 }),
  ];
  return {
    ...base,
    year: 10,
    hasClosedYear: true,
    population: 76_000,
    unemployment: 0.055,
    stability: 74,
    treasury: 90_000_000,
    covers: { power: 1.02, water: 1.05, waste: 1.04 },
    policies: { ...base.policies, tax: "high", taxRich: "high", gates: "open", dividend: true },
    enacted: { ...base.policies, tax: "high", taxRich: "high", gates: "open", dividend: true },
    history,
    events: [
      { year: 3, label: "Middle-class tax raised to high" },
      { year: 3, label: "Tax on the wealthy raised to high" },
      { year: 4, label: "Gates opened" },
      { year: 6, label: "Protest wave · below 65" },
      { year: 8, label: "Citizen dividend began" },
    ],
  };
}

test("chronicle includes a tax hike, protest wave, blackout and UBI, and is deterministic", () => {
  const city = storyCity();
  const first = writeChronicle(city);
  const second = writeChronicle(JSON.parse(JSON.stringify(city)) as Ledger);
  assert.deepEqual(first, second);
  const text = told(city);
  assert.match(text, /founding charter|opening census|Year 1/i);
  assert.match(text, /middle-class tax/i);
  assert.match(text, /raised to high/i);
  assert.match(text, /below 65|line at 65/);
  assert.match(text, /protest|Harbor Avenue|marchers/i);
  assert.match(text, /blackout|blackouts|lights failed|short of power/i);
  assert.match(text, /70%/);
  assert.match(text, /citizen dividend/i);
  assert.match(text, /every resident|universal/i);
  assert.match(text, /after the dividend began, the streets quieted/i);
  const tip = historianAdvice(city);
  assert.equal(tip.name, "Emilio Calderón");
  assert.equal(tip.role, "City historian");
  assert.equal(tip.tips.length, 1);
  assert.ok(!/NaN|undefined|Infinity/.test(tip.tips[0]!));
});

test("follow-up after open gates can mention the docks hiring again", () => {
  const city = storyCity();
  // Unemployment falls after the gates (year 4 at 7%, year 6 would be higher; year 10 is 5.5%).
  // Force a clear drop two years later.
  city.history = city.history.map((row) =>
    row.year === 4 ? { ...row, unemployment: 0.09 } : row.year === 6 ? { ...row, unemployment: 0.07 } : row,
  );
  const text = told(city);
  assert.match(text, /after the gates opened, the docks were hiring again/i);
});

test("old saves still load, and thin early records are acknowledged", () => {
  const raw = JSON.parse(JSON.stringify(openingState())) as Record<string, unknown>;
  delete raw.events;
  const history = raw.history as Record<string, unknown>[];
  if (history?.[0]) {
    delete history[0].covers;
    delete history[0].protest;
  }
  const revived = reviveLedger(raw);
  assert.ok(revived);
  const book = writeChronicle(revived);
  assert.ok(book.sections.length >= 1);
  assert.match(book.sections.flatMap((s) => s.paragraphs).join(" "), /year 1|census|charter/i);
  assert.equal(writeChronicle(revived).highlight, book.highlight);

  const laterRaw = JSON.parse(JSON.stringify(advance(advance(advance(advance(advance(openingState()))))))) as Record<string, unknown>;
  laterRaw.events = [];
  laterRaw.history = (laterRaw.history as Record<string, unknown>[]).map((row) => {
    const next = { ...row };
    delete next.covers;
    delete next.protest;
    return next;
  });
  const later = reviveLedger(laterRaw);
  assert.ok(later);
  const lateBook = writeChronicle(later);
  assert.equal(lateBook.thin, true);
  assert.match(lateBook.preface, /thin/);
  assert.match(told(later), /thin|missing|never written|never kept/i);
});

test("the fall of the city is the last page of the chronicle", () => {
  const city = { ...storyCity(), year: 11, stability: 0, hasClosedYear: true };
  const text = told(city);
  assert.match(text, /stability reached zero|fell to zero/i);
  assert.match(text, /undead|zombie horde/i);
  assert.match(text, /city hall/i);
  const book = writeChronicle(city);
  assert.equal(book.status, "alert");
  assert.match(book.highlight, /horde|stability reached zero/i);
});

test("a fresh census city already has a founding page", () => {
  const book = writeChronicle(openingState());
  assert.equal(book.thin, false);
  assert.match(book.sections[0]!.title, /founding|census|first page/i);
  assert.match(book.sections[0]!.paragraphs.join(" "), /Opening census|cautious|mid tax|Year 1|charter/i);
});

test("export text matches the on-screen chronicle and names the file", () => {
  const city = storyCity();
  const now = new Date("2026-12-03T18:08:00-06:00");
  const book = writeChronicle(city);
  const file = formatChronicleExport(city, { now, book });
  assert.equal(file.filename, "terkerder-chronicle-terkerder-year10.md");
  assert.equal(file.filename, chronicleFilename(city.year));
  assert.equal(file.title, "The Chronicle of Terkerder — as told by Professor Emilio Calderón");
  assert.ok(file.text.startsWith(`# ${file.title}\n`));
  assert.match(file.text, new RegExp(`^Exported ${formatExportDate(now)} · Year 10$`, "m"));
  assert.ok(file.text.includes(book.preface));
  let cursor = 0;
  for (const section of book.sections) {
    const heading = `## ${section.title}`;
    const at = file.text.indexOf(heading, cursor);
    assert.ok(at >= cursor, `missing chapter ${section.title}`);
    cursor = at + heading.length;
    for (const paragraph of section.paragraphs) {
      const found = file.text.indexOf(paragraph, cursor);
      assert.ok(found >= cursor, `missing paragraph in ${section.title}`);
      cursor = found + paragraph.length;
    }
  }
  assert.deepEqual(formatChronicleExport(city, { now }), file);
});

test("an old save still exports a chronicle", () => {
  const raw = JSON.parse(JSON.stringify(openingState())) as Record<string, unknown>;
  delete raw.events;
  const revived = reviveLedger(raw);
  assert.ok(revived);
  const file = formatChronicleExport(revived, { now: new Date("2026-12-03T12:00:00-06:00") });
  assert.equal(file.filename, "terkerder-chronicle-terkerder-year1.md");
  assert.match(file.text, /The Chronicle of Terkerder/);
  assert.match(file.text, /Year 1/);
  assert.ok(file.text.includes(writeChronicle(revived).sections[0]!.title));
});

test("the chronicle tells the off-ramp plainly and drops the misleading levy-ended line from older books", () => {
  const withPolicies = (state: Ledger, patch: Partial<Ledger["policies"]>): Ledger => ({
    ...state,
    policies: { ...state.policies, ...patch },
  });
  let city = advance(openingState());
  city = advance(withPolicies(city, { firmDeal: "offramp", aiLevy: false }));
  city = advance(withPolicies(city, { firmDeal: "levy", aiLevy: true }));
  const text = told(city);
  assert.ok(
    text.includes("firms began funding the off-ramp: they kept adopting machines at full pace"),
    text,
  );
  assert.ok(text.includes("firms stopped funding the off-ramp."));
  assert.ok(text.includes("put the AI levy on"));
  assert.ok(!text.includes("keep more of what those machines earned"), text);
  assert.ok(!text.includes("ended the AI levy"), text);

  // A book saved before the fix still has "AI levy ended" next to the off-ramp line.
  const year = city.events.find((e) => e.label === "Firms fund the off-ramp")!.year;
  const old: Ledger = { ...city, events: [...city.events, { year, label: "AI levy ended" }] };
  const oldText = told(old);
  assert.ok(oldText.includes("firms began funding the off-ramp"));
  assert.ok(!oldText.includes("keep more of what those machines earned"), oldText);
  assert.ok(!oldText.includes("ended the AI levy"), oldText);
});
