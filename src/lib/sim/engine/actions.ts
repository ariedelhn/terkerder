import { cleanPolicies } from "./policies.ts";
import { asSupportAmount, DIVIDEND_MAX, STIPEND_MAX } from "./cost-of-living.ts";
import { DIVIDEND_PER, STIPEND_PER } from "./constants.ts";
import type { Policies } from "./types.ts";
import { asEnergy, chooseResearch, kindUnlocked, retireTarget, stageRoom } from "../energy.ts";
import type { PowerKind, ResearchId } from "../energy.ts";
import { LOAN_SIZE } from "./constants.ts";
import { debtOf, loanPayment, makeLoan } from "./loans.ts";
import {
  asProjects,
  canStageCrews,
  makeProjectId,
  pendingTidalCount,
  pendingWindCount,
  projectSpec,
  syncWorksStaged,
} from "./projects.ts";
import type {
  BuildProject,
  Ledger,
  PrivateIndustryId,
  PrivateStance,
  PublicIndustryId,
  PublicStance,
  ServiceId,
  UtilityAutoChoice,
  TechId,
} from "./types.ts";
import { asIndustry, asPrivateStance, asPublicStance, isPrivateIndustry, isPublicIndustry } from "./industry.ts";
import { asAi } from "./jobs.ts";
import { asPlant } from "./utilities.ts";
import { asUtilitiesAuto } from "./utilities-autopilot.ts";
import { MEGA_DEFS, asMega, megaCountTotal, megaSpec, megaUnlocked } from "./mega-buildings.ts";
import type { MegaId } from "./types.ts";

/** While a utility's autopilot is live, every new plant of that utility is automated. */
function autopilotForcesAuto(state: Ledger, id: ServiceId): boolean {
  return asUtilitiesAuto(state.utilitiesAuto)[id].phase === "on";
}

export function stageService(state: Ledger, id: ServiceId, kind: "crew" | "auto" = "crew"): Ledger {
  if (autopilotForcesAuto(state, id)) kind = "auto";
  if (id === "power" && state.energy)
    return stagePower(state, state.energy.stagedKind ?? "oil", kind);
  const energy = asEnergy(state.energy, asPlant(state.works.power));
  const projects = asProjects(state.projects, state.works, energy, state.techs, state.year);
  const wantAuto = kind === "auto";
  const queued = projects.filter((p) => p.kind === id && p.progress === 0);
  const same = queued.length > 0 && queued[0]!.auto === wantAuto;
  const kept = projects.filter((p) => !(p.kind === id && p.progress === 0));
  if (same) {
    return {
      ...state,
      projects: kept,
      works: syncWorksStaged(state.works, kept),
    };
  }
  const replacingCrews = queued.reduce((sum, p) => sum + p.crews, 0);
  const spec = projectSpec(id, undefined, wantAuto, state.techs);
  if (!canStageCrews({ ...state, projects }, spec.crews, replacingCrews)) return state;
  const item: BuildProject = {
    id: makeProjectId(kept, id, undefined, state.year),
    kind: id,
    auto: wantAuto,
    years: spec.years,
    progress: 0,
    totalCost: spec.totalCost,
    crews: spec.crews,
    startedYear: state.year,
  };
  const nextProjects = [...kept, item];
  return {
    ...state,
    projects: nextProjects,
    works: syncWorksStaged(state.works, nextProjects),
  };
}

/**
 * Stage a power plant of one type. Tapping the same choice again adds another
 * (solar allows three a year) and then cancels. Locked types are ignored.
 */
export function stagePower(state: Ledger, kind: PowerKind, mode: "crew" | "auto" = "crew"): Ledger {
  if (autopilotForcesAuto(state, "power")) mode = "auto";
  const energy = asEnergy(state.energy, asPlant(state.works.power));
  const projects = asProjects(state.projects, state.works, energy, state.techs, state.year);
  const queued = projects.filter((p) => p.kind === "power" && p.progress === 0);
  const inFlight = projects.filter((p) => !(p.kind === "power" && p.progress === 0));
  const tidalInFlight =
    kind === "tidal" ? pendingTidalCount(inFlight) : kind === "wind" ? pendingWindCount(inFlight) : 0;
  const room = Math.max(0, stageRoom(energy, kind) - tidalInFlight);
  const wantAuto = mode === "auto";
  const same =
    queued.length > 0 && queued[0]!.auto === wantAuto && (queued[0]!.powerKind ?? energy.stagedKind) === kind;
  if (!same && (room <= 0 || !kindUnlocked(energy, kind))) return state;

  const targetCount = same ? (queued.length < room ? queued.length + 1 : 0) : 1;
  if (targetCount === 0) {
    return {
      ...state,
      energy: { ...energy },
      projects: inFlight,
      works: syncWorksStaged(state.works, inFlight),
    };
  }
  const replacingCrews = queued.reduce((sum, p) => sum + p.crews, 0);
  const spec = projectSpec("power", kind, wantAuto, state.techs);
  const neededCrews = spec.crews * targetCount;
  if (!canStageCrews({ ...state, projects }, neededCrews, replacingCrews)) {
    // If adding one more would exceed the 2x overload cap while tapping the same choice, cancel queued instead.
    if (same) {
      return {
        ...state,
        energy: { ...energy },
        projects: inFlight,
        works: syncWorksStaged(state.works, inFlight),
      };
    }
    return state;
  }

  const nextProjects = [...inFlight];
  for (let i = 0; i < targetCount; i += 1) {
    nextProjects.push({
      id: makeProjectId(nextProjects, "power", kind, state.year),
      kind: "power",
      powerKind: kind,
      auto: wantAuto,
      years: spec.years,
      progress: 0,
      totalCost: spec.totalCost,
      crews: spec.crews,
      startedYear: state.year,
    });
  }
  return {
    ...state,
    energy: { ...energy, stagedKind: kind },
    projects: nextProjects,
    works: syncWorksStaged(state.works, nextProjects),
  };
}

