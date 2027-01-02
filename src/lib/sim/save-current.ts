/**
 * Which named save the running game belongs to, so the Save dialog can suggest it.
 * Stored beside the auto-saved city in localStorage.
 */
export const CURRENT_SAVE_KEY = "terkerder-current-save-v1";

export type CurrentSave = { id: string; name: string };

type NamedSlot = { id: string; note: string; year: number };

export function cleanSaveName(value: string): string {
  return value.replace(/\s+/g, " ").trim().slice(0, 20);
}

export function parseCurrentSave(raw: string | null): CurrentSave | null {
  if (!raw) return null;
  try {
    const value: unknown = JSON.parse(raw);
    if (!value || typeof value !== "object") return null;
    const { id, name } = value as Record<string, unknown>;
    if (typeof id !== "string" || typeof name !== "string") return null;
    const clean = cleanSaveName(name);
    return clean ? { id, name: clean } : null;
  } catch {
    return null;
  }
}

export function loadCurrentSave(): CurrentSave | null {
  try {
    return parseCurrentSave(localStorage.getItem(CURRENT_SAVE_KEY));
  } catch {
    return null;
  }
}

export function storeCurrentSave(current: CurrentSave | null): void {
  try {
    if (current) localStorage.setItem(CURRENT_SAVE_KEY, JSON.stringify(current));
    else localStorage.removeItem(CURRENT_SAVE_KEY);
  } catch {
    // ignore
  }
}

/**
 * The slot a save under `typed` would overwrite: the slot with that name
 * (case-insensitive). If several share the name, the one the game is on wins,
 * otherwise the newest. Null when the name is blank or unused.
 */
export function overwriteTarget<T extends NamedSlot>(
  saves: readonly T[],
  typed: string,
  current: CurrentSave | null,
): T | null {
  const name = cleanSaveName(typed).toLowerCase();
  if (!name) return null;
  const matches = saves.filter((slot) => cleanSaveName(slot.note).toLowerCase() === name);
  if (matches.length === 0) return null;
  const own = current ? matches.find((slot) => slot.id === current.id) : undefined;
  return own ?? matches[0]!;
}

/**
 * The current save if its slot still exists (with the slot's stored name),
 * else null. Used to prefill the Save dialog.
 */
export function liveCurrentSave<T extends NamedSlot>(
  saves: readonly T[],
  current: CurrentSave | null,
): (CurrentSave & { year: number }) | null {
  if (!current) return null;
  const slot = saves.find((s) => s.id === current.id);
  if (!slot || !cleanSaveName(slot.note)) return null;
  return { id: slot.id, name: cleanSaveName(slot.note), year: slot.year };
}
