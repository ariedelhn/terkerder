import { asMega } from "./engine/mega-buildings.ts";
import {
  asEnergy,
  researchDone,
  SOLAR_PER_BATTERY_TILE,
  type EnergyState,
  type PowerKind,
} from "./energy.ts";
import {
  asPlant,
  housingBracketsOf,
  openingWorks,
  waveDamage,
  type Bracket,
  type Ledger,
  type ServiceId,
  type ServicePlant,
  type Works,
} from "./engine.ts";

export const MAP_SIZE = 16;
const SEA_X = 13;
const PEOPLE_PER_HOME_UNIT = 1_200;
const SHOP_JOBS = 500;
const SHOP_RESIDENTS = 10_000;
const MACHINES_PER_CAMPUS = 4_000;
const AUTO_PLANTS_PER_HALL = 2;
const OFFICE_JOBS_PER_TOWER = 450;
const MAX_OFFICES = 10;

export type Terrain = "sea" | "river" | "land";
export type Zone = "residential" | "commercial" | "industrial" | "none";
export type BuildingKind =
  | "empty"
  | "arcology"
  | "fusion"
  | "logistics"
  | "spire"
  | "house"
  | "shop"
  | "office"
  | "dock"
  | "power"
  | "solar"
  | "battery"
  | "tidal"
  | "wind"
  | "water"
  | "waste"
  | "data"
  | "hall"
  | "civic"
  | "school"
  | "clinic"
  | "park"
  | "bridge";

export type MapTile = {
  x: number;
  y: number;
  terrain: Terrain;
  zone: Zone;
  kind: BuildingKind;
  density: number;
  automated: boolean;
  staged: boolean;
  /** Income bracket for residential house tiles (proportional map). */
  bracket?: Bracket;
  /** Quiet/shuttered commercial tile while its industry is cutting output. */
  shuttered?: boolean;
  /** Protesters or blockades on this square during a protest wave. */
  protest: boolean;
  label: string;
};

export type CityMapModel = {
  width: number;
  height: number;
  tiles: MapTile[];
  counts: {
    homes: number;
    homeUnits: number;
    homesByBracket: Record<Bracket, number>;
    /** Density-4 futuristic residential mega-tower tiles (past ~180k-200k pop). */
    megaTowers: number;
    shops: number;
    /** Shops shuttered/quiet because Services is cutting output. */
    shuttered: number;
    civic: number;
    /** Government district share of the civic/commercial area, 0..100. */
    govShare: number;
    offices: number;
    emptyOffices: number;
    /** Squares with protesters or blockades. */
    protests: number;
    /** Shops shut after looting. */
    looted: number;
    docks: number;
    power: number;
    water: number;
    waste: number;
    data: number;
    automatedPlants: number;
    oil: number;
    solar: number;
    tidal: number;
    wind: number;
    batteries: number;
    /** True when land power units exceeded fixed yard slots and were proportionally scaled. */
    powerScaled: boolean;
  };
};

type Point = readonly [number, number];


/** Fixed map footprints for the four late-game mega-buildings (never expand the 16x16 map). */
const ARCOLOGY_SLOTS: readonly (readonly Point[])[] = [
  [[2, 9], [3, 9], [2, 10], [3, 10]],
  [[4, 11], [5, 11], [4, 12], [5, 12]],
];
const FUSION_SLOTS: readonly Point[] = [
  [0, 0],
  [1, 0],
  [0, 1],
  [1, 1],
];
const LOGISTICS_SLOTS: readonly Point[] = [
  [11, 4],
  [12, 4],
];
const SPIRE_SLOTS: readonly Point[] = [
  [9, 8],
  [9, 9],
];

const WATER_SLOTS: readonly Point[] = [
  [0, 6],
  [1, 6],
  [2, 6],
  [3, 6],
  [4, 6],
  [5, 5],
  [6, 5],
  [7, 5],
  [8, 5],
  [9, 5],
  [10, 5],
  [11, 5],
  [12, 5],
  [0, 5],
  [1, 5],
  [2, 5],
  [3, 5],
  [4, 5],
];

const POWER_SLOTS: readonly Point[] = [
  [0, 0],
  [1, 0],
  [2, 0],
  [3, 0],
  [4, 0],
  [0, 1],
  [1, 1],
  [2, 1],
  [3, 1],
  [4, 1],
  [0, 2],
  [1, 2],
  [2, 2],
  [3, 2],
  [4, 2],
  [0, 3],
  [1, 3],
  [2, 3],
  [3, 3],
  [4, 3],
  [0, 4],
  [1, 4],
  [2, 4],
  [3, 4],
  [4, 4],
];

const WASTE_SLOTS: readonly Point[] = [
  [5, 0],
  [6, 0],
  [7, 0],
  [8, 0],
  [5, 1],
  [6, 1],
  [7, 1],
  [8, 1],
  [5, 2],
  [6, 2],
  [7, 2],
  [8, 2],
  [5, 3],
  [6, 3],
  [7, 3],
  [8, 3],
  [5, 4],
  [6, 4],
  [7, 4],
  [8, 4],
];

const DATA_SLOTS: readonly Point[] = [
  [10, 0],
  [11, 0],
  [12, 0],
  [10, 1],
  [11, 1],
  [12, 1],
  [10, 2],
  [11, 2],
  [12, 2],
  [10, 3],
  [11, 3],
  [12, 3],
  [9, 0],
  [9, 1],
  [9, 2],
  [9, 3],
];

