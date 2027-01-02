import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { LocateFixed, Minus, Plus, Sun } from "lucide-react";
import { useT, type MessageKey } from "@/lib/i18n";
import type { CityMapModel, MapTile } from "@/lib/sim/city-map";
import type { Ledger } from "@/lib/sim/engine";
import { sampleCityMix } from "@/lib/sim/sound-mix";
import {
  getSoundSettings,
  playClick,
  subscribeSoundSettings,
  updateCityMix,
} from "@/lib/sim/sound";
import {
  BLOCK,
  buildIsoWorld,
  clampView,
  crowdSpots,
  darkness,
  defaultZoom,
  drones,
  hallView,
  hotSpots,
  isoState,
  movers,
  pickTile,
  project,
  trashSpots,
  viewShare,
  worldBounds,
  zoomAt,
  type IsoView,
} from "@/lib/sim/iso";
import {
  drawAtmosphere,
  drawBoats,
  drawCars,
  drawCastShadows,
  drawDrones,
  drawFountains,
  drawGround,
  drawProtest,
  drawSmoke,
  drawStructures,
  drawTidal,
  drawWind,
  drawWalkers,
  drawWater,
  drawWaterDetails,
  streetlights,
  type Decor,
  type Emitter,
  type Light,
  type Rect,
} from "./iso-draw";
import { drawMirrorReflections } from "./iso-water";
import {
  LIGHTING_PROFILES,
  MAP_STYLE_STORAGE_KEY,
  TIME_OF_DAY_CHOICES,
  parseTimeOfDayChoice,
  resolveMapStyle,
  type MapStyle,
  type TimeOfDayChoice,
} from "./iso-lighting";
import { applyTiltShift, drawPlinth, paintBackdrop } from "./iso-diorama";

/** Scale of the whole-city cache; used whenever the view is zoomed out at or below it. */
const WORLD_CACHE_SCALE = 1.25;
const MAX_DPR = 2.5;
const DAY_SECONDS = 90;
const FRAME_MS = 1000 / 30;
const BACKDROP = "#12202c";

const MINI_W = 112;
const MINI_H = 60;

const MINI_FILL: Partial<Record<MapTile["kind"], string>> = {
  house: "#6aa35a",
  shop: "#5b8fc9",
  office: "#8fb2d6",
  power: "#c47a2c",
  solar: "#27457a",
  battery: "#4f9a5c",
  tidal: "#169c94",
  wind: "#5aa9d6",
  water: "#3a8ec0",
  waste: "#a07540",
  data: "#8a8f96",
  hall: "#f4f1ea",
  civic: "#d8d4c8",
  school: "#c0654c",
  clinic: "#ffffff",
  park: "#74b257",
  dock: "#8a6a42",
  bridge: "#9aa0a6",
};

function miniFill(tile: MapTile): string {
  if (tile.protest) return "#e5484d";
  if (tile.terrain === "sea") return tile.kind === "dock" ? "#8a6a42" : "#2a6f97";
  if (tile.terrain === "river") return tile.kind === "bridge" ? "#9aa0a6" : "#3d93c4";
  if (tile.kind === "house") {
    if (tile.density >= 4) return "#7fe7d6";
    if (tile.bracket === "rich") return "#d6b85a";
    if (tile.bracket === "poor") return "#58764f";
    return "#6aa35a";
  }
  if (tile.kind === "shop" && tile.shuttered) return "#4a5c6e";
  return (
    MINI_FILL[tile.kind] ??
    (tile.zone === "industrial" ? "#7d7558" : tile.zone === "commercial" ? "#7b8086" : "#4d7a3f")
  );
}

type Scene = ReturnType<typeof makeScene>;

function makeScene(ledger: Ledger, map: CityMapModel) {
  const world = buildIsoWorld(map);
  const state = isoState(ledger);
  const fires = hotSpots(world, state.protest.fires, "fire", map);
  const barricades = hotSpots(world, state.protest.barricades, "barricade", map);
  return {
    world,
    map,
    state,
    crowd: crowdSpots(world, map, state.protest),
    barricades,
    fires,
    protestActivity: [...barricades, ...fires],
    trash: trashSpots(world, map, state.wasteShort),
    cars: movers(world.runs, state.cars, ledger.year, "car", [0.9, 1.9], state.podShare),
    walkers: movers(world.runs, state.walkers, ledger.year, "walker", [0.22, 0.42]),
    drones: drones(world, map, state.drones, ledger.year),
    fireEmitters: fires.map((f): Emitter => {
      const p = project(f.wx, f.wy);
      return { x: p.x, y: p.y - 8, seed: f.seed, kind: "fire" };
    }),
  };
}

type Controls = { center: () => void; zoom: (factor: number) => void };

