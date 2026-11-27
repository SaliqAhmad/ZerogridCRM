import { createClient } from "@supabase/supabase-js";
import { z } from "zod";
// src/integrations/supabase/client.server.ts
/** Service-role client. Server-only: bypasses RLS. Never import from client code. */
function getSupabaseAdmin() {
	const url = process.env["SUPABASE_URL"] || process.env["VITE_SUPABASE_URL"] || "https://ecclynxvtsahjunozjxn.supabase.co";
	const serviceKey = process.env["SUPABASE_SERVICE_ROLE_KEY"];
	if (!url || !serviceKey) throw new Error("Missing SUPABASE_SERVICE_ROLE_KEY server env var in Vercel project settings");
	return createClient(url, serviceKey, { auth: {
		persistSession: false,
		autoRefreshToken: false
	} });
}
// src/lib/parcel-town-snapshot.ts
var TOWN_PARCEL_BUCKET = "massgis-parcel-snapshots";
function townParcelChunkPath(townId, version, index) {
	return `${townId}/${version}/${index}.json.gz`;
}
// src/lib/parcel-town-snapshot.server.ts
async function readTownParcelSnapshot(townId) {
	const admin = getSupabaseAdmin();
	const { data, error } = await admin.from("town_parcel_snapshots").select("version,chunk_count,record_count,published_at,checked_at,fiscal_year_min,fiscal_year_max").eq("town_id", townId).maybeSingle();
	if (error?.code === "42P01" || error?.code === "PGRST205") return null;
	if (error) throw new Error("Could not read the stored town map.");
	if (!data) return null;
	const paths = Array.from({ length: data.chunk_count }, (_, index) => townParcelChunkPath(townId, data.version, index));
	const { data: signed, error: signingError } = await admin.storage.from(TOWN_PARCEL_BUCKET).createSignedUrls(paths, 21600);
	if (signingError || !signed) throw new Error("Could not open the stored town map.");
	const urlsByPath = new Map(signed.map(({ path, signedUrl }) => [path, signedUrl]));
	const urls = paths.map((path) => urlsByPath.get(path));
	if (urls.some((url) => !url)) throw new Error("The stored town map is incomplete.");
	return {
		version: data.version,
		urls,
		recordCount: data.record_count,
		publishedAt: data.published_at,
		checkedAt: data.checked_at,
		fiscalYearMin: data.fiscal_year_min,
		fiscalYearMax: data.fiscal_year_max
	};
}
// src/lib/parcels.ts
var MUNICIPALITY_SERVICE = "https://arcgisserver.digital.mass.gov/arcgisserver/rest/services/AGOL/L3_FTP_Download/FeatureServer/0";
var PARCEL_CATEGORIES = [
	"all",
	"residential",
	"commercial",
	"industrial",
	"other"
];
var boundsSchema = z.tuple([
	z.number().min(-73.6).max(-69.8),
	z.number().min(41).max(43),
	z.number().min(-73.6).max(-69.8),
	z.number().min(41).max(43)
]).refine(([w, s, e, n]) => w < e && s < n && e - w <= .09 && n - s <= .09, "Zoom in to explore individual parcels");
z.discriminatedUnion("mode", [
	z.object({
		mode: z.literal("town"),
		town: z.string().trim().min(2).max(40),
		withinTown: z.string().trim().min(2).max(40).optional()
	}),
	z.object({
		mode: z.literal("viewport"),
		bounds: boundsSchema,
		category: z.enum(PARCEL_CATEGORIES).default("all")
	}),
	z.object({
		mode: z.literal("point"),
		longitude: z.number().min(-73.6).max(-69.8),
		latitude: z.number().min(41).max(43)
	}),
	z.object({
		mode: z.literal("search"),
		town: z.string().trim().min(2).max(40),
		term: z.string().trim().min(2).max(160),
		magicKey: z.string().min(1).max(2048).optional(),
		field: z.enum(["address", "parcel"]).default("address"),
		category: z.enum(PARCEL_CATEGORIES).default("all")
	}),
	z.object({
		mode: z.literal("detail"),
		objectId: z.number().int().positive()
	}),
	z.object({
		mode: z.literal("property"),
		objectId: z.number().int().positive(),
		expectedFootprint: z.string().min(1).max(250)
	})
]);
z.object({
	town: z.string().trim().max(40).default(""),
	text: z.string().trim().min(3).max(160),
	includeTowns: z.boolean().optional()
});
function parcelCategory(code) {
	if (/^1/.test(code)) return "residential";
	if (/^3/.test(code)) return "commercial";
	if (/^4/.test(code)) return "industrial";
	return "other";
}
var position = z.array(z.number().finite()).min(2).max(3);
var polygonCoordinates = z.array(z.array(position).min(4)).min(1);
var geometrySchema = z.discriminatedUnion("type", [z.object({
	type: z.literal("Polygon"),
	coordinates: polygonCoordinates
}), z.object({
	type: z.literal("MultiPolygon"),
	coordinates: z.array(polygonCoordinates).min(1)
})]);
var responseSchema = z.object({
	type: z.literal("FeatureCollection"),
	features: z.array(z.object({
		type: z.literal("Feature"),
		geometry: geometrySchema.nullable(),
		properties: z.record(z.string(), z.unknown()).nullable()
	})).max(2e3),
	properties: z.object({ exceededTransferLimit: z.boolean().optional() }).optional(),
	exceededTransferLimit: z.boolean().optional()
});
function normalizeParcelResponse(raw) {
	const source = responseSchema.parse(raw);
	const features = [];
	for (const row of source.features) {
		if (!row.geometry || !row.properties) continue;
		const a = row.properties;
		const text = (key) => typeof a[key] === "string" ? a[key].trim() : "";
		const num = (key) => typeof a[key] === "number" && Number.isFinite(a[key]) ? a[key] : null;
		const objectId = num("OBJECTID");
		if (!objectId || !Number.isInteger(objectId)) continue;
		const townId = num("TOWN_ID");
		const locId = text("LOC_ID");
		const propertyId = text("PROP_ID");
		const key = townId && propertyId && locId ? JSON.stringify([
			townId,
			locId,
			propertyId
		]) : null;
		features.push({
			type: "Feature",
			id: objectId,
			geometry: row.geometry,
			properties: {
				objectId,
				key,
				footprint: JSON.stringify([townId, locId || text("MAP_PAR_ID") || `object:${objectId}`]),
				townId,
				locId,
				propertyId,
				mapId: text("MAP_PAR_ID"),
				address: text("SITE_ADDR"),
				street: text("FULL_STR"),
				town: text("CITY"),
				zip: text("ZIP"),
				owner: text("OWNER1"),
				mailingAddress: [
					text("OWN_ADDR"),
					text("OWN_CITY"),
					text("OWN_STATE"),
					text("OWN_ZIP")
				].filter(Boolean).join(", "),
				useCode: text("USE_CODE"),
				useDescription: text("USE_DESC"),
				category: parcelCategory(text("USE_CODE")),
				assessedValue: num("TOTAL_VAL"),
				fiscalYear: num("FY"),
				yearBuilt: num("YEAR_BUILT"),
				buildingArea: num("BLD_AREA"),
				residentialArea: num("RES_AREA"),
				lotSize: num("LOT_SIZE"),
				lotUnits: text("LOT_UNITS"),
				units: num("UNITS"),
				saleDate: text("LS_DATE"),
				salePrice: num("LS_PRICE")
			}
		});
	}
	return {
		collection: {
			type: "FeatureCollection",
			features
		},
		truncated: Boolean(source.exceededTransferLimit || source.properties?.exceededTransferLimit),
		retrievedAt: (/* @__PURE__ */ new Date()).toISOString()
	};
}
// src/lib/parcel-town-snapshot-download.ts
async function readTownSnapshotPages(snapshot, offset, signal, batchSize = 4, firstPageOnly = true) {
	const urls = snapshot.urls.slice(offset, offset + (offset === 0 && firstPageOnly ? 1 : batchSize));
	const pages = await Promise.all(urls.map(async (url) => {
		const response = await fetch(url, {
			signal,
			referrerPolicy: "no-referrer"
		});
		if (!response.ok || !response.body) throw new Error("Could not load the stored town map.");
		const stream = response.body.pipeThrough(new DecompressionStream("gzip"));
		const result = normalizeParcelResponse(await new Response(stream).json());
		if (result.truncated || !result.collection.features.length) throw new Error("A stored town map file is incomplete.");
		return result.collection.features;
	}));
	const end = offset + urls.length;
	return {
		features: pages.flat(),
		next: end < snapshot.urls.length ? end : null
	};
}
z.tuple([
	z.number().int().positive(),
	z.string().min(1),
	z.string().min(1)
]);
var municipalityNamesSchema = z.object({ features: z.array(z.object({ attributes: z.object({
	TOWN_ID: z.number().int().min(1).max(351),
	TOWN: z.string().trim().min(1)
}) })) });
var townDirectory;
async function fetchParcelTownDirectory() {
	if (!townDirectory || townDirectory.expires <= Date.now()) {
		const names = (async () => {
			const params = new URLSearchParams({
				f: "json",
				where: "TOWN_ID BETWEEN 1 AND 351",
				outFields: "TOWN_ID,TOWN",
				returnGeometry: "false",
				resultRecordCount: "1000"
			});
			const response = await fetch(`${MUNICIPALITY_SERVICE}/query?${params}`, { signal: AbortSignal.timeout(4e3) });
			if (!response.ok) throw new Error("Town suggestions are unavailable.");
			const source = municipalityNamesSchema.parse(await response.json());
			return [...new Map(source.features.map(({ attributes }) => [attributes.TOWN_ID, {
				id: attributes.TOWN_ID,
				name: attributes.TOWN
			}])).values()].sort((a, b) => a.name.localeCompare(b.name));
		})();
		townDirectory = {
			expires: Date.now() + 864e5,
			names
		};
		names.catch(() => {
			if (townDirectory?.names === names) townDirectory = void 0;
		});
	}
	return townDirectory.names;
}
export { fetchParcelTownDirectory, readTownParcelSnapshot, readTownSnapshotPages };
