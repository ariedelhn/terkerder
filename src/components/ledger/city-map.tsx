import { useCallback, useEffect, useMemo, useState } from "react";
import { useTr } from "@/lib/i18n";
import { Building2, Grid2x2 } from "lucide-react";
import { IsoCity } from "./iso-city";
import { PhoneTileReadout } from "./tile-readout";
import { inspectTile } from "@/lib/sim/tile-inspect";
import { formatInt, formatPct } from "@/lib/sim/format";
import { buildCityMap, type BuildingKind, type MapTile, type Zone } from "@/lib/sim/city-map";
import { asPolice, waveDamage, type Ledger } from "@/lib/sim/engine";

const CELL = 10;
const GAP = 0.45;

const SEA = ["#1f6e88", "#1b6480", "#185c78"];
const RIVER = "#3a9cc4";
const MOUTH = "#2a86a8";

const ZONE_FILL: Record<Zone, string> = {
  residential: "#1c4a33",
  commercial: "#163552",
  industrial: "#534e24",
  none: "#15202c",
};

const ZONE_FILL_ALT: Record<Zone, string> = {
  residential: "#1a4430",
  commercial: "#142e48",
  industrial: "#4a4620",
  none: "#15202c",
};

const KIND_FILL: Partial<Record<BuildingKind, string>> = {
  house: "#2f7a4e",
  shop: "#2d5f96",
  office: "#4a6f9a",
  dock: "#8a6a42",
  power: "#c47a2c",
  solar: "#27457a",
  battery: "#4f9a5c",
  tidal: "#169c94",
  wind: "#5aa9d6",
  water: "#3a8ec0",
  waste: "#a07540",
  data: "#6a6d78",
  arcology: "#38a37f",
  fusion: "#0ea5c6",
  logistics: "#d98b2b",
  spire: "#d4a644",
  hall: "#6d7d8e",
  civic: "#8a96a3",
  school: "#3d6e55",
  clinic: "#5a7a6e",
  park: "#2a6a44",
  bridge: "#7a7460",
};

function houseFill(density: number, bracket?: MapTile["bracket"]): string {
  if (bracket === "rich") {
    if (density >= 3) return "#c9a646";
    if (density === 2) return "#ae8f3b";
    return "#927832";
  }
  if (bracket === "poor") {
    if (density >= 3) return "#5b7d54";
    if (density === 2) return "#4c6a47";
    return "#3d583a";
  }
  if (density >= 3) return "#4eaa6a";
  if (density === 2) return "#3d8a58";
  return "#2f7a4e";
}

function fillOf(tile: MapTile): string {
  if (tile.kind === "house") return houseFill(tile.density, tile.bracket);
  if (tile.kind === "office" && tile.density <= 0) return "#26303c";
  if (tile.kind === "shop" && tile.shuttered) return "#3d4e5e";
  if (tile.kind === "dock") return KIND_FILL.dock!;
  if (tile.kind !== "empty" && tile.kind !== "bridge" && KIND_FILL[tile.kind]) {
    return KIND_FILL[tile.kind]!;
  }
  if (tile.terrain === "sea") {
    const depth = Math.min(2, tile.x - 13);
    const mouth = tile.y >= 5 && tile.y <= 8;
    return mouth ? MOUTH : SEA[depth]!;
  }
  if (tile.terrain === "river") return tile.kind === "bridge" ? KIND_FILL.bridge! : RIVER;
  const palette = (tile.x + tile.y) % 2 === 0 ? ZONE_FILL : ZONE_FILL_ALT;
  return palette[tile.zone];
}

