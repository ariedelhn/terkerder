// Balance runs for the AI-adoption mechanics. Run: node --experimental-strip-types scripts/dev/balance-ai.ts [years]
import {
  advance,
  openingState,
  serviceOutlook,
  setResearch,
  stagePower,
  stageService,
  setIndustryAutomationStance,
  setPublicModernization,
  setUtilityAutopilot,
  asUtilitiesAuto,
  crewsSummary,
  plantJobs,
  PRIVATE_INDUSTRY_IDS,
  PUBLIC_INDUSTRY_IDS,
  SECTORS,
  jobsGap,
  housingPressure,
  MEGA_DEFS,
  asMega,
  canStageCrews,
  megaSpec,
  megaUnlocked,
  stageMega,
  type MegaId,
  type Ledger,
  type Policies,
} from "../../src/lib/sim/engine.ts";
import { kindUnlocked, RESEARCH_IDS, researchStatus, stageRoom } from "../../src/lib/sim/energy.ts";

type Plan = {
  name: string;
  build: boolean;
  each: (s: Ledger) => Ledger;
};

function setPol(s: Ledger, patch: Partial<Policies> & Record<string, unknown>): Ledger {
  return { ...s, policies: { ...s.policies, ...patch } as Policies };
}

function keepUp(s: Ledger, auto: boolean): Ledger {
  let state = s;
  const pilot = asUtilitiesAuto(state.utilitiesAuto);
  for (const id of ["power", "water", "waste"] as const) {
    // A live autopilot plans this utility's builds itself.
    if (pilot[id].phase === "on") continue;
    const out = serviceOutlook(state, id);
    const plannedCover =
      out.nextDemand > 0 ? (out.capacity + (out.pipelineCapacity ?? 0)) / out.nextDemand : 1;
    if (plannedCover >= 1.08) continue;
    if (id === "power") {
      const e = state.energy;
      // When cover is already tight and solar is unlocked, use 1-year solar for fast relief.
      const urgent = out.nextCover < 1.0 && kindUnlocked(e, "solar");
      const kind =
        !urgent && kindUnlocked(e, "tidal") && stageRoom(e, "tidal") > 0
          ? "tidal"
          : kindUnlocked(e, "solar")
            ? "solar"
            : "oil";
      state = stagePower(state, kind, auto ? "auto" : "crew");
      if (kind === "solar" && plannedCover < 0.98) state = stagePower(state, kind, auto ? "auto" : "crew");
    } else {
      state = stageService(state, id, auto ? "auto" : "crew");
    }
  }
  if (!state.energy.active) {
    const next = RESEARCH_IDS.find((id) => researchStatus(state.energy, id) === "open");
    if (next) state = setResearch(state, next);
  }
  return state;
}

/** What a careful player does with the budget: raise tax when the reserve runs thin, ease it when flush. */
function fiscal(s: Ledger): Ledger {
  const net = s.taxRevenue - s.spending;
  // Raise the wealthy bracket first (least anger), then the middle class; ease the middle class first.
  if (s.treasury < 120_000_000 && net < 0) {
    if (s.policies.taxRich !== "high") return setPol(s, { taxRich: s.policies.taxRich === "low" ? "mid" : "high" });
    if (s.policies.tax !== "high") return setPol(s, { tax: s.policies.tax === "low" ? "mid" : "high" });
    if (s.policies.taxHeavy !== "high") return setPol(s, { taxHeavy: "high" });
  }
  if (s.treasury > 700_000_000 && net > 0) {
    if (s.policies.tax === "high") return setPol(s, { tax: "mid" });
    if (s.policies.taxRich === "high") return setPol(s, { taxRich: "mid" });
  }
  return s;
}

const ALL_LOW = { tax: "low", taxRich: "low", taxPoor: "low" } as const;
const ALL_HIGH = { tax: "high", taxRich: "high", taxPoor: "high" } as const;

type PrivateStance = "tax" | "neutral" | "subsidize";
type PublicStance = "hold" | "modernize";

/** Set every private industry to one stance. */
function privateAll(s: Ledger, stance: PrivateStance): Ledger {
  let state = s;
  for (const id of PRIVATE_INDUSTRY_IDS) state = setIndustryAutomationStance(state, id, stance);
  return state;
}

/** Set every city service to Hold or Modernize. */
function civicAll(s: Ledger, stance: PublicStance): Ledger {
  let state = s;
  for (const id of PUBLIC_INDUSTRY_IDS) state = setPublicModernization(state, id, stance);
  return state;
}