function statusChips(scene: Scene): { label: string; tone: string }[] {
  const { state } = scene;
  const chips: { label: string; tone: string }[] = [];
  const tier = state.protest.tier;
  if (tier)
    chips.push({
      label: tier >= 4 ? "Riots" : tier >= 3 ? "Big protests" : "Protests",
      tone: "bg-danger/85 text-white",
    });
  if (state.blackout > 0) chips.push({ label: "Blackout", tone: "bg-black/80 text-amber-200" });
  if (state.waterShort)
    chips.push({ label: "Water rationing", tone: "bg-sky-900/85 text-sky-100" });
  if (state.wasteShort > 0)
    chips.push({ label: "Trash piling up", tone: "bg-amber-900/85 text-amber-100" });
  if (state.haze >= 0.12) chips.push({ label: "Smog", tone: "bg-stone-700/85 text-stone-100" });
  return chips;
}

export function IsoCity({
  ledger,
  map,
  picked,
  onPick,
  extraControls,
  covered = false,
}: {
  ledger: Ledger;
  map: CityMapModel;
  picked: { x: number; y: number } | null;
  onPick: (tile: { x: number; y: number }) => void;
  /** Extra buttons added under the zoom buttons (the Grid toggle). */
  extraControls?: ReactNode;
  /** A menu or screen is open over the map: fade the map's own buttons and minimap out. */
  covered?: boolean;
}) {
  const scene = useMemo(() => makeScene(ledger, map), [ledger, map]);
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const miniRef = useRef<HTMLCanvasElement>(null);
  const sceneRef = useRef<Scene>(scene);
  const pickedRef = useRef(picked);
  const onPickRef = useRef(onPick);
  const viewRef = useRef<IsoView | null>(null);
  const controlsRef = useRef<Controls | null>(null);
  const dirtyRef = useRef<() => void>(() => {});

  const [choice, setChoice] = useState<TimeOfDayChoice>(() => {
    if (typeof window === "undefined") return "auto";
    const fromUrl = parseTimeOfDayChoice(new URLSearchParams(window.location.search).get("isoStyle"));
    if (fromUrl) return fromUrl;
    try {
      const saved = parseTimeOfDayChoice(window.localStorage.getItem(MAP_STYLE_STORAGE_KEY));
      if (saved) return saved;
    } catch {
      // ignore storage errors
    }
    return "auto";
  });
  const { t } = useT();
  const timeLabel = (opt: TimeOfDayChoice) => t(("time." + opt) as MessageKey);
  const [phoneMenuOpen, setPhoneMenuOpen] = useState(false);
  const [tiltOn, setTiltOn] = useState(() => {
    if (typeof window === "undefined") return true;
    const q = new URLSearchParams(window.location.search).get("isoTilt");
    if (q === "0" || q === "off") return false;
    if (q === "1" || q === "on") return true;
    try {
      return window.localStorage.getItem("terkerder-tilt-v1") !== "off";
    } catch {
      return true;
    }
  });
  const tiltRef = useRef(tiltOn);
  tiltRef.current = tiltOn;

  const resolvedStyle: MapStyle = resolveMapStyle(choice, ledger.year);
  const styleRef = useRef<MapStyle>(resolvedStyle);

  function selectChoice(next: TimeOfDayChoice) {
    playClick();
    setChoice(next);
    setPhoneMenuOpen(false);
    try {
      window.localStorage.setItem(MAP_STYLE_STORAGE_KEY, next);
    } catch {
      // ignore storage errors
    }
  }

  useEffect(() => {
    styleRef.current = resolvedStyle;
    dirtyRef.current();
  }, [resolvedStyle]);

  useEffect(() => {
    sceneRef.current = scene;
    dirtyRef.current();
  }, [scene]);
  useEffect(() => {
    pickedRef.current = picked;
    onPickRef.current = onPick;
    dirtyRef.current();
  }, [picked, onPick]);

  useEffect(() => {
    const canvas = canvasRef.current;
    const wrap = wrapRef.current;
    const mini = miniRef.current;
    if (!canvas || !wrap || !mini) return;
    const ctx = canvas.getContext("2d");
    const mctx = mini.getContext("2d");
    if (!ctx || !mctx) return;

    const params = new URLSearchParams(window.location.search);
    const fixedPhase = params.has("isoTime") ? Number(params.get("isoTime")) % 1 : null;
    const reduced = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;

    let vw = 0;
    let vh = 0;
    let dpr = 1;
    let visible = true;
    let raf = 0;
    let last = 0;
    let lastMixAt = -Infinity;
    let dirty = true;
    const t0 = performance.now();

    // Caches.
    let worldCache: {
      scene: Scene;
      style: MapStyle;
      ground: HTMLCanvasElement;
      build: HTMLCanvasElement;
      decor: Decor;
      cacheMs: number;
    } | null = null;
    const viewGround = document.createElement("canvas");
    const viewBuild = document.createElement("canvas");
    let viewKey = "";
    let miniBase: { scene: Scene; canvas: HTMLCanvasElement } | null = null;
    const bounds = worldBounds();
    const bw = bounds.maxX - bounds.minX;
    const bh = bounds.maxY - bounds.minY;
    const cachePadX = 36;
    const cachePadBottom = 16;
    const cMinX = bounds.minX - cachePadX;
    const cMinY = bounds.minY;
    const cbw = bw + cachePadX * 2;
    const cbh = bh + cachePadBottom;
    let frameMsSum = 0;
    let frameMsCount = 0;
    let lastPerfAt = 0;

    function ensureWorldCache(s: Scene, style: MapStyle) {
      if (worldCache && worldCache.scene === s && worldCache.style === style) return worldCache;
      const tCache0 = performance.now();
      const profile = LIGHTING_PROFILES[style];
      const make = () => {
        const c = document.createElement("canvas");
        c.width = Math.ceil(cbw * WORLD_CACHE_SCALE);
        c.height = Math.ceil(cbh * WORLD_CACHE_SCALE);
        return c;
      };
      const ground = worldCache?.ground ?? make();
      const build = worldCache?.build ?? make();
      const decor: Decor = { lights: [], emitters: [] };
      const g = ground.getContext("2d")!;
      const b = build.getContext("2d")!;
      const tx: DOMMatrix2DInit = {
        a: WORLD_CACHE_SCALE,
        b: 0,
        c: 0,
        d: WORLD_CACHE_SCALE,
        e: -cMinX * WORLD_CACHE_SCALE,
        f: -cMinY * WORLD_CACHE_SCALE,
      };
      for (const c of [g, b]) {
        c.setTransform(1, 0, 0, 1, 0, 0);
        c.clearRect(0, 0, ground.width, ground.height);
        c.setTransform(tx);
      }
      drawGround(g, s.world, s.map, s.state, s.trash, null, profile);
      drawCastShadows(g, s.world, profile, ground.width, ground.height, tx, null);
      drawWaterDetails(g, s.world, s.state, null, profile);
      drawStructures(b, s.world, s.map, null, decor, s.state.blackout > 0, profile);
      drawMirrorReflections(g, build, s.world, s.state.waterShort, null, profile);
      const cacheMs = performance.now() - tCache0;
      worldCache = { scene: s, style, ground, build, decor, cacheMs };
      viewKey = "";
      return worldCache;
    }

    function viewRect(view: IsoView): Rect {
      const hw = vw / view.zoom / 2;
      const hh = vh / view.zoom / 2;
      return { x0: view.cx - hw, y0: view.cy - hh, x1: view.cx + hw, y1: view.cy + hh };
    }

    function applyView(c: CanvasRenderingContext2D, view: IsoView) {
      const k = view.zoom * dpr;
      c.setTransform(k, 0, 0, k, (dpr * vw) / 2 - k * view.cx, (dpr * vh) / 2 - k * view.cy);
    }

    function drawMini(s: Scene, view: IsoView) {
      const groundH = bounds.maxY;
      const ms = Math.min(MINI_W / bw, MINI_H / groundH);
      const ox = (MINI_W - bw * ms) / 2 - bounds.minX * ms;
      const oy = (MINI_H - groundH * ms) / 2;
      const md = Math.min(window.devicePixelRatio || 1, 2);
      if (!miniBase || miniBase.scene !== s) {
        const c = document.createElement("canvas");
        c.width = MINI_W * md;
        c.height = MINI_H * md;
        const m = c.getContext("2d")!;
        m.setTransform(md * ms, 0, 0, md * ms, md * ox, md * oy);
        for (const tile of s.map.tiles) {
          const n = project(tile.x * BLOCK, tile.y * BLOCK);
          const e = project((tile.x + 1) * BLOCK, tile.y * BLOCK);
          const so = project((tile.x + 1) * BLOCK, (tile.y + 1) * BLOCK);
          const w = project(tile.x * BLOCK, (tile.y + 1) * BLOCK);
          m.beginPath();
          m.moveTo(n.x, n.y);
          m.lineTo(e.x, e.y);
          m.lineTo(so.x, so.y);
          m.lineTo(w.x, w.y);
          m.closePath();
          m.fillStyle = miniFill(tile);
          m.fill();
        }
        miniBase = { scene: s, canvas: c };
      }
      if (mini!.width !== MINI_W * md) {
        mini!.width = MINI_W * md;
        mini!.height = MINI_H * md;
      }
      mctx!.setTransform(1, 0, 0, 1, 0, 0);
      mctx!.clearRect(0, 0, mini!.width, mini!.height);
      mctx!.drawImage(miniBase.canvas, 0, 0);
      const r = viewRect(view);
      mctx!.setTransform(md, 0, 0, md, 0, 0);
      mctx!.strokeStyle = "#ffe08a";
      mctx!.lineWidth = 1.4;
      const x = Math.max(1, r.x0 * ms + ox);
      const y = Math.max(1, r.y0 * ms + oy);
      const x2 = Math.min(MINI_W - 1, r.x1 * ms + ox);
      const y2 = Math.min(MINI_H - 1, r.y1 * ms + oy);
      mctx!.strokeRect(x, y, Math.max(2, x2 - x), Math.max(2, y2 - y));
      return { ms, ox, oy };
    }
    let miniMap = { ms: 1, ox: 0, oy: 0 };

    function render(now: number) {
      const s = sceneRef.current;
      const view = viewRef.current;
      if (!view || vw === 0) return;
      const style = styleRef.current;
      const profile = LIGHTING_PROFILES[style];
      const t = (now - t0) / 1000;
      const phase = fixedPhase ?? (0.36 + t / DAY_SECONDS) % 1;
      const cacheHit = !!(worldCache && worldCache.scene === s && worldCache.style === style);
      const wc = ensureWorldCache(s, style);
      const tFrame0 = performance.now();
      const rect = viewRect(view);
      const k = view.zoom * dpr;

      ctx!.setTransform(1, 0, 0, 1, 0, 0);
      if (!paintBackdrop(ctx!, profile, canvas!.width, canvas!.height)) {
        ctx!.fillStyle = profile.isOverhaul ? profile.backdrop : BACKDROP;
        ctx!.fillRect(0, 0, canvas!.width, canvas!.height);
      }

      const useWorld = k <= WORLD_CACHE_SCALE * 1.1;
      if (profile.isOverhaul) {
        applyView(ctx!, view);
        drawPlinth(ctx!, profile, s.world.size);
      }
      if (useWorld) {
        applyView(ctx!, view);
        ctx!.drawImage(wc.ground, cMinX, cMinY, cbw, cbh);
      } else {
        const key = `${style}|${view.zoom.toFixed(4)}|${view.cx.toFixed(2)}|${view.cy.toFixed(2)}|${vw}|${vh}|${dpr}`;
        if (key !== viewKey) {
          const vtx: DOMMatrix2DInit = {
            a: k,
            b: 0,
            c: 0,
            d: k,
            e: (dpr * vw) / 2 - k * view.cx,
            f: (dpr * vh) / 2 - k * view.cy,
          };
          for (const [c, layer] of [
            [viewGround, "g"],
            [viewBuild, "b"],
          ] as const) {
            if (c.width !== canvas!.width || c.height !== canvas!.height) {
              c.width = canvas!.width;
              c.height = canvas!.height;
            }
            const cc = c.getContext("2d")!;
            cc.setTransform(1, 0, 0, 1, 0, 0);
            cc.clearRect(0, 0, c.width, c.height);
            cc.setTransform(vtx);
            if (layer === "g") {
              drawGround(cc, s.world, s.map, s.state, s.trash, rect, profile);
              drawCastShadows(cc, s.world, profile, c.width, c.height, vtx, rect);
              drawWaterDetails(cc, s.world, s.state, rect, profile);
            } else {
              drawStructures(cc, s.world, s.map, rect, null, s.state.blackout > 0, profile);
              drawMirrorReflections(viewGround.getContext("2d")!, viewBuild, s.world, s.state.waterShort, rect, profile);
            }
          }
          viewKey = key;
        }
        // The zoomed-in ground cache is already in screen pixels. Step 4 draws the
        // plinth with the camera transform just before this, so reset to identity;
        // otherwise the ground is scaled and shifted away from the buildings.
        ctx!.setTransform(1, 0, 0, 1, 0, 0);
        ctx!.drawImage(viewGround, 0, 0);
        applyView(ctx!, view);
      }
      drawWater(ctx!, s.world, reduced ? 0 : t, rect, s.state.waterShort, profile);
      const pick = pickedRef.current;
      if (pick) {
        const n = project(pick.x * BLOCK, pick.y * BLOCK);
        const e = project((pick.x + 1) * BLOCK, pick.y * BLOCK);
        const so = project((pick.x + 1) * BLOCK, (pick.y + 1) * BLOCK);
        const w = project(pick.x * BLOCK, (pick.y + 1) * BLOCK);
        ctx!.beginPath();
        ctx!.moveTo(n.x, n.y);
        ctx!.lineTo(e.x, e.y);
        ctx!.lineTo(so.x, so.y);
        ctx!.lineTo(w.x, w.y);
        ctx!.closePath();
        ctx!.fillStyle = "rgba(255,240,180,0.18)";
        ctx!.fill();
        ctx!.strokeStyle = "#fff3c4";
        ctx!.lineWidth = 1.5 / view.zoom;
        ctx!.stroke();
      }
      const tm = reduced ? 0 : t;
      const heads: Light[] = [];
      drawCars(ctx!, s.world, s.cars, tm, rect, s.state.blackout > 0.5 ? null : heads, profile);
      drawWalkers(ctx!, s.world, s.walkers, tm, rect, profile);
      drawProtest(ctx!, s.crowd, s.barricades, s.fires, tm, s.state.protest.tier, rect);

      if (useWorld) {
        ctx!.drawImage(wc.build, cMinX, cMinY, cbw, cbh);
      } else {
        ctx!.setTransform(1, 0, 0, 1, 0, 0);
        ctx!.drawImage(viewBuild, 0, 0);
        applyView(ctx!, view);
      }
      drawTidal(ctx!, s.world, tm, rect);
      drawWind(ctx!, s.world, tm, rect, profile);
      drawFountains(ctx!, s.world, tm, rect, s.state.waterShort);
      drawBoats(ctx!, s.world, tm, rect, profile);
      drawSmoke(ctx!, wc.decor.emitters, tm, s.state.pollution, rect);
      if (s.fireEmitters.length) drawSmoke(ctx!, s.fireEmitters, tm, 200, rect);
      drawDrones(
        ctx!,
        s.drones,
        tm,
        rect,
        profile.isOverhaul ? profile.emissiveStrength * 0.55 : darkness(phase, 0.55),
        profile,
      );
      drawAtmosphere(
        ctx!,
        rect,
        s.state,
        phase,
        tm,
        wc.decor.lights,
        heads,
        streetlights(s.world),
        profile,
      );

      if (profile.isOverhaul && tiltRef.current) {
        applyTiltShift(ctx!, canvas!, style + "|" + view.zoom.toFixed(3) + "|" + view.cx.toFixed(1) + "|" + view.cy.toFixed(1));
      }

      if (cacheHit) {
        frameMsSum += performance.now() - tFrame0;
        frameMsCount += 1;
      }
      if (now - lastPerfAt >= 500 || !cacheHit) {
        lastPerfAt = now;
        const avgFrame = frameMsCount > 0 ? frameMsSum / frameMsCount : performance.now() - tFrame0;
        canvas!.dataset.perf = `cache:${wc.cacheMs.toFixed(1)}ms frame:${avgFrame.toFixed(2)}ms`;
        if (frameMsCount > 120) {
          frameMsSum = avgFrame * 20;
          frameMsCount = 20;
        }
      }

      const share = viewShare(view, vw, vh);
      canvas!.dataset.zoom = view.zoom.toFixed(3);
      canvas!.dataset.viewShare = share.toFixed(3);
      canvas!.dataset.cx = view.cx.toFixed(1);
      canvas!.dataset.cy = view.cy.toFixed(1);
      canvas!.dataset.frames = String(Number(canvas!.dataset.frames ?? "0") + 1);
      miniMap = drawMini(s, view);

      if (getSoundSettings().enabled && now - lastMixAt >= 250) {
        lastMixAt = now;
        updateCityMix(
          sampleCityMix({
            world: s.world,
            state: s.state,
            crowd: s.crowd,
            protestActivity: s.protestActivity,
            rect,
            viewShare: share,
          }),
        );
      }
    }

    const unsubSound = subscribeSoundSettings((next) => {
      if (!next.enabled) return;
      const view = viewRef.current;
      const s = sceneRef.current;
      if (!view || vw === 0) return;
      lastMixAt = performance.now();
      updateCityMix(
        sampleCityMix({
          world: s.world,
          state: s.state,
          crowd: s.crowd,
          protestActivity: s.protestActivity,
          rect: viewRect(view),
          viewShare: viewShare(view, vw, vh),
        }),
      );
    });

    // ---- view motion: drag, pinch, fling, fly-to ----
    let fling: { vx: number; vy: number } | null = null;
    let fly: { from: IsoView; to: IsoView; start: number } | null = null;

    function setView(next: IsoView) {
      viewRef.current = clampView(next, vw, vh);
      dirty = true;
    }

    function step(now: number) {
      if (fly) {
        const u = Math.min(1, (now - fly.start) / 450);
        const e = 1 - Math.pow(1 - u, 3);
        setView({
          zoom: fly.from.zoom + (fly.to.zoom - fly.from.zoom) * e,
          cx: fly.from.cx + (fly.to.cx - fly.from.cx) * e,
          cy: fly.from.cy + (fly.to.cy - fly.from.cy) * e,
        });
        if (u >= 1) fly = null;
      } else if (fling && viewRef.current) {
        const v = viewRef.current;
        setView({ ...v, cx: v.cx - fling.vx / v.zoom, cy: v.cy - fling.vy / v.zoom });
        fling.vx *= 0.9;
        fling.vy *= 0.9;
        if (Math.hypot(fling.vx, fling.vy) < 0.3) fling = null;
      }
    }

    function loop(now: number) {
      raf = 0;
      if (!visible) return;
      step(now);
      const animate = !reduced || fly || fling;
      if (now - last >= FRAME_MS || dirty) {
        if (animate || dirty) {
          render(now);
          last = now;
          dirty = false;
        }
      }
      if (animate) raf = requestAnimationFrame(loop);
    }
    function kick() {
      dirty = true;
      if (!raf && visible) raf = requestAnimationFrame(loop);
    }
    dirtyRef.current = () => {
      viewKey = "";
      kick();
    };

    function resize() {
      const rect = wrap!.getBoundingClientRect();
      const nw = Math.max(1, Math.round(rect.width));
      const nh = Math.max(1, Math.round(rect.height));
      dpr = Math.min(window.devicePixelRatio || 1, MAX_DPR);
      if (nw === vw && nh === vh && canvas!.width === Math.round(nw * dpr)) return;
      const ow = vw;
      const oh = vh;
      vw = nw;
      vh = nh;
      canvas!.width = Math.round(vw * dpr);
      canvas!.height = Math.round(vh * dpr);
      if (!viewRef.current) {
        viewRef.current = hallView(vw, vh);
      } else if (ow > 1 && oh > 1) {
        // Window or orientation changed: rescale the zoom so the city keeps the same framing.
        const k = defaultZoom(vw, vh) / defaultZoom(ow, oh);
        viewRef.current = clampView({ ...viewRef.current, zoom: viewRef.current.zoom * k }, vw, vh);
      } else {
        viewRef.current = clampView(viewRef.current, vw, vh);
      }
      viewKey = "";
      kick();
    }
    const ro = new ResizeObserver(resize);
    ro.observe(wrap);
    resize();

    const io = new IntersectionObserver((entries) => {
      const on = entries.some((e) => e.isIntersecting) && !document.hidden;
      visible = on;
      if (on) kick();
    });
    io.observe(canvas);
    function onVisibility() {
      visible = !document.hidden;
      if (visible) kick();
    }
    document.addEventListener("visibilitychange", onVisibility);

    // ---- pointers ----
    const pointers = new Map<number, { x: number; y: number }>();
    let gesture: { x: number; y: number; time: number; moved: boolean; multi: boolean } | null =
      null;
    let lastMove = { dx: 0, dy: 0, time: 0 };
    const local = (e: PointerEvent | WheelEvent) => {
      const r = canvas!.getBoundingClientRect();
      return { x: e.clientX - r.left, y: e.clientY - r.top };
    };
    function onDown(e: PointerEvent) {
      canvas!.setPointerCapture?.(e.pointerId);
      const p = local(e);
      pointers.set(e.pointerId, p);
      fling = null;
      fly = null;
      if (pointers.size === 1)
        gesture = { x: p.x, y: p.y, time: performance.now(), moved: false, multi: false };
      else if (gesture) gesture.multi = true;
    }
    function onMove(e: PointerEvent) {
      const prev = pointers.get(e.pointerId);
      if (!prev || !viewRef.current) return;
      const p = local(e);
      const view = viewRef.current;
      if (pointers.size === 1) {
        const dx = p.x - prev.x;
        const dy = p.y - prev.y;
        setView({ ...view, cx: view.cx - dx / view.zoom, cy: view.cy - dy / view.zoom });
        lastMove = { dx, dy, time: performance.now() };
      } else if (pointers.size === 2) {
        const otherId = [...pointers.keys()].find((id) => id !== e.pointerId)!;
        const o = pointers.get(otherId)!;
        const oldMid = { x: (prev.x + o.x) / 2, y: (prev.y + o.y) / 2 };
        const newMid = { x: (p.x + o.x) / 2, y: (p.y + o.y) / 2 };
        const oldDist = Math.hypot(prev.x - o.x, prev.y - o.y) || 1;
        const newDist = Math.hypot(p.x - o.x, p.y - o.y) || 1;
        const zoomed = zoomAt(view, newDist / oldDist, newMid.x, newMid.y, vw, vh);
        setView({
          ...zoomed,
          cx: zoomed.cx - (newMid.x - oldMid.x) / zoomed.zoom,
          cy: zoomed.cy - (newMid.y - oldMid.y) / zoomed.zoom,
        });
      }
      pointers.set(e.pointerId, p);
      if (gesture && Math.hypot(p.x - gesture.x, p.y - gesture.y) > 7) gesture.moved = true;
      kick();
    }
    function onUp(e: PointerEvent) {
      if (!pointers.has(e.pointerId)) return;
      pointers.delete(e.pointerId);
      const g = gesture;
      if (pointers.size > 0 || !g) return;
      gesture = null;
      const view = viewRef.current;
      if (!view) return;
      if (!g.moved && !g.multi && performance.now() - g.time < 600 && e.type === "pointerup") {
        const p = local(e);
        const tile = pickTile(p.x, p.y, view, vw, vh);
        if (tile) onPickRef.current(tile);
      } else if (g.moved && !g.multi && performance.now() - lastMove.time < 80 && !reduced) {
        fling = { vx: lastMove.dx, vy: lastMove.dy };
        kick();
      }
    }
    function onWheel(e: WheelEvent) {
      if (!viewRef.current) return;
      e.preventDefault();
      const p = local(e);
      setView(zoomAt(viewRef.current, Math.exp(-e.deltaY * 0.0015), p.x, p.y, vw, vh));
      kick();
    }
    canvas.addEventListener("pointerdown", onDown);
    canvas.addEventListener("pointermove", onMove);
    canvas.addEventListener("pointerup", onUp);
    canvas.addEventListener("pointercancel", onUp);
    canvas.addEventListener("wheel", onWheel, { passive: false });

    function onMini(e: PointerEvent) {
      const view = viewRef.current;
      if (!view) return;
      e.preventDefault();
      const r = mini!.getBoundingClientRect();
      const mx = e.clientX - r.left;
      const my = e.clientY - r.top;
      fling = null;
      fly = null;
      setView({ ...view, cx: (mx - miniMap.ox) / miniMap.ms, cy: (my - miniMap.oy) / miniMap.ms });
      kick();
    }
    function onMiniMove(e: PointerEvent) {
      if (e.buttons > 0 || e.pointerType === "touch") onMini(e);
    }
    mini.addEventListener("pointerdown", onMini);
    mini.addEventListener("pointermove", onMiniMove);

    controlsRef.current = {
      center: () => {
        if (!viewRef.current) return;
        fling = null;
        fly = { from: viewRef.current, to: hallView(vw, vh), start: performance.now() };
        kick();
      },
      zoom: (factor: number) => {
        if (!viewRef.current) return;
        const v = viewRef.current;
        fling = null;
        fly = { from: v, to: zoomAt(v, factor, vw / 2, vh / 2, vw, vh), start: performance.now() };
        kick();
      },
    };

    return () => {
      cancelAnimationFrame(raf);
      unsubSound();
      ro.disconnect();
      io.disconnect();
      document.removeEventListener("visibilitychange", onVisibility);
      canvas.removeEventListener("pointerdown", onDown);
      canvas.removeEventListener("pointermove", onMove);
      canvas.removeEventListener("pointerup", onUp);
      canvas.removeEventListener("pointercancel", onUp);
      canvas.removeEventListener("wheel", onWheel);
      mini.removeEventListener("pointerdown", onMini);
      mini.removeEventListener("pointermove", onMiniMove);
      controlsRef.current = null;
      dirtyRef.current = () => {};
    };
  }, []);

  const chips = statusChips(scene);
  const { state } = scene;
  const button =
    "flex size-10 items-center justify-center rounded-lg border border-white/15 bg-[#10141c]/80 text-foreground shadow backdrop-blur active:bg-white/20";

  return (
    <div
      ref={wrapRef}
      className="absolute inset-0 touch-none overflow-hidden select-none"
      data-testid="iso-city"
    >
      <canvas
        ref={canvasRef}
        className="absolute inset-0 block h-full w-full cursor-grab active:cursor-grabbing"
        style={{ touchAction: "none" }}
        role="img"
        aria-label={`Isometric view of the city. Drag to look around, pinch to zoom. ${chips.map((c) => c.label).join(", ")}`}
        data-testid="iso-canvas"
        data-cars={state.cars}
        data-walkers={state.walkers}
        data-crowd={scene.crowd.length}
        data-protest-tier={state.protest.tier}
        data-blackout={state.blackout.toFixed(2)}
        data-haze={state.haze.toFixed(2)}
        data-water-short={state.waterShort ? "true" : "false"}
        data-trash={scene.trash.length}
        data-map-style={resolvedStyle}
        data-map-choice={choice}
      />
      {chips.length > 0 ? (
        <ul
          className="pointer-events-none absolute left-2 flex max-w-[60%] flex-wrap gap-1"
          style={{ top: "calc(var(--hud-top, 0px) + 8px)" }}
          data-testid="iso-status"
        >
          {chips.map((c) => (
            <li
              key={c.label}
              className={`rounded-md px-2 py-0.5 text-xs font-semibold shadow ${c.tone}`}
            >
              {c.label}
            </li>
          ))}
        </ul>
      ) : null}
      <div
        className={
          "absolute right-2 flex flex-col gap-1.5 transition-opacity " +
          (covered ? "pointer-events-none opacity-0" : "")
        }
        style={{ top: "calc(var(--hud-top, 0px) + 8px)" }}
      >
        <button
          type="button"
          className={button}
          aria-label="Center on city hall"
          title="Center on city hall"
          data-testid="iso-center"
          onClick={() => {
            playClick();
            controlsRef.current?.center();
          }}
        >
          <LocateFixed className="size-5" aria-hidden="true" />
        </button>
        <button
          type="button"
          className={button}
          aria-label="Zoom in"
          data-testid="iso-zoom-in"
          onClick={() => {
            playClick();
            controlsRef.current?.zoom(1.5);
          }}
        >
          <Plus className="size-5" aria-hidden="true" />
        </button>
        <button
          type="button"
          className={button}
          aria-label="Zoom out"
          data-testid="iso-zoom-out"
          onClick={() => {
            playClick();
            controlsRef.current?.zoom(1 / 1.5);
          }}
        >
          <Minus className="size-5" aria-hidden="true" />
        </button>
        {extraControls}
      </div>
      {/* Time-of-day selector: desktop segmented pill bar at bottom-left, phone compact menu above readout */}
      <div
        className={
          "absolute left-2.5 z-10 hidden items-center gap-0.5 rounded-lg border border-white/15 bg-[#10141c]/82 p-0.5 shadow backdrop-blur transition-opacity sm:flex " +
          (covered ? "pointer-events-none opacity-0" : "")
        }
        style={{ bottom: "calc(var(--hud-bottom, 0px) + 10px)" }}
        role="group"
        aria-label={t("time.group")}
        data-testid="iso-time-selector"
      >
        {TIME_OF_DAY_CHOICES.map((opt) => {
          const active = choice === opt;
          const label =
            opt === "auto" && active
              ? t("time.auto") + " · " + timeLabel(resolvedStyle)
              : timeLabel(opt);
          return (
            <button
              key={opt}
              type="button"
              aria-pressed={active}
              data-testid={`iso-style-${opt}`}
              onClick={() => selectChoice(opt)}
              className={
                "rounded-md px-2 py-1 text-[11px] font-medium transition-colors " +
                (active
                  ? "bg-amber-300/20 text-amber-100 ring-1 ring-amber-200/35"
                  : "text-white/65 hover:bg-white/10 hover:text-white")
              }
              title={
                opt === "auto"
                  ? t("time.autoTitle")
                  : t("time.setTitle", { name: timeLabel(opt) })
              }
            >
              {label}
            </button>
          );
        })}
              <button
          type="button"
          aria-pressed={tiltOn}
          data-testid="iso-tilt-toggle"
          onClick={() => {
            playClick();
            setTiltOn((v) => {
              const next = !v;
              try {
                window.localStorage.setItem("terkerder-tilt-v1", next ? "on" : "off");
              } catch {
                // ignore
              }
              return next;
            });
            dirtyRef.current();
          }}
          className={
            "rounded-md px-2 py-1 text-[11px] font-medium transition-colors " +
            (tiltOn
              ? "bg-amber-300/20 text-amber-100 ring-1 ring-amber-200/35"
              : "text-white/65 hover:bg-white/10 hover:text-white")
          }
          title={t("time.tiltTitle")}
        >
          {t("time.tilt")}
        </button>
</div>
      <div
        className={
          "absolute left-2.5 z-10 transition-opacity sm:hidden " +
          (covered ? "pointer-events-none opacity-0" : "")
        }
        style={{ bottom: "calc(var(--hud-bottom, 0px) + 44px)" }}
        data-testid="iso-time-selector-phone"
      >
        {phoneMenuOpen ? (
          <div
            className="mb-1.5 flex flex-wrap gap-1 rounded-lg border border-white/15 bg-[#10141c]/92 p-1.5 shadow-lg backdrop-blur"
            role="group"
            aria-label={t("time.choose")}
          >
            {TIME_OF_DAY_CHOICES.map((opt) => {
              const active = choice === opt;
              return (
                <button
                  key={opt}
                  type="button"
                  aria-pressed={active}
                  data-testid={`iso-style-phone-${opt}`}
                  onClick={() => selectChoice(opt)}
                  className={
                    "rounded-md px-2 py-1 text-xs font-medium transition-colors " +
                    (active
                      ? "bg-amber-300/20 text-amber-100 ring-1 ring-amber-200/35"
                      : "text-white/75 active:bg-white/15")
                  }
                >
                  {timeLabel(opt)}
                </button>
              );
            })}
          </div>
        ) : null}
        <button
          type="button"
          onClick={() => {
            playClick();
            setPhoneMenuOpen((v) => !v);
          }}
          aria-expanded={phoneMenuOpen}
          data-testid="iso-style-phone-toggle"
          className="flex items-center gap-1.5 rounded-lg border border-white/15 bg-[#10141c]/82 px-2.5 py-1 text-xs font-medium text-amber-100 shadow backdrop-blur active:bg-white/15"
        >
          <Sun className="size-3.5 text-amber-200/90" aria-hidden="true" />
          <span>
            {choice === "auto"
              ? t("time.auto") + " · " + timeLabel(resolvedStyle)
              : timeLabel(choice)}
          </span>
        </button>
      </div>
      <canvas
        ref={miniRef}
        className={
          "absolute right-2 rounded-md border border-white/20 bg-[#0b1118]/85 shadow transition-opacity " +
          (covered ? "pointer-events-none opacity-0" : "")
        }
        style={{
          width: MINI_W,
          height: MINI_H,
          touchAction: "none",
          bottom: "calc(var(--hud-bottom, 0px) + 8px)",
        }}
        aria-label={t("time.minimap")}
        data-testid="iso-minimap"
      />
    </div>
  );
}