function Icon({ tile }: { tile: MapTile }) {
  const k = tile.kind;
  if (k === "house") {
    if (tile.density >= 4) {
      return (
        <g fill="#d8fff6" opacity="0.95">
          <rect x="2.1" y="2.2" width="2.3" height="5.2" rx="0.3" />
          <rect x="5.6" y="1.6" width="2.3" height="5.8" rx="0.3" />
          <rect x="4.2" y="3.8" width="1.6" height="0.7" fill="#3ecfb2" />
        </g>
      );
    }
    if (tile.density >= 3) {
      return (
        <g fill="#e8f6ec" opacity="0.9">
          <rect x="2.2" y="3.2" width="2.2" height="3.6" rx="0.3" />
          <rect x="5.6" y="2.4" width="2.2" height="4.4" rx="0.3" />
        </g>
      );
    }
    if (tile.density === 2) {
      return (
        <g fill="#e8f6ec" opacity="0.9">
          <path d="M2.2 6.2 V4.6 L3.5 3.5 L4.8 4.6 V6.2Z" />
          <path d="M5.4 6.4 V4.4 L7 3.2 L8.6 4.4 V6.4Z" />
        </g>
      );
    }
    return <path d="M3 6.6 V4.6 L5 3.2 L7 4.6 V6.6Z" fill="#e8f6ec" opacity="0.9" />;
  }
  if (k === "shop") {
    if (tile.shuttered) {
      return (
        <g opacity="0.85">
          <rect x="2.4" y="4.2" width="5.2" height="3" rx="0.3" fill="#9aa5b1" />
          <path d="M2.8 5.2 H7.2 M2.8 6.2 H7.2" stroke="#3d4e5e" strokeWidth="0.6" />
        </g>
      );
    }
    return (
      <g>
        <rect x="2.4" y="4.2" width="5.2" height="3" rx="0.3" fill="#e7eef8" opacity="0.9" />
        <path d="M2.2 4.2 L5 3.2 L7.8 4.2Z" fill="#f0c14a" />
      </g>
    );
  }
  if (k === "office") {
    const lit = tile.density > 0;
    return (
      <g>
        <rect x="3" y="1.6" width="4" height="6.8" rx="0.3" fill={lit ? "#dfe9f5" : "#5b6573"} opacity="0.92" />
        <g fill={lit ? "#f0c14a" : "#2b323c"}>
          <rect x="3.6" y="2.4" width="1" height="0.9" />
          <rect x="5.4" y="2.4" width="1" height="0.9" />
          <rect x="3.6" y="4.1" width="1" height="0.9" />
          <rect x="5.4" y="4.1" width="1" height="0.9" />
          <rect x="3.6" y="5.8" width="1" height="0.9" />
          <rect x="5.4" y="5.8" width="1" height="0.9" />
        </g>
      </g>
    );
  }
  if (k === "dock") {
    return (
      <g stroke="#f0e2c8" strokeWidth="0.7" opacity="0.85">
        <path d="M2.2 4.2 H7.8" />
        <path d="M2.2 5.5 H7.8" />
        <path d="M2.2 6.8 H7.8" />
      </g>
    );
  }
  if (k === "power") {
    // Oil plant: a smokestack and a fuel tank.
    return (
      <g opacity="0.9">
        <rect x="2.4" y="2.2" width="1.5" height="5.6" rx="0.2" fill="#2a1a0a" />
        <circle cx="3.15" cy="1.6" r="0.6" fill="#d9d2c4" opacity="0.7" />
        <rect x="4.6" y="4.2" width="3.2" height="3.6" rx="1" fill="#2a1a0a" />
        <path d="M6.2 4.9 C6.2 4.9 5.5 5.8 5.5 6.3 A0.7 0.7 0 0 0 6.9 6.3 C6.9 5.8 6.2 4.9 6.2 4.9Z" fill="#f0c14a" />
      </g>
    );
  }
  if (k === "solar") {
    return (
      <g>
        <rect x="1.9" y="2.6" width="6.2" height="4.8" rx="0.3" fill="#0f2242" stroke="#9cc4ff" strokeWidth="0.35" />
        <path d="M4 2.6 V7.4 M6 2.6 V7.4 M1.9 5 H8.1" stroke="#9cc4ff" strokeWidth="0.3" />
        <circle cx="7.6" cy="2" r="0.8" fill="#f0c14a" />
      </g>
    );
  }
  if (k === "battery") {
    return (
      <g>
        <rect x="2.4" y="3.2" width="4.8" height="3.6" rx="0.4" fill="#eaf6ec" opacity="0.9" />
        <rect x="7.2" y="4.3" width="0.7" height="1.4" rx="0.2" fill="#eaf6ec" opacity="0.9" />
        <rect x="2.9" y="3.7" width="2.6" height="2.6" rx="0.2" fill="#2f7a3e" />
      </g>
    );
  }
  if (k === "tidal") {
    // Tidal turbine: a hub with three blades over the waves.
    return (
      <g>
        <path d="M1.8 7.6 Q3.4 6.9 5 7.6 Q6.6 8.3 8.2 7.6" stroke="#d8f4f1" strokeWidth="0.45" fill="none" opacity="0.8" />
        <g fill="#eafaf8" opacity="0.95">
          <path d="M5 4.4 L4.6 1.6 L5.4 1.6Z" />
          <path d="M5 4.4 L7.5 5.6 L7.1 6.3Z" />
          <path d="M5 4.4 L2.9 6.3 L2.5 5.6Z" />
          <circle cx="5" cy="4.4" r="0.7" />
        </g>
      </g>
    );
  }
  if (k === "wind") {
    // Offshore wind turbine: mast with three blades, standing out at sea.
    return (
      <g>
        <path d="M1.8 8.4 Q3.4 7.7 5 8.4 Q6.6 9.1 8.2 8.4" stroke="#d8f4f1" strokeWidth="0.45" fill="none" opacity="0.8" />
        <rect x="4.7" y="4.2" width="0.6" height="4" fill="#eafaf8" opacity="0.95" />
        <g fill="#eafaf8" opacity="0.95">
          <path d="M5 4.2 L4.6 1.2 L5.4 1.2Z" />
          <path d="M5 4.2 L7.6 5.5 L7.2 6.2Z" />
          <path d="M5 4.2 L2.8 6.2 L2.4 5.5Z" />
          <circle cx="5" cy="4.2" r="0.7" />
        </g>
      </g>
    );
  }
  if (k === "water") {
    return (
      <path
        d="M5 2.2 C5 2.2 2.6 5.4 2.6 6.8 A2.4 2.4 0 0 0 7.4 6.8 C7.4 5.4 5 2.2 5 2.2Z"
        fill="#e8f4fc"
        opacity="0.9"
      />
    );
  }
  if (k === "waste") {
    return (
      <g fill="#f3e6d4" opacity="0.9">
        <rect x="3" y="3.8" width="4" height="3.6" rx="0.4" />
        <rect x="2.6" y="3.2" width="4.8" height="0.9" rx="0.3" />
      </g>
    );
  }
  if (k === "data") {
    return (
      <g fill="#d7dbe6" opacity="0.9">
        <rect x="2.2" y="2.6" width="2.4" height="5" rx="0.3" />
        <rect x="5.4" y="2.6" width="2.4" height="5" rx="0.3" />
        <rect x="2.5" y="3.4" width="1.8" height="0.5" fill="#3ecfb2" />
        <rect x="5.7" y="3.4" width="1.8" height="0.5" fill="#3ecfb2" />
        <rect x="2.5" y="4.6" width="1.8" height="0.5" fill="#3ecfb2" />
        <rect x="5.7" y="4.6" width="1.8" height="0.5" fill="#3ecfb2" />
      </g>
    );
  }
  if (k === "hall") {
    return (
      <g fill="#f4f1ea" opacity="0.9">
        <path d="M2.2 5 L5 2.6 L7.8 5Z" />
        <rect x="3" y="5" width="4" height="2.8" />
        <rect x="4.7" y="2" width="0.6" height="1.2" />
      </g>
    );
  }
  if (k === "civic") {
    return (
      <g fill="#ece8df" opacity="0.9">
        <rect x="2.4" y="3.2" width="5.2" height="1" rx="0.2" />
        <rect x="2.8" y="4.5" width="0.8" height="2.8" />
        <rect x="4.6" y="4.5" width="0.8" height="2.8" />
        <rect x="6.4" y="4.5" width="0.8" height="2.8" />
      </g>
    );
  }
  if (k === "school") {
    return (
      <g fill="#f4f1ea" opacity="0.9">
        <rect x="2.6" y="4" width="4.8" height="3.2" rx="0.3" />
        <path d="M5 2.4 L7.4 4 H2.6Z" />
      </g>
    );
  }
  if (k === "clinic") {
    return (
      <g fill="#f4f1ea" opacity="0.95">
        <rect x="4.2" y="2.6" width="1.6" height="4.8" rx="0.3" />
        <rect x="2.6" y="4.2" width="4.8" height="1.6" rx="0.3" />
      </g>
    );
  }
  if (k === "park") {
    return (
      <g fill="#b6e3c0" opacity="0.85">
        <circle cx="5" cy="4.2" r="2" />
        <rect x="4.5" y="5.6" width="1" height="2" rx="0.3" />
      </g>
    );
  }
  if (k === "bridge") {
    return <path d="M1.6 5 H8.4" stroke="#f0e6cc" strokeWidth="1.2" strokeLinecap="round" />;
  }
  if (k === "empty" && tile.terrain === "sea") {
    const shift = (tile.x + tile.y) % 2 === 0 ? 0 : 0.5;
    return (
      <g stroke="#b7e0ee" strokeWidth="0.45" opacity="0.4" fill="none">
        <path
          d={`M2.1 ${3.8 + shift} Q3.6 ${3.1 + shift} 5 ${3.8 + shift} Q6.4 ${4.5 + shift} 7.9 ${3.8 + shift}`}
        />
        <path
          d={`M2.1 ${6.2 + shift} Q3.6 ${5.5 + shift} 5 ${6.2 + shift} Q6.4 ${6.9 + shift} 7.9 ${6.2 + shift}`}
        />
      </g>
    );
  }
  return null;
}

