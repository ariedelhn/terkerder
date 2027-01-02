import { asMega, megaSpireActive, megaUnlocked } from "./engine/mega-buildings.ts";
/**
 * Advisors who read the ledger and give one or two tips each. The historian looks back.
 * Every number in a tip comes from the ledger or the engine's own rules; nothing is invented.
 */
import { supportViewOf, OVERPAY_WARN_RATIO } from "./engine/cost-of-living.ts";
import {
  FIRM_AI,
  LEVY_TAKE,
  OFFRAMP_TAKE,
  dealOf,
  POLICE,
  SECTORS,
  PRIVATE_INDUSTRY_IDS,
  TECHS,
  UNREST_LINES,
  SERVICES,
  asPolice,
  crimeStabilityCeiling,
  asUtilitiesAuto,
  UTILITY_AUTOPILOT_RESERVE_FLOOR,
  DEBT_SERVICE_WARN_SHARE,
  DEBT_SERVICE_EARLY_SHARE,
  DEBT_SERVICE_RISING_SHARE,
  MAX_AUTO_LOANS,
  TAX_ANGER_FADE,
  asHomebuild,
  asCulture,
  CULTURE,
  ATTRACT_STABILITY_MIN,
  cultureCost,
  cultureYearOf,
  asShortYears,
  crewsSummary,
  crowdingPenalty,
  AUTO_BUILD_SPEED,
  BRACKET_LABEL,
  HOMEBUILD,
  homebuildCost,
  homebuildCrews,
  asHousingShortYears,
  housingBracketsOf,
  homePrice,
  housingPressure,
  rentPain,
  richTenure,
  taxBrackets,
  serviceOutlook,
  utilityShortPain,
  waveDamage,
  type Bracket,
  type HousingBrackets,
  type Ledger,
  type SectorId,
} from "./engine.ts";
import { owedYearlyRepayment } from "./engine/loans.ts";
import { RESEARCH, kindUnlocked, oilCount, oilShare, researchStatus } from "./energy.ts";
import { formatInt, formatMarks, formatPct, formatSignedPct } from "./format.ts";
import { policeCost } from "./events.ts";
import { HISTORIAN_NAME, HISTORIAN_ROLE, writeChronicle } from "./chronicle.ts";
import { demandOf, pct as demandPct, privateSoldShare, weakestPrivate } from "./demand-view.ts";
import { cutbackNote } from "./engine/cutback.ts";

export type AdvisorId = "stability" | "urban" | "robot" | "energy" | "treasury" | "historian";
export type AdvisorStatus = "calm" | "watch" | "alert";

export type Advisor = {
  id: AdvisorId;
  name: string;
  role: string;
  status: AdvisorStatus;
  tips: string[];
};

const pct0 = (n: number) => `${Math.round(n * 100)}%`;
const years = (n: number) => `${n} year${n === 1 ? "" : "s"}`;

/** Highest protest line below today's stability that has not already been crossed. Null if none is left. */
export function nextProtestLine(ledger: Pick<Ledger, "stability" | "unrest">): number | null {
  const fired = new Set(ledger.unrest?.fired ?? []);
  const line = UNREST_LINES.find((value) => value < ledger.stability && !fired.has(value));
  return line ?? null;
}

function worst(a: AdvisorStatus, b: AdvisorStatus): AdvisorStatus {
  const rank = { calm: 0, watch: 1, alert: 2 } as const;
  return rank[a] >= rank[b] ? a : b;
}

/** Badge tightness: Watch only at 75 or below and within 5 points of a protest line (or another moderate risk). Above 75 is always Stable, even if homes are tight. */
const STABLE_ABOVE = 75;
const WATCH_GAP = 5;
const ALERT_GAP = 3;

/** Warn when crime is high in absolute terms or high compared with its own earlier record. */
export function crimeWarningTip(ledger: Ledger): { text: string; status: AdvisorStatus } | null {
  const marks = ledger.history.filter((m) => typeof m.crime === "number" && m.year < ledger.year);
  const now = Math.round(typeof ledger.crime === "number" ? ledger.crime : 0);
  if (marks.length === 0 && now <= 22) return null;
  let earlierMax = 0;
  for (const m of marks) earlierMax = Math.max(earlierMax, m.crime as number);
  let since: number | null = null;
  for (let i = marks.length - 1; i >= 0; i--) {
    if ((marks[i]!.crime as number) >= now) {
      since = ledger.year - marks[i]!.year;
      break;
    }
  }
  const police = asPolice(ledger.policies.police);
  const record =
    since != null && since >= 5
      ? ` It has not been this high in ${since} years${earlierMax > 0 ? ` (earlier peak ${Math.round(earlierMax)})` : ""}.`
      : "";
  const lever =
    police === "strong"
      ? "Police are already Strong, so look at jobs, housing shortages, and utility shortfalls, which feed crime."
      : `Consider Strong police in Policy, and jobs, housing shortages, and utility shortfalls, which feed crime.`;
  if (now >= 40 || (now > 22 && record)) {
    return {
      text: `Crime is at ${now}, and above 22 it costs stability and caps it near ${crimeStabilityCeiling(now) ?? 100}.${record} ${lever} See the Crime chart in Charts.`,
      status: now >= 40 ? "alert" : "watch",
    };
  }
  if (now > 22) {
    return {
      text: `Crime is at ${now}, above the 22 line where it starts costing stability and capping it near ${crimeStabilityCeiling(now) ?? 100}.${record} ${lever} See the Crime chart in Charts.`,
      status: "watch",
    };
  }
  return null;
}

