import { getSupabaseAdmin } from "@/integrations/supabase/client.server";
import type { AssessorResult } from "./assessor";
import { assessorFuel, assessorHeatingType, type FuelObservation } from "./parcel-fuel";
import { readBulkParcelFuels } from "./bulk-parcel-fuel.server";
import type { ParcelFeature, ParcelProperties, PropertyCardPage } from "./parcels";
import { readCardSupplement, type CardSupplement } from "./property-card-supplements";
import { TOWN_PARCEL_BUCKET } from "./parcel-town-snapshot";
import {
  readMassGisAssessmentChunk,
  readMunicipalAssessment,
} from "./property-assessment-store.server";

const unavailable = (code?: string) => code === "42P01" || code === "PGRST205";

function combineObservations(direct: FuelObservation[], bulk: FuelObservation[]) {
  const rows = new Map(bulk.map((row) => [row.parcel_key, row]));
  for (const row of direct) {
    const bulkRow = rows.get(row.parcel_key);
    if (row.fuel !== "unknown" || !bulkRow) rows.set(row.parcel_key, row);
    else if (row.heating_checked_at)
      rows.set(row.parcel_key, {
        ...bulkRow,
        heating_type: row.heating_type ?? null,
        heating_checked_at: row.heating_checked_at,
      });
  }
  return [...rows.values()];
}

export async function readParcelFuels(keys: string[]) {
  if (!keys.length) return { rows: [] as FuelObservation[], unavailable: false };
  const { data, error } = await getSupabaseAdmin()
    .rpc("get_parcel_heating_fuel", { p_keys: keys })
    .range(0, keys.length - 1);
  if (unavailable(error?.code) || error?.code === "PGRST202")
    return { rows: [] as FuelObservation[], unavailable: true };
  if (error) throw new Error("Could not load recorded heating fuel.");
  const requested = new Set(keys);
  const bulk = await Promise.all(
    [35, 49].filter((id) => keys.some((key) => key.startsWith(`[${id},`))).map(readBulkParcelFuels),
  );
  return {
    rows: combineObservations(
      (data ?? []) as FuelObservation[],
      bulk.flat().filter((row) => requested.has(row.parcel_key)),
    ),
    unavailable: false,
  };
}

const cardSupplements = new Map<
  string,
  { expiresAt: number; data: Promise<CardSupplement | null> }
>();

function savedCardSupplement(kind: "owners" | "heating" | "heating-bulk", townId: number) {
  const key = `${kind}:${townId}`;
  const cached = cardSupplements.get(key);
  if (cached && cached.expiresAt > Date.now()) return cached.data;
  if (!cached && cardSupplements.size >= 24)
    cardSupplements.delete(cardSupplements.keys().next().value!);
  const data = readCardSupplement(
    getSupabaseAdmin().storage.from(TOWN_PARCEL_BUCKET),
    kind,
    townId,
  ).catch(() => {
    if (cardSupplements.get(key)?.data === data) cardSupplements.delete(key);
    return null;
  });
  cardSupplements.set(key, { expiresAt: Date.now() + 60_000, data });
  return data;
}

export async function savedParcelOwner(townId: number, key: string) {
  const owners = await savedCardSupplement("owners", townId);
  return owners?.[key]?.value;
}