const LEGEND: readonly { color: string; label: string; mark?: "auto" }[] = [
  { color: "#1f6e88", label: "Sea" },
  { color: "#3a9cc4", label: "River" },
  { color: "#8a6a42", label: "Docks" },
  { color: "#ae8f3b", label: "High-income" },
  { color: "#3d8a58", label: "Middle-income" },
  { color: "#4c6a47", label: "Low-income" },
  { color: "#8a96a3", label: "Civic" },
  { color: "#2d5f96", label: "Shops" },
  { color: "#4a6f9a", label: "Offices" },
  { color: "#26303c", label: "Empty offices" },
  { color: "#6a6328", label: "Industry" },
  { color: "#6a6d78", label: "Data" },
  { color: "#c47a2c", label: "Oil power" },
  { color: "#27457a", label: "Solar" },
  { color: "#4f9a5c", label: "Batteries" },
  { color: "#169c94", label: "Tidal" },
  { color: "#3a8ec0", label: "Water" },
  { color: "#a07540", label: "Waste" },
  { color: "#3ecfb2", label: "Automated", mark: "auto" },
  { color: "#e5484d", label: "Protest" },
];

function summaryText(ledger: Ledger, map: ReturnType<typeof buildCityMap>): string {
  const { counts } = map;
  const plants = counts.power + counts.water + counts.waste;
  const energy = [
    counts.oil ? `${formatInt(counts.oil)} oil` : "",
    counts.solar ? `${formatInt(counts.solar)} solar` : "",
    counts.tidal ? `${formatInt(counts.tidal)} tidal` : "",
    counts.wind ? `${formatInt(counts.wind)} offshore wind` : "",
  ].filter(Boolean);
  const parts = [
    `Year ${ledger.year} city map`,
    `${formatInt(ledger.population)} residents`,
    `${formatInt(counts.homes)} home tiles`,
    `${formatInt(counts.shops)} shops`,
    `${formatInt(counts.offices)} busy offices${counts.emptyOffices > 0 ? `, ${formatInt(counts.emptyOffices)} empty` : ""}`,
    `${formatInt(plants)} utility plants`,
  ];
  if (energy.length > 0) parts.push(`Power from ${energy.join(", ")}`);
  if (counts.data > 0) parts.push(`${formatInt(counts.data)} data centers`);
  if (counts.automatedPlants > 0) parts.push(`${formatInt(counts.automatedPlants)} automated`);
  if (counts.protests > 0) parts.push(`Protests on ${formatInt(counts.protests)} squares`);
  return parts.join(". ");
}

