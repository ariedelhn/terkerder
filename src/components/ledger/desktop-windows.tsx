import {
  useEffect,
  useRef,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from "react";
import { GripVertical, Minus, PanelLeft, PanelRight, SquareArrowOutUpLeft, X } from "lucide-react";
import { playClick } from "@/lib/sim/sound";
import { useT, windowTitle } from "@/lib/i18n";
import {
  clampWindowRect,
  getWindowSpec,
  snapWindowRect,
  WINDOW_IDS,
  type DockSide,
  type PlayfieldBounds,
  type WindowId,
  type WindowLayout,
  type WindowRect,
  type WindowState,
} from "@/lib/sim/window-layout";

type ResizeDir = "n" | "s" | "e" | "w" | "ne" | "nw" | "se" | "sw";

interface DesktopWindowLayerProps {
  layout: WindowLayout;
  bounds: PlayfieldBounds;
  topmostId: WindowId | null;
  renderContent: (id: WindowId) => ReactNode;
  onFocus: (id: WindowId) => void;
  onClose: (id: WindowId) => void;
  onToggleMinimize: (id: WindowId) => void;
  onCommitRect: (id: WindowId, rect: WindowRect) => void;
  onSetDock: (id: WindowId, dock: DockSide) => void;
}

export function DesktopWindowLayer({
  layout,
  bounds,
  topmostId,
  renderContent,
  onFocus,
  onClose,
  onToggleMinimize,
  onCommitRect,
  onSetDock,
}: DesktopWindowLayerProps) {
  const { t, lang } = useT();
  const openWindows = WINDOW_IDS.map((id) => layout.windows[id]).filter((w) => w.open);
  const floatingWindows = openWindows.filter((w) => !w.minimized && w.dock === null);
  const leftDocked = openWindows
    .filter((w) => !w.minimized && w.dock === "left")
    .sort((a, b) => a.zIndex - b.zIndex);
  const rightDocked = openWindows
    .filter((w) => !w.minimized && w.dock === "right")
    .sort((a, b) => a.zIndex - b.zIndex);
  const minimizedWindows = openWindows.filter((w) => w.minimized);

  return (
    <div
      className="pointer-events-none absolute inset-0 overflow-hidden"
      data-testid="desktop-windows-layer"
    >
      {leftDocked.length > 0 ? (
        <div
          className="pointer-events-none absolute top-2 bottom-2 left-2 z-20 flex w-[340px] max-w-[36vw] flex-col gap-2"
          data-testid="dock-column-left"
        >
          {leftDocked.map((win) => (
            <DockedWindow
              key={win.id}
              win={win}
              focused={win.id === topmostId}
              bounds={bounds}
              onFocus={onFocus}
              onClose={onClose}
              onToggleMinimize={onToggleMinimize}
              onUndock={(rect) => onCommitRect(win.id, rect)}
              onToggleDock={() => onSetDock(win.id, null)}
            >
              {renderContent(win.id)}
            </DockedWindow>
          ))}
        </div>
      ) : null}

      {rightDocked.length > 0 ? (
        <div
          className="pointer-events-none absolute top-2 right-2 bottom-2 z-20 flex w-[340px] max-w-[36vw] flex-col gap-2"
          data-testid="dock-column-right"
        >
          {rightDocked.map((win) => (
            <DockedWindow
              key={win.id}
              win={win}
              focused={win.id === topmostId}
              bounds={bounds}
              onFocus={onFocus}
              onClose={onClose}
              onToggleMinimize={onToggleMinimize}
              onUndock={(rect) => onCommitRect(win.id, rect)}
              onToggleDock={() => onSetDock(win.id, null)}
            >
              {renderContent(win.id)}
            </DockedWindow>
          ))}
        </div>
      ) : null}

      {floatingWindows.map((win) => {
        const otherRects = floatingWindows
          .filter((other) => other.id !== win.id)
          .map((other) => other.rect);
        return (
          <FloatingWindow
            key={win.id}
            win={win}
            focused={win.id === topmostId}
            bounds={bounds}
            otherRects={otherRects}
            onFocus={onFocus}
            onClose={onClose}
            onToggleMinimize={onToggleMinimize}
            onCommitRect={onCommitRect}
            onSetDock={onSetDock}
          >
            {renderContent(win.id)}
          </FloatingWindow>
        );
      })}

      {minimizedWindows.length > 0 ? (
        <div
          className="pointer-events-auto absolute bottom-10 left-2 z-[900] flex max-w-[calc(100%-1rem)] flex-wrap items-center gap-1.5"
          role="region"
          aria-label={t("win.minimized")}
          data-testid="minimized-dock"
        >
          {minimizedWindows.map((win) => {
            const spec = getWindowSpec(win.id);
            const title = windowTitle(win.id, spec.title, lang);
            return (
              <div
                key={win.id}
                className="flex items-center overflow-hidden rounded-xl border border-white/15 bg-[#0c1218]/90 shadow-lg backdrop-blur-md"
                data-testid={"minimized-pill-" + win.id}
              >
                <button
                  type="button"
                  className="flex min-h-9 items-center gap-1.5 px-3 text-sm font-semibold text-foreground transition-colors hover:bg-white/10"
                  aria-label={t("win.restore", { name: title })}
                  data-testid={"window-restore-" + win.id}
                  onClick={() => {
                    playClick();
                    onToggleMinimize(win.id);
                  }}
                >
                  <span className="size-1.5 rounded-full bg-accent" aria-hidden="true" />
                  <span>{title}</span>
                </button>
                <button
                  type="button"
                  className="flex size-9 items-center justify-center border-l border-white/10 text-muted-foreground transition-colors hover:bg-white/10 hover:text-foreground"
                  aria-label={t("win.close", { name: title })}
                  onClick={() => {
                    playClick();
                    onClose(win.id);
                  }}
                >
                  <X className="size-3.5" strokeWidth={1.75} aria-hidden="true" />
                </button>
              </div>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}

interface FloatingWindowProps {
  win: WindowState;
  focused: boolean;
  bounds: PlayfieldBounds;
  otherRects: WindowRect[];
  children: ReactNode;
  onFocus: (id: WindowId) => void;
  onClose: (id: WindowId) => void;
  onToggleMinimize: (id: WindowId) => void;
  onCommitRect: (id: WindowId, rect: WindowRect) => void;
  onSetDock: (id: WindowId, dock: DockSide) => void;
}

function FloatingWindow({
  win,
  focused,
  bounds,
  otherRects,
  children,
  onFocus,
  onClose,
  onToggleMinimize,
  onCommitRect,
  onSetDock,
}: FloatingWindowProps) {
  const spec = getWindowSpec(win.id);
  const { t, lang } = useT();
  const title = windowTitle(win.id, spec.title, lang);
  const elRef = useRef<HTMLElement>(null);
  const dragRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    startRect: WindowRect;
    latestRect: WindowRect;
    moved: boolean;
  } | null>(null);
  const resizeRef = useRef<{
    pointerId: number;
    dir: ResizeDir;
    startX: number;
    startY: number;
    startRect: WindowRect;
    latestRect: WindowRect;
    rafId: number | null;
  } | null>(null);

  useEffect(() => {
    return () => {
      if (resizeRef.current?.rafId != null) {
        cancelAnimationFrame(resizeRef.current.rafId);
      }
    };
  }, []);

  const handleTitlePointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    if ((e.target as HTMLElement).closest("button")) return;
    e.preventDefault();
    onFocus(win.id);
    e.currentTarget.setPointerCapture(e.pointerId);
    dragRef.current = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      startRect: { ...win.rect },
      latestRect: { ...win.rect },
      moved: false,
    };
    if (elRef.current) {
      elRef.current.style.willChange = "transform";
    }
  };

  const handleTitlePointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    const el = elRef.current;
    if (!drag || !el || drag.pointerId !== e.pointerId) return;
    const dx = e.clientX - drag.startX;
    const dy = e.clientY - drag.startY;
    if (!drag.moved && Math.abs(dx) < 2 && Math.abs(dy) < 2) return;
    drag.moved = true;

    const candidate: WindowRect = {
      x: drag.startRect.x + dx,
      y: drag.startRect.y + dy,
      width: drag.startRect.width,
      height: drag.startRect.height,
    };
    const snapped = snapWindowRect(candidate, bounds, otherRects);
    drag.latestRect = snapped.rect;

    const tx = snapped.rect.x - drag.startRect.x;
    const ty = snapped.rect.y - drag.startRect.y;
    el.style.transform = `translate3d(${tx}px, ${ty}px, 0)`;
    if (snapped.snappedEdges.length > 0) {
      el.dataset.snapped = snapped.snappedEdges.join(" ");
    } else {
      delete el.dataset.snapped;
    }
  };

  const finishDrag = (e: ReactPointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    const el = elRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    dragRef.current = null;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    if (el) {
      el.style.transform = "";
      el.style.willChange = "";
      delete el.dataset.snapped;
    }
    if (drag.moved) {
      onCommitRect(win.id, drag.latestRect);
    }
  };

  const startResize = (dir: ResizeDir) => (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    onFocus(win.id);
    e.currentTarget.setPointerCapture(e.pointerId);
    resizeRef.current = {
      pointerId: e.pointerId,
      dir,
      startX: e.clientX,
      startY: e.clientY,
      startRect: { ...win.rect },
      latestRect: { ...win.rect },
      rafId: null,
    };
  };

  const moveResize = (e: ReactPointerEvent<HTMLDivElement>) => {
    const rz = resizeRef.current;
    const el = elRef.current;
    if (!rz || !el || rz.pointerId !== e.pointerId) return;

    const dx = e.clientX - rz.startX;
    const dy = e.clientY - rz.startY;
    let { x, y, width, height } = rz.startRect;

    if (rz.dir.includes("e")) width += dx;
    if (rz.dir.includes("s")) height += dy;
    if (rz.dir.includes("w")) {
      const nextW = Math.max(spec.minWidth, width - dx);
      x += width - nextW;
      width = nextW;
    }
    if (rz.dir.includes("n")) {
      const nextH = Math.max(spec.minHeight, height - dy);
      y += height - nextH;
      height = nextH;
    }

    const clamped = clampWindowRect({ x, y, width, height }, bounds, spec.minWidth, spec.minHeight);
    rz.latestRect = clamped;

    if (rz.rafId == null) {
      rz.rafId = requestAnimationFrame(() => {
        if (!resizeRef.current || !elRef.current) return;
        const r = resizeRef.current.latestRect;
        elRef.current.style.left = r.x + "px";
        elRef.current.style.top = r.y + "px";
        elRef.current.style.width = r.width + "px";
        elRef.current.style.height = r.height + "px";
        resizeRef.current.rafId = null;
      });
    }
  };

  const endResize = (e: ReactPointerEvent<HTMLDivElement>) => {
    const rz = resizeRef.current;
    if (!rz || rz.pointerId !== e.pointerId) return;
    if (rz.rafId != null) cancelAnimationFrame(rz.rafId);
    resizeRef.current = null;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    onCommitRect(win.id, rz.latestRect);
  };

  const preferredDock: DockSide =
    win.rect.x + win.rect.width / 2 < bounds.width / 2 ? "left" : "right";

  return (
    <section
      ref={elRef}
      role="region"
      aria-label={title}
      data-testid={"window-" + win.id}
      data-window-id={win.id}
      data-focused={focused ? "true" : undefined}
      className={
        "desktop-window pointer-events-auto absolute flex flex-col overflow-hidden rounded-2xl border bg-[#0c1218]/90 shadow-2xl backdrop-blur-md transition-[border-color,box-shadow] duration-150 " +
        (focused ? "border-accent/50 shadow-[0_18px_48px_rgba(0,0,0,0.55)]" : "border-white/15")
      }
      style={{
        left: win.rect.x + "px",
        top: win.rect.y + "px",
        width: win.rect.width + "px",
        height: win.rect.height + "px",
        zIndex: Math.min(850, 30 + win.zIndex),
      }}
      onPointerDownCapture={() => {
        if (!focused) onFocus(win.id);
      }}
    >
      <div
        className="flex h-10 shrink-0 cursor-grab items-center gap-1.5 border-b border-white/10 bg-[#121b26]/90 px-2.5 select-none active:cursor-grabbing"
        data-testid={"window-titlebar-" + win.id}
        onPointerDown={handleTitlePointerDown}
        onPointerMove={handleTitlePointerMove}
        onPointerUp={finishDrag}
        onPointerCancel={finishDrag}
        onDoubleClick={(e) => {
          if ((e.target as HTMLElement).closest("button")) return;
          playClick();
          onToggleMinimize(win.id);
        }}
      >
        <GripVertical className="size-3.5 shrink-0 text-subtle" aria-hidden="true" />
        <h2 className="min-w-0 flex-1 truncate font-display text-base font-semibold text-foreground">
          {title}
        </h2>
        <button
          type="button"
          className="flex size-7 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-white/10 hover:text-foreground"
          aria-label={
            preferredDock === "left"
              ? t("win.dockLeft", { name: title })
              : t("win.dockRight", { name: title })
          }
          title={preferredDock === "left" ? t("win.dockLeftTitle") : t("win.dockRightTitle")}
          data-testid={"window-dock-" + win.id}
          onClick={() => {
            playClick();
            onSetDock(win.id, preferredDock);
          }}
        >
          {preferredDock === "left" ? (
            <PanelLeft className="size-3.5" strokeWidth={1.75} aria-hidden="true" />
          ) : (
            <PanelRight className="size-3.5" strokeWidth={1.75} aria-hidden="true" />
          )}
        </button>
        <button
          type="button"
          className="flex size-7 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-white/10 hover:text-foreground"
          aria-label={t("win.minimize", { name: title })}
          title={t("win.minimizeTitle")}
          data-testid={"window-minimize-" + win.id}
          onClick={() => {
            playClick();
            onToggleMinimize(win.id);
          }}
        >
          <Minus className="size-3.5" strokeWidth={1.75} aria-hidden="true" />
        </button>
        <button
          type="button"
          className="flex size-7 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-white/10 hover:text-foreground"
          aria-label={t("win.close", { name: title })}
          title={t("win.closeTitle")}
          data-testid={"window-close-" + win.id}
          onClick={() => {
            playClick();
            onClose(win.id);
          }}
        >
          <X className="size-4" strokeWidth={1.75} aria-hidden="true" />
        </button>
      </div>

      <div
        className={
          win.id === "advisor-chat"
            ? "flex min-h-0 flex-1 flex-col overflow-hidden px-3.5 py-3"
            : "min-h-0 flex-1 overflow-y-auto overscroll-contain px-3.5 py-3"
        }
      >
        <div className={win.id === "advisor-chat" ? "ledger-panel flex h-full min-h-0 flex-col" : "ledger-panel"}>
          {children}
        </div>
      </div>

      {/* Edge & corner resize handles */}
      <div
        className="absolute inset-x-3 top-0 h-1.5 cursor-ns-resize"
        onPointerDown={startResize("n")}
        onPointerMove={moveResize}
        onPointerUp={endResize}
        onPointerCancel={endResize}
      />
      <div
        className="absolute inset-x-3 bottom-0 h-1.5 cursor-ns-resize"
        onPointerDown={startResize("s")}
        onPointerMove={moveResize}
        onPointerUp={endResize}
        onPointerCancel={endResize}
      />
      <div
        className="absolute inset-y-3 left-0 w-1.5 cursor-ew-resize"
        onPointerDown={startResize("w")}
        onPointerMove={moveResize}
        onPointerUp={endResize}
        onPointerCancel={endResize}
      />
      <div
        className="absolute inset-y-3 right-0 w-1.5 cursor-ew-resize"
        onPointerDown={startResize("e")}
        onPointerMove={moveResize}
        onPointerUp={endResize}
        onPointerCancel={endResize}
      />
      <div
        className="absolute top-0 left-0 size-3 cursor-nwse-resize"
        onPointerDown={startResize("nw")}
        onPointerMove={moveResize}
        onPointerUp={endResize}
        onPointerCancel={endResize}
      />
      <div
        className="absolute top-0 right-0 size-3 cursor-nesw-resize"
        onPointerDown={startResize("ne")}
        onPointerMove={moveResize}
        onPointerUp={endResize}
        onPointerCancel={endResize}
      />
      <div
        className="absolute bottom-0 left-0 size-3 cursor-nesw-resize"
        onPointerDown={startResize("sw")}
        onPointerMove={moveResize}
        onPointerUp={endResize}
        onPointerCancel={endResize}
      />
      <div
        className="absolute right-0 bottom-0 flex size-4 cursor-nwse-resize items-end justify-end p-0.5 text-white/30 hover:text-accent/80"
        aria-hidden="true"
        data-testid={"window-resize-" + win.id}
        onPointerDown={startResize("se")}
        onPointerMove={moveResize}
        onPointerUp={endResize}
        onPointerCancel={endResize}
      >
        <svg viewBox="0 0 10 10" className="size-2.5">
          <path d="M9 1L1 9M9 5L5 9" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
        </svg>
      </div>
    </section>
  );
}

interface DockedWindowProps {
  win: WindowState;
  focused: boolean;
  bounds: PlayfieldBounds;
  children: ReactNode;
  onFocus: (id: WindowId) => void;
  onClose: (id: WindowId) => void;
  onToggleMinimize: (id: WindowId) => void;
  onUndock: (rect: WindowRect) => void;
  onToggleDock: () => void;
}

function DockedWindow({
  win,
  focused,
  bounds,
  children,
  onFocus,
  onClose,
  onToggleMinimize,
  onUndock,
  onToggleDock,
}: DockedWindowProps) {
  const spec = getWindowSpec(win.id);
  const { t, lang } = useT();
  const title = windowTitle(win.id, spec.title, lang);
  const cardRef = useRef<HTMLElement>(null);
  const dragOutRef = useRef<{ pointerId: number; startX: number; startY: number } | null>(null);

  const onTitleDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    if ((e.target as HTMLElement).closest("button")) return;
    onFocus(win.id);
    dragOutRef.current = { pointerId: e.pointerId, startX: e.clientX, startY: e.clientY };
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const onTitleMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    const d = dragOutRef.current;
    if (!d || d.pointerId !== e.pointerId) return;
    if (Math.hypot(e.clientX - d.startX, e.clientY - d.startY) < 16) return;
    dragOutRef.current = null;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    const parentRect = cardRef.current?.closest("[data-testid='desktop-windows-layer']")?.getBoundingClientRect();
    const x = parentRect ? e.clientX - parentRect.left - win.rect.width / 2 : win.rect.x;
    const y = parentRect ? e.clientY - parentRect.top - 20 : win.rect.y;
    onUndock(
      clampWindowRect(
        { x, y, width: win.rect.width, height: win.rect.height },
        bounds,
        spec.minWidth,
        spec.minHeight,
      ),
    );
  };

  const onTitleUp = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (dragOutRef.current?.pointerId === e.pointerId) {
      dragOutRef.current = null;
    }
  };

  return (
    <section
      ref={cardRef}
      role="region"
      aria-label={title}
      data-testid={"window-" + win.id}
      data-window-id={win.id}
      data-docked={win.dock ?? undefined}
      className={
        "pointer-events-auto flex min-h-0 flex-1 flex-col overflow-hidden rounded-2xl border bg-[#0c1218]/90 shadow-xl backdrop-blur-md " +
        (focused ? "border-accent/50" : "border-white/15")
      }
      onPointerDownCapture={() => {
        if (!focused) onFocus(win.id);
      }}
    >
      <div
        className="flex h-10 shrink-0 cursor-grab items-center gap-1.5 border-b border-white/10 bg-[#121b26]/90 px-2.5 select-none active:cursor-grabbing"
        data-testid={"window-titlebar-" + win.id}
        onPointerDown={onTitleDown}
        onPointerMove={onTitleMove}
        onPointerUp={onTitleUp}
        onPointerCancel={onTitleUp}
        onDoubleClick={(e) => {
          if ((e.target as HTMLElement).closest("button")) return;
          playClick();
          onToggleMinimize(win.id);
        }}
      >
        <GripVertical className="size-3.5 shrink-0 text-subtle" aria-hidden="true" />
        <h2 className="min-w-0 flex-1 truncate font-display text-base font-semibold text-foreground">
          {title}
        </h2>
        <button
          type="button"
          className="flex size-7 items-center justify-center rounded-lg text-accent transition-colors hover:bg-white/10"
          aria-label={t("win.undock", { name: title })}
          title={t("win.float")}
          data-testid={"window-undock-" + win.id}
          onClick={() => {
            playClick();
            onToggleDock();
          }}
        >
          <SquareArrowOutUpLeft className="size-3.5" strokeWidth={1.75} aria-hidden="true" />
        </button>
        <button
          type="button"
          className="flex size-7 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-white/10 hover:text-foreground"
          aria-label={t("win.minimize", { name: title })}
          title={t("win.minimizeTitle")}
          data-testid={"window-minimize-" + win.id}
          onClick={() => {
            playClick();
            onToggleMinimize(win.id);
          }}
        >
          <Minus className="size-3.5" strokeWidth={1.75} aria-hidden="true" />
        </button>
        <button
          type="button"
          className="flex size-7 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-white/10 hover:text-foreground"
          aria-label={t("win.close", { name: title })}
          title={t("win.closeTitle")}
          data-testid={"window-close-" + win.id}
          onClick={() => {
            playClick();
            onClose(win.id);
          }}
        >
          <X className="size-4" strokeWidth={1.75} aria-hidden="true" />
        </button>
      </div>

      <div
        className={
          win.id === "advisor-chat"
            ? "flex min-h-0 flex-1 flex-col overflow-hidden px-3.5 py-3"
            : "min-h-0 flex-1 overflow-y-auto overscroll-contain px-3.5 py-3"
        }
      >
        <div className={win.id === "advisor-chat" ? "ledger-panel flex h-full min-h-0 flex-col" : "ledger-panel"}>
          {children}
        </div>
      </div>
    </section>
  );
}