const PARKS: readonly Point[] = [
  [1, 8],
  [4, 8],
  [6, 7],
];
const SCHOOLS: readonly Point[] = [
  [2, 11],
  [6, 14],
];
const CLINICS: readonly Point[] = [[5, 9]];
const HALL: Point = [8, 8];
const DOCKS: readonly Point[] = [
  [12, 9],
  [12, 10],
  [12, 11],
  [12, 12],
  [13, 9],
  [13, 10],
  [13, 11],
  [14, 10],
];
const BRIDGES: readonly Point[] = [
  [3, 7],
  [9, 6],
];

/** Tidal stations sit in the sea along the shore, clear of the piers and the river mouth. */
const TIDAL_SLOTS: readonly Point[] = [
  [13, 3],
  [13, 4],
  [13, 2],
  [13, 13],
  [13, 14],
  [13, 12],
  [13, 1],
  [13, 15],
];

/**
 * Offshore wind farms stand further out to sea, past the tidal stations (x = 13),
 * on the outer columns x = 14 and 15, clear of the pier at [14, 10]. Twice as many
 * sites as tidal (MAX_WIND = 16). The map stays 16x16.
 */
const WIND_SLOTS: readonly Point[] = [
  [15, 0],
  [15, 2],
  [15, 4],
  [15, 6],
  [15, 8],
  [15, 10],
  [15, 12],
  [15, 14],
  [14, 1],
  [14, 3],
  [14, 5],
  [14, 7],
  [14, 13],
  [14, 15],
  [15, 1],
  [15, 15],
];

const PLANT_SLOTS: Record<ServiceId, readonly Point[]> = {
  power: POWER_SLOTS,
  water: WATER_SLOTS,
  waste: WASTE_SLOTS,
};

const PLANT_LABEL: Record<ServiceId, string> = {
  power: "Power plant",
  water: "Water works",
  waste: "Waste plant",
};

function keyOf(x: number, y: number): string {
  return `${x},${y}`;
}

function pointSet(points: readonly Point[]): Set<string> {
  return new Set(points.map(([x, y]) => keyOf(x, y)));
}

const PARK_SET = pointSet(PARKS);
const SCHOOL_SET = pointSet(SCHOOLS);
const CLINIC_SET = pointSet(CLINICS);
const DOCK_SET = pointSet(DOCKS);
const BRIDGE_SET = pointSet(BRIDGES);
const HALL_KEY = keyOf(HALL[0], HALL[1]);

export function isSea(x: number, _y: number): boolean {
  return x >= SEA_X;
}

export function isRiver(x: number, y: number): boolean {
  if (x < 0 || x >= SEA_X) return false;
  if (x <= 4 && y === 7) return true;
  if (x >= 5 && x <= 12 && y === 6) return true;
  if ((x === 11 || x === 12) && y === 7) return true;
  return false;
}

export function zoneAt(x: number, y: number): Zone {
  if (isSea(x, y) || isRiver(x, y)) return "none";
  if (x <= 4 && y <= 6) return "industrial";
  if (x >= 5 && x <= 12 && y <= 5) return "industrial";
  if (x <= 7 && y >= 8) return "residential";
  if (x >= 5 && x <= 7 && y === 7) return "residential";
  if (x >= 8 && x <= 10 && y >= 7) return "commercial";
  if (x >= 11 && x <= 12 && y >= 8) return "commercial";
  return "none";
}

export function terrainAt(x: number, y: number): Terrain {
  if (isSea(x, y)) return "sea";
  if (isRiver(x, y)) return "river";
  return "land";
}

function reservedKey(x: number, y: number): boolean {
  const key = keyOf(x, y);
  return (
    PARK_SET.has(key) ||
    SCHOOL_SET.has(key) ||
    CLINIC_SET.has(key) ||
    DOCK_SET.has(key) ||
    key === HALL_KEY
  );
}

function collectLots(zone: Zone, exclude: (x: number, y: number) => boolean): Point[] {
  const lots: Point[] = [];
  for (let y = 0; y < MAP_SIZE; y += 1) {
    for (let x = 0; x < MAP_SIZE; x += 1) {
      if (zoneAt(x, y) !== zone) continue;
      if (exclude(x, y)) continue;
      lots.push([x, y]);
    }
  }
  return lots;
}

function nearer(ax: number, ay: number, bx: number, by: number, tx: number, ty: number): number {
  const da = (ax - tx) * (ax - tx) + (ay - ty) * (ay - ty);
  const db = (bx - tx) * (bx - tx) + (by - ty) * (by - ty);
  if (da !== db) return da - db;
  if (ay !== by) return ay - by;
  return ax - bx;
}

const HOME_LOTS: readonly Point[] = collectLots("residential", (x, y) => reservedKey(x, y)).sort(
  (a, b) => nearer(a[0], a[1], b[0], b[1], 8, 8),
);

const SHOP_LOTS: readonly Point[] = collectLots("commercial", (x, y) => reservedKey(x, y)).sort(
  (a, b) => nearer(a[0], a[1], b[0], b[1], 12, 10),
);

const CIVIC_ORDER: readonly Point[] = [...SHOP_LOTS].sort((a, b) =>
  nearer(a[0], a[1], b[0], b[1], HALL[0], HALL[1]),
);

const PUBLIC_SECTORS: ReadonlySet<string> = new Set(["government", "health", "education", "law"]);

function worksOf(ledger: Ledger): Works {
  const fallback = openingWorks();
  return {
    power: asPlant(ledger.works?.power, fallback.power),
    water: asPlant(ledger.works?.water, fallback.water),
    waste: asPlant(ledger.works?.waste, fallback.waste),
  };
}