/** Old toggle plans, mapped to the new levers: private industries subsidized, city services modernized. */
function techOn(s: Ledger, ids: string[]): Ledger {
  let state = s;
  for (const id of ids) {
    if ((PUBLIC_INDUSTRY_IDS as readonly string[]).includes(id))
      state = setPublicModernization(state, id as never, "modernize");
    else state = setIndustryAutomationStance(state, id as never, "subsidize");
  }
  return state;
}

const ALL = SECTORS.map((t) => t.id as string);

const plans: Plan[] = [
  {
    name: "careful",
    build: true,
    each: (s) => {
      let st = s;
      if (s.year === 3) st = setPol(st, { retrain: true, publicHiring: "some", aiLevy: true });
      if (s.unemployment > 0.085 && !st.policies.stipend) st = setPol(st, { stipend: true });
      if (s.unemployment < 0.06 && st.policies.stipend) st = setPol(st, { stipend: false });
      st = fiscal(st);
      return keepUp(st, false);
    },
  },
  {
    name: "careful+react",
    build: true,
    each: (s) => {
      let st = s;
      if (s.year === 3) st = setPol(st, { retrain: true, publicHiring: "some", aiLevy: true });
      if (s.unemployment > 0.085 && !st.policies.stipend) st = setPol(st, { stipend: true });
      if (s.unemployment < 0.06 && st.policies.stipend) st = setPol(st, { stipend: false });
      // Strong police only while a wave is on; normal once it ends.
      st = setPol(st, { police: s.unrest.wave != null ? "strong" : "normal" });
      // When the books keep sinking into debt, drop the optional programs before the protests start.
      const sinking = s.debt > 150_000_000 && s.taxRevenue < s.spending;
      if (sinking) st = setPol(st, { publicHiring: "off", retrain: false });
      else if (s.debt === 0 && s.treasury > 300_000_000 && s.year > 3) st = setPol(st, { publicHiring: "some", retrain: true });
      st = fiscal(st);
      return keepUp(st, false);
    },
  },
  {
    name: "moderate",
    build: true,
    each: (s) => {
      let st = s;
      if (s.year === 3) st = setPol(st, { retrain: true });
      if (s.year === 10) st = techOn(st, ["food", "transport", "services"]);
      if (s.year === 12) st = setPol(st, { stipend: true, publicHiring: "some" });
      return keepUp(st, s.year > 15);
    },
  },
  {
    name: "alan",
    build: true,
    each: (s) => {
      let st = s;
      if (s.year === 3) st = techOn(st, ["transport", "food"]);
      if (s.year === 5) st = setPol(techOn(st, ["services", "energy", "housing"]), { stipend: true });
      if (s.year === 8) st = techOn(st, ["government", "office"]);
      if (s.year === 12) st = techOn(st, ALL.filter((id) => id !== "education"));
      if (s.year === 20) st = techOn(st, ALL);
      if (s.year === 30) st = setPol(st, { ...ALL_LOW, gates: "open" });
      return keepUp(st, true);
    },
  },
  {
    name: "alan+share",
    build: true,
    each: (s) => {
      let st = s;
      if (s.year === 3) st = setPol(techOn(st, ["transport", "food"]), { retrain: true });
      if (s.year === 5) st = setPol(techOn(st, ["services", "energy", "housing"]), { stipend: true, publicHiring: "big" });
      if (s.year === 8) st = setPol(techOn(st, ["government", "office"]), { ownership: "citizens" });
      if (s.year === 12) st = techOn(st, ALL.filter((id) => id !== "education"));
      if (s.year === 20) st = techOn(st, ALL);
      if (s.year === 30) st = setPol(st, { ...ALL_LOW, gates: "open" });
      return keepUp(st, true);
    },
  },
  {
    name: "alan+dividend",
    build: true,
    each: (s) => {
      let st = s;
      if (s.year === 3) st = techOn(st, ["transport", "food"]);
      if (s.year === 5) st = setPol(techOn(st, ["services", "energy", "housing"]), { stipend: true, dividend: true });
      if (s.year === 8) st = techOn(st, ["government", "office"]);
      if (s.year === 12) st = techOn(st, ALL.filter((id) => id !== "education"));
      if (s.year === 20) st = techOn(st, ALL);
      if (s.year === 30) st = setPol(st, { ...ALL_LOW, gates: "open" });
      return keepUp(st, true);
    },
  },
  {
    // Alan's current game: staffed plants, little automation, open borders, and reacting to trouble.
    name: "open-borders",
    build: true,
    each: (s) => {
      let st = s;
      if (s.year === 3) st = setPol(st, { gates: "open", retrain: true });
      if (s.unemployment > 0.085 && !st.policies.stipend) st = setPol(st, { stipend: true });
      if (s.unemployment < 0.06 && st.policies.stipend) st = setPol(st, { stipend: false });
      st = setPol(st, { police: s.unrest.wave != null ? "strong" : "normal" });
      st = fiscal(st);
      return keepUp(st, false);
    },
  },
  {
    // Max borders and high taxes on everyone in year 1, the full program stack, and no home building.
    name: "left-wing-naive",
    build: true,
    each: (s) => {
      let st = s;
      if (s.year === 1) st = setPol(st, { ...ALL_HIGH, taxHeavy: "high", gates: "open", aiLevy: true });
      if (s.year === 3) st = setPol(st, { stipend: true, works: true });
      if (s.year === 5) st = setPol(st, { retrain: true, publicHiring: "big", wageFloor: true });
      st = setPol(st, { police: s.unrest.wave != null ? "strong" : "normal" });
      return keepUp(st, false);
    },
  },
  {
    // The same goals, paced: homes first, gates next, the wealthy and polluters taxed before the middle class.
    name: "left-wing",
    build: true,
    each: (s) => {
      let st = setPol(s, { aiLevy: true });
      if (s.year === 1) st = setPol(st, { homebuild: "big" });
      if (s.year === 2) st = setPol(st, { gates: "open" });
      if (s.year === 3) st = setPol(st, { taxRich: "high", stipend: true });
      if (s.year === 5) st = setPol(st, { taxHeavy: "high", works: true });
      if (s.year === 7) st = setPol(st, { retrain: true, publicHiring: "big" });
      if (s.year === 9) st = setPol(st, { tax: "high", wageFloor: true });
      // Ease home building once homes have room again; restart it when they fill.
      const pressure = housingPressure(s);
      if (s.year > 3 && pressure < 0.97 && (s.migration.price ?? 100) < 108) st = setPol(st, { homebuild: "some" });
      if (s.year > 3 && (pressure > 0.995 || (s.migration.price ?? 100) > 115)) st = setPol(st, { homebuild: "big" });
      st = setPol(st, { police: s.unrest.wave != null ? "strong" : "normal" });
      return keepUp(st, false);
    },
  },
  { name: "open-borders-nothing", build: true, each: (s) => keepUp(s.year === 3 ? setPol(s, { gates: "open" }) : s, false) },
  { name: "firms-nothing", build: false, each: (s) => s },
  { name: "firms-nothing+build", build: true, each: (s) => keepUp(s, false) },
  {
    // Automate fast with zero income support (no stipend, no dividend, no retraining).
    name: "auto-fast-none",
    build: true,
    each: (s) => {
      let st = s;
      if (s.year === 3) st = techOn(st, ["transport", "food", "office"]);
      if (s.year === 6) st = techOn(st, ["services", "energy", "housing"]);
      if (s.year === 10) st = techOn(st, ALL);
      return keepUp(st, true);
    },
  },
  {
    // Same fast automation, but with income replaced (stipend + dividend + citizen ownership).
    name: "auto-fast-income",
    build: true,
    each: (s) => {
      let st = s;
      if (s.year === 3)
        st = setPol(techOn(st, ["transport", "food", "office"]), {
          stipend: true,
          dividend: true,
          ownership: "citizens",
          retrain: true,
        });
      if (s.year === 6) st = techOn(st, ["services", "energy", "housing"]);
      if (s.year === 10) st = techOn(st, ALL);
      if (s.year === 20) st = setPol(st, { worksOffice: "expanded" });
      return keepUp(st, true);
    },
  },
  {
    // Build utopia by year 40, then cut taxes low, open gates, and staff plants to attract people.
    name: "utopia-growth",
    build: true,
    each: (s) => {
      let st = s;
      if (s.year === 3)
        st = setPol(techOn(st, ["transport", "food"]), {
          retrain: true,
          stipend: true,
          publicHiring: "big",
        });
      if (s.year === 8)
        st = setPol(techOn(st, ["services", "energy", "housing", "office"]), {
          ownership: "citizens",
          dividend: true,
          worksOffice: "expanded",
        });
      if (s.year === 15) st = techOn(st, ALL);
      if (s.year === 40)
        st = setPol(st, {
          ...ALL_LOW,
          taxHeavy: "low",
          taxCommerce: "low",
          taxTech: "low",
          gates: "open",
          homebuild: "big",
          works: true,
          worksOffice: "major",
        });
      // After year 50, build staffed plants to offer jobs & attract newcomers even though city is automated.
      return keepUp(st, s.year < 50);
    },
  },
];