/** Cancel a queued or in-progress utility/power project, freeing its Build crews immediately. */
export function cancelProject(state: Ledger, projectId: string): Ledger {
  const energy = asEnergy(state.energy, asPlant(state.works.power));
  const projects = asProjects(state.projects, state.works, energy, state.techs, state.year);
  const nextProjects = projects.filter((p) => p.id !== projectId);
  if (nextProjects.length === projects.length) return state;
  return {
    ...state,
    projects: nextProjects,
    works: syncWorksStaged(state.works, nextProjects),
  };
}

/** Stage (or cancel) closing one oil plant at the next year close. */
export function retireOil(state: Ledger): Ledger {
  const energy = asEnergy(state.energy, asPlant(state.works.power));
  if (energy.retire > 0) return { ...state, energy: { ...energy, retire: 0 } };
  if (!retireTarget(energy)) return state;
  return { ...state, energy: { ...energy, retire: 1 } };
}

/** Fund an energy research project at the next year close, or stop funding with null. */
export function setResearch(state: Ledger, id: ResearchId | null): Ledger {
  const energy = asEnergy(state.energy, asPlant(state.works.power));
  return { ...state, energy: chooseResearch(energy, id) };
}

export function borrow(state: Ledger): Ledger {
  const loans = [...state.loans, makeLoan(state.loans)];
  return { ...state, loans, debt: debtOf(loans), treasury: state.treasury + LOAN_SIZE };
}

export function prepay(state: Ledger, id: string, amount: number): Ledger {
  const loan = state.loans.find((item) => item.id === id);
  if (!loan) return state;
  const cash = Math.max(0, state.treasury);
  const pay = Math.min(amount, loan.balance, cash);
  if (pay < 1_000_000 && pay < loan.balance) return state;
  const balance = loan.balance - pay;
  const yearsLeft = Math.max(1, loan.term - loan.paid);
  const loans =
    balance <= 1
      ? state.loans.filter((item) => item.id !== id)
      : state.loans.map((item) =>
          item.id === id
            ? { ...item, balance, payment: loanPayment(balance, item.rate, yearsLeft) }
            : item,
        );
  return { ...state, loans, debt: debtOf(loans), treasury: state.treasury - pay };
}

export function toggleTech(state: Ledger, id: TechId): Ledger {
  const current = state.techs[id];
  if (current.activeYears > 0) return state;
  return {
    ...state,
    techs: {
      ...state.techs,
      [id]: { on: !current.on, activeYears: 0 },
    },
  };
}

/** Apply one policy lever, keeping the firm deal and the AI levy in step, as the Policy panel always did. */
export function applyPolicy<K extends keyof Policies>(
  current: Ledger,
  key: K,
  value: Policies[K],
): Ledger {
  const policies: Policies = { ...current.policies, [key]: value };
  // Stipend and dividend amounts (stage 2 step 2) stay in step with their on/off flags.
  if (key === "stipendAmount") {
    const amount = asSupportAmount(value, STIPEND_MAX) ?? 0;
    policies.stipendAmount = amount;
    policies.stipend = amount > 0;
  } else if (key === "dividendAmount") {
    const amount = asSupportAmount(value, DIVIDEND_MAX) ?? 0;
    policies.dividendAmount = amount;
    policies.dividend = amount > 0;
  } else if (key === "stipend" && value === true && policies.stipendAmount === 0) {
    policies.stipendAmount = STIPEND_PER;
  } else if (key === "dividend" && value === true && policies.dividendAmount === 0) {
    policies.dividendAmount = DIVIDEND_PER;
  }
  if (key === "firmDeal") policies.aiLevy = value === "levy";
  if (key === "aiLevy") {
    policies.firmDeal =
      value === true ? "levy" : policies.firmDeal === "offramp" ? "offramp" : "handsOff";
  }
  return { ...current, policies: cleanPolicies(policies) };
}