function energyOf(ledger: Ledger, works: Works): EnergyState {
  return asEnergy(ledger.energy, works.power);
}

export function batteryTiles(energy: EnergyState): number {
  if (!researchDone(energy, "batteries")) return 0;
  const solar = energy.fleet.solar.crew + energy.fleet.solar.auto;
  return Math.ceil(solar / SOLAR_PER_BATTERY_TILE);
}

const POWER_LABEL: Record<PowerKind, string> = {
  oil: "Oil plant",
  solar: "Solar farm",
  tidal: "Tidal station",
  wind: "Offshore wind farm",
};

const POWER_TILE: Record<PowerKind, BuildingKind> = {
  oil: "power",
  solar: "solar",
  tidal: "tidal",
  wind: "wind",
};

export function machineCount(ledger: Ledger): number {
  return (ledger.sectors ?? []).reduce((sum, sector) => sum + (sector.automatons ?? 0), 0);
}

export function dataCenterCount(ledger: Ledger): number {
  const machines = machineCount(ledger);
  const works = worksOf(ledger);
  const autoPlants = works.power.auto + works.water.auto + works.waste.auto;
  if (machines <= 0 && autoPlants <= 0) return 0;
  const sectorsOn = (ledger.sectors ?? []).filter((sector) => (sector.automatons ?? 0) > 0).length;
  return Math.min(
    DATA_SLOTS.length,
    sectorsOn +
      Math.floor(machines / MACHINES_PER_CAMPUS) +
      Math.floor(autoPlants / AUTO_PLANTS_PER_HALL),
  );
}

export function shopCount(ledger: Ledger): number {
  const services = (ledger.sectors ?? []).find((sector) => sector.id === "services");
  const employed = services?.employed ?? 0;
  const raw = Math.round(employed / SHOP_JOBS + ledger.population / SHOP_RESIDENTS);
  return Math.max(6, Math.min(SHOP_LOTS.length, raw));
}

/**
 * Office towers sit at the back of the shopping district. A tower empties as firms hand its desk
 * work to AI: the building stays, the lights go out.
 */
export function officeTowers(ledger: Ledger): { total: number; busy: number } {
  const office = (ledger.sectors ?? []).find((sector) => sector.id === "office");
  if (!office) return { total: 0, busy: 0 };
  const employed = Math.max(0, office.employed ?? 0);
  const size = employed + Math.max(0, office.automatons ?? 0);
  const total = Math.max(2, Math.min(MAX_OFFICES, Math.round(size / OFFICE_JOBS_PER_TOWER)));
  const busy = Math.max(0, Math.min(total, Math.round((employed / Math.max(1, size)) * total)));
  return { total, busy };
}

export function homeUnits(population: number): number {
  return Math.max(0, Math.round(population / PEOPLE_PER_HOME_UNIT));
}

function densityFor(index: number, units: number, lots: number): number {
  if (units <= 0 || index >= lots) return 0;
  if (units <= lots) return index < units ? 1 : 0;
  if (units <= lots * 2) return index < units - lots ? 2 : 1;
  const megaThreshold = Math.floor(lots * 2.5);
  if (units > megaThreshold) {
    const quad = Math.min(lots, Math.round((units - megaThreshold) * 1.1));
    if (index < quad) return 4;
  }
  const triple = Math.min(lots, units - lots * 2);
  if (index < triple) return 3;
  return 2;
}

/**
 * Largest-remainder proportional slot allocation.
 * Guarantees the returned integers sum to `slots` (when any weight > 0), and gives every
 * positive weight at least 1 slot when `minOne` is true and enough slots exist.
 */
export function allocateProportional(
  weights: readonly number[],
  slots: number,
  minOne = true,
): number[] {
  const out = weights.map(() => 0);
  if (slots <= 0) return out;
  const clean = weights.map((w) => (Number.isFinite(w) && w > 0 ? w : 0));
  const total = clean.reduce((sum, w) => sum + w, 0);
  if (total <= 0) return out;

  const positiveIndices = clean
    .map((w, i) => (w > 0 ? i : -1))
    .filter((i) => i >= 0);

  const quotas = clean.map((w) => (w / total) * slots);
  let used = 0;
  for (let i = 0; i < clean.length; i += 1) {
    if (clean[i]! <= 0) continue;
    const base = Math.floor(quotas[i]!);
    out[i] = base;
    used += base;
  }

  if (minOne && slots >= positiveIndices.length) {
    for (const i of positiveIndices) {
      if (out[i] === 0) {
        out[i] = 1;
        used += 1;
      }
    }
    while (used > slots) {
      // Trim from the category with the smallest fractional excess among those > 1.
      let pick = -1;
      let worst = Infinity;
      for (const i of positiveIndices) {
        if (out[i]! <= 1) continue;
        const excess = quotas[i]! - out[i]!;
        if (excess < worst) {
          worst = excess;
          pick = i;
        }
      }
      if (pick < 0) break;
      out[pick]! -= 1;
      used -= 1;
    }
  }

  let left = slots - used;
  if (left > 0) {
    const order = positiveIndices
      .map((i) => ({ i, rem: quotas[i]! - out[i]! }))
      .sort((a, b) => (b.rem !== a.rem ? b.rem - a.rem : a.i - b.i));
    for (let k = 0; k < left; k += 1) {
      const target = order[k % order.length]!;
      out[target.i]! += 1;
    }
  }
  return out;
}