/** careful+react budget and safety net, reused by the stance comparison plans. */
function carefulReact(s: Ledger): Ledger {
  let st = s;
  if (s.year === 3) st = setPol(st, { retrain: true, publicHiring: "some", aiLevy: true });
  if (s.unemployment > 0.085 && !st.policies.stipend) st = setPol(st, { stipend: true });
  if (s.unemployment < 0.06 && st.policies.stipend) st = setPol(st, { stipend: false });
  st = setPol(st, { police: s.unrest.wave != null ? "strong" : "normal" });
  const sinking = s.debt > 150_000_000 && s.taxRevenue < s.spending;
  if (sinking) st = setPol(st, { publicHiring: "off", retrain: false });
  else if (s.debt === 0 && s.treasury > 300_000_000 && s.year > 3) st = setPol(st, { publicHiring: "some", retrain: true });
  st = fiscal(st);
  return keepUp(st, false);
}

const stancePlans: Plan[] = [
  { name: "stance-careful+react", build: true, each: (s) => carefulReact(s) },
  {
    // Tax every private industry from year 3; city services stay on Hold.
    name: "stance-tax-slowdown",
    build: true,
    each: (s) => carefulReact(s.year >= 3 ? privateAll(s, "tax") : s),
  },
  {
    // Subsidize every private industry from year 3, with retraining, stipend and dividend as the safety net.
    name: "stance-subsidize-net",
    build: true,
    each: (s) => {
      let st = s;
      if (s.year >= 3) {
        st = privateAll(st, "subsidize");
        st = setPol(st, { retrain: true });
      }
      if (s.unemployment > 0.085 && !st.policies.stipend) st = setPol(st, { stipend: true });
      // A dividend paid before machines earn much just borrows; start it once machine profit can carry it.
      if (s.year >= 15 && s.profit > 1_000_000_000 && !st.policies.dividend) st = setPol(st, { dividend: true });
      st = setPol(st, { police: s.unrest.wave != null ? "strong" : "normal" });
      st = fiscal(st);
      return keepUp(st, false);
    },
  },
  {
    // Subsidize fast with no safety net at all.
    name: "stance-subsidize-none",
    build: true,
    each: (s) => keepUp(s.year >= 3 ? privateAll(s, "subsidize") : s, false),
  },
  {
    // Hands off: Neutral everywhere, city services on Hold, no income support.
    name: "stance-neutral-nothing",
    build: true,
    each: (s) => keepUp(s, false),
  },
  {
    // Well-managed utopia: citizen ownership, dividend, retraining, stipend, open gates later; private Neutral, city Hold.
    name: "stance-utopia-hold",
    build: true,
    each: (s) => {
      let st = s;
      if (s.year === 3) st = setPol(st, { retrain: true, stipend: true, publicHiring: "some" });
      if (s.year === 8) st = setPol(st, { ownership: "citizens" });
      // Pay the dividend once machine profit is large enough to fund it.
      if (s.year >= 15 && s.profit > 1_000_000_000 && !st.policies.dividend) st = setPol(st, { dividend: true });
      if (s.year === 40) st = setPol(st, { gates: "open", homebuild: "big" });
      st = setPol(st, { police: s.unrest.wave != null ? "strong" : "normal" });
      // Keep the books balanced: raise taxes while in debt, ease them only when the reserve is flush.
      st = fiscal(st);
      if (s.debt > 0 && st.policies.tax !== "high") st = setPol(st, { tax: st.policies.tax === "low" ? "mid" : "high" });
      return keepUp(st, false);
    },
  },
  {
    // Same utopia plan, but the city modernizes its own services from year 10.
    name: "stance-utopia-modernize",
    build: true,
    each: (s) => {
      let st = s.year >= 10 ? civicAll(s, "modernize") : s;
      if (s.year === 3) st = setPol(st, { retrain: true, stipend: true, publicHiring: "some" });
      if (s.year === 8) st = setPol(st, { ownership: "citizens" });
      // Pay the dividend once machine profit is large enough to fund it.
      if (s.year >= 15 && s.profit > 1_000_000_000 && !st.policies.dividend) st = setPol(st, { dividend: true });
      if (s.year === 40) st = setPol(st, { gates: "open", homebuild: "big" });
      st = setPol(st, { police: s.unrest.wave != null ? "strong" : "normal" });
      // Keep the books balanced: raise taxes while in debt, ease them only when the reserve is flush.
      st = fiscal(st);
      if (s.debt > 0 && st.policies.tax !== "high") st = setPol(st, { tax: st.policies.tax === "low" ? "mid" : "high" });
      return keepUp(st, false);
    },
  },
  {
    // careful+react, city services modernized from year 10.
    name: "stance-careful-modernize",
    build: true,
    each: (s) => carefulReact(s.year >= 10 ? civicAll(s, "modernize") : s),
  },
];
plans.push(...stancePlans);