export function stabilityAdvice(ledger: Ledger): Advisor {
  const s = Math.round(ledger.stability);
  const unrest = ledger.unrest ?? { fired: [], cooldown: 0, wave: null, calmed: [] };
  const wave = unrest.wave && unrest.wave.yearsLeft > 0 ? unrest.wave : null;
  const police = asPolice(ledger.policies.police);
  const line = nextProtestLine(ledger);
  const gap = line == null ? null : Math.max(0, ledger.stability - line);
  const pressure = housingPressure(ledger);
  const youth = ledger.jobs?.youthUnemployment ?? 0;
  const tips: string[] = [];
  let status: AdvisorStatus = "calm";
  const canWorry = s <= STABLE_ABOVE;

  if (wave) {
    status = "alert";
    const dmg = waveDamage(wave, police);
    tips.push(
      `A protest wave set off at line ${wave.line} is still running: ${pct0(dmg.share)} of shop, office, freight, and building output is lost, with ${wave.yearsLeft} more year${wave.yearsLeft === 1 ? "" : "s"} to go.`,
    );
    if (police !== "strong") {
      const extra = policeCost("strong", ledger) - policeCost(police, ledger);
      tips.push(
        `Strong police would cut the damage by ${pct0(1 - POLICE.strong.damage / POLICE[police].damage)} and end it a year sooner, for ${formatMarks(extra)} more a year and a little goodwill.`,
      );
    }
  } else if (police === "strong") {
    const saved = policeCost("strong", ledger) - policeCost("normal", ledger);
    tips.push(
      `No wave is running. Strong police cost ${formatMarks(saved)} a year more than normal and wear on goodwill. Go back to normal until the next wave.`,
    );
    if (canWorry) status = worst(status, "watch");
  }

  if (line != null && gap != null) {
    if (canWorry) {
      if (gap <= ALERT_GAP && unrest.cooldown <= 0) status = worst(status, "alert");
      else if (gap <= WATCH_GAP) status = worst(status, "watch");
    }
    if (tips.length < 2) {
      if (s > STABLE_ABOVE) {
        tips.push(
          `Stability ${s}. The city is comfortable, well clear of the next protest line at ${line}.`,
        );
      } else if (unrest.cooldown > 0) {
        tips.push(
          `Stability ${s}. The next protest line is ${line}, ${Math.round(gap)} points away. The streets are tired: no new wave for ${years(unrest.cooldown)}.`,
        );
      } else {
        tips.push(
          `Stability ${s}. The next protest line is ${line}. A fall of ${Math.max(1, Math.ceil(gap))} points sets off a new wave.`,
        );
      }
    }
  }

  const price = homePrice(ledger);
  const rent = rentPain(price);
  if (rent > 0) {
    if (canWorry) status = worst(status, rent >= 3 ? "alert" : "watch");
    const building = asHomebuild(ledger.policies.homebuild);
    tips.push(
      `Home prices are at ${Math.round(price)}, against 100 in the census year. Rent pain costs ${rent.toFixed(1)} stability a year and brings protest lines closer. ${
        building === "big"
          ? "Big home building is running; it needs time to catch up."
          : building === "some"
            ? "Big home building or Site machines would catch up faster."
            : "City home building, or Site machines in Housing, would catch up."
      }`,
    );
  } else if (ledger.policies.gates === "open" && (ledger.migration?.openYears ?? 3) <= 2 && tips.length < 2) {
    tips.push(
      `The gates are open. For the first two years newcomers look for work before the hiring they bring arrives, so expect more jobless and a little strain.`,
    );
  }

  const outages = utilityShortPain(ledger.covers ?? { power: 1, water: 1, waste: 1 }, asShortYears(ledger.shortYears));
  if (outages.total > 0) {
    if (canWorry) status = worst(status, outages.total >= 8 ? "alert" : "watch");
    const bits: string[] = [];
    if (outages.power > 0) {
      bits.push(
        `rolling blackouts at ${pct0(ledger.covers.power)} power, costing ${outages.power.toFixed(1)} stability`,
      );
    }
    if (outages.water > 0) {
      bits.push(
        `water rationing at ${pct0(ledger.covers.water)} cover, hurting health and costing ${outages.water.toFixed(1)} stability`,
      );
    }
    if (outages.waste > 0) {
      bits.push(
        `garbage piling up at ${pct0(ledger.covers.waste)} waste cover, fouling streets and costing ${outages.waste.toFixed(1)} stability`,
      );
    }
    const last = bits.length > 1 ? bits.pop() : null;
    const list = last ? `${bits.join("; ")}, and ${last}` : bits[0];
    tips.push(
      `${list![0]!.toUpperCase()}${list!.slice(1)}. The longer it lasts, the worse it gets. Stage a plant in City.`,
    );
  }

  if (pressure > 1) {
    if (canWorry) status = worst(status, pressure > 1.03 ? "alert" : "watch");
    const drag = crowdingPenalty(pressure).toFixed(1);
    tips.push(
      pressure <= 1.03 || s > STABLE_ABOVE
        ? `Homes are a little tight: ${pct0(pressure)} of what the city's homes hold, a small drag of ${drag} stability a year. Public works or Site machines would ease that.`
        : `Homes are overfull: ${pct0(pressure)} of what the city's homes hold, costing ${drag} stability a year. Public works or Site machines build homes faster.`,
    );
  }
  if (youth > 0.2) {
    if (canWorry) status = worst(status, youth > 0.3 ? "alert" : "watch");
    tips.push(
      `Youth unemployment is ${formatPct(youth)}. Young people with nothing to do are the first in the streets. Public hiring or retraining gives them work.`,
    );
  }
  if (s < 50) status = worst(status, s < 35 ? "alert" : "watch");
  const megaS = asMega(ledger.mega);
  if (megaS.built.spire > 0) {
    if (megaSpireActive(megaS, ledger.policies, ledger.events.some((e) => e.label.toLowerCase().includes("austerity")))) {
      if (tips.length < 2) tips.push("The Civic Commons Spire is live: +1.2 stability/yr, 20% softer protests, and 600 public jobs.");
    } else {
      tips.unshift("Civic Commons Spire is dark (Culture & Leisure off or austerity): no stability boost, still paying half upkeep.");
    }
  }
  const crimeTip = crimeWarningTip(ledger);
  if (crimeTip) {
    tips.unshift(crimeTip.text);
    status = worst(status, crimeTip.status);
  }
  if (tips.length === 0) {
    tips.push(`Stability ${s}. No protest line is close and homes have room. Keep it that way.`);
  }
  return {
    id: "stability",
    name: "Marisol Reyes",
    role: "Stability chief",
    status,
    tips: tips.slice(0, 2),
  };
}