const BRACKET_PREFIX: Record<Bracket, string> = {
  rich: "High-income",
  middle: "Middle-income",
  poor: "Low-income",
};

function houseLabel(density: number, bracket?: Bracket): string {
  if (density <= 0) return "Residential lot";
  const kind =
    density === 1
      ? "houses"
      : density === 2
        ? "housing block"
        : density === 3
          ? "dense housing"
          : "mega-tower";
  if (!bracket) return kind[0]!.toUpperCase() + kind.slice(1);
  return `${BRACKET_PREFIX[bracket]} ${kind}`;
}

/**
 * Visual government-district share (0.06..0.52) from public-sector jobs and active city programs.
 * Purely derived from the ledger so it never touches simulation mechanics.
 */
export function governmentShare(ledger: Ledger): number {
  const sectors = ledger.sectors ?? [];
  let pubJobs = 0;
  let totalJobs = 0;
  for (const s of sectors) {
    const emp = Math.max(0, s.employed ?? 0);
    totalJobs += emp;
    if (PUBLIC_SECTORS.has(s.id)) pubJobs += emp;
  }
  const pubJobShare = totalJobs > 0 ? pubJobs / totalJobs : 0.16;
  const p = ledger.policies;
  let programs = 0;
  if (p) {
    if (p.police === "strong") programs += 0.05;
    else if (p.police === "low") programs -= 0.04;
    if (p.worksOffice === "expanded") programs += 0.04;
    else if (p.worksOffice === "major") programs += 0.08;
    if (p.retrain) programs += 0.04;
    if (p.culture === "some") programs += 0.03;
    else if (p.culture === "big") programs += 0.07;
    if (p.homebuild === "some") programs += 0.03;
    else if (p.homebuild === "big") programs += 0.06;
    if (p.ownership === "city") programs += 0.06;
    if (p.stipend || p.dividend) programs += 0.03;
    if (p.publicHiring && p.publicHiring !== "off") {
      programs += p.publicHiring === "big" ? 0.07 : 0.04;
    }
  }
  const ua = ledger.utilitiesAuto;
  if (ua && (ua.power?.phase === "on" || ua.water?.phase === "on" || ua.waste?.phase === "on")) {
    programs += 0.02;
  }
  return Math.max(0.06, Math.min(0.52, pubJobShare * 0.7 + programs));
}

function plantKind(
  id: ServiceId,
  plant: ServicePlant,
): { staffed: number; automated: number; staged: boolean; stagedAuto: boolean } {
  return {
    staffed: plant.plants,
    automated: plant.auto,
    staged: plant.staged > 0,
    stagedAuto: plant.stagedAuto,
  };
}

function emptyTile(x: number, y: number): MapTile {
  const terrain = terrainAt(x, y);
  const zone = zoneAt(x, y);
  let kind: BuildingKind = "empty";
  let label =
    zone === "residential"
      ? "Residential lot"
      : zone === "commercial"
        ? "Shop lot"
        : zone === "industrial"
          ? "Industrial lot"
          : "Land";
  if (terrain === "sea") {
    label = "Sea";
  } else if (terrain === "river") {
    kind = BRIDGE_SET.has(keyOf(x, y)) ? "bridge" : "empty";
    label = kind === "bridge" ? "Bridge" : "River";
  }
  return {
    x,
    y,
    terrain,
    zone,
    kind,
    density: 0,
    automated: false,
    staged: false,
    protest: false,
    label,
  };
}