type ServiceId = "power" | "water" | "waste";

/** Switch the chosen utilities' autopilot on once the city reaches fromYear. */
function pilotFrom(s: Ledger, ids: readonly ServiceId[], fromYear: number): Ledger {
  if (s.year < fromYear) return s;
  let st = s;
  for (const id of ids) st = setUtilityAutopilot(st, id, true);
  return st;
}

const utopiaHold = stancePlans.find((p) => p.name === "stance-utopia-hold")!.each;
const pilotPlans: Plan[] = [];
for (const [base, each] of [
  ["careful", carefulReact],
  ["utopia", utopiaHold],
] as const) {
  for (const from of [18, 45]) {
    const tag = from === 18 ? "mid" : "late";
    pilotPlans.push({ name: "pilot-" + base + "-manual-" + tag, build: true, each: (s) => each(s) });
    pilotPlans.push({
      name: "pilot-" + base + "-ww-" + tag,
      build: true,
      each: (s) => each(pilotFrom(s, ["water", "waste"], from)),
    });
    pilotPlans.push({
      name: "pilot-" + base + "-all-" + tag,
      build: true,
      each: (s) => each(pilotFrom(s, ["power", "water", "waste"], from)),
    });
  }
}
plans.push(...pilotPlans);
const pilotNames = new Set(pilotPlans.map((p) => p.name));