export function robotAdvice(ledger: Ledger): Advisor {
  const tips: string[] = [];
  let status: AdvisorStatus = "calm";
  const adoption = ledger.ai?.adoption ?? ({} as Record<SectorId, number>);

  const aiJobs = ledger.jobs?.aiJobs ?? 0;
  const frozen = ledger.jobs?.frozen ?? 0;
  const deal = dealOf(ledger.policies);
  const furthest = SECTORS.map((sector) => ({ sector, share: adoption[sector.id] ?? 0 }))
    .filter((row) => row.share > 0.001)
    .sort((a, b) => b.share - a.share)[0];

  if (furthest) {
    const ceiling = FIRM_AI[furthest.sector.id].ceiling;
    tips.push(
      `Beep. Firms have handed ${pct0(furthest.share)} of ${furthest.sector.name.toLowerCase().replace(/ work$/, "")} jobs to my cousins, out of a ${pct0(ceiling)} ceiling. City-wide: ${formatInt(aiJobs)} jobs, ${formatInt(frozen)} not refilled this year.`,
    );
    if (aiJobs > ledger.laborForce * 0.08) status = "alert";
    else if (furthest.share > 0.1 || frozen > ledger.laborForce * 0.01) status = "watch";
  }

  if (deal === "levy") {
    tips.push(
      `AI levy: ON. Firms adopt at half speed and the city takes ${pct0(LEVY_TAKE)} more of machine profit${ledger.profit > 0 ? ` (machine profit ${formatMarks(ledger.profit)})` : ""}. Calculated: slower, safer.`,
    );
  } else if (deal === "offramp") {
    tips.push(
      `Off-ramp: ON. Firms keep full speed and pay ${pct0(OFFRAMP_TAKE)} of machine profit into retraining and a dividend. Not from the reserve.`,
    );
  } else {
    tips.push(
      `AI levy: OFF. Hands off: firms adopt at full speed and keep the profit. The levy halves that pace. The off-ramp makes them pay ${pct0(OFFRAMP_TAKE)} of the profit instead.`,
    );
    if (furthest && furthest.share > 0.05) status = worst(status, "watch");
  }

  // Private industries still mostly done by people, where a subsidy would speed automation.
  const book = ledger.industry;
  const manual = TECHS.filter((tech) =>
    book
      ? (PRIVATE_INDUSTRY_IDS as readonly string[]).includes(tech.sectorId) &&
        (book.adoption[tech.sectorId] ?? 0) < 0.1 &&
        book.stance[tech.sectorId as keyof typeof book.stance] !== "subsidize"
      : !ledger.techs[tech.id]?.on,
  )
    .map((tech) => ({ tech, snap: ledger.sectors.find((row) => row.id === tech.sectorId) }))
    .filter((row) => row.snap && row.snap.employed > 0)
    .sort((a, b) => b.snap!.employed - a.snap!.employed)[0];
  const automated = book
    ? SECTORS.filter((sector) => (book.deep[sector.id] ?? 0) > 0.01)
    : TECHS.filter((tech) => ledger.techs[tech.id]?.on);
  if (automated.length > 0 && ledger.unemployment > 0.1) {
    status = worst(status, ledger.unemployment > 0.15 ? "alert" : "watch");
    tips.push(
      `${automated.length} sector${automated.length === 1 ? "" : "s"} automated and unemployment is ${formatPct(ledger.unemployment)}. Each machine makes ten times the goods, but the humans it replaced need retraining or a dividend.`,
    );
  } else if (manual) {
    const name = SECTORS.find((s) => s.id === manual.tech.sectorId)!.name;
    tips.push(
      book
        ? `Most human labor: ${name.toLowerCase()}, ${formatInt(manual.snap!.employed)} people. Firms will bring AI there on their own; subsidizing speeds it up, taxing slows it and earns revenue. Displaced crews need new jobs first.`
        : `Most human labor: ${name.toLowerCase()}, ${formatInt(manual.snap!.employed)} people. ${manual.tech.name} would hand it to machines at ten times the goods. Those crews would need new jobs first.`,
    );
  }

  if (ledger.hasClosedYear && ledger.demand) {
    const book = demandOf(ledger);
    const sold = privateSoldShare(book);
    const weak = weakestPrivate(book, 0.9);
    if (sold < 0.95 || weak) {
      const where = weak ? " Weakest: " + weak.name.toLowerCase() + ", " + demandPct(weak.soldShare) + " sold." : "";
      tips.unshift(
        "Beep. My cousins made more than buyers took: firms earned " + demandPct(sold) + " of private output value." + where + " Unsold goods are not profit. Shoppers need income, or the surplus needs a buyer.",
      );
      const cut = cutbackNote(ledger.cutback);
      if (cut) {
        tips.unshift("Beep. " + cut);
        status = worst(status, "watch");
      }
      status = worst(status, sold < 0.75 ? "alert" : "watch");
    }
  }

  const megaB = asMega(ledger.mega);
  if (megaB.built.logistics > 0) {
    const anyCut = Object.values(ledger.cutback ?? {}).some((c) => (c?.idle ?? 0) > 0.05);
    if (anyCut) {
      tips.unshift("Logistics Hub adds +8% supply efficiency, but weak demand is idling capacity — extra output won't sell without buyers.");
    } else if (tips.length < 2) {
      tips.push("Automated Logistics Hub active: +8% supply efficiency, −0.3%/yr freight inflation, and +8 pts automation floor.");
    }
  }
  return { id: "robot", name: "B0-LT “Bolt”", role: "Automation droid", status, tips: tips.slice(0, 2) };
}

