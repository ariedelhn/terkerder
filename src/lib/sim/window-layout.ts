import type { Tab } from "@/components/ledger/panels/tabs";

export type WindowId = "menu" | "overview" | "inspect" | "advisor-chat" | Tab;
export type DockSide = "left" | "right" | null;
export type EdgeName = "left" | "right" | "top" | "bottom";

export interface WindowRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface PlayfieldBounds {
  width: number;
  height: number;
}

export interface WindowState {
  id: WindowId;
  open: boolean;
  minimized: boolean;
  dock: DockSide;
  rect: WindowRect;
  zIndex: number;
}

export interface WindowLayout {
  version: 1;
  windows: Record<WindowId, WindowState>;
  nextZ: number;
}

export interface SnapResult {
  rect: WindowRect;
  snappedEdges: EdgeName[];
}

export interface WindowSpec {
  id: WindowId;
  title: string;
  defaultWidth: number;
  defaultHeight: number;
  minWidth: number;
  minHeight: number;
}

export const WINDOW_LAYOUT_KEY = "terkerder-desktop-windows-v1";
export const WINDOW_MARGIN = 10;
export const SNAP_THRESHOLD = 16;
export const MIN_WINDOW_WIDTH = 280;
export const MIN_WINDOW_HEIGHT = 220;
export const DOCK_COLUMN_WIDTH = 340;

export const WINDOW_SPECS: readonly WindowSpec[] = [
  { id: "menu", title: "Menu", defaultWidth: 310, defaultHeight: 540, minWidth: 260, minHeight: 260 },
  { id: "overview", title: "Overview", defaultWidth: 360, defaultHeight: 370, minWidth: 280, minHeight: 220 },
  { id: "inspect", title: "Inspector", defaultWidth: 320, defaultHeight: 290, minWidth: 260, minHeight: 200 },
  { id: "advisors", title: "Advisors", defaultWidth: 420, defaultHeight: 500, minWidth: 280, minHeight: 240 },
  { id: "advisor-chat", title: "Advisor Chat", defaultWidth: 440, defaultHeight: 560, minWidth: 320, minHeight: 340 },
  { id: "chronicle", title: "Chronicle", defaultWidth: 420, defaultHeight: 500, minWidth: 280, minHeight: 240 },
  { id: "sectors", title: "Jobs", defaultWidth: 440, defaultHeight: 520, minWidth: 300, minHeight: 240 },
  { id: "city", title: "City", defaultWidth: 440, defaultHeight: 540, minWidth: 300, minHeight: 260 },
  { id: "policy", title: "Policy", defaultWidth: 440, defaultHeight: 540, minWidth: 300, minHeight: 260 },
  { id: "technology", title: "Auto", defaultWidth: 430, defaultHeight: 520, minWidth: 300, minHeight: 240 },
  { id: "research", title: "Research", defaultWidth: 420, defaultHeight: 500, minWidth: 280, minHeight: 240 },
  { id: "people", title: "People", defaultWidth: 420, defaultHeight: 500, minWidth: 280, minHeight: 240 },
  { id: "figures", title: "Figures", defaultWidth: 440, defaultHeight: 540, minWidth: 300, minHeight: 260 },
  { id: "charts", title: "Charts", defaultWidth: 480, defaultHeight: 540, minWidth: 320, minHeight: 260 },
  { id: "expenses", title: "Books", defaultWidth: 580, defaultHeight: 540, minWidth: 320, minHeight: 260 },
];

export const WINDOW_IDS: readonly WindowId[] = WINDOW_SPECS.map((s) => s.id);

const SPEC_MAP: Record<WindowId, WindowSpec> = Object.fromEntries(
  WINDOW_SPECS.map((spec) => [spec.id, spec]),
) as Record<WindowId, WindowSpec>;

export function getWindowSpec(id: WindowId): WindowSpec {
  return SPEC_MAP[id];
}

