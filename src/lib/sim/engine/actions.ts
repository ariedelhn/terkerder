import { cleanPolicies, type Ledger, type Policies } from "../engine.ts";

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
