/**
 * Stage 3 Step 4: Rich tile inspection for the 16x16 city map.
 * Pure, fast, deterministic readout for both the phone card and desktop Inspector window.
 */
import type { CityMapModel, MapTile } from "./city-map.ts";
import { asEnergy } from "./energy.ts";
import { ARCOLOGY_SOCIAL_SHARE, LOGISTICS_AUTO_FLOOR_BOOST, LOGISTICS_SUPPLY_BOOST, SPIRE_STABILITY } from "./engine/mega-buildings.ts";
import { housingBracketsOf } from "./engine/housing-brackets.ts";
import {
  ARCOLOGY_HOMES,
  FUSION_MW,
  MEGA_DEFS,
  SPIRE_PUBLIC_JOBS,
  asMega,
  capacityOf,
  coverOf,
  megaSpireActive,
  type Ledger,
  type MegaId,
} from "./engine.ts";
import { formatInt, formatMarks, formatPct } from "./format.ts";

export type ReadoutTone = "neutral" | "ok" | "warn" | "danger" | "accent";

export type TileStat = {
  label: string;
  value: string;
};

export type TileInspection = {
  title: string;
  subtitle: string;
  badge?: string;
  tone: ReadoutTone;
  stats: TileStat[];
  note?: string;
};

const BRACKET_NAME = {
  rich: "High-income",
  middle: "Middle-income",
  poor: "Low-income",
} as const;

function employedIn(ledger: Ledger, ids: readonly string[]): number {
  let sum = 0;
  for (const s of ledger.sectors ?? []) {
    if (ids.includes(s.id)) sum += Math.max(0, s.employed ?? 0);
  }
  return sum;
}

function megaReadout(id: MegaId, tile: MapTile, ledger: Ledger): TileInspection {
  const def = MEGA_DEFS[id];
  const mega = asMega(ledger.mega);
  const active = mega.active.find((p) => p.id === id);
  const built = mega.built[id];

  if (tile.staged && active) {
    return {
      title: def.name,
      subtitle: `Mega-building · ${def.footprint}`,
      badge: "Under construction",
      tone: "warn",
      stats: [
        { label: "Progress", value: `${active.progress.toFixed(1)} / ${active.years} yrs` },
        { label: "Build crews", value: `${active.crews}/yr` },
        { label: "Total cost", value: formatMarks(active.totalCost) },
        { label: "Upkeep (built)", value: `${formatMarks(def.upkeep)}/yr` },
      ],
      note: def.benefit,
    };
  }

  if (id === "arcology") {
    const affordable = Math.round(ARCOLOGY_HOMES * ARCOLOGY_SOCIAL_SHARE);
    const vacancy =
      ledger.migration.housing > 0
        ? Math.max(0, 1 - ledger.population / ledger.migration.housing)
        : 0;
    return {
      title: def.name,
      subtitle: `Mega-building · ${built}/${def.cap} built · ${def.footprint}`,
      badge: "Online",
      tone: "accent",
      stats: [
        { label: "Homes added", value: `+${formatInt(ARCOLOGY_HOMES)}` },
        { label: "Affordable", value: `${formatInt(affordable)} (40%)` },
        { label: "Power draw", value: `${def.powerDrawMw} MW` },
        { label: "Upkeep", value: `${formatMarks(def.upkeep)}/yr` },
      ],
      note:
        vacancy > 0.07
          ? `City vacancy is ${formatPct(vacancy)}; surplus capacity is pulling home prices down.`
          : "Harsher stability hit during blackouts; +0.08%/yr city attraction.",
    };
  }

  if (id === "fusion") {
    const autoOn = ledger.utilitiesAuto?.power?.phase === "on";
    return {
      title: def.name,
      subtitle: `Mega-building · ${def.footprint}`,
      badge: "Clean firm power",
      tone: "ok",
      stats: [
        { label: "Output", value: `+${FUSION_MW} MW` },
        { label: "Fuel & air", value: "0 fuel · 0 pollution" },
        { label: "Crew", value: autoOn ? "8 (autopilot)" : "25 staffed" },
        { label: "Upkeep", value: `${formatMarks(def.upkeep)}/yr` },
      ],
      note: "Feeds the grid directly; power autopilot counts its 380 MW before building more plants.",
    };
  }

  if (id === "logistics") {
    const anyCut = Object.values(ledger.cutback ?? {}).some((c) => (c?.idle ?? 0) > 0.05);
    return {
      title: def.name,
      subtitle: `Mega-building · ${def.footprint}`,
      badge: anyCut ? "Demand-limited" : "Online",
      tone: anyCut ? "warn" : "accent",
      stats: [
        { label: "Supply boost", value: `+${Math.round(LOGISTICS_SUPPLY_BOOST * 100)}%` },
        { label: "Auto floor", value: `+${Math.round(LOGISTICS_AUTO_FLOOR_BOOST * 100)} pts` },
        { label: "Power draw", value: `${def.powerDrawMw} MW` },
        { label: "Upkeep", value: `${formatMarks(def.upkeep)}/yr` },
      ],
      note: anyCut
        ? "Extra output is sitting idle because buyer demand is weak — cutbacks cap revenue."
        : "Trims freight inflation by 0.3%/yr and raises Transport & Services automation floor.",
    };
  }

  // spire
  const austerity = (ledger.events ?? []).some((e) => e.label.toLowerCase().includes("austerity"));
  const activeSpire = megaSpireActive(mega, ledger.policies, austerity);
  return {
    title: def.name,
    subtitle: `Mega-building · ${def.footprint}`,
    badge: activeSpire ? "Active" : "Paused (50% upkeep)",
    tone: activeSpire ? "ok" : "warn",
    stats: [
      { label: "Stability", value: activeSpire ? `+${SPIRE_STABILITY.toFixed(1)}/yr` : "0 (paused)" },
      { label: "Protest cut", value: activeSpire ? "−20% damage" : "Off" },
      { label: "Public jobs", value: formatInt(SPIRE_PUBLIC_JOBS) },
      {
        label: "Upkeep",
        value: `${formatMarks(activeSpire ? def.upkeep : Math.round(def.upkeep * 0.5))}/yr`,
      },
    ],
    note: activeSpire
      ? "Requires active Culture & Leisure; adds +0.15%/yr city attraction."
      : "Turn Culture & Leisure back on (and exit austerity) to restore stability & protest protection.",
  };
}