const POLICE_WORD = { low: "Thin police force", normal: "Normal police", strong: "Strong police" } as const;

/** What the current protest wave is doing and how long it lasts. Red tiles on the map show where. */
export function UnrestBanner({ ledger }: { ledger: Ledger }) {
  const wave = ledger.unrest?.wave;
  if (!wave || wave.yearsLeft <= 0) {
    const cooldown = ledger.unrest?.cooldown ?? 0;
    if (cooldown <= 0 || !ledger.hasClosedYear) return null;
    return (
      <p className="rounded-lg border border-border px-3 py-2 text-sm text-muted-foreground" data-testid="unrest-calm">
        The streets are calm. People are waiting to see what changes; no new protest wave can start for{" "}
        {cooldown === 1 ? "1 more year" : `${cooldown} more years`}.
      </p>
    );
  }
  const police = asPolice(ledger.policies?.police);
  const fresh = wave.started === ledger.year;
  const now = waveDamage(wave, police);
  const left = police === "strong" ? 1 : wave.yearsLeft;
  const years = left === 1 ? "1 year" : `${left} years`;
  return (
    <div
      role="status"
      className="rounded-lg border border-danger/60 bg-danger/15 px-3 py-2 text-sm"
      data-testid="unrest-banner"
    >
      <p className="font-semibold text-danger">
        {fresh ? `Protests broke out · stability fell below ${wave.line}` : `Protests go on · from the fall below ${wave.line}`}
      </p>
      <p className="mt-0.5 text-foreground">
        Road blockades cut shop, office, freight and building business about {formatPct(now.share)} for {years}.
        Looters shut about {formatPct(now.closed)} of shops; they reopen as the protests end.
      </p>
      <p className="mt-0.5 text-muted-foreground">
        {POLICE_WORD[police]}.{" "}
        {police === "strong"
          ? "Damage is lower and the roads clear sooner."
          : "Switch to strong police to cut the damage and clear the roads sooner, at a cost."}{" "}
        No new wave can start until this one has run its course.
      </p>
    </div>
  );
}

