import { INDUSTRY_RATE, TECH_TAKE } from "@/lib/sim/engine";
import type { Police, PublicHiring, TaxBand, WorksOffice } from "@/lib/sim/engine";

export const POLICE_CHOICES: readonly [Police, string, string][] = [
  ["low", "Low", "Waves last longer"],
  ["normal", "Normal", "Opening rule"],
  ["strong", "Strong", "Shorter, milder waves"],
];

export const PUBLIC_HIRING_CHOICES: readonly [PublicHiring, string][] = [
  ["off", "Off"],
  ["some", "Some"],
  ["big", "Big"],
];

export const BRACKET_CHOICES = [
  ["taxRich", "High income"],
  ["tax", "Middle income"],
  ["taxPoor", "Low income"],
] as const;
export const BRACKET_OF = { taxRich: "rich", tax: "middle", taxPoor: "poor" } as const;
export const INDUSTRY_DETAIL: Record<TaxBand, string> = {
  low: `${Math.round(INDUSTRY_RATE.low * 100)}% of pay`,
  mid: "Standard",
  high: `+${Math.round(INDUSTRY_RATE.high * 100)}% of pay`,
};
export const TECH_DETAIL: Record<TaxBand, string> = {
  low: `${Math.round(TECH_TAKE.low * 100)}% of profit`,
  mid: "Standard",
  high: `+${Math.round(TECH_TAKE.high * 100)}% of profit`,
};
export const HOMEBUILD_CHOICES = [
  ["off", "Off"],
  ["some", "Some"],
  ["big", "Big"],
] as const;

export const WORKS_OFFICE_CHOICES: readonly [WorksOffice, string][] = [
  ["standard", "Standard"],
  ["expanded", "Expanded"],
  ["major", "Major"],
];