export async function withPropertyCardDetails(
  pageOrRequest: PropertyCardPage | Promise<PropertyCardPage | null>,
  townId: number,
  fuelRead?: ReturnType<typeof readParcelFuels>,
) {
  const supplements = Promise.all([
    savedCardSupplement("owners", townId),
    savedCardSupplement("heating", townId),
    savedCardSupplement("heating-bulk", townId),
  ]);
  const page = await pageOrRequest;
  if (!page) throw new Error("The saved property catalog is unavailable.");
  const keys = [
    ...new Set(page.cards.flatMap(({ properties }) => (properties.key ? [properties.key] : []))),
  ];
  if (!keys.length) return page;
  const [stored, [owners, liveHeating, bulkHeating]] = await Promise.all([
    (fuelRead ?? readParcelFuels(keys)).catch(() => null),
    supplements,
  ]);
  const rows = new Map(stored?.rows.map((row) => [row.parcel_key, row]));
  return {
    ...page,
    ...(!stored || stored.unavailable ? { fuelUnavailable: true as const } : {}),
    cards: page.cards.map((card) => {
      const key = card.properties.key ?? "";
      const row = rows.get(key);
      const owner = owners?.[key];
      const heating = [
        liveHeating?.[key],
        bulkHeating?.[key],
        row?.heating_checked_at
          ? { value: row.heating_type ?? null, checkedAt: row.heating_checked_at }
          : undefined,
      ]
        .filter((value) => value !== undefined)
        .sort(
          (a, b) =>
            Number(Boolean(b.value)) - Number(Boolean(a.value)) ||
            Date.parse(b.checkedAt) - Date.parse(a.checkedAt),
        )[0];
      return {
        ...card,
        ...(owner ? { ownerVerified: true as const } : {}),
        ...(owner?.value ? { properties: { ...card.properties, owner: owner.value } } : {}),
        ...(owners === null ? { ownerUnavailable: true as const } : {}),
        ...(liveHeating === null && bulkHeating === null
          ? { heatingUnavailable: true as const }
          : {}),
        ...(row && row.fuel !== "unknown"
          ? { fuel: row.fuel, fuelCheckedAt: row.checked_at, fuelSourceUrl: row.source_url }
          : {}),
        ...(heating ? { heatingType: heating.value, heatingCheckedAt: heating.checkedAt } : {}),
      };
    }),
  };
}
// Only start these reads once the caller has authorized this specific CRM row.
export function prepareHouseholdDetails(
  townId: number,
  key: string,
  fuel: ReturnType<typeof readParcelFuels>,
) {
  for (const kind of ["owners", "heating", "heating-bulk"] as const)
    void savedCardSupplement(kind, townId);
  return { fuel, municipal: readMunicipalAssessment(key).catch(() => null) };
}

export async function withSavedParcelAssessment(
  feature: ParcelFeature,
  version: string,
  chunk: number,
  prepared?: ReturnType<typeof prepareHouseholdDetails>,
) {
  const { properties } = feature;
  const { key, townId } = properties;
  if (!key || townId === null) return feature;
  const [page, massGis, municipal] = await Promise.all([
    withPropertyCardDetails({ cards: [{ properties }], next: null }, townId, prepared?.fuel),
    readMassGisAssessmentChunk(townId, version, chunk).catch(() => null),
    prepared?.municipal ?? readMunicipalAssessment(key).catch(() => null),
  ]);
  const summary = page.cards[0]!;
  const fields = massGis?.records[key];
  const number = (name: string) => {
    const value = fields?.[name];
    return value && Number.isFinite(Number(value)) ? Number(value) : null;
  };
  const facts: Partial<ParcelProperties> = fields
    ? {
        zip: fields["ZIP"] || properties.zip,
        street: fields["FULL_STR"] || properties.street,
        owner: summary.properties.owner || properties.owner,
        mailingAddress: ["OWN_ADDR", "OWN_CITY", "OWN_STATE", "OWN_ZIP"]
          .flatMap((name) => (fields[name] ? [fields[name]] : []))
          .join(", "),
        assessedValue: number("TOTAL_VAL") ?? properties.assessedValue,
        fiscalYear: number("FY") ?? properties.fiscalYear,
        yearBuilt: number("YEAR_BUILT") ?? properties.yearBuilt,
        buildingArea: number("BLD_AREA") ?? properties.buildingArea,
        residentialArea: number("RES_AREA") ?? properties.residentialArea ?? null,
        lotSize: number("LOT_SIZE") ?? properties.lotSize,
        lotUnits: fields["LOT_UNITS"] || properties.lotUnits,
        units: number("UNITS") ?? properties.units,
        saleDate: fields["LS_DATE"] || properties.saleDate,
        salePrice: number("LS_PRICE") ?? properties.salePrice,
      }
    : { owner: summary.properties.owner || properties.owner };
  return {
    ...feature,
    properties: {
      ...properties,
      ...facts,
      savedAssessment: {
        ...(summary.fuel ? { fuel: summary.fuel } : {}),
        ...(summary.heatingType !== undefined ? { heatingType: summary.heatingType } : {}),
        ...(fields && massGis
          ? { massGis: { sourceUrl: massGis.sourceUrl, checkedAt: massGis.checkedAt, fields } }
          : {}),
        ...(municipal ? { municipal } : {}),
      },
    },
  };
}