type MapView = "city" | "grid";
const VIEW_KEY = "terkerder-map-view";

/** Homes, shops, plants and power in two short lines. Lives in the status sheet. */
export function MapSummary({ ledger }: { ledger: Ledger }) {
  const map = useMemo(() => buildCityMap(ledger), [ledger]);
  return (
    <div className="text-sm text-muted-foreground">
      <p data-testid="map-summary">
        {formatInt(map.counts.homes)} homes ({formatInt(map.counts.homesByBracket.rich)} high ·{" "}
        {formatInt(map.counts.homesByBracket.middle)} mid ·{" "}
        {formatInt(map.counts.homesByBracket.poor)} low) · {formatInt(map.counts.civic)} civic ·{" "}
        {formatInt(map.counts.shops)} shops
        {map.counts.shuttered > 0 ? ` (${formatInt(map.counts.shuttered)} quiet)` : ""} ·{" "}
        {map.counts.megaTowers > 0 ? `${formatInt(map.counts.megaTowers)} mega-towers · ` : ""}
        {formatInt(map.counts.offices + map.counts.emptyOffices)} offices
        {map.counts.emptyOffices > 0 ? `(${formatInt(map.counts.emptyOffices)} empty)` : ""} ·{" "}
        {formatInt(map.counts.power + map.counts.water + map.counts.waste)} plants ·{" "}
        {formatInt(map.counts.data)} data centers
      </p>
      <p data-testid="map-energy">
        Power: {formatInt(map.counts.oil)} oil
        {map.counts.solar > 0 ? `· ${formatInt(map.counts.solar)} solar` : ""}
        {map.counts.batteries > 0 ? `· ${formatInt(map.counts.batteries)} battery banks` : ""}
        {map.counts.tidal > 0 ? `· ${formatInt(map.counts.tidal)} tidal` : ""}
        {map.counts.wind > 0 ? ` · ${formatInt(map.counts.wind)} offshore wind` : ""}
      </p>
    </div>
  );
}

