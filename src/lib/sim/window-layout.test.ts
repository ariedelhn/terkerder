import test from "node:test";
import assert from "node:assert/strict";
import {
  WINDOW_LAYOUT_KEY,
  WINDOW_MARGIN,
  WINDOW_IDS,
  defaultWindowLayout,
  clampWindowRect,
  clampLayoutToBounds,
  snapWindowRect,
  openWindowInLayout,
  closeWindowInLayout,
  toggleMinimizeInLayout,
  focusWindowInLayout,
  moveResizeWindowInLayout,
  setWindowDockInLayout,
  topmostOpenWindowId,
  loadWindowLayout,
  saveWindowLayout,
  clearWindowLayout,
} from "./window-layout.ts";

const BOUNDS = { width: 1440, height: 760 };

function makeMemoryStorage() {
  const map = new Map<string, string>();
  return {
    map,
    getItem(key: string) {
      return map.has(key) ? map.get(key)! : null;
    },
    setItem(key: string, value: string) {
      map.set(key, value);
    },
    removeItem(key: string) {
      map.delete(key);
    },
  };
}

test("layout storage key is distinct from the vesper-ledger-v1 save key", () => {
  assert.notEqual(WINDOW_LAYOUT_KEY, "vesper-ledger-v1");
  assert.ok(WINDOW_LAYOUT_KEY.includes("window"));
});

test("default layout opens Overview on the left and Menu on the right without covering the center", () => {
  const layout = defaultWindowLayout(BOUNDS);
  assert.equal(layout.windows.menu.open, true);
  assert.equal(layout.windows.menu.minimized, false);
  assert.equal(layout.windows.overview.open, true);
  assert.equal(layout.windows.overview.minimized, false);
  // Menu sits on the right, Overview sits on the left, leaving center x=720 uncovered.
  assert.ok(layout.windows.menu.rect.x > BOUNDS.width / 2);
  assert.equal(
    layout.windows.menu.rect.x + layout.windows.menu.rect.width,
    BOUNDS.width - WINDOW_MARGIN,
  );
  assert.equal(layout.windows.overview.rect.x, WINDOW_MARGIN);
  assert.ok(layout.windows.overview.rect.x + layout.windows.overview.rect.width < BOUNDS.width / 2);
  // All other panels start closed.
  for (const id of WINDOW_IDS) {
    if (id === "menu" || id === "overview") continue;
    assert.equal(layout.windows[id].open, false);
  }
});

test("existing saved layouts without Overview gain it open once without wiping other windows", () => {
  const store = makeMemoryStorage();
  // Simulate a pre-Overview saved layout (from commit 6ce9042).
  const legacy = defaultWindowLayout(BOUNDS);
  legacy.windows.policy = {
    id: "policy",
    open: true,
    minimized: false,
    dock: null,
    rect: { x: 220, y: 120, width: 440, height: 500 },
    zIndex: 25,
  };
  legacy.windows.charts = {
    id: "charts",
    open: true,
    minimized: true,
    dock: null,
    rect: { x: 500, y: 90, width: 480, height: 520 },
    zIndex: 20,
  };
  legacy.windows.menu = {
    ...legacy.windows.menu,
    dock: "right",
    zIndex: 18,
  };
  const legacyRaw: Record<string, unknown> = {
    version: 1,
    nextZ: 26,
    windows: { ...legacy.windows },
  };
  delete (legacyRaw.windows as Record<string, unknown>).overview;
  store.setItem(WINDOW_LAYOUT_KEY, JSON.stringify(legacyRaw));

  const migrated = loadWindowLayout(BOUNDS, store);
  // Overview is added open by default once.
  assert.equal(migrated.windows.overview.open, true);
  assert.equal(migrated.windows.overview.minimized, false);
  assert.ok(migrated.windows.overview.zIndex > 25);
  assert.ok(migrated.nextZ > migrated.windows.overview.zIndex);
  // All previously saved windows remain intact.
  assert.equal(migrated.windows.policy.open, true);
  assert.equal(migrated.windows.policy.rect.x, 220);
  assert.equal(migrated.windows.charts.open, true);
  assert.equal(migrated.windows.charts.minimized, true);
  assert.equal(migrated.windows.menu.dock, "right");

  // Once saved again with Overview closed, future reloads respect that choice.
  const closedOverview = closeWindowInLayout(migrated, "overview");
  saveWindowLayout(closedOverview, store);
  const reloaded = loadWindowLayout(BOUNDS, store);
  assert.equal(reloaded.windows.overview.open, false);
  assert.equal(reloaded.windows.policy.rect.x, 220);
});

test("clampWindowRect keeps windows inside viewport bounds and respects minimum size", () => {
  const offLeft = clampWindowRect({ x: -200, y: -50, width: 400, height: 300 }, BOUNDS);
  assert.equal(offLeft.x, WINDOW_MARGIN);
  assert.equal(offLeft.y, WINDOW_MARGIN);

  const offRight = clampWindowRect({ x: 2000, y: 1200, width: 400, height: 300 }, BOUNDS);
  assert.equal(offRight.x, BOUNDS.width - WINDOW_MARGIN - 400);
  assert.equal(offRight.y, BOUNDS.height - WINDOW_MARGIN - 300);

  const tooSmall = clampWindowRect({ x: 50, y: 50, width: 100, height: 80 }, BOUNDS, 280, 220);
  assert.equal(tooSmall.width, 280);
  assert.equal(tooSmall.height, 220);

  const tooBig = clampWindowRect({ x: 50, y: 50, width: 3000, height: 2000 }, { width: 900, height: 500 });
  assert.equal(tooBig.width, 900 - WINDOW_MARGIN * 2);
  assert.equal(tooBig.height, 500 - WINDOW_MARGIN * 2);
});