/** Pure layout of the dock town from the current ledger. Geography is fixed so tiles stay put. */
export function buildCityMap(ledger: Ledger): CityMapModel {
  const tiles: MapTile[] = [];
  for (let y = 0; y < MAP_SIZE; y += 1) {
    for (let x = 0; x < MAP_SIZE; x += 1) {
      tiles.push(emptyTile(x, y));
    }
  }

  const at = (x: number, y: number): MapTile => tiles[y * MAP_SIZE + x]!;

  const place = (
    x: number,
    y: number,
    patch: Partial<Pick<MapTile, "kind" | "density" | "automated" | "staged" | "bracket" | "shuttered" | "label">>,
  ) => {
    const tile = at(x, y);
    Object.assign(tile, patch);
  };

  for (const [x, y] of PARKS) place(x, y, { kind: "park", label: "Park" });
  for (const [x, y] of SCHOOLS) place(x, y, { kind: "school", label: "School" });
  for (const [x, y] of CLINICS) place(x, y, { kind: "clinic", label: "Clinic" });
  place(HALL[0], HALL[1], { kind: "hall", label: "City hall" });
  for (const [x, y] of DOCKS) {
    place(x, y, { kind: "dock", label: x >= SEA_X ? "Pier" : "Docks" });
  }

  const units = homeUnits(ledger.population);
  let homes = 0;
  for (let i = 0; i < HOME_LOTS.length; i += 1) {
    if (densityFor(i, units, HOME_LOTS.length) > 0) homes += 1;
  }
  const hb = housingBracketsOf(ledger);
  const housedWeights = [
    hb.brackets.rich.housed,
    hb.brackets.middle.housed,
    hb.brackets.poor.housed,
  ];
  const bracketWeights =
    housedWeights.reduce((a, b) => a + b, 0) > 0
      ? housedWeights
      : [hb.brackets.rich.demand, hb.brackets.middle.demand, hb.brackets.poor.demand];
  const [richHomes, middleHomes, poorHomes] = allocateProportional(
    bracketWeights,
    homes,
    homes >= 3,
  ) as [number, number, number];
  const homesByBracket: Record<Bracket, number> = {
    rich: richHomes,
    middle: middleHomes,
    poor: poorHomes,
  };
  let megaTowers = 0;
  for (let i = 0; i < HOME_LOTS.length; i += 1) {
    const density = densityFor(i, units, HOME_LOTS.length);
    if (density <= 0) continue;
    if (density >= 4) megaTowers += 1;
    const bracket: Bracket =
      i < richHomes ? "rich" : i < richHomes + middleHomes ? "middle" : "poor";
    const [x, y] = HOME_LOTS[i]!;
    place(x, y, { kind: "house", density, bracket, label: houseLabel(density, bracket) });
  }

  // Government vs. private district: civic buildings cluster around City Hall proportional to
  // public employment and active city programs; private shops and offices fill the rest.
  const govRatio = governmentShare(ledger);
  const govSector = (ledger.sectors ?? []).find((s) => s.id === "government");
  const govModernized = Boolean(
    govSector && (govSector.automatons ?? 0) > (govSector.employed ?? 0),
  );
  const civicWanted = Math.max(
    1,
    Math.min(12, Math.round(SHOP_LOTS.length * govRatio * 0.65)),
  );
  const civicKeys = new Set<string>();
  for (let i = 0; i < civicWanted; i += 1) {
    const [x, y] = CIVIC_ORDER[i]!;
    civicKeys.add(keyOf(x, y));
    place(x, y, {
      kind: "civic",
      density: 1,
      automated: govModernized,
      label: govModernized ? "Civic offices · modernized" : "Civic offices",
    });
  }
  const privateLots = SHOP_LOTS.filter(([x, y]) => !civicKeys.has(keyOf(x, y)));
  const towers = officeTowers(ledger);
  const officeCount = Math.min(towers.total, Math.max(0, privateLots.length - 6));
  const busyOffices = Math.min(towers.busy, officeCount);
  const shopsWanted = Math.min(shopCount(ledger), privateLots.length - officeCount);
  const servicesSec = (ledger.sectors ?? []).find((s) => s.id === "services");
  const officeSec = (ledger.sectors ?? []).find((s) => s.id === "office");
  const servicesIdle = ledger.cutback?.services?.idle ?? 0;
  const officeIdle = ledger.cutback?.office?.idle ?? 0;
  const servicesAutoShare =
    servicesSec && (servicesSec.employed ?? 0) + (servicesSec.automatons ?? 0) > 0
      ? (servicesSec.automatons ?? 0) / ((servicesSec.employed ?? 0) + (servicesSec.automatons ?? 0))
      : 0;
  const officeAutoShare =
    officeSec && (officeSec.employed ?? 0) + (officeSec.automatons ?? 0) > 0
      ? (officeSec.automatons ?? 0) / ((officeSec.employed ?? 0) + (officeSec.automatons ?? 0))
      : 0;
  const shutteredWanted =
    servicesIdle >= 0.02
      ? Math.min(shopsWanted, Math.max(1, Math.round(shopsWanted * Math.min(0.65, servicesIdle * 1.1))))
      : 0;
  const boomingAutoShops =
    servicesIdle < 0.02 && servicesAutoShare >= 0.35
      ? Math.round(shopsWanted * Math.min(0.6, servicesAutoShare))
      : 0;
  let shuttered = 0;
  for (let i = 0; i < shopsWanted; i += 1) {
    const [x, y] = privateLots[i]!;
    const isShuttered = i >= shopsWanted - shutteredWanted;
    const isBoomAuto = !isShuttered && i < boomingAutoShops;
    if (isShuttered) shuttered += 1;
    place(x, y, {
      kind: "shop",
      density: 1,
      automated: isBoomAuto,
      shuttered: isShuttered,
      label: isShuttered
        ? "Shops · quiet, cutting output"
        : isBoomAuto
          ? "Shops · booming automated retail"
          : "Shops",
    });
  }
  // Busy towers sit deepest in the private district; the ones nearest the shops go dark first.
  const boomingAutoOffices = officeIdle < 0.02 && officeAutoShare >= 0.35;
  for (let i = 0; i < officeCount; i += 1) {
    const [x, y] = privateLots[privateLots.length - 1 - i]!;
    const busy = i < busyOffices;
    place(x, y, {
      kind: "office",
      density: busy ? 1 : 0,
      automated: busy && boomingAutoOffices,
      label: busy
        ? boomingAutoOffices
          ? "Offices · AI-assisted"
          : "Offices"
        : "Empty offices · the desk work went to AI",
    });
  }

  const works = worksOf(ledger);
  const energy = energyOf(ledger, works);
  let automatedPlants = 0;
  const putter = (slots: readonly Point[], kind: BuildingKind) => {
    let slot = 0;
    return (flags: { automated: boolean; staged: boolean }, label: string) => {
      const point = slots[slot];
      if (!point) return;
      const [x, y] = point;
      place(x, y, { kind, density: 1, automated: flags.automated, staged: flags.staged, label });
      slot += 1;
      if (flags.automated && !flags.staged && kind !== "battery") automatedPlants += 1;
    };
  };

  // Power: oil, then solar and its battery banks share the north-west yard; tidal sits in the sea.
  // If Fusion Core is built or under construction, it claims the first 4 power yard slots (2x2).
  const megaState = asMega(ledger.mega);
  const fusionActive = megaState.built.fusion > 0 || megaState.active.some((p) => p.id === "fusion");
  const powerYardSlots = fusionActive ? POWER_SLOTS.slice(FUSION_SLOTS.length) : POWER_SLOTS;
  const yard = { slot: 0 };
  const putYard = (kind: BuildingKind, flags: { automated: boolean; staged: boolean }, label: string) => {
    const point = powerYardSlots[yard.slot];
    if (!point) return;
    const [x, y] = point;
    place(x, y, { kind, density: 1, automated: flags.automated, staged: flags.staged, label });
    yard.slot += 1;
    if (flags.automated && !flags.staged && kind !== "battery") automatedPlants += 1;
  };
  const putTidal = putter(TIDAL_SLOTS, "tidal");
  const putWind = putter(WIND_SLOTS, "wind");
  const closing = energy.retire > 0 ? (energy.fleet.oil.crew > 0 ? "crew" : "auto") : null;
  const batteries = batteryTiles(energy);
  const power = works.power;
  const inFlightPower = (ledger.projects ?? []).filter((p) => p.kind === "power" && p.progress > 0);

  const stagedLandItems: { kind: PowerKind; auto: boolean }[] = [];
  const stagedTidalItems: { auto: boolean }[] = [];
  const stagedWindItems: { auto: boolean }[] = [];
  if (power.staged > 0) {
    for (let i = 0; i < power.staged; i += 1) {
      if (energy.stagedKind === "tidal") stagedTidalItems.push({ auto: power.stagedAuto });
      else if (energy.stagedKind === "wind") stagedWindItems.push({ auto: power.stagedAuto });
      else stagedLandItems.push({ kind: energy.stagedKind, auto: power.stagedAuto });
    }
  }
  for (const p of inFlightPower) {
    const kind = p.powerKind ?? "oil";
    if (kind === "tidal") stagedTidalItems.push({ auto: p.auto });
    else if (kind === "wind") stagedWindItems.push({ auto: p.auto });
    else stagedLandItems.push({ kind, auto: p.auto });
  }

  const oilTotal = energy.fleet.oil.crew + energy.fleet.oil.auto;
  const solarTotal = energy.fleet.solar.crew + energy.fleet.solar.auto;
  const totalLandPower = oilTotal + solarTotal + batteries + stagedLandItems.length;
  const powerScaled = totalLandPower > powerYardSlots.length;

  if (!powerScaled) {
    for (let i = 0; i < energy.fleet.oil.crew; i += 1) {
      const last = closing === "crew" && i === energy.fleet.oil.crew - 1;
      putYard("power", { automated: false, staged: false }, `Oil plant · staffed${last ? " · closing at year end" : ""}`);
    }
    for (let i = 0; i < energy.fleet.oil.auto; i += 1) {
      const last = closing === "auto" && i === energy.fleet.oil.auto - 1;
      putYard("power", { automated: true, staged: false }, `Oil plant · automated${last ? " · closing at year end" : ""}`);
    }
    for (let i = 0; i < energy.fleet.solar.crew; i += 1) putYard("solar", { automated: false, staged: false }, "Solar farm · staffed");
    for (let i = 0; i < energy.fleet.solar.auto; i += 1) putYard("solar", { automated: true, staged: false }, "Solar farm · automated");
    for (let i = 0; i < batteries; i += 1) putYard("battery", { automated: false, staged: false }, "Battery bank");
    for (const item of stagedLandItems) {
      putYard(
        POWER_TILE[item.kind],
        { automated: item.auto, staged: true },
        `${POWER_LABEL[item.kind]} · under construction${item.auto ? " · automated" : ""}`,
      );
    }
  } else {
    // Proportional allocation across the 25 fixed land yard slots so no active energy source clips off.
    const [oilSlots, solarSlots, battSlots, stagedSlots] = allocateProportional(
      [oilTotal, solarTotal, batteries, stagedLandItems.length],
      powerYardSlots.length,
      true,
    ) as [number, number, number, number];
    const [oilCrewSlots, oilAutoSlots] = allocateProportional(
      [energy.fleet.oil.crew, energy.fleet.oil.auto],
      oilSlots,
      oilSlots >= 2,
    ) as [number, number];
    const [solarCrewSlots, solarAutoSlots] = allocateProportional(
      [energy.fleet.solar.crew, energy.fleet.solar.auto],
      solarSlots,
      solarSlots >= 2,
    ) as [number, number];
    for (let i = 0; i < oilCrewSlots; i += 1) {
      const last = closing === "crew" && i === oilCrewSlots - 1;
      putYard(
        "power",
        { automated: false, staged: false },
        `Oil plant · staffed (${oilTotal} city-wide)${last ? " · closing at year end" : ""}`,
      );
    }
    for (let i = 0; i < oilAutoSlots; i += 1) {
      const last = closing === "auto" && i === oilAutoSlots - 1;
      putYard(
        "power",
        { automated: true, staged: false },
        `Oil plant · automated (${oilTotal} city-wide)${last ? " · closing at year end" : ""}`,
      );
    }
    for (let i = 0; i < solarCrewSlots; i += 1) {
      putYard("solar", { automated: false, staged: false }, `Solar farm · staffed (${solarTotal} city-wide)`);
    }
    for (let i = 0; i < solarAutoSlots; i += 1) {
      putYard("solar", { automated: true, staged: false }, `Solar farm · automated (${solarTotal} city-wide)`);
    }
    for (let i = 0; i < battSlots; i += 1) {
      putYard("battery", { automated: false, staged: false }, `Battery bank (${batteries} city-wide)`);
    }
    for (let i = 0; i < stagedSlots; i += 1) {
      const item = stagedLandItems[i % stagedLandItems.length]!;
      putYard(
        POWER_TILE[item.kind],
        { automated: item.auto, staged: true },
        `${POWER_LABEL[item.kind]} · under construction${item.auto ? " · automated" : ""}`,
      );
    }
  }

  const tidalTotal = energy.fleet.tidal.crew + energy.fleet.tidal.auto + stagedTidalItems.length;
  if (tidalTotal <= TIDAL_SLOTS.length) {
    for (let i = 0; i < energy.fleet.tidal.crew; i += 1) putTidal({ automated: false, staged: false }, "Tidal station · staffed");
    for (let i = 0; i < energy.fleet.tidal.auto; i += 1) putTidal({ automated: true, staged: false }, "Tidal station · automated");
    for (const item of stagedTidalItems) {
      putTidal(
        { automated: item.auto, staged: true },
        `Tidal station · under construction${item.auto ? " · automated" : ""}`,
      );
    }
  } else {
    const [tCrew, tAuto, tStaged] = allocateProportional(
      [energy.fleet.tidal.crew, energy.fleet.tidal.auto, stagedTidalItems.length],
      TIDAL_SLOTS.length,
      true,
    ) as [number, number, number];
    for (let i = 0; i < tCrew; i += 1) putTidal({ automated: false, staged: false }, "Tidal station · staffed");
    for (let i = 0; i < tAuto; i += 1) putTidal({ automated: true, staged: false }, "Tidal station · automated");
    for (let i = 0; i < tStaged; i += 1) {
      const item = stagedTidalItems[i % stagedTidalItems.length]!;
      putTidal(
        { automated: item.auto, staged: true },
        `Tidal station · under construction${item.auto ? " · automated" : ""}`,
      );
    }
  }

  const windFleet = energy.fleet.wind ?? { crew: 0, auto: 0 };
  const windTotal = windFleet.crew + windFleet.auto + stagedWindItems.length;
  const windScaled = windTotal > WIND_SLOTS.length;
  const [wCrew, wAuto, wStaged] = windScaled
    ? (allocateProportional(
        [windFleet.crew, windFleet.auto, stagedWindItems.length],
        WIND_SLOTS.length,
        true,
      ) as [number, number, number])
    : [windFleet.crew, windFleet.auto, stagedWindItems.length];
  const windNote = (n: number) => (windScaled ? ` (${n} city-wide)` : "");
  for (let i = 0; i < wCrew; i += 1)
    putWind({ automated: false, staged: false }, `Offshore wind farm · staffed${windNote(windFleet.crew)}`);
  for (let i = 0; i < wAuto; i += 1)
    putWind({ automated: true, staged: false }, `Offshore wind farm · automated${windNote(windFleet.auto)}`);
  for (let i = 0; i < wStaged; i += 1) {
    const item = stagedWindItems[i % stagedWindItems.length]!;
    putWind(
      { automated: item.auto, staged: true },
      `Offshore wind farm · under construction${item.auto ? " · automated" : ""}`,
    );
  }

  for (const id of ["water", "waste"] as const) {
    const slots = PLANT_SLOTS[id];
    const { staffed, automated, staged, stagedAuto } = plantKind(id, works[id]);
    const inFlight = (ledger.projects ?? []).filter((item) => item.kind === id && item.progress > 0);
    const stagedList: boolean[] = [
      ...(staged ? [stagedAuto] : []),
      ...inFlight.map((p) => p.auto),
    ];
    const put = putter(slots, id);
    const total = staffed + automated + stagedList.length;
    if (total <= slots.length) {
      for (let i = 0; i < staffed; i += 1)
        put({ automated: false, staged: false }, `${PLANT_LABEL[id]} · staffed`);
      for (let i = 0; i < automated; i += 1)
        put({ automated: true, staged: false }, `${PLANT_LABEL[id]} · automated`);
      for (const auto of stagedList) {
        put(
          { automated: auto, staged: true },
          `${PLANT_LABEL[id]} · under construction${auto ? " · automated" : ""}`,
        );
      }
    } else {
      const [sSlots, aSlots, stSlots] = allocateProportional(
        [staffed, automated, stagedList.length],
        slots.length,
        true,
      ) as [number, number, number];
      for (let i = 0; i < sSlots; i += 1)
        put({ automated: false, staged: false }, `${PLANT_LABEL[id]} · staffed (${staffed + automated} city-wide)`);
      for (let i = 0; i < aSlots; i += 1)
        put({ automated: true, staged: false }, `${PLANT_LABEL[id]} · automated (${staffed + automated} city-wide)`);
      for (let i = 0; i < stSlots; i += 1) {
        const auto = stagedList[i % stagedList.length]!;
        put(
          { automated: auto, staged: true },
          `${PLANT_LABEL[id]} · under construction${auto ? " · automated" : ""}`,
        );
      }
    }
  }

  // Protest waves: blockades in the shop district and on industrial roads, looted shops shut for now.
  const wave = ledger.unrest?.wave ?? null;
  const hurt = waveDamage(wave, ledger.policies?.police ?? "normal");
  let protests = 0;
  let looted = 0;
  if (wave && wave.yearsLeft > 0) {
    const shopTiles = tiles.filter((tile) => tile.kind === "shop" || tile.kind === "office");
    const shut = Math.max(1, Math.round(shopsWanted * hurt.closed * 3));
    for (let i = 0; i < Math.min(shut, shopsWanted); i += 1) {
      const [x, y] = privateLots[i]!;
      place(x, y, { density: 0, label: "Shops · looted, closed for now" });
      looted += 1;
    }
    const marched = Math.max(3, Math.round(shopTiles.length * Math.min(0.7, hurt.share * 4 + 0.1)));
    for (let i = 0; i < Math.min(marched, shopTiles.length); i += 1) {
      const tile = shopTiles[i]!;
      tile.protest = true;
      tile.label = `${tile.label} · protest blockade`;
      protests += 1;
    }
    const roads = tiles.filter((tile) => tile.zone === "industrial" && tile.kind === "empty" && tile.terrain === "land");
    const blocked = Math.round(roads.length * Math.min(0.4, hurt.share * 2));
    for (let i = 0; i < blocked; i += 1) {
      // Spread blockades along the industrial district, not in one clump.
      const tile = roads[Math.floor((i * roads.length) / Math.max(1, blocked))]!;
      tile.protest = true;
      tile.label = "Road blockade";
      protests += 1;
    }
  }

  const dataWanted = dataCenterCount(ledger);
  for (let i = 0; i < dataWanted; i += 1) {
    const [x, y] = DATA_SLOTS[i]!;
    place(x, y, { kind: "data", density: 1, automated: true, label: "Data center" });
  }

  // Late-game Mega-Buildings on their fixed map slots (built or under construction).
  const fusionBuilt = megaState.built.fusion > 0;
  const fusionStaged = !fusionBuilt && megaState.active.some((p) => p.id === "fusion");
  if (fusionBuilt || fusionStaged) {
    for (const [x, y] of FUSION_SLOTS) {
      place(x, y, {
        kind: "fusion",
        density: 1,
        automated: true,
        staged: fusionStaged,
        label: fusionBuilt ? "Fusion Core · 380 MW clean power" : "Fusion Core · under construction",
      });
    }
  }

  const arcBuilt = megaState.built.arcology;
  const arcStaged = megaState.active.some((p) => p.id === "arcology") ? 1 : 0;
  for (let idx = 0; idx < Math.min(ARCOLOGY_SLOTS.length, arcBuilt + arcStaged); idx += 1) {
    const staged = idx >= arcBuilt;
    for (const [x, y] of ARCOLOGY_SLOTS[idx]!) {
      place(x, y, {
        kind: "arcology",
        density: 3,
        automated: false,
        staged,
        label: staged ? "Residential Arcology · under construction" : "Residential Arcology · 24k homes",
      });
    }
  }

  const logBuilt = megaState.built.logistics > 0;
  const logStaged = !logBuilt && megaState.active.some((p) => p.id === "logistics");
  if (logBuilt || logStaged) {
    for (const [x, y] of LOGISTICS_SLOTS) {
      place(x, y, {
        kind: "logistics",
        density: 2,
        automated: true,
        staged: logStaged,
        label: logBuilt ? "Automated Logistics Hub · +8% supply" : "Automated Logistics Hub · under construction",
      });
    }
  }

  const spireBuilt = megaState.built.spire > 0;
  const spireStaged = !spireBuilt && megaState.active.some((p) => p.id === "spire");
  if (spireBuilt || spireStaged) {
    for (const [x, y] of SPIRE_SLOTS) {
      place(x, y, {
        kind: "spire",
        density: 3,
        automated: false,
        staged: spireStaged,
        label: spireBuilt ? "Civic Commons Spire · +1.2/yr stability" : "Civic Commons Spire · under construction",
      });
    }
  }


  // Reckless late-stage protests gather outside the most automated buildings and data centers.
  if (wave && wave.yearsLeft > 0 && (wave.line <= 35 || hurt.share >= 0.08)) {
    const autoTargets = tiles.filter(
      (tile) => !tile.protest && (tile.kind === "data" || (tile.automated && tile.kind !== "empty")),
    );
    const targetCount = Math.min(6, autoTargets.length);
    for (let i = 0; i < targetCount; i += 1) {
      const tile = autoTargets[i]!;
      tile.protest = true;
      tile.label = `${tile.label} · anti-automation protest`;
      protests += 1;
    }
  }

  return {
    width: MAP_SIZE,
    height: MAP_SIZE,
    tiles,
    counts: {
      homes,
      homeUnits: Math.min(units, HOME_LOTS.length * 4),
      homesByBracket,
      megaTowers,
      shops: shopsWanted,
      shuttered,
      civic: civicWanted,
      govShare: Math.round(govRatio * 100),
      offices: busyOffices,
      emptyOffices: officeCount - busyOffices,
      protests,
      looted,
      docks: DOCKS.length,
      power: works.power.plants + works.power.auto,
      water: works.water.plants + works.water.auto,
      waste: works.waste.plants + works.waste.auto,
      data: dataWanted,
      automatedPlants,
      oil: energy.fleet.oil.crew + energy.fleet.oil.auto,
      solar: energy.fleet.solar.crew + energy.fleet.solar.auto,
      tidal: energy.fleet.tidal.crew + energy.fleet.tidal.auto,
      wind: windFleet.crew + windFleet.auto,
      batteries,
      powerScaled,
    },
  };
}

export const MAP_LAYOUT = {
  homeLots: HOME_LOTS.length,
  shopLots: SHOP_LOTS.length,
  powerSlots: POWER_SLOTS.length,
  tidalSlots: TIDAL_SLOTS.length,
  windSlots: WIND_SLOTS.length,
  waterSlots: WATER_SLOTS.length,
  wasteSlots: WASTE_SLOTS.length,
  dataSlots: DATA_SLOTS.length,
  peoplePerHomeUnit: PEOPLE_PER_HOME_UNIT,
};