/**
 * The home view: the isometric city fills the whole screen behind the status bar and the menus.
 * The Grid view is the same map as plain squares, reached from a small button in the map controls.
 */
export function CityMap({
  ledger,
  covered = false,
  picked: controlledPicked,
  onPickTile,
  hideReadout = false,
}: {
  ledger: Ledger;
  covered?: boolean;
  picked?: { x: number; y: number } | null;
  onPickTile?: (tile: { x: number; y: number } | null) => void;
  hideReadout?: boolean;
}) {
  const tr = useTr();
  const map = useMemo(() => buildCityMap(ledger), [ledger]);
  const [internalPicked, setInternalPicked] = useState<{ x: number; y: number } | null>(null);
  const picked = onPickTile ? (controlledPicked ?? null) : internalPicked;
  const [view, setView] = useState<MapView>("city");
  const selected = picked ? map.tiles[picked.y * map.width + picked.x] : null;
  const inspection = useMemo(
    () => (selected ? inspectTile(selected, map, ledger) : null),
    [selected, map, ledger],
  );

  useEffect(() => {
    try {
      if (window.localStorage.getItem(VIEW_KEY) === "grid") setView("grid");
    } catch {
      // Storage blocked: stay on the city view.
    }
  }, []);

  function choose(next: MapView) {
    setView(next);
    try {
      window.localStorage.setItem(VIEW_KEY, next);
    } catch {
      // Storage blocked: the choice lasts for this visit.
    }
  }

  const onPick = useCallback(
    (tile: { x: number; y: number }) => {
      const same = picked && picked.x === tile.x && picked.y === tile.y;
      const next = same ? null : { x: tile.x, y: tile.y };
      if (onPickTile) onPickTile(next);
      else setInternalPicked(next);
    },
    [picked, onPickTile],
  );

  const toGrid = view === "city";
  const viewButton = (
    <button
      type="button"
      aria-label={toGrid ? "Switch to grid view" : "Switch to city view"}
      title={toGrid ? "Grid view" : "City view"}
      data-testid="map-view-toggle"
      data-view={view}
      onClick={() => choose(toGrid ? "grid" : "city")}
      className="flex size-10 items-center justify-center rounded-lg border border-white/15 bg-[#10141c]/80 text-foreground shadow active:bg-white/20"
    >
      {toGrid ? (
        <Grid2x2 className="size-5" aria-hidden="true" />
      ) : (
        <Building2 className="size-5" aria-hidden="true" />
      )}
    </button>
  );

  return (
    <div className="absolute inset-0 z-0" aria-label="City map" role="region" data-testid="city-map">
      {view === "city" ? (
        <IsoCity ledger={ledger} map={map} picked={picked} onPick={onPick} extraControls={viewButton} covered={covered} />
      ) : (
        <div
          className="absolute inset-0 overflow-y-auto overscroll-contain bg-[#0c1218]"
          style={{
            paddingTop: "calc(var(--hud-top, 0px) + 8px)",
            paddingBottom: "calc(var(--hud-bottom, 0px) + 48px)",
          }}
        >
          <div className="grid-col mx-auto w-full max-w-md px-3">
            <GridMap ledger={ledger} map={map} selected={selected ?? null} onSelect={onPick} />
            <ul className="mt-2 flex flex-wrap gap-x-2.5 gap-y-1 px-0.5" aria-label="Map legend">
              {LEGEND.map((item) => (
                <li key={item.label} className="flex items-center gap-1 text-sm text-muted-foreground">
                  <span
                    className="inline-block size-2.5 shrink-0 rounded-[2px]"
                    style={{
                      background: item.mark === "auto" ? "transparent" : item.color,
                      boxShadow: item.mark === "auto" ? `inset 0 0 0 2px ${item.color}` : undefined,
                    }}
                    aria-hidden="true"
                  />
                  {item.label}
                </li>
              ))}
            </ul>
          </div>
          <div
            className={"absolute right-2 transition-opacity " + (covered ? "pointer-events-none opacity-0" : "")}
            style={{ top: "calc(var(--hud-top, 0px) + 8px)" }}
          >
            {viewButton}
          </div>
        </div>
      )}
      {!hideReadout ? (
        <div
          className="pointer-events-none absolute left-3 right-3"
          style={{
            bottom: "calc(var(--hud-bottom, 0px) + 8px)",
            maxWidth: inspection ? "22rem" : "calc(100% - 150px)",
          }}
        >
          {inspection ? (
            <PhoneTileReadout
              info={inspection}
              onClose={() => (onPickTile ? onPickTile(null) : setInternalPicked(null))}
            />
          ) : (
            <p
              className={"inline-block rounded-md bg-black/45 px-2 py-1 text-xs text-white/80 transition-opacity " + (covered ? "opacity-0" : "")}
            >
              {view === "city"
                ? tr("Drag to explore · pinch to zoom · tap a block")
                : tr("Tap a square to see what it is.")}
            </p>
          )}
        </div>
      ) : null}
    </div>
  );
}