export async function readTownParcelFuels(townId: number) {
  const admin = getSupabaseAdmin();
  const pageSize = 1000;
  const page = (offset: number, includeCount = false) =>
    admin
      .from("parcel_heating_fuel")
      .select(
        "parcel_key,fuel,source_url,checked_at",
        includeCount ? { count: "exact" } : undefined,
      )
      .like("parcel_key", `[${townId},%`)
      .order("parcel_key")
      .range(offset, offset + pageSize - 1);
  const [first, bulk] = await Promise.all([page(0, true), readBulkParcelFuels(townId)]);
  if (unavailable(first.error?.code)) return { rows: [], unavailable: true };
  if (first.error) throw new Error("Could not load recorded town heating fuel.");
  const rows = first.data as FuelObservation[];
  const count = first.count ?? rows.length;
  for (let offset = pageSize; offset < count; offset += pageSize * 4) {
    const group = await Promise.all(
      Array.from({ length: Math.min(4, Math.ceil((count - offset) / pageSize)) }, (_, index) =>
        page(offset + index * pageSize),
      ),
    );
    for (const result of group) {
      if (result.error) throw new Error("Could not load recorded town heating fuel.");
      rows.push(...(result.data as FuelObservation[]));
    }
  }
  return { rows: combineObservations(rows, bulk), unavailable: false };
}

export async function storeParcelFuels(rows: FuelObservation[], onlyMissing = false) {
  if (!rows.length) return true;
  const table = getSupabaseAdmin().from("parcel_heating_fuel");
  const fuelRows = rows.map(({ parcel_key, fuel, source_url, checked_at }) => ({
    parcel_key,
    fuel,
    source_url,
    checked_at,
  }));
  const known = fuelRows.filter((row) => row.fuel !== "unknown");
  const unknown = fuelRows.filter((row) => row.fuel === "unknown");
  for (const [batch, ignoreDuplicates] of [
    [known, onlyMissing],
    [unknown, true],
  ] as const) {
    if (!batch.length) continue;
    const upsert = table.upsert(batch, { onConflict: "parcel_key", ignoreDuplicates });
    const { data, error } = onlyMissing ? await upsert.select("parcel_key") : await upsert;
    if (unavailable(error?.code)) return false;
    if (error) throw new Error("Could not save the heating fuel checks.");
    if (!onlyMissing) continue;
    const inserted = new Set(data?.map(({ parcel_key }) => parcel_key));
    await Promise.all(
      batch
        .filter(({ parcel_key }) => !inserted.has(parcel_key))
        .map(async (row) => {
          const update = table.update(row).eq("parcel_key", row.parcel_key).eq("fuel", "unknown");
          const { error } =
            row.fuel === "unknown" ? await update.lt("checked_at", row.checked_at) : await update;
          if (error) throw new Error("Could not update the heating fuel check.");
        }),
    );
  }
  const systems = rows.flatMap(({ parcel_key, heating_type, heating_checked_at }) =>
    heating_checked_at
      ? [{ parcel_key, heating_type: heating_type ?? null, heating_checked_at }]
      : [],
  );
  if (systems.length) {
    const { error } = await getSupabaseAdmin().rpc("save_parcel_heating_systems", {
      observations: systems,
    });
    if (error && error.code !== "PGRST202" && error.code !== "42883")
      console.error("Could not save assessor heating systems", error.code);
  }
  return true;
}

export function parcelFuelObservation(key: string, result: AssessorResult): FuelObservation | null {
  if (result.status !== "found") return null;
  return {
    parcel_key: key,
    fuel: assessorFuel(result),
    source_url: result.record.url,
    checked_at: result.record.retrievedAt,
    heating_type: assessorHeatingType(result),
    heating_checked_at: result.record.retrievedAt,
  };
}