export function inspectTile(tile: MapTile, map: CityMapModel, ledger: Ledger): TileInspection {
  // 1. Mega-buildings
  if (
    tile.kind === "arcology" ||
    tile.kind === "fusion" ||
    tile.kind === "logistics" ||
    tile.kind === "spire"
  ) {
    return megaReadout(tile.kind, tile, ledger);
  }

  // 2. Residential blocks
  if (tile.kind === "house") {
    const bracket = tile.bracket ?? "middle";
    const brackets = housingBracketsOf(ledger);
    const bInfo = brackets.brackets[bracket];
    const shortage = bInfo.demand > 0 ? bInfo.short / bInfo.demand : 0;
    const occ = bInfo.available > 0 ? Math.min(1.4, bInfo.demand / bInfo.available) : 1;
    const sameTiles = Math.max(
      1,
      map.tiles.filter((t) => t.kind === "house" && (t.bracket ?? "middle") === bracket).length,
    );
    const estHomes = Math.round(bInfo.available / sameTiles);
    const priceIdx = Math.round(ledger.migration.price ?? 100);
    const isMegaTower = tile.density >= 4;
    const tone: ReadoutTone =
      shortage > 0.05 ? "danger" : shortage > 0.01 ? "warn" : "ok";
    return {
      title: isMegaTower
        ? `${BRACKET_NAME[bracket]} sky-tower`
        : `${BRACKET_NAME[bracket]} housing`,
      subtitle: `Residential district · tier ${tile.density}`,
      badge:
        shortage > 0.01
          ? `Short ${formatPct(shortage)}`
          : occ < 0.92
            ? `${formatPct(1 - occ)} vacant`
            : "Balanced",
      tone,
      stats: [
        { label: "Block homes", value: `~${formatInt(estHomes)}` },
        { label: "Occupancy", value: formatPct(Math.min(1, occ)) },
        { label: "Bracket homes", value: formatInt(bInfo.available) },
        { label: "Price index", value: `${priceIdx}` },
      ],
      note: tile.protest
        ? "Street protests active near this neighborhood."
        : shortage > 0.01
          ? "More demand than homes in this income bracket — crowding is dragging stability."
          : occ < 0.92
            ? "Spare homes keep rent pressure low and help attract newcomers."
            : "Homes and households are closely matched in this bracket.",
    };
  }

  // 3. Power & utility plants
  if (
    tile.kind === "power" ||
    tile.kind === "solar" ||
    tile.kind === "battery" ||
    tile.kind === "tidal" ||
    tile.kind === "wind" ||
    tile.kind === "water" ||
    tile.kind === "waste"
  ) {
    const energy = asEnergy(ledger.energy, ledger.works.power);
    const covers = coverOf(
      ledger.population,
      ledger.employed,
      ledger.works,
      ledger.year,
      0,
      energy,
      ledger.mega,
    );
    const isPower =
      tile.kind === "power" ||
      tile.kind === "solar" ||
      tile.kind === "battery" ||
      tile.kind === "tidal" ||
      tile.kind === "wind";

    if (isPower) {
      const totalMw = capacityOf("power", ledger.works, energy, ledger.mega);
      const kindTitle =
        tile.kind === "power"
          ? "Oil power plant"
          : tile.kind === "solar"
            ? "Solar farm"
            : tile.kind === "tidal"
              ? "Marine tidal station"
              : tile.kind === "wind"
                ? "Offshore wind farm"
              : "Grid battery bank";
      return {
        title: kindTitle,
        subtitle: `${tile.kind === "tidal" || tile.kind === "wind" ? "Offshore" : "Power yard"} · ${
          tile.staged ? "under construction" : tile.automated ? "automated" : "staffed"
        }`,
        badge: tile.staged ? "Building" : `Grid ${formatPct(covers.power)}`,
        tone: covers.power < 0.98 ? "danger" : tile.staged ? "warn" : "ok",
        stats: [
          { label: "City grid", value: `${formatInt(Math.round(totalMw))} MW` },
          { label: "Grid cover", value: formatPct(covers.power) },
          {
            label: "Mode",
            value: tile.kind === "battery" ? "Storage" : tile.automated ? "Automated" : "Staffed",
          },
          {
            label: "Fuel / air",
            value: tile.kind === "power" ? "Burns oil" : "Zero fuel",
          },
        ],
        note: tile.label,
      };
    }

    const svc = tile.kind === "water" ? "water" : "waste";
    const cov = svc === "water" ? covers.water : covers.waste;
    return {
      title: svc === "water" ? "Water treatment plant" : "Waste & recycling plant",
      subtitle: tile.staged
        ? "Municipal utility · under construction"
        : tile.automated
          ? "Municipal utility · automated"
          : "Municipal utility · staffed",
      badge: tile.staged ? "Building" : `Cover ${formatPct(cov)}`,
      tone: cov < 0.98 ? "danger" : tile.staged ? "warn" : "ok",
      stats: [
        { label: "Service cover", value: formatPct(cov) },
        { label: "Mode", value: tile.automated ? "Automated" : "Staffed" },
        { label: "Plants", value: formatInt(svc === "water" ? map.counts.water : map.counts.waste) },
        { label: "Status", value: tile.staged ? "Under construction" : "Operating" },
      ],
      note:
        cov < 1
          ? `Shortfall active (${formatPct(cov)}) — stability and health take a hit until capacity catches up.`
          : "Meeting city demand at census standards.",
    };
  }

  // 4. Commercial: shops & offices
  if (tile.kind === "shop" || tile.kind === "office") {
    const sold = ledger.demand?.soldShare ?? 1;
    const svcCut = ledger.cutback?.services?.idle ?? 0;
    const isEmpty = tile.kind === "office" && Boolean(tile.shuttered);
    const isShuttered = Boolean(tile.shuttered);
    const title =
      tile.kind === "shop"
        ? isShuttered
          ? "Shuttered storefront"
          : "Commercial shops"
        : isEmpty
          ? "Vacant office tower"
          : "Office block";
    return {
      title,
      subtitle:
        isShuttered || isEmpty
          ? "Commercial district · idle"
          : tile.automated
            ? "Commercial district · automated"
            : "Commercial district · staffed",
      badge: isShuttered
        ? "Shuttered"
        : isEmpty
          ? "Vacant"
          : tile.automated
            ? "Automated"
            : "Open",
      tone: isShuttered || isEmpty ? "warn" : tile.protest ? "danger" : "ok",
      stats: [
        { label: "Goods sold", value: formatPct(sold) },
        { label: "Idle capacity", value: formatPct(svcCut) },
        {
          label: "Commerce jobs",
          value: formatInt(employedIn(ledger, ["services", "office"])),
        },
        { label: "Quiet shops", value: formatInt(map.counts.shuttered) },
      ],
      note: tile.protest
        ? "Blockades and protests are cutting local commerce."
        : isShuttered
          ? "Weak spending power or unrest has closed storefronts on this block."
          : isEmpty
            ? "Automation and weak demand left office floors empty."
            : "Active local trade; revenues track household spending power.",
    };
  }

  // 5. Civic district: City Hall, civic, school, clinic, park
  if (
    tile.kind === "hall" ||
    tile.kind === "civic" ||
    tile.kind === "school" ||
    tile.kind === "clinic" ||
    tile.kind === "park"
  ) {
    const civicJobs = employedIn(ledger, ["government", "health", "education", "law"]);
    const culture = ledger.policies.culture ?? "off";
    const title =
      tile.kind === "hall"
        ? "City Hall"
        : tile.kind === "school"
          ? "Public school"
          : tile.kind === "clinic"
            ? "Community clinic"
            : tile.kind === "park"
              ? "City park & greenway"
              : "Civic building";
    return {
      title,
      subtitle: "Civic district · public services",
      badge: tile.automated ? "Modernized" : "Public",
      tone: tile.protest ? "danger" : "neutral",
      stats: [
        { label: "Public jobs", value: formatInt(civicJobs) },
        { label: "Stability", value: `${Math.round(ledger.stability)} / 100` },
        {
          label: "Culture",
          value: culture === "off" ? "Off" : culture === "big" ? "Major" : "Active",
        },
        { label: "Civic lots", value: formatInt(map.counts.civic) },
      ],
      note: tile.protest
        ? "Protesters have gathered outside civic buildings."
        : tile.kind === "hall"
          ? "Seat of municipal policy, budgets, and crisis response."
          : "Supports city quality of life, health, education, and social stability.",
    };
  }

  // 6. Data center, dock, bridge, river, sea, empty lots
  if (tile.kind === "data") {
    const totalEmp = (ledger.sectors ?? []).reduce((s, x) => s + (x.employed ?? 0), 0);
    const totalAuto = (ledger.sectors ?? []).reduce((s, x) => s + (x.automatons ?? 0), 0);
    const autoShare = totalEmp + totalAuto > 0 ? totalAuto / (totalEmp + totalAuto) : 0;
    return {
      title: "AI data center",
      subtitle: "Industrial compute campus",
      badge: "Automated",
      tone: "accent",
      stats: [
        { label: "City automation", value: formatPct(autoShare) },
        { label: "Data centers", value: formatInt(map.counts.data) },
      ],
      note: "Powers automated firms and public systems; draws electricity and can draw anti-automation protests.",
    };
  }

  if (tile.kind === "dock") {
    return {
      title: "Harbor & freight docks",
      subtitle: "Seafront trade terminal",
      badge: tile.automated ? "Automated" : "Active",
      tone: "neutral",
      stats: [
        { label: "Transport jobs", value: formatInt(employedIn(ledger, ["transport"])) },
        { label: "Oil price", value: `${Math.round((ledger.energy.oilPrice ?? 1) * 100)}%` },
      ],
      note: "Handles city imports, exports, and fuel shipments.",
    };
  }

  if (tile.kind === "bridge") {
    return {
      title: "River bridge",
      subtitle: "North–south arterial crossing",
      badge: "Open",
      tone: "neutral",
      stats: [
        { label: "Crossing", value: `Tile (${tile.x}, ${tile.y})` },
        { label: "Traffic", value: "Vehicles & walkways" },
      ],
      note: "Links the northern industrial & utility yard with the southern residential and civic districts.",
    };
  }

  return {
    title: tile.label,
    subtitle:
      tile.terrain === "river"
        ? "Terkerder river"
        : tile.terrain === "sea"
          ? "Coastal waters"
          : `${tile.zone === "none" ? "Open" : tile.zone[0]!.toUpperCase() + tile.zone.slice(1)} lot`,
    tone: "neutral",
    stats: [{ label: "Location", value: `(${tile.x}, ${tile.y})` }],
    note:
      tile.terrain === "river"
        ? "Freshwater channel feeding the city; traffic crosses at the bridges."
        : tile.terrain === "sea"
          ? "Offshore zone for harbor piers, marine tidal power, and offshore wind farms further out."
          : "Reserved city land inside the fixed 16×16 footprint.",
  };
}
