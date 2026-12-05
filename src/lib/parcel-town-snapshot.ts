export const TOWN_PARCEL_BUCKET = "massgis-parcel-snapshots";

export const TOWN_PARCEL_FIELDS =
  "OBJECTID,TOWN_ID,LOC_ID,PROP_ID,MAP_PAR_ID,SITE_ADDR,CITY,USE_CODE,USE_DESC,FY";

export const LOWELL_PARCEL_TOWN_ID = 160;
export const PARCEL_POINT_CELL_DENSITY = 400;
export const PARCEL_PILOT_TOWNS = {
  35: "Boston",
  [LOWELL_PARCEL_TOWN_ID]: "Lowell",
  347: "Woburn",
} as const;
export const PARCEL_PILOT_MIN_ZOOM = 16;
export const PARCEL_PILOT_CENTERS = {
  35: [-71.059, 42.36],
  347: [-71.152, 42.48],
} as const;
export const PARCEL_PILOT_DETAIL_FIELDS =
  "OBJECTID,TOWN_ID,LOC_ID,PROP_ID,FULL_STR,ZIP,OWNER1,TOTAL_VAL,YEAR_BUILT,BLD_AREA,RES_AREA,LOT_SIZE,LOT_UNITS,UNITS,LS_DATE,LS_PRICE";

export function parcelPilotTownId(town: string) {
  const name = town.trim().toLowerCase();
  return name === "boston" ? 35 : name === "woburn" ? 347 : null;
}

export function parcelPilotCells(
  [west, south, east, north]: [number, number, number, number],
  density = 100,
) {
  const column = Math.floor((west + 74) * density);
  const row = Math.floor((south - 40) * density);
  const lastColumn = Math.floor((east + 74) * density);
  const lastRow = Math.floor((north - 40) * density);
  const cells: string[] = [];
  for (let x = column; x <= lastColumn; x++)
    for (let y = row; y <= lastRow; y++) cells.push(`${x}-${y}`);
  return cells;
}

export function parcelPilotViewport([west, south, east, north]: [number, number, number, number]): [
  number,
  number,
  number,
  number,
] {
  return [
    Math.floor(west * 400) / 400,
    Math.floor(south * 400) / 400,
    Math.ceil(east * 400) / 400,
    Math.ceil(north * 400) / 400,
  ];
}

export function parcelPilotPath(townId: number, version?: string, file?: string) {
  return version ? `pilot/${townId}/${version}/${file}.json.gz` : `pilot/${townId}/current.json`;
}

export type ParcelPilotManifest = {
  version: string;
  publishedAt: string;
  recordCount: number;
  cells: Record<string, number>;
  pointCells?: Record<string, number>;
  displayCells?: string[];
};

export type ParcelPilotSearchEntry = [
  address: string,
  street: string,
  cell: string,
  objectId: number,
];

export function townParcelChunkPath(townId: number, version: string, index: number) {
  return `${townId}/${version}/${index}.json.gz`;
}

export type TownParcelSnapshot = {
  spatial?: boolean;
  version: string;
  urls: string[];
  recordCount: number;
  publishedAt: string;
  checkedAt: string;
  fiscalYearMin: number | null;
  fiscalYearMax: number | null;
};