export function energyAdvice(ledger: Ledger): Advisor {
  const tips: string[] = [];
  let status: AdvisorStatus = "calm";
  const energy = ledger.energy;
  const outlook = Object.fromEntries(SERVICES.map((def) => [def.id, serviceOutlook(ledger, def.id)])) as Record<
    "power" | "water" | "waste",
    ReturnType<typeof serviceOutlook>
  >;
  const power = outlook.power;
  const prior = [...ledger.history].reverse().find((mark) => mark.year < ledger.year && typeof mark.oilPrice === "number");
  const oilChange = prior?.oilPrice ? energy.oilPrice / prior.oilPrice - 1 : null;
  const oil = oilCount(energy);

  const booked = ledger.hasClosedYear ? ledger.covers : { power: power.cover, water: outlook.water.cover, waste: outlook.waste.cover };
  const nowShort = SERVICES.filter((def) => booked[def.id] < 1);
  const nextShort = SERVICES.filter((def) => outlook[def.id].nextCover < 1);
  if (nowShort.length > 0) {
    status = "alert";
    const parts = nowShort.map((def) => `${def.name.toLowerCase()} at ${pct0(booked[def.id])}`);
    tips.push(
      nowShort.length === 1 && nowShort[0]!.id === "power"
        ? `Blackouts now: plants cover only ${pct0(booked.power)} of demand. Stage a power plant in City before you advance, or the shortfall deepens and costs more stability.`
        : `Utilities are short now: ${parts.join(", ")}. Stage a plant in City before you advance, or outages, rationing, and piled-up waste get worse.`,
    );
  } else if (nextShort.length > 0) {
    status = "alert";
    const parts = nextShort.map((def) => `${def.name.toLowerCase()} falling to ${pct0(outlook[def.id].nextCover)}`);
    tips.push(
      nextShort.length === 1 && nextShort[0]!.id === "power"
        ? `The grid comes up short next year: plants cover ${pct0(power.nextCover)} of demand. Stage a power plant in City before you advance, or the lights go out.`
        : `Utilities come up short next year: ${parts.join(", ")}. Stage a plant in City before you advance.`,
    );
  } else if (power.nextCover < 1.1) {
    status = "watch";
    tips.push(
      `Power margin is thin: plants cover ${pct0(power.nextCover)} of next year's demand. One more plant buys room to grow.`,
    );
  }

  if (oil > 0 && oilChange != null && oilChange > 0.1) {
    status = worst(status, oilChange > 0.2 ? "alert" : "watch");
    tips.push(
      `Oil jumped ${formatSignedPct(oilChange)} this year, to ${energy.oilPrice.toFixed(2)}× the census price. Our ${oil} oil plant${oil === 1 ? "" : "s"} carry ${pct0(oilShare(energy))} of the grid.`,
    );
  }

  const clean = kindUnlocked(energy, "solar") || kindUnlocked(energy, "tidal");
  if (oil > 0 && clean && power.nextCover > 1.15) {
    tips.push(
      `We have ${pct0(power.nextCover - 1)} spare power and clean plants unlocked. Closing an oil plant now saves its fuel and protects us from the next price spike.`,
    );
  } else if (oil > 0 && !clean && tips.length < 2) {
    tips.push(`Every plant we close needs a replacement. Finish Solar farms or Tidal turbines before you close oil.`);
  }

  const active = energy.active ? RESEARCH.find((item) => item.id === energy.active) : null;
  if (active) {
    tips.push(`Research: ${active.name}, ${energy.research[active.id] ?? 0} of ${years(active.years)} funded.`);
  } else {
    const open = RESEARCH.filter((item) => researchStatus(energy, item.id) === "open");
    if (open.length > 0) {
      tips.push(
        `No research is funded. Open now: ${open[0].name} (${years(open[0].years)}, ${formatMarks(open[0].cost)} a year)${open.length > 1 ? ` and ${open.length - 1} more` : ""}.`,
      );
    }
  }
  const powerPilot = asUtilitiesAuto(ledger.utilitiesAuto).power;
  if (powerPilot.phase === "on" && powerPilot.cleanHeld) {
    status = worst(status, "watch");
    tips.unshift(
      `The power autopilot is holding off on clean plants to replace oil because the reserve is under ${formatMarks(UTILITY_AUTOPILOT_RESERVE_FLOOR)}. It will only start one cheap solar farm if cash on hand covers the farm plus a small cushion. Switch power to Manual to build or close plants yourself.`,
    );
  }
  const crews = crewsSummary(ledger);
  const paused =
    ledger.hasClosedYear &&
    (ledger.projects?.length ?? 0) > 0 &&
    ledger.spend.construction === 0 &&
    ledger.events.some((e) => e.year === ledger.year && e.label === "Austerity");
  if (paused) {
    status = worst(status, "watch");
    tips.unshift("Active plant builds paused last year because the reserve ran dry. Progress is saved until cash returns.");
  } else if (crews.over > 0) {
    status = worst(status, "watch");
    tips.unshift(
      `Build crews are stretched (${crews.used} of ${crews.available}): builds cost ${Math.round((crews.costMultiplier - 1) * 100)}% more and move at ${Math.round(crews.speed * 100)}% speed. Expand the Public works office in Policy or cancel a build.`,
    );
  }
  const megaE = asMega(ledger.mega);
  if (megaE.built.fusion > 0) {
    if (tips.length < 2) tips.push("Fusion Core is online: 380 MW of clean firm power with zero imported fuel.");
  } else if (megaUnlocked("fusion", ledger).unlocked && !megaE.active.some((p) => p.id === "fusion")) {
    if (tips.length < 2) tips.push("Fusion Core unlocked in Services: 380 MW clean firm power, 420m (half with Site machines), 6 yrs.");
  }
  if (tips.length === 0) tips.push(`The grid is steady: ${pct0(power.nextCover)} cover next year.`);
  return { id: "energy", name: "Tomás Brandt", role: "Energy chief", status, tips: tips.slice(0, 2) };
}