const years = Number(process.argv[2] ?? 50);
const verbose = process.argv.includes("-v");
const milestones = process.argv.includes("--milestones");
const marks = [10, 25, 50, 100, 150];
const curvePlans = new Set(stancePlans.map((p) => p.name));
const curveMarks = [1, 10, 20, 30, 50, 75, 100, 150];
for (const plan of plans) {
  let s = openingState();
  const rows: Ledger[] = [];
  for (let y = 1; y < years; y += 1) {
    s = plan.each(s);
    s = advance(s);
    rows.push(s);
    if (verbose && (s.year % 5 === 0)) {
      const a = s.jobs;
      const gap = jobsGap(s.history);
      console.log(
        `  ${plan.name} y${s.year} u=${(s.unemployment * 100).toFixed(1)} yu=${((a.youthUnemployment ?? 0) * 100).toFixed(1)} stab=${s.stability} rsv=${(s.treasury / 1e6).toFixed(0)}m debt=${(s.debt / 1e6).toFixed(0)}m infl=${(s.inflation * 100).toFixed(1)} cpi=${Math.round(s.priceIndex)} pop=${s.population} ai=${a.aiJobs} frz=${a.frozen} pub=${a.publicJobs} desk=${a.officeJobless} down=${a.downshift} gap=${gap?.gap} el=${gap?.elasticity.toFixed(2)} office=${(s.ai.adoption.office*100).toFixed(0)}%`,
      );
    }
  }
  if (milestones && curvePlans.has(plan.name) && rows.length > 0) {
    const opening = openingState().history[0];
    console.log("  per industry, expected/actual jobs · output · automation (year: exp/act · out · auto):");
    for (let i = 0; i < SECTORS.length; i += 1) {
      const parts = curveMarks
        .filter((m) => m <= years)
        .map((m) => {
          const mark = m === 1 ? opening : rows.find((r) => r.year === m)?.history.at(-1);
          const row = mark?.industries?.[i];
          return row
            ? `${m}: ${row[0]}/${row[1]} · ${Math.round(row[2] / 1e6)}m · ${Math.round(row[3] * 100)}%`
            : `${m}: -`;
        });
      console.log(`    ${SECTORS[i]!.id.padEnd(11)} ${parts.join("  |  ")}`);
    }
    const money = rows.filter((r) => curveMarks.includes(r.year));
    console.log(
      "  automation money: " +
        money
          .map(
            (r) =>
              `${r.year}: tax +${((r.automationTax ?? 0) / 1e6).toFixed(1)}m, subsidies -${((r.spend.automationSubsidies ?? 0) / 1e6).toFixed(1)}m, cpi ${Math.round(r.priceIndex)}`,
          )
          .join("  |  "),
    );
  }
  if (pilotNames.has(plan.name) && rows.length > 0) {
    const last = rows[rows.length - 1]!;
    const short = (id: ServiceId) => rows.filter((r) => (r.covers?.[id] ?? 1) < 1 - 1e-9).length;
    const shortAfter = (id: ServiceId, from: number) =>
      rows.filter((r) => r.year > from && (r.covers?.[id] ?? 1) < 1 - 1e-9).length;
    const minCover = (id: ServiceId) => Math.min(...rows.map((r) => r.covers?.[id] ?? 1));
    const pilotSpend = rows.reduce((a, r) => a + (r.spend.utilitiesAuto ?? 0), 0);
    const from = plan.name.endsWith("mid") ? 18 : 45;
    const live = rows.find((r) => {
      const b = asUtilitiesAuto(r.utilitiesAuto);
      return b.water.phase === "on" || b.power.phase === "on" || b.waste.phase === "on";
    });
    const before = live ? rows.find((r) => r.year === live.year - 1) : undefined;
    const paused = rows.filter((r) => {
      const b = asUtilitiesAuto(r.utilitiesAuto);
      return [b.power, b.water, b.waste].some((x) => x.paused != null);
    }).length;
    const crewShort = rows.filter((r) => {
      const b = asUtilitiesAuto(r.utilitiesAuto);
      return [b.power, b.water, b.waste].some((x) => x.paused === "crews");
    }).length;
    const overCrews = rows.filter((r) => crewsSummary(r).over > 0).length;
    const jobs = (r: Ledger) => ({
      power: plantJobs("power", r.works.power, r.energy),
      water: plantJobs("water", r.works.water),
      waste: plantJobs("waste", r.works.waste),
    });
    const stab = rows.map((r) => r.stability);
    const waves = rows.filter((r) => r.unrest.wave && r.unrest.wave.started === r.year).length;
    const jb = before ? jobs(before) : null;
    const ja = live ? jobs(live) : null;
    console.log(
      plan.name.padEnd(26) + " stab avg " + (stab.reduce((a, b) => a + b, 0) / stab.length).toFixed(1) + " min " + Math.min(...stab) + " end " + last.stability +
        " | u end " + (last.unemployment * 100).toFixed(1) + "% max " + (Math.max(...rows.map((r) => r.unemployment)) * 100).toFixed(1) + "%" +
        " | pop " + last.population + " | rsv " + (last.treasury / 1e6).toFixed(0) + "m debt " + (last.debt / 1e6).toFixed(0) + "m | waves " + waves +
        " | short yrs P/W/Wa " + short("power") + "/" + short("water") + "/" + short("waste") + " (after y" + from + ": " + shortAfter("power", from) + "/" + shortAfter("water", from) + "/" + shortAfter("waste", from) + ")" +
        " | min cover P/W/Wa " + (minCover("power") * 100).toFixed(0) + "/" + (minCover("water") * 100).toFixed(0) + "/" + (minCover("waste") * 100).toFixed(0) + "%" +
        " | pilot spend " + (pilotSpend / 1e6).toFixed(0) + "m | paused yrs " + paused + " (crews " + crewShort + ") | yrs over crews " + overCrews +
        (live && before && jb && ja
          ? " | live y" + live.year + ": u " + (before.unemployment * 100).toFixed(1) + "->" + (live.unemployment * 100).toFixed(1) + "% stab " + before.stability + "->" + live.stability + " plant jobs P " + jb.power + "->" + ja.power + " W " + jb.water + "->" + ja.water + " Wa " + jb.waste + "->" + ja.waste
          : "") +
        " | end plant jobs P/W/Wa " + jobs(last).power + "/" + jobs(last).water + "/" + jobs(last).waste,
    );
    if (milestones) {
      for (const m of marks) {
        const r = rows.find((x) => x.year === m);
        if (!r) continue;
        const b = asUtilitiesAuto(r.utilitiesAuto);
        console.log(
          "    y" + String(m).padEnd(3) + " stab " + String(r.stability).padStart(3) + " u " + (r.unemployment * 100).toFixed(1).padStart(4) + "% pop " + String(r.population).padStart(7) + " rsv " + (r.treasury / 1e6).toFixed(0).padStart(7) + "m" +
            " cover P/W/Wa " + Math.round((r.covers?.power ?? 1) * 100) + "/" + Math.round((r.covers?.water ?? 1) * 100) + "/" + Math.round((r.covers?.waste ?? 1) * 100) + "%" +
            " pilot " + b.power.phase[0] + b.water.phase[0] + b.waste.phase[0] + " spend " + ((r.spend.utilitiesAuto ?? 0) / 1e6).toFixed(1) + "m cpi " + Math.round(r.priceIndex) + " crews " + crewsSummary(r).used + "/" + crewsSummary(r).available,
        );
      }
    }
    continue;
  }
  const stab = rows.map((r) => r.stability);
  const avg = stab.reduce((a, b) => a + b, 0) / stab.length;
  const last = rows[rows.length - 1]!;
  const youth = rows.map((r) => r.jobs.youthUnemployment);
  const gapNow = jobsGap(last.history);
  const maxInfl = Math.max(...rows.map((r) => r.inflation));
  const avgInfl = rows.reduce((a, r) => a + r.inflation, 0) / rows.length;
  const maxU = Math.max(...rows.map((r) => r.unemployment));
  const waves = rows.filter((r) => r.unrest.wave && r.unrest.wave.started === r.year).length;
  const crowd = Math.max(...rows.map((r) => housingPressure(r)));
  const priceMax = Math.max(...rows.map((r) => r.migration.price ?? 100));
  const first10 = rows.slice(0, 10).map((r) => r.stability);
  if (milestones) {
    console.log(`
=== ${plan.name} (to year ${years}) ===`);
    for (const m of marks) {
      const idx = rows.findIndex((r) => r.year === m);
      if (idx < 0) continue;
      const r = rows[idx]!;
      const prevPop = idx > 0 ? rows[idx - 1]!.population : 72_000;
      const netMig = Math.round(r.population - prevPop - prevPop * 0.0035);
      const wSoFar = rows.slice(0, idx + 1).filter((x) => x.unrest.wave && x.unrest.wave.started === x.year).length;
      console.log(
        `  y${String(m).padEnd(3)} | stab ${String(r.stability).padStart(3)} | u ${(r.unemployment * 100).toFixed(1).padStart(4)}% | realWage ${String(Math.round(r.realWage)).padStart(6)} | waves ${String(wSoFar).padStart(2)} | pop ${String(r.population).padStart(7)} | netMig ${(netMig >= 0 ? "+" : "") + netMig} | rsv ${(r.treasury / 1e6).toFixed(0)}m`,
      );
    }
  } else {
    console.log(
      `${plan.name.padEnd(20)} stab avg ${avg.toFixed(1)} min ${Math.min(...stab)} end ${last.stability} | u end ${(last.unemployment * 100).toFixed(1)}% max ${(maxU * 100).toFixed(1)}% youth end ${(last.jobs.youthUnemployment * 100).toFixed(1)}% max ${(Math.max(...youth) * 100).toFixed(1)}% | gap ${gapNow?.gap ?? "-"} (${(((gapNow?.gap ?? 0) / last.laborForce) * 100).toFixed(1)}% LF) | rsv ${(last.treasury / 1e6).toFixed(0)}m debt ${(last.debt / 1e6).toFixed(0)}m | infl avg ${(avgInfl * 100).toFixed(1)}% max ${(maxInfl * 100).toFixed(1)}% cpi ${Math.round(last.priceIndex)} | pop ${last.population} | waves ${waves} | homes max ${(crowd * 100).toFixed(0)}% price max ${priceMax.toFixed(0)} | y1-10 ${first10.join(",")}`,
    );
  }
}