export function isWindowId(value: unknown): value is WindowId {
  return typeof value === "string" && value in SPEC_MAP;
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

export function clampWindowRect(
  rect: WindowRect,
  bounds: PlayfieldBounds,
  minWidth = MIN_WINDOW_WIDTH,
  minHeight = MIN_WINDOW_HEIGHT,
): WindowRect {
  const safeBoundsW = Math.max(200, Math.floor(bounds.width));
  const safeBoundsH = Math.max(160, Math.floor(bounds.height));
  const margin = WINDOW_MARGIN;

  const maxW = Math.max(180, safeBoundsW - margin * 2);
  const maxH = Math.max(140, safeBoundsH - margin * 2);
  const effMinW = Math.min(minWidth, maxW);
  const effMinH = Math.min(minHeight, maxH);

  const width = Math.round(Math.min(maxW, Math.max(effMinW, rect.width)));
  const height = Math.round(Math.min(maxH, Math.max(effMinH, rect.height)));

  const maxX = Math.max(margin, safeBoundsW - margin - width);
  const maxY = Math.max(margin, safeBoundsH - margin - height);

  const x = Math.round(Math.min(maxX, Math.max(margin, rect.x)));
  const y = Math.round(Math.min(maxY, Math.max(margin, rect.y)));

  return { x, y, width, height };
}

export function snapWindowRect(
  rect: WindowRect,
  bounds: PlayfieldBounds,
  others: readonly WindowRect[] = [],
  threshold = SNAP_THRESHOLD,
): SnapResult {
  let { x, y } = rect;
  const { width, height } = rect;
  const snapped = new Set<EdgeName>();

  const leftEdge = WINDOW_MARGIN;
  const rightEdge = Math.max(leftEdge, Math.floor(bounds.width) - WINDOW_MARGIN - width);
  const topEdge = WINDOW_MARGIN;
  const bottomEdge = Math.max(topEdge, Math.floor(bounds.height) - WINDOW_MARGIN - height);

  // Snap to playfield edges first (strongest affordance).
  if (Math.abs(x - leftEdge) <= threshold) {
    x = leftEdge;
    snapped.add("left");
  } else if (Math.abs(x - rightEdge) <= threshold) {
    x = rightEdge;
    snapped.add("right");
  }

  if (Math.abs(y - topEdge) <= threshold) {
    y = topEdge;
    snapped.add("top");
  } else if (Math.abs(y - bottomEdge) <= threshold) {
    y = bottomEdge;
    snapped.add("bottom");
  }

  // Snap to nearby open floating windows if not already snapped on that axis.
  const winGap = 8;
  const winThreshold = Math.min(12, threshold);
  const xSnapped = snapped.has("left") || snapped.has("right");
  const ySnapped = snapped.has("top") || snapped.has("bottom");

  for (const other of others) {
    const verticalOverlap =
      y <= other.y + other.height + winGap + winThreshold &&
      y + height >= other.y - winGap - winThreshold;
    const horizontalOverlap =
      x <= other.x + other.width + winGap + winThreshold &&
      x + width >= other.x - winGap - winThreshold;

    if (!xSnapped && verticalOverlap) {
      const snapRightOfOther = other.x + other.width + winGap;
      const snapLeftOfOther = other.x - width - winGap;
      if (Math.abs(x - snapRightOfOther) <= winThreshold) {
        x = snapRightOfOther;
        snapped.add("left");
      } else if (Math.abs(x - snapLeftOfOther) <= winThreshold) {
        x = snapLeftOfOther;
        snapped.add("right");
      } else if (Math.abs(x - other.x) <= winThreshold) {
        x = other.x;
        snapped.add("left");
      }
    }

    if (!ySnapped && horizontalOverlap) {
      const snapBelowOther = other.y + other.height + winGap;
      const snapAboveOther = other.y - height - winGap;
      if (Math.abs(y - snapBelowOther) <= winThreshold) {
        y = snapBelowOther;
        snapped.add("top");
      } else if (Math.abs(y - snapAboveOther) <= winThreshold) {
        y = snapAboveOther;
        snapped.add("bottom");
      } else if (Math.abs(y - other.y) <= winThreshold) {
        y = other.y;
        snapped.add("top");
      }
    }
  }

  const clamped = clampWindowRect({ x, y, width, height }, bounds, 180, 140);
  return {
    rect: clamped,
    snappedEdges: Array.from(snapped),
  };
}

export function defaultWindowLayout(bounds: PlayfieldBounds): WindowLayout {
  const safeW = Math.max(800, Math.floor(bounds.width));
  const safeH = Math.max(480, Math.floor(bounds.height));
  const windows = {} as Record<WindowId, WindowState>;

  let cascadeIndex = 0;
  for (const spec of WINDOW_SPECS) {
    if (spec.id === "menu") {
      // First-use default: Menu window on the right edge, leaving the city center open.
      const height = Math.min(spec.defaultHeight, safeH - WINDOW_MARGIN * 2);
      const rect = clampWindowRect(
        {
          x: safeW - spec.defaultWidth - WINDOW_MARGIN,
          y: WINDOW_MARGIN,
          width: spec.defaultWidth,
          height,
        },
        bounds,
        spec.minWidth,
        spec.minHeight,
      );
      windows[spec.id] = {
        id: spec.id,
        open: true,
        minimized: false,
        dock: null,
        rect,
        zIndex: 10,
      };
    } else if (spec.id === "overview") {
      // First-use default: Overview executive summary on the left edge, keeping the center clear.
      const height = Math.min(spec.defaultHeight, safeH - WINDOW_MARGIN * 2);
      const rect = clampWindowRect(
        {
          x: WINDOW_MARGIN,
          y: WINDOW_MARGIN,
          width: spec.defaultWidth,
          height,
        },
        bounds,
        spec.minWidth,
        spec.minHeight,
      );
      windows[spec.id] = {
        id: spec.id,
        open: true,
        minimized: false,
        dock: null,
        rect,
        zIndex: 11,
      };
    } else {
      const step = (cascadeIndex % 6) * 28;
      const colOffset = cascadeIndex >= 6 ? 48 : 0;
      const rect = clampWindowRect(
        {
          x: WINDOW_MARGIN + 40 + step + colOffset,
          y: WINDOW_MARGIN + 36 + step,
          width: spec.defaultWidth,
          height: Math.min(spec.defaultHeight, safeH - WINDOW_MARGIN * 2),
        },
        bounds,
        spec.minWidth,
        spec.minHeight,
      );
      windows[spec.id] = {
        id: spec.id,
        open: false,
        minimized: false,
        dock: null,
        rect,
        zIndex: 1,
      };
      cascadeIndex += 1;
    }
  }

  return {
    version: 1,
    windows,
    nextZ: 12,
  };
}

export function clampLayoutToBounds(layout: WindowLayout, bounds: PlayfieldBounds): WindowLayout {
  let changed = false;
  const nextWindows = { ...layout.windows };
  for (const id of WINDOW_IDS) {
    const win = layout.windows[id];
    const spec = SPEC_MAP[id];
    const clamped = clampWindowRect(win.rect, bounds, spec.minWidth, spec.minHeight);
    if (
      clamped.x !== win.rect.x ||
      clamped.y !== win.rect.y ||
      clamped.width !== win.rect.width ||
      clamped.height !== win.rect.height
    ) {
      nextWindows[id] = { ...win, rect: clamped };
      changed = true;
    }
  }
  return changed ? { ...layout, windows: nextWindows } : layout;
}

export function focusWindowInLayout(layout: WindowLayout, id: WindowId): WindowLayout {
  const win = layout.windows[id];
  if (!win) return layout;
  const highest = Math.max(...WINDOW_IDS.map((k) => layout.windows[k].zIndex));
  if (win.zIndex === highest && layout.nextZ > highest) return layout;
  const zIndex = Math.max(layout.nextZ, highest + 1);
  return {
    ...layout,
    nextZ: zIndex + 1,
    windows: {
      ...layout.windows,
      [id]: { ...win, zIndex },
    },
  };
}

export function openWindowInLayout(
  layout: WindowLayout,
  id: WindowId,
  bounds: PlayfieldBounds,
): WindowLayout {
  const win = layout.windows[id];
  if (!win) return layout;
  const spec = SPEC_MAP[id];
  const rect = clampWindowRect(win.rect, bounds, spec.minWidth, spec.minHeight);
  const zIndex = layout.nextZ;
  return {
    ...layout,
    nextZ: zIndex + 1,
    windows: {
      ...layout.windows,
      [id]: {
        ...win,
        open: true,
        minimized: false,
        rect,
        zIndex,
      },
    },
  };
}

export function closeWindowInLayout(layout: WindowLayout, id: WindowId): WindowLayout {
  const win = layout.windows[id];
  if (!win || !win.open) return layout;
  return {
    ...layout,
    windows: {
      ...layout.windows,
      [id]: { ...win, open: false, minimized: false },
    },
  };
}

export function toggleMinimizeInLayout(layout: WindowLayout, id: WindowId): WindowLayout {
  const win = layout.windows[id];
  if (!win || !win.open) return layout;
  const minimized = !win.minimized;
  const zIndex = minimized ? win.zIndex : layout.nextZ;
  return {
    ...layout,
    nextZ: minimized ? layout.nextZ : zIndex + 1,
    windows: {
      ...layout.windows,
      [id]: { ...win, minimized, zIndex },
    },
  };
}

export function moveResizeWindowInLayout(
  layout: WindowLayout,
  id: WindowId,
  rect: WindowRect,
  bounds: PlayfieldBounds,
): WindowLayout {
  const win = layout.windows[id];
  if (!win) return layout;
  const spec = SPEC_MAP[id];
  const clamped = clampWindowRect(rect, bounds, spec.minWidth, spec.minHeight);
  const zIndex = layout.nextZ;
  return {
    ...layout,
    nextZ: zIndex + 1,
    windows: {
      ...layout.windows,
      [id]: {
        ...win,
        dock: null,
        rect: clamped,
        zIndex,
      },
    },
  };
}

export function setWindowDockInLayout(
  layout: WindowLayout,
  id: WindowId,
  dock: DockSide,
  bounds: PlayfieldBounds,
): WindowLayout {
  const win = layout.windows[id];
  if (!win) return layout;
  const spec = SPEC_MAP[id];
  const rect = clampWindowRect(win.rect, bounds, spec.minWidth, spec.minHeight);
  const zIndex = layout.nextZ;
  return {
    ...layout,
    nextZ: zIndex + 1,
    windows: {
      ...layout.windows,
      [id]: {
        ...win,
        open: true,
        minimized: false,
        dock,
        rect,
        zIndex,
      },
    },
  };
}

export function topmostOpenWindowId(layout: WindowLayout): WindowId | null {
  let best: WindowState | null = null;
  for (const id of WINDOW_IDS) {
    const win = layout.windows[id];
    if (!win.open || win.minimized) continue;
    if (!best || win.zIndex > best.zIndex) best = win;
  }
  return best ? best.id : null;
}

export function parseWindowLayout(raw: string | null, bounds: PlayfieldBounds): WindowLayout {
  const fallback = defaultWindowLayout(bounds);
  if (!raw) return fallback;
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return fallback;
  }
  if (!isRecord(parsed) || parsed.version !== 1 || !isRecord(parsed.windows)) {
    return fallback;
  }

  const windows = { ...fallback.windows };
  let maxZ = 10;
  const missingIds: WindowId[] = [];

  for (const id of WINDOW_IDS) {
    const entry = parsed.windows[id];
    if (!isRecord(entry)) {
      missingIds.push(id);
      continue;
    }
    const spec = SPEC_MAP[id];
    const rawRect = entry.rect;
    let rect = fallback.windows[id].rect;
    if (
      isRecord(rawRect) &&
      isFiniteNumber(rawRect.x) &&
      isFiniteNumber(rawRect.y) &&
      isFiniteNumber(rawRect.width) &&
      isFiniteNumber(rawRect.height)
    ) {
      rect = clampWindowRect(
        { x: rawRect.x, y: rawRect.y, width: rawRect.width, height: rawRect.height },
        bounds,
        spec.minWidth,
        spec.minHeight,
      );
    }
    const dock: DockSide =
      entry.dock === "left" || entry.dock === "right" ? entry.dock : null;
    const zIndex = isFiniteNumber(entry.zIndex) && entry.zIndex > 0 ? Math.round(entry.zIndex) : 1;
    if (zIndex > maxZ) maxZ = zIndex;

    windows[id] = {
      id,
      open: Boolean(entry.open),
      minimized: Boolean(entry.open) && Boolean(entry.minimized),
      dock,
      rect,
      zIndex,
    };
  }

  for (const id of missingIds) {
    if (windows[id].open) {
      maxZ += 1;
      windows[id] = { ...windows[id], zIndex: maxZ };
    }
  }

  const nextZ =
    isFiniteNumber(parsed.nextZ) && parsed.nextZ > maxZ
      ? Math.round(parsed.nextZ)
      : maxZ + 1;

  return {
    version: 1,
    windows,
    nextZ,
  };
}

export function loadWindowLayout(
  bounds: PlayfieldBounds,
  storage?: Pick<Storage, "getItem">,
): WindowLayout {
  try {
    const store = storage ?? (typeof localStorage !== "undefined" ? localStorage : undefined);
    if (!store) return defaultWindowLayout(bounds);
    return parseWindowLayout(store.getItem(WINDOW_LAYOUT_KEY), bounds);
  } catch {
    return defaultWindowLayout(bounds);
  }
}

export function saveWindowLayout(
  layout: WindowLayout,
  storage?: Pick<Storage, "setItem">,
): void {
  try {
    const store = storage ?? (typeof localStorage !== "undefined" ? localStorage : undefined);
    if (!store) return;
    store.setItem(WINDOW_LAYOUT_KEY, JSON.stringify(layout));
  } catch {
    // Ignore quota or privacy-mode storage errors.
  }
}

export function clearWindowLayout(storage?: Pick<Storage, "removeItem">): void {
  try {
    const store = storage ?? (typeof localStorage !== "undefined" ? localStorage : undefined);
    if (!store) return;
    store.removeItem(WINDOW_LAYOUT_KEY);
  } catch {
    // Ignore storage errors.
  }
}