/** Felix on taxes: lingering anger from a raise first, then the bracket choice that costs the most. */
export function taxAdvice(ledger: Ledger): { tip: string | null; status: AdvisorStatus } {
  const anger = ledger.unrest?.taxAnger ?? 0;
  const bands = taxBrackets(ledger.policies);
  if (anger >= 1) {
    const next = anger * TAX_ANGER_FADE;
    return {
      tip: `The last tax raise still stings: about ${anger.toFixed(1)} stability lost this year, fading to ${next.toFixed(1)} next year if we hold rates. Raise one bracket at a time; middle-income households take it hardest.`,
      status: anger >= 4 ? "watch" : "calm",
    };
  }
  if (bands.poor === "high") {
    return {
      tip: `Taxing low-income households high brings in little and costs about 1.6 stability a year, and pushes more people to look for work. It is the first bracket I would cut.`,
      status: "watch",
    };
  }
  if (bands.middle === "high") {
    return {
      tip: `Middle-income earners pay the biggest share at the high band and feel it every year, about 1.2 stability. Taxing high-income earners or polluters first costs less goodwill.`,
      status: "calm",
    };
  }
  if (bands.rich === "high") {
    const tenure = richTenure(ledger, ledger.policies, ledger.year + 1);
    const flight = Math.min(2.5, 0.6 * tenure);
    return {
      tip: `High-income earners are taxed high for year ${tenure}. They protest little, but top earners and investors are leaving: private hiring is down about ${flight.toFixed(1)}% and still slipping.`,
      status: "calm",
    };
  }
  return { tip: null, status: "calm" };
}

