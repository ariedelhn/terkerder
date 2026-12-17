import { cleanPolicies } from "./policies.ts";
import type { Policies } from "./types.ts";
import { asEnergy, chooseResearch, kindUnlocked, retireTarget, stageRoom } from "../energy.ts";
import type { PowerKind, ResearchId } from "../energy.ts";
import { LOAN_SIZE } from "./constants.ts";
import { debtOf, loanPayment, makeLoan } from "./loans.ts";
import type { Ledger, ServiceId, TechId } from "./types.ts";
import { asPlant } from "./utilities.ts";

export function stageService(state: Ledger, id: ServiceId, kind: "crew" | "auto" = "crew"): Ledger {
  if (id === "power" && state.energy)
    return stagePower(state, state.energy.stagedKind ?? "oil", kind);
  const current = asPlant(state.works[id]);
  const wantAuto = kind === "auto";
  const same = current.staged > 0 && current.stagedAuto === wantAuto;
  return {
    ...state,
    works: {
      ...state.works,
      [id]: {
        plants: current.plants,
        auto: current.auto,
        staged: same ? 0 : 1,
        stagedAuto: same ? false : wantAuto,
      },
    },
  };
}

/**
 * Stage a power plant of one type. Tapping the same choice again adds another
 * (solar allows three a year) and then cancels. Locked types are ignored.
 */
export function stagePower(state: Ledger, kind: PowerKind, mode: "crew" | "auto" = "crew"): Ledger {
  const energy = asEnergy(state.energy, asPlant(state.works.power));
  const room = stageRoom(energy, kind);
  const current = asPlant(state.works.power);
  const wantAuto = mode === "auto";
  const same = current.staged > 0 && current.stagedAuto === wantAuto && energy.stagedKind === kind;
  if (!same && (room <= 0 || !kindUnlocked(energy, kind))) return state;
  const staged = same ? (current.staged < room ? current.staged + 1 : 0) : 1;
  return {
    ...state,
    energy: { ...energy, stagedKind: staged > 0 ? kind : energy.stagedKind },
    works: {
      ...state.works,
      power: {
        plants: current.plants,
        auto: current.auto,
        staged,
        stagedAuto: staged > 0 ? wantAuto : false,
      },
    },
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