function GridMap({
  ledger,
  map,
  selected,
  onSelect,
}: {
  ledger: Ledger;
  map: ReturnType<typeof buildCityMap>;
  selected: MapTile | null;
  onSelect: (tile: { x: number; y: number }) => void;
}) {
  const size = map.width * CELL;
  return (
    <svg
      viewBox={`0 0 ${size} ${size}`}
      role="img"
      aria-label={summaryText(ledger, map)}
      data-testid="map-grid"
      className="block h-auto w-full"
    >
      {map.tiles.map((tile) => {
        const active = selected?.x === tile.x && selected?.y === tile.y;
        const stroke = tile.automated
          ? "#3ecfb2"
          : tile.staged
            ? "#f0c14a"
            : active
              ? "#f4f1ea"
              : "#0c1218";
        return (
          <g
            key={`${tile.x},${tile.y}`}
            transform={`translate(${tile.x * CELL} ${tile.y * CELL})`}
            data-cell={`${tile.x},${tile.y}`}
            data-kind={tile.kind}
            data-zone={tile.zone}
            data-terrain={tile.terrain}
            data-automated={tile.automated ? "true" : "false"}
            data-protest={tile.protest ? "true" : undefined}
            onClick={() => onSelect(tile)}
            className="cursor-pointer"
          >
            <title>{tile.label}</title>
            <rect
              x={GAP}
              y={GAP}
              width={CELL - GAP * 2}
              height={CELL - GAP * 2}
              rx={1.15}
              fill={fillOf(tile)}
              stroke={stroke}
              strokeWidth={tile.automated || tile.staged || active ? 0.7 : 0.35}
              strokeDasharray={tile.staged ? "0.9 0.7" : undefined}
            />
            <Icon tile={tile} />
            {tile.protest ? (
              <rect
                x={GAP}
                y={GAP}
                width={CELL - GAP * 2}
                height={CELL - GAP * 2}
                rx={1.15}
                fill="#e5484d"
                fillOpacity={0.5}
                stroke="#ff6b6b"
                strokeWidth={0.6}
                className="motion-safe:animate-pulse"
                pointerEvents="none"
              />
            ) : null}
            {tile.automated ? (
              <circle cx={CELL - 1.8} cy={1.8} r={0.85} fill="#3ecfb2" />
            ) : null}
          </g>
        );
      })}
    </svg>
  );
}