export function treasuryAdvice(ledger: Ledger): Advisor {
  const tips: string[] = [];
  let status: AdvisorStatus = "calm";
  const balance = ledger.taxRevenue - ledger.spending;
  if (ledger.hasClosedYear) {
    if (balance < 0) {
      const runway = ledger.treasury > 0 ? Math.floor(ledger.treasury / -balance) : 0;
      status = ledger.treasury + balance < 0 ? "alert" : "watch";
      tips.push(
        `We ran a deficit of ${formatMarks(-balance)} last year. ${ledger.treasury > 0 ? `At that pace the reserve of ${formatMarks(ledger.treasury)} lasts about ${years(runway)}.` : "The reserve is already empty."}`,
      );
    } else {
      tips.push(`A surplus of ${formatMarks(balance)} last year. The reserve stands at ${formatMarks(ledger.treasury)}.`);
    }
  }
  if (ledger.treasury < 0) {
    status = "alert";
    tips.push(`The reserve is overdrawn at ${formatMarks(ledger.treasury)}. Borrow in City or cut a program before the next close.`);
  }
  const taxTips = taxAdvice(ledger);
  if (taxTips.tip) {
    tips.push(taxTips.tip);
    status = worst(status, taxTips.status);
  }
  if (ledger.debt > 0) {
    if (ledger.debt > Math.max(0, ledger.taxRevenue)) status = worst(status, "watch");
    tips.push(`City debt is ${formatMarks(ledger.debt)} across ${ledger.loans.length} loan${ledger.loans.length === 1 ? "" : "s"}. Prepaying when there is a surplus saves the interest.`);
  }
  if (ledger.inflation > 0.05) {
    status = worst(status, ledger.inflation > 0.1 ? "alert" : "watch");
    tips.push(`Prices rose ${formatSignedPct(ledger.inflation)} this year. Wages lag prices, so paychecks buy less.`);
  } else if (ledger.inflation < -0.01) {
    status = worst(status, "watch");
    tips.push(`Prices fell ${formatSignedPct(ledger.inflation)}. Falling prices mean weak spending; people hold off buying.`);
  }
  if (tips.length === 0) tips.push(`The books are open for year ${ledger.year}. Reserve ${formatMarks(ledger.treasury)}, no debt.`);
  if (ledger.hasClosedYear && ledger.demand) {
    const book = demandOf(ledger);
    const sold = privateSoldShare(book);
    const savings = ledger.spend.civicSavings ?? 0;
    if (sold < 0.95 || book.spendPower < 0.85) {
      const weak = weakestPrivate(book, 0.9);
      const where = weak ? " " + weak.name + " sold only " + demandPct(weak.soldShare) + "." : "";
      tips.unshift(
        "Firms earned " + demandPct(sold) + " of what private industry produced, and household spending power is " + demandPct(book.spendPower) + " of the founding level." + where + " Unsold output shrinks profit and profit tax. A stipend or dividend puts money back in shoppers' hands.",
      );
      const cut = cutbackNote(ledger.cutback);
      if (cut) {
        tips.unshift(cut + " Profit and profit tax shrink with it. A stipend or dividend puts money back in shoppers' hands, and firms start producing again.");
        status = worst(status, "watch");
      }
      status = worst(status, sold < 0.75 || book.spendPower < 0.7 ? "alert" : "watch");
    } else if (savings > 0) {
      tips.push(
        "Automated city services saved " + formatMarks(savings) + " of cost last year. That surplus is not sold; it lowers what the city spends.",
      );
    }
  }

  let debtTip: { text: string; status: AdvisorStatus } | null = null;
  const loans = ledger.loans ?? [];
  // Repayments now owed, including loans taken at the last close, so the warning does not lag a year.
  const owed = owedYearlyRepayment(loans);
  const owedShare = ledger.taxRevenue > 0 ? owed / ledger.taxRevenue : 0;
  const early = loans.length >= 2 || (loans.length >= 1 && owedShare >= DEBT_SERVICE_EARLY_SHARE);
  if (ledger.hasClosedYear && owed > 0 && early) {
    const pct = Math.round(owedShare * 100);
    const capped = loans.length >= MAX_AUTO_LOANS;
    const lead =
      owedShare >= DEBT_SERVICE_WARN_SHARE
        ? `Loan repayments now owed are ${formatMarks(owed)} a year, ${pct}% of tax revenue, across ${loans.length} loans.`
        : owedShare >= DEBT_SERVICE_RISING_SHARE
          ? `Loan repayments are climbing: ${formatMarks(owed)} a year now owed, ${pct}% of tax revenue, across ${loans.length} loans.`
          : `Early warning: we hold ${loans.length} loans, and the repayments now owed are ${formatMarks(owed)} a year, ${pct}% of tax revenue.`;
    debtTip = {
      status: owedShare > 0.25 ? "alert" : "watch",
      text:
        lead +
        (capped
          ? ` The loan limit is reached, so new shortfalls hit the reserve directly.`
          : "") +
        deficitHint(ledger) +
        " Debt payments cannot be cut by austerity; prepaying when there is a surplus lowers them.",
    };
  }
  // Debt warning goes first so it is not crowded out by the two-tip limit.
  if (debtTip) {
    tips.unshift(debtTip.text);
    status = worst(status, debtTip.status);
  }
  // Cost of living (stage 2 step 2): overpaying pushes prices up; a big shortfall leaves jobless people struggling.
  const living = supportViewOf(ledger);
  const basketText = formatInt(Math.round(living.basket.total));
  const supportText = formatInt(Math.round(living.joblessSupport));
  const share = Math.round(living.ratio * 100);
  if (living.ratio > OVERPAY_WARN_RATIO) {
    status = worst(status, "watch");
    tips.unshift(
      `A jobless person gets ${supportText} in stipend and dividend, ${share}% of the ${basketText} cost of living. Paying above it adds about ${(living.overpayInflation * 100).toFixed(1)}% inflation a year and buys no extra stability.`,
    );
  } else if (
    ledger.hasClosedYear &&
    ledger.unemployment > 0.1 &&
    living.ratio < 0.5 &&
    (ledger.policies.stipend || ledger.policies.dividend)
  ) {
    status = worst(status, "watch");
    tips.push(
      `A jobless person gets ${supportText} in stipend and dividend, only ${share}% of the ${basketText} cost of living. Raising the stipend or dividend toward the cost of living eases the pain of joblessness.`,
    );
  } else if (living.healthSurcharge >= 0.03) {
    tips.push(
      `Pollution (index ${Math.round(living.pollution)}) adds ${Math.round(living.healthSurcharge * 100)}% to city clinic and public health costs, and raises household healthcare costs.`,
    );
  }
  return { id: "treasury", name: "Felix Moreau", role: "Treasurer", status, tips: tips.slice(0, 2) };
}