/** Mark the current protest flare as seen, once the player closes the protest story. */
export function markProtestSeen(current: Ledger): Ledger {
  const flare = current.unrest?.flare;
  if (!flare || flare.seen) return current;
  return { ...current, unrest: { ...current.unrest, flare: { ...flare, seen: true } } };
}

/** True when a policy change differs from the enacted rules. */
export function policiesDiffer(a: Policies, b: Policies): boolean {
  const left = cleanPolicies(a);
  const right = cleanPolicies(b);
  return (Object.keys(left) as (keyof Policies)[]).some((key) => left[key] !== right[key]);
}

/** True when a protest wave is either new this year or still active. */
export function shouldShowProtest(state: Ledger): boolean {
  const flare = state.unrest?.flare;
  return Boolean(
    (flare && flare.year === state.year && !flare.seen) ||
      (state.unrest?.wave && state.unrest.wave.yearsLeft > 0),
  );
}

function industryOf(state: Ledger) {
  return asIndustry(state.industry, state.techs, asAi(state.ai).adoption);
}

/**
 * Private industry stance: tax, neutral, or subsidize automation. Takes effect at the next year close.
 * Public sectors ignore this; use setPublicModernization for them.
 */
export function setIndustryAutomationStance(
  state: Ledger,
  id: PrivateIndustryId,
  stance: PrivateStance,
): Ledger {
  if (!isPrivateIndustry(id)) return state;
  const industry = industryOf(state);
  const mode = asPrivateStance(stance);
  if (industry.stance[id] === mode) return state;
  return { ...state, industry: { ...industry, stance: { ...industry.stance, [id]: mode } } };
}

/**
 * Utilities autopilot switch for one utility (power, water, or waste).
 * Turning it on starts a 1-year rollout at the next year close; it goes live at the close after.
 * Turning it off during the rollout cancels it (setup fee not refunded). Turning a live one off
 * returns manual building; plants already automated stay automated.
 */
export function setUtilityAutopilot(
  state: Ledger,
  id: ServiceId,
  choice: UtilityAutoChoice | boolean,
): Ledger {
  const book = asUtilitiesAuto(state.utilitiesAuto);
  const want: UtilityAutoChoice = choice === true || choice === "auto" ? "auto" : "manual";
  if (book[id].choice === want) return { ...state, utilitiesAuto: book };
  return { ...state, utilitiesAuto: { ...book, [id]: { ...book[id], choice: want } } };
}

/**
 * Public sector choice: hold or modernize. Government, law enforcement, health, and education.
 * Takes effect at the next year close.
 */
export function setPublicModernization(
  state: Ledger,
  id: PublicIndustryId,
  stance: PublicStance,
): Ledger {
  if (!isPublicIndustry(id)) return state;
  const industry = industryOf(state);
  const mode = asPublicStance(stance);
  if (industry.civic[id] === mode) return state;
  return { ...state, industry: { ...industry, civic: { ...industry.civic, [id]: mode } } };
}

/** Queue a buildable late-game mega-building (or cancel a newly queued one if clicked again). */
export function stageMega(state: Ledger, id: MegaId): Ledger {
  const mega = asMega(state.mega);
  const queued = mega.active.find((p) => p.id === id && p.progress === 0);
  if (queued) {
    return {
      ...state,
      mega: { ...mega, active: mega.active.filter((p) => p !== queued) },
    };
  }
  const def = MEGA_DEFS[id];
  if (megaCountTotal(mega, id) >= def.cap) return state;
  const energy = asEnergy(state.energy, asPlant(state.works.power));
  if (!megaUnlocked(id, state, energy).unlocked) return state;
  const spec = megaSpec(id, state.techs);
  if (!canStageCrews(state, spec.crews, 0)) return state;
  return {
    ...state,
    mega: {
      ...mega,
      active: [
        ...mega.active,
        {
          id,
          years: spec.years,
          progress: 0,
          totalCost: spec.totalCost,
          crews: spec.crews,
          startedYear: state.year,
        },
      ],
    },
  };
}

/** Cancel a queued (not yet started) mega-building. */
export function cancelMega(state: Ledger, id: MegaId): Ledger {
  const mega = asMega(state.mega);
  const idx = mega.active.findIndex((p) => p.id === id && p.progress === 0);
  if (idx < 0) return state;
  const nextActive = mega.active.filter((_, i) => i !== idx);
  return { ...state, mega: { ...mega, active: nextActive } };
}
