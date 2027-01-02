import { useSyncExternalStore } from "react";
import { en, type MessageKey } from "./en.ts";
import { es } from "./es.ts";

export type { MessageKey };
export type Lang = "en" | "es";

export const LANG_STORAGE_KEY = "terkerder-lang-v1";

const DICTS: Record<Lang, Partial<Record<MessageKey, string>>> = { en, es };

export function isLang(value: unknown): value is Lang {
  return value === "en" || value === "es";
}

/** Saved choice wins; otherwise Spanish if the browser prefers Spanish, else English. */
export function detectLang(
  saved: string | null | undefined,
  browserLangs: readonly string[] | undefined,
): Lang {
  if (isLang(saved)) return saved;
  const first = browserLangs?.find((l) => typeof l === "string" && l.length > 0);
  return first && first.toLowerCase().startsWith("es") ? "es" : "en";
}

function readInitial(): Lang {
  if (typeof window === "undefined") return "en";
  let saved: string | null = null;
  try {
    saved = window.localStorage.getItem(LANG_STORAGE_KEY);
  } catch {
    // ignore
  }
  const nav = window.navigator;
  const langs = nav?.languages?.length ? nav.languages : nav?.language ? [nav.language] : [];
  return detectLang(saved, langs);
}

let current: Lang = readInitial();
const listeners = new Set<() => void>();

function applyHtmlLang() {
  if (typeof document !== "undefined") document.documentElement.lang = current;
}
applyHtmlLang();

export function getLang(): Lang {
  return current;
}

export function setLang(next: Lang): void {
  if (!isLang(next) || next === current) return;
  current = next;
  try {
    window.localStorage.setItem(LANG_STORAGE_KEY, next);
  } catch {
    // ignore
  }
  applyHtmlLang();
  for (const l of listeners) l();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export type Vars = Record<string, string | number>;

function fill(text: string, vars?: Vars): string {
  if (!vars) return text;
  return text.replace(/\{(\w+)\}/g, (m, name: string) =>
    Object.prototype.hasOwnProperty.call(vars, name) ? String(vars[name]) : m,
  );
}

/** Translate a key in the given language (default: current). Falls back to English, then the key. */
export function tIn(lang: Lang, key: MessageKey, vars?: Vars): string {
  const text = DICTS[lang]?.[key] ?? en[key] ?? key;
  return fill(text, vars);
}

export function t(key: MessageKey, vars?: Vars): string {
  return tIn(current, key, vars);
}

export function useLang(): Lang {
  return useSyncExternalStore(subscribe, getLang, () => "en" as Lang);
}

/** Hook: returns t bound to the live language, so components re-render on switch. */
export function useT(): { t: typeof t; lang: Lang } {
  const lang = useLang();
  return { t: (key, vars) => tIn(lang, key, vars), lang };
}

/** Translate a stability status word from format.stabilityWord (English) for display. */
export function stabilityWordLabel(word: string, lang: Lang = current): string {
  const key = ("stability." + word.toLowerCase()) as MessageKey;
  return key in en ? tIn(lang, key) : word;
}

/** Translate a stored English save note for display. Unknown notes pass through. */
export function translateSaveNote(note: string, lang: Lang = current): string {
  if (note === "Eight saves already. Delete one to keep this year.") return tIn(lang, "save.tooMany");
  let m = /^Saved “(.+)”\.$/.exec(note);
  if (m) return tIn(lang, "save.savedNamed", { label: m[1] });
  m = /^Saved year (\d+)\.$/.exec(note);
  if (m) return tIn(lang, "save.savedYear", { n: m[1] });
  m = /^Loaded year (\d+)\.$/.exec(note);
  if (m) return tIn(lang, "save.loaded", { n: m[1] });
  return note;
}

/** Window title by window id, translated. */
export function windowTitle(id: string, fallback: string, lang: Lang = current): string {
  const navKey = ("nav." + id) as MessageKey;
  if (navKey in en) return tIn(lang, navKey);
  const winKey = ("win." + id) as MessageKey;
  if (winKey in en) return tIn(lang, winKey);
  return fallback;
}

import { PHRASES_ES } from "./phrases.ts";

type PhraseTemplate = { re: RegExp; out: string; names: string[]; literals: number };
let templates: PhraseTemplate[] | null = null;

function escapeRe(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function phraseTemplates(): PhraseTemplate[] {
  if (templates) return templates;
  templates = [];
  for (const [key, out] of Object.entries(PHRASES_ES)) {
    if (!/\{\w+\}/.test(key)) continue;
    const names: string[] = [];
    let re = "";
    let literals = 0;
    for (const part of key.split(/(\{\w+\})/)) {
      const m = /^\{(\w+)\}$/.exec(part);
      if (m) {
        names.push(m[1]!);
        re += "(.+?)";
      } else {
        re += escapeRe(part);
        literals += part.length;
      }
    }
    templates.push({ re: new RegExp("^" + re + "$", "s"), out, names, literals });
  }
  // Prefer the most specific template (most literal text) when several match.
  templates.sort((a, b) => b.literals - a.literals);
  return templates;
}

const NUMERIC = /^[\s+\-−]?[\d.,]+\s*[%×x]?$/;

/** Translate one English phrase: exact match, then {placeholder} templates. */
function trOne(text: string, depth: number): string | null {
  const hit = PHRASES_ES[text];
  if (hit) return hit;
  if (depth > 3) return null;
  for (const tpl of phraseTemplates()) {
    const m = tpl.re.exec(text);
    if (!m) continue;
    // A placeholder never swallows a " · " separator; those strings are split below.
    if (tpl.names.some((_, i) => m[i + 1]!.includes(" · "))) continue;
    const vals: Record<string, string> = {};
    tpl.names.forEach((name, i) => {
      const raw = m[i + 1]!;
      vals[name] = NUMERIC.test(raw) ? raw : (trEs(raw, depth + 1) ?? raw);
    });
    return tpl.out.replace(/\{(\w+)\}/g, (all, name: string) =>
      Object.prototype.hasOwnProperty.call(vals, name) ? vals[name]! : all,
    );
  }
  return null;
}

function trEs(text: string, depth = 0): string | null {
  const hit = trOne(text, depth);
  if (hit) return hit;
  if (text.includes(" · ")) {
    const parts = text.split(" · ");
    const mapped = parts.map((p) => trOne(p, depth) ?? p);
    if (mapped.some((p, i) => p !== parts[i])) return mapped.join(" · ");
  }
  return null;
}

/**
 * Translate a panel phrase given as English text (labels from option tables,
 * shared controls). Tries the whole text, {placeholder} templates, then each
 * " · "-separated part. Unknown text is returned unchanged, so numbers and
 * dynamic text stay as is. Captured placeholders are translated too when they
 * are known phrases.
 */
export function tr(text: string, lang: Lang = current): string {
  if (lang !== "es" || typeof text !== "string") return text;
  return trEs(text) ?? text;
}

/** Hook version of tr, re-renders on language switch. */
export function useTr(): (text: string) => string {
  const lang = useLang();
  return (text) => tr(text, lang);
}