/** One plain hint about the biggest program cost behind the deficit. */
function deficitHint(ledger: Ledger): string {
  const sp = ledger.spend;
  const rows: [string, number][] = [
    ["the jobless stipend", sp.stipend ?? 0],
    ["the citizen dividend", sp.dividend ?? 0],
    ["retraining", sp.retrain ?? 0],
    ["public works", sp.works ?? 0],
    ["public jobs", sp.publicJobs ?? 0],
    ["automation subsidies", sp.automationSubsidies ?? 0],
    ["building and research", (sp.construction ?? 0) + (sp.homes ?? 0) + (sp.research ?? 0)],
  ];
  rows.sort((a, b) => b[1] - a[1]);
  const [name, amount] = rows[0]!;
  if (amount <= 0) return "";
  const gap = ledger.spending - ledger.taxRevenue;
  if (gap <= 0) return ` The biggest program cost is ${name}, at ${formatMarks(amount)}.`;
  return ` The biggest program cost behind the deficit is ${name}, at ${formatMarks(amount)} last year.`;
}

export function historianAdvice(ledger: Ledger): Advisor {
  const book = writeChronicle(ledger);
  return {
    id: "historian",
    name: HISTORIAN_NAME,
    role: HISTORIAN_ROLE,
    status: book.status,
    tips: [book.highlight],
  };
}

export const URBAN_PLANNER_NAME = "Elena Vasquez";
export const URBAN_PLANNER_ROLE = "Urban Planner";

/** Elena's advice. Same shape as `Advisor`, plus the bracket detail behind her status. */
export type UrbanPlannerAdvice = {
  id: "urban";
  name: string;
  role: string;
  status: AdvisorStatus;
  tips: string[];
  /** Bracket with the lowest availability this year. */
  tightest: Bracket;
  housing: HousingBrackets;
};

const avail = (n: number) => `${Math.round(n)}%`;
const people = (n: number) => formatInt(Math.max(0, Math.round(n)));
const priceText = (n: number) => String(Math.round(n));
const plural = (b: Bracket) =>
  b === "rich"
    ? "High-income households"
    : b === "middle"
      ? "Middle-income households"
      : "Low-income households";

/** Worst bracket decides: Calm if every bracket has >= 100%, Watch if the lowest is 90-100%, Alert below 90% or if the city is crowded past 105%. */
export function urbanPlannerStatus(housing: HousingBrackets): AdvisorStatus {
  const lowest = housing.brackets[housing.tightest].availability;
  if (lowest < 90 || housing.pressure > 1.05) return "alert";
  if (lowest < 100) return "watch";
  return "calm";
}

function buildLever(ledger: Ledger, housing: HousingBrackets): string {
  const program = asHomebuild(ledger.policies.homebuild);
  const machines = Boolean(ledger.techs?.housing?.on);
  const spare = housing.pressure < 1;
  const price = housing.homePrice;
  const poor = housing.brackets.poor;
  const middle = housing.brackets.middle;
  // Strictly per bracket: a bracket can be short while other brackets' homes stand empty.
  const shortBrackets = (["poor", "middle", "rich"] as const).filter((b) => housing.brackets[b].short > 0);
  const emptyElsewhere = (["poor", "middle", "rich"] as const)
    .filter((b) => housing.brackets[b].short <= 0)
    .reduce((sum, b) => sum + housing.brackets[b].vacant, 0);
  const affordabilityBinds = shortBrackets.length > 0 && emptyElsewhere > 0;

  if (affordabilityBinds) {
    const stipend = ledger.policies.stipend
      ? "The stipend is already on and lifts what low-income households can afford."
      : "Turning on the stipend lifts low-income purchasing power, and city home building reserves half its new homes for low-income households.";
    const names = shortBrackets.map((b) => BRACKET_LABEL[b].toLowerCase()).join(" and ");
    const lowShort = shortBrackets.includes("poor");
    const help = lowShort
      ? 'City home building reserves half its new homes for low-income households.'
      : "Private builders follow demand, but they lean toward the higher tiers while prices are high.";
    return `The shortage is in ${names} homes: other brackets have about ${people(emptyElsewhere)} empty homes of their own kind, but each bracket only lives in its own kind of home. ${help} Home price index ${priceText(price)}.`;
  }

  if (program === "off") {
    const some = homebuildCost({ homebuild: "some" }, ledger.population, ledger.techs);
    const big = homebuildCost({ homebuild: "big" }, ledger.population, ledger.techs);
    return `City home building is off. "Some" adds ${formatPct(HOMEBUILD.some.build * (machines ? AUTO_BUILD_SPEED : 1))} homes a year (half reserved for low-income households) for ${formatMarks(some)} and ${homebuildCrews({ homebuild: "some" })} Build crew; "big" adds ${formatPct(HOMEBUILD.big.build * (machines ? AUTO_BUILD_SPEED : 1))} for ${formatMarks(big)} and ${homebuildCrews({ homebuild: "big" })} crews.`;
  }
  if (program === "some") {
    const extra = homebuildCost({ homebuild: "big" }, ledger.population, ledger.techs) - homebuildCost({ homebuild: "some" }, ledger.population, ledger.techs);
    return `City home building is set to "some". Moving to "big" doubles the yearly build, for ${formatMarks(extra)} more a year and ${homebuildCrews({ homebuild: "big" })} Build crews.`;
  }
  const options: string[] = [];
  if (!machines) options.push("Site machines build homes 50% faster and cut the city's building cost");
  if (!ledger.policies.works) options.push("public works adds 0.4% more homes a year");
  if (options.length === 0) {
    return `City home building is already on "big", with Site machines and public works. Building is at full speed; more homes will arrive over the next few years.`;
  }
  return `City home building is already on "big". Next: ${options.join("; ")}.`;
}