/** Sensible late-game mega-building planner: stages unlocked megas only when affordable and crews have headroom. */
function buildMegas(s: Ledger, order: readonly MegaId[] = ["fusion", "spire", "logistics", "arcology"]): Ledger {
  let st = s;
  const mega = asMega(st.mega);
  // Don't overlap two mega-buildings at once unless treasury is flush
  if (mega.active.length > 0 && st.treasury < 600_000_000) return st;
  const crews = crewsSummary(st);
  const hp = housingPressure(st);

  for (const id of order) {
    const def = MEGA_DEFS[id];
    const m = asMega(st.mega);
    if (m.built[id] >= def.cap) continue;
    if (m.active.some((p) => p.id === id)) continue;
    if (!megaUnlocked(id, st).unlocked) continue;
    const spec = megaSpec(id, st.techs);
    // Keep Build crews comfortably under overload (don't jam utilities)
    if (crews.used + spec.crews > crews.cap + 2) continue;
    if (!canStageCrews(st, spec.crews)) continue;
    // Fiscal discipline: require reserve >= 65% of total cost (or 150m floor) so we don't debt-spiral
    const minReserve = Math.max(150_000_000, Math.round(spec.totalCost * 0.65));
    if (st.treasury < minReserve) continue;
    // Need gates: don't overbuild Arcology when housing is already loose
    if (id === "arcology" && hp < 0.94 && m.built.arcology > 0) continue;
    // Don't build Spire if stability is already maxed and reserve is tight
    if (id === "spire" && st.stability >= 98 && st.treasury < 300_000_000) continue;

    st = stageMega(st, id);
    break;
  }
  return st;
}