test("clampLayoutToBounds pulls open windows back on screen when the browser shrinks", () => {
  let layout = defaultWindowLayout(BOUNDS);
  layout = openWindowInLayout(layout, "charts", BOUNDS);
  layout = moveResizeWindowInLayout(
    layout,
    "charts",
    { x: 950, y: 400, width: 460, height: 340 },
    BOUNDS,
  );

  const smaller = { width: 1024, height: 560 };
  const clamped = clampLayoutToBounds(layout, smaller);
  const r = clamped.windows.charts.rect;
  assert.ok(r.x >= WINDOW_MARGIN);
  assert.ok(r.y >= WINDOW_MARGIN);
  assert.ok(r.x + r.width <= smaller.width - WINDOW_MARGIN);
  assert.ok(r.y + r.height <= smaller.height - WINDOW_MARGIN);
});

test("snapWindowRect snaps to screen edges within threshold and leaves distant drags alone", () => {
  const nearLeft = snapWindowRect({ x: 20, y: 100, width: 400, height: 300 }, BOUNDS);
  assert.equal(nearLeft.rect.x, WINDOW_MARGIN);
  assert.ok(nearLeft.snappedEdges.includes("left"));

  const nearRight = snapWindowRect(
    { x: BOUNDS.width - WINDOW_MARGIN - 400 - 10, y: 100, width: 400, height: 300 },
    BOUNDS,
  );
  assert.equal(nearRight.rect.x, BOUNDS.width - WINDOW_MARGIN - 400);
  assert.ok(nearRight.snappedEdges.includes("right"));

  const nearBottom = snapWindowRect(
    { x: 300, y: BOUNDS.height - WINDOW_MARGIN - 300 - 12, width: 400, height: 300 },
    BOUNDS,
  );
  assert.equal(nearBottom.rect.y, BOUNDS.height - WINDOW_MARGIN - 300);
  assert.ok(nearBottom.snappedEdges.includes("bottom"));

  const middle = snapWindowRect({ x: 400, y: 200, width: 400, height: 300 }, BOUNDS);
  assert.equal(middle.rect.x, 400);
  assert.equal(middle.rect.y, 200);
  assert.equal(middle.snappedEdges.length, 0);
});

test("snapWindowRect snaps adjacent to another open window", () => {
  const other = { x: 100, y: 100, width: 320, height: 400 };
  const dragged = { x: 432, y: 105, width: 300, height: 350 };
  const snapped = snapWindowRect(dragged, BOUNDS, [other]);
  assert.equal(snapped.rect.x, other.x + other.width + 8);
  assert.equal(snapped.rect.y, other.y);
});

test("open, focus, minimize, dock, and close transitions update z-order and state cleanly", () => {
  let layout = defaultWindowLayout(BOUNDS);
  layout = openWindowInLayout(layout, "policy", BOUNDS);
  layout = openWindowInLayout(layout, "charts", BOUNDS);
  assert.equal(topmostOpenWindowId(layout), "charts");

  layout = focusWindowInLayout(layout, "policy");
  assert.equal(topmostOpenWindowId(layout), "policy");

  layout = toggleMinimizeInLayout(layout, "policy");
  assert.equal(layout.windows.policy.minimized, true);
  assert.equal(topmostOpenWindowId(layout), "charts");

  // Restoring brings it back to front.
  layout = toggleMinimizeInLayout(layout, "policy");
  assert.equal(layout.windows.policy.minimized, false);
  assert.equal(topmostOpenWindowId(layout), "policy");

  layout = setWindowDockInLayout(layout, "charts", "left", BOUNDS);
  assert.equal(layout.windows.charts.dock, "left");

  layout = closeWindowInLayout(layout, "policy");
  assert.equal(layout.windows.policy.open, false);
  assert.equal(layout.windows.policy.minimized, false);
});

test("saveWindowLayout and loadWindowLayout persist state and recover from corrupt JSON", () => {
  const store = makeMemoryStorage();
  let layout = defaultWindowLayout(BOUNDS);
  layout = openWindowInLayout(layout, "expenses", BOUNDS);
  layout = moveResizeWindowInLayout(
    layout,
    "expenses",
    { x: 120, y: 80, width: 620, height: 500 },
    BOUNDS,
  );
  layout = openWindowInLayout(layout, "advisors", BOUNDS);
  layout = toggleMinimizeInLayout(layout, "advisors");

  saveWindowLayout(layout, store);
  assert.ok(store.map.has(WINDOW_LAYOUT_KEY));

  const reloaded = loadWindowLayout(BOUNDS, store);
  assert.equal(reloaded.windows.expenses.open, true);
  assert.equal(reloaded.windows.expenses.rect.x, 120);
  assert.equal(reloaded.windows.expenses.rect.width, 620);
  assert.equal(reloaded.windows.advisors.open, true);
  assert.equal(reloaded.windows.advisors.minimized, true);

  // Corrupt JSON falls back cleanly to default layout.
  store.setItem(WINDOW_LAYOUT_KEY, "{not valid json");
  const recovered = loadWindowLayout(BOUNDS, store);
  assert.equal(recovered.windows.menu.open, true);
  assert.equal(recovered.windows.expenses.open, false);

  // Clear removes the saved key.
  clearWindowLayout(store);
  assert.equal(store.map.has(WINDOW_LAYOUT_KEY), false);
});