function housedText(row: { demand: number; housed: number }): string {
  const pct = row.demand > 0 ? Math.min(100, (row.housed / row.demand) * 100) : 100;
  return "" + Math.round(pct) + "%";
}

/** Stage 2 step 4: Culture & Leisure, what it draws and what it costs. */
function cultureText(ledger: Ledger): string {
  const year = cultureYearOf(ledger.policies, ledger.migration);
  const cola = (ledger.priceIndex ?? 100) / 100;
  if (year.mode === "off") {
    const parks = formatMarks(cultureCost({ culture: "some" }, ledger.population) * cola);
    const hub = formatMarks(cultureCost({ culture: "big" }, ledger.population) * cola);
    return `Culture & Leisure is off. Parks & Arts costs ${parks} a year and draws up to 0.25% more people a year; the Cultural Hub costs ${hub} and draws up to 0.50%. Each needs 1 Build crew only while it is being set up, then money only. Both work best while stability is at least 65.`;
  }
  const cost = formatMarks(cultureCost({ culture: year.mode }, ledger.population) * cola);
  const setup = year.crews > 0 ? "being set up, using 1 Build crew this year" : "open, upkeep is money only";
  const calm = ledger.stability >= ATTRACT_STABILITY_MIN ? "" : " Stability is below 65, so it is not drawing newcomers right now.";
  return `${CULTURE[year.mode].name} is ${setup}, at ${Math.round(year.ramp * 100)}% of its full effect, for ${cost} a year.${calm}`;
}

/** Stage 2 step 3: empty homes and what they do to prices and building. */
function vacancyText(housing: HousingBrackets): string {
  const pct = housing.stock > 0 ? (housing.vacant / housing.stock) * 100 : 0;
  const shown = pct.toFixed(1);
  if (pct > 7)
    return " Empty homes: " + shown + "% of all homes, above the healthy 3% to 7%, so home prices drift down and private builders slow down.";
  if (pct < 3)
    return " Empty homes: only " + shown + "% of all homes, below the healthy 3% to 7%, so home prices rise faster.";
  return " Empty homes: " + shown + "% of all homes, a healthy level (about 3% to 7%).";
}

/**
 * Elena Vasquez, Urban Planner (roadmap #9). Reads housing by bracket; changes nothing in the simulation.
 * Shown right after the Stability chief in `advisors()`.
 */
export function urbanPlannerAdvice(ledger: Ledger): UrbanPlannerAdvice {
  const housing = housingBracketsOf(ledger);
  const status = urbanPlannerStatus(housing);
  const tips: string[] = [];
  const streaks = asHousingShortYears(ledger.migration?.housingShortYears);
  if (status === "calm") {
    tips.push(
      `Every income bracket has a home it can afford. Housed: low income ${housedText(housing.brackets.poor)}, middle income ${housedText(housing.brackets.middle)}, high income ${housedText(housing.brackets.rich)}.` + vacancyText(housing),
    );
  } else {
    const tight = housing.brackets[housing.tightest];
    const who = plural(tight.bracket);
    const streak = streaks[tight.bracket];
    if (tight.availability < 100) {
      const lasting =
        streak >= 2
          ? ` That shortage has lasted ${streak} years in a row, dragging down stability, lifting crime, and slowing hiring.`
          : " Left unaddressed, a shortage erodes stability, pushes up crime, and slows hiring.";
      tips.push(
        `${who} have homes for ${avail(tight.availability)} of those who need one (about ${people(tight.short)} short). Home prices are ${priceText(housing.homePrice)}.${lasting}`,
      );
    } else {
      tips.push(
        `The city is crowded: ${people(housing.population)} people and homes for ${people(housing.stock)}. ${who} are the tightest bracket at ${avail(tight.availability)}. Home prices are ${priceText(housing.homePrice)}.`,
      );
    }
    tips.push(buildLever(ledger, housing) + vacancyText(housing));
  }
  const megaU = asMega(ledger.mega);
  const arcHomes = ledger.migration?.housing ?? 0;
  const arcVacancy = arcHomes > 0 ? Math.max(0, 1 - ledger.population / arcHomes) : 0;
  if (megaU.built.arcology > 0 && arcVacancy > 0.07) {
    tips[0] = `Arcology capacity pushed vacancy to ${Math.round(arcVacancy * 100)}%, pulling home prices down.`;
  } else if (megaU.built.arcology === 0 && megaUnlocked("arcology", ledger).unlocked && arcVacancy < 0.03) {
    if (tips.length < 2) tips.push("Residential Arcology is unlocked in Services: +24,000 homes (40% affordable) on 4 fixed lots, 35 MW draw.");
  }
  // Stage 2 step 4: Culture & Leisure note rides on the last housing tip, so Elena still shows at most 2 tips.
  tips[tips.length - 1] = tips[tips.length - 1] + " " + cultureText(ledger);
  return {
    id: "urban",
    name: URBAN_PLANNER_NAME,
    role: URBAN_PLANNER_ROLE,
    status,
    tips: tips.slice(0, 2),
    tightest: housing.tightest,
    housing,
  };
}

export function advisors(ledger: Ledger): Advisor[] {
  return [stabilityAdvice(ledger), urbanPlannerAdvice(ledger), robotAdvice(ledger), energyAdvice(ledger), treasuryAdvice(ledger), historianAdvice(ledger)];
}