function runMegaReport(years: number) {
  const baseByName = new Map(plans.map((p) => [p.name, p]));
  const megaPlans: Plan[] = [
    {
      name: "careful+megas",
      build: true,
      each: (st) => {
        let next = baseByName.get("careful")!.each(st);
        if (next.year >= 18 && next.policies.culture === "off") next = setPol(next, { culture: "some" });
        return buildMegas(next);
      },
    },
    {
      name: "alan+share+megas",
      build: true,
      each: (st) => {
        let next = baseByName.get("alan+share")!.each(st);
        if (next.year >= 18 && next.policies.culture === "off") next = setPol(next, { culture: "some" });
        return buildMegas(next);
      },
    },
    {
      name: "left-wing+megas",
      build: true,
      each: (st) => {
        let next = baseByName.get("left-wing")!.each(st);
        if (next.year >= 15 && next.policies.culture === "off") next = setPol(next, { culture: "some" });
        return buildMegas(next);
      },
    },
    {
      name: "utopia-growth+megas",
      build: true,
      each: (st) => {
        let next = baseByName.get("utopia-growth")!.each(st);
        if (next.year >= 15 && next.policies.culture === "off") next = setPol(next, { culture: "some" });
        return buildMegas(next);
      },
    },
  ];

  console.log("\n--- mega-buildings (late-game sensible builds) ---");
  for (const plan of megaPlans) {
    let st = openingState();
    let stabSum = 0;
    let stabMin = 100;
    let waves = 0;
    let maxU = 0;
    let maxHp = 0;
    let maxPrice = 0;
    let minPowerCov = 99;
    let lastWaveStart = -1;
    for (let y = 1; y <= years; y += 1) {
      st = plan.each(st);
      st = advance(st);
      stabSum += st.stability;
      if (st.stability < stabMin) stabMin = st.stability;
      if (st.unemployment > maxU) maxU = st.unemployment;
      const hp = housingPressure(st);
      if (hp > maxHp) maxHp = hp;
      const price = st.migration.price ?? 100;
      if (price > maxPrice) maxPrice = price;
      const pc = st.covers?.power ?? 1;
      if (pc < minPowerCov) minPowerCov = pc;
      const w = st.unrest?.wave;
      if (w && w.started !== lastWaveStart) {
        waves += 1;
        lastWaveStart = w.started;
      }
    }
    const m = asMega(st.mega).built;
    const megaTag = `megas A${m.arcology}/F${m.fusion}/L${m.logistics}/S${m.spire}`;
    console.log(
      `${plan.name.padEnd(20)} stab avg ${(stabSum / years).toFixed(1)} min ${stabMin} end ${st.stability} | u end ${(st.unemployment * 100).toFixed(1)}% max ${(maxU * 100).toFixed(1)}% | rsv ${Math.round(st.treasury / 1e6)}m debt ${Math.round(st.debt / 1e6)}m | pop ${st.population} | waves ${waves} | homes max ${Math.round(maxHp * 100)}% price max ${Math.round(maxPrice)} | minPwr ${Math.round(minPowerCov * 100)}% | ${megaTag}`,
    );
  }
}
runMegaReport(Number(process.argv[2]) || 50);
