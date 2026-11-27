import { createClient } from "@supabase/supabase-js";
import { z } from "zod";
import { union } from "@turf/union";
import { difference } from "@turf/difference";
import { booleanPointInPolygon } from "@turf/boolean-point-in-polygon";
import { buffer } from "@turf/buffer";
import { intersect } from "@turf/intersect";
import { gunzipSync } from "node:zlib";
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
// src/lib/parcels.ts
var PARCEL_SERVICE = "https://services1.arcgis.com/hGdibHYSPO59RG1h/arcgis/rest/services/Massachusetts_Property_Tax_Parcels/FeatureServer/0";
var MUNICIPALITY_SERVICE = "https://arcgisserver.digital.mass.gov/arcgisserver/rest/services/AGOL/L3_FTP_Download/FeatureServer/0";
var ADDRESS_LOCATOR = "https://arcgisserver.digital.mass.gov/arcgisserver/rest/services/MASSMAPPER_COMPOSITE/GeocodeServer";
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
function searchLocation(text) {
	const parts = text.split(",").map((part) => part.trim()).filter(Boolean);
	if (parts.length < 2) return null;
	const state = parts.findIndex((part, i) => i > 0 && /^(MA|Massachusetts)(\s+\d{5}(-\d{4})?)?$/i.test(part));
	if (state === 1 || state < 0 && parts.length !== 2) return null;
	const town = parts[state > 1 ? state - 1 : 1];
	if (!town || town.length < 2 || town.length > 40 || !/^[a-z .'-]+$/i.test(town)) return null;
	return {
		town,
		query: parts[0]
	};
}
function addressSearchText(text, town) {
	const trimmed = text.trim();
	return /,\s*(MA|Massachusetts)(\s*,?\s*\d{5}(-\d{4})?)?$/i.test(trimmed) ? trimmed : searchLocation(trimmed) ? `${trimmed}, MA` : `${trimmed}, ${town.trim()}, MA`;
}
function parcelCategory(code) {
	if (/^1/.test(code)) return "residential";
	if (/^3/.test(code)) return "commercial";
	if (/^4/.test(code)) return "industrial";
	return "other";
}
var quote$1 = (value) => `'${value.replaceAll("'", "''")}'`;
function parcelQueryParams() {
	return new URLSearchParams({
		f: "geojson",
		outSR: "4326",
		returnGeometry: "true",
		outFields: "OBJECTID,TOWN_ID,LOC_ID,PROP_ID,MAP_PAR_ID,SITE_ADDR,FULL_STR,CITY,ZIP,USE_CODE,USE_DESC,OWNER1,OWN_ADDR,OWN_CITY,OWN_STATE,OWN_ZIP,TOTAL_VAL,FY,YEAR_BUILT,BLD_AREA,RES_AREA,LOT_SIZE,LOT_UNITS,UNITS,LS_DATE,LS_PRICE",
		resultRecordCount: String(500),
		orderByFields: "OBJECTID ASC"
	});
}
function buildParcelParams(input, municipality) {
	const p = parcelQueryParams();
	let where = "1=1";
	if (input.mode === "viewport") {
		p.set("geometry", input.bounds.join(","));
		p.set("geometryType", "esriGeometryEnvelope");
		p.set("maxAllowableOffset", "0.00001");
	} else if (input.mode === "point") {
		p.set("geometry", `${input.longitude},${input.latitude}`);
		p.set("geometryType", "esriGeometryPoint");
		p.set("resultRecordCount", "50");
	} else if (input.mode === "detail" || input.mode === "property") p.set("objectIds", String(input.objectId));
	else if (input.mode === "search") {
		const term = quote$1(input.term.toUpperCase());
		const addressPrefix = quote$1(input.term.toUpperCase().replaceAll("%", "").replaceAll("_", ""));
		where = `${municipality ? `TOWN_ID=${municipality.townId}` : `UPPER(CITY)=${quote$1(input.town.toUpperCase())}`} AND ` + (input.field === "address" ? `UPPER(SITE_ADDR) LIKE ${addressPrefix.slice(0, -1)}%'` : `(MAP_PAR_ID=${term} OR PROP_ID=${term} OR LOC_ID=${term})`);
		p.set("resultRecordCount", "50");
		if (municipality) {
			p.set("geometry", municipality.bounds.join(","));
			p.set("geometryType", "esriGeometryEnvelope");
		}
	}
	if (input.mode === "viewport" || input.mode === "search") {
		const prefix = {
			residential: "1",
			commercial: "3",
			industrial: "4"
		}[input.category];
		if (prefix) where += ` AND USE_CODE LIKE '${prefix}%'`;
		else if (input.category === "other") where += " AND (USE_CODE IS NULL OR (USE_CODE NOT LIKE '1%' AND USE_CODE NOT LIKE '3%' AND USE_CODE NOT LIKE '4%'))";
	}
	if (p.has("geometry")) {
		p.set("inSR", "4326");
		p.set("spatialRel", "esriSpatialRelIntersects");
	}
	p.set("where", where);
	return p;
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
function parcelBounds(feature) {
	const positions = feature.geometry.type === "Polygon" ? feature.geometry.coordinates.flat() : feature.geometry.coordinates.flat(2);
	let w = Infinity, s = Infinity, e = -Infinity, n = -Infinity;
	for (const p of positions) {
		w = Math.min(w, p[0]);
		s = Math.min(s, p[1]);
		e = Math.max(e, p[0]);
		n = Math.max(n, p[1]);
	}
	return [
		w,
		s,
		e,
		n
	];
}
/** Draw a condominium footprint once; keep its assessments separate in results. */
function parcelDisplayCollection(collection) {
	const footprints = /* @__PURE__ */ new Map();
	for (const feature of collection.features) {
		const prior = footprints.get(feature.properties.footprint);
		if (!prior) footprints.set(feature.properties.footprint, feature);
		else if (prior.properties.category !== feature.properties.category) footprints.set(feature.properties.footprint, {
			...prior,
			properties: {
				...prior.properties,
				category: "other"
			}
		});
	}
	return {
		type: "FeatureCollection",
		features: [...footprints.values()]
	};
}
// src/lib/parcel-town-snapshot.ts
var TOWN_PARCEL_BUCKET = "massgis-parcel-snapshots";
var PARCEL_PILOT_TOWNS = {
	35: "Boston",
	347: "Woburn"
};
function parcelPilotCells([west, south, east, north], density = 100) {
	const column = Math.floor((west + 74) * density);
	const row = Math.floor((south - 40) * density);
	const lastColumn = Math.floor((east + 74) * density);
	const lastRow = Math.floor((north - 40) * density);
	const cells = [];
	for (let x = column; x <= lastColumn; x++) for (let y = row; y <= lastRow; y++) cells.push(`${x}-${y}`);
	return cells;
}
function parcelPilotPath(townId, version, file) {
	return version ? `pilot/${townId}/${version}/${file}.json.gz` : `pilot/${townId}/current.json`;
}
// src/lib/parcel-scope.ts
var suffixes = {
	ST: "STREET",
	RD: "ROAD",
	AVE: "AVENUE",
	AV: "AVENUE",
	DR: "DRIVE",
	LN: "LANE",
	CT: "COURT",
	CIR: "CIRCLE",
	CR: "CIRCLE",
	PL: "PLACE",
	TER: "TERRACE",
	TRL: "TRAIL",
	PKWY: "PARKWAY",
	HWY: "HIGHWAY",
	WAY: "WAY",
	WY: "WAY",
	BLVD: "BOULEVARD"
};
var directions = {
	N: "NORTH",
	S: "SOUTH",
	E: "EAST",
	W: "WEST",
	NE: "NORTHEAST",
	NW: "NORTHWEST",
	SE: "SOUTHEAST",
	SW: "SOUTHWEST"
};
function normalizeStreet(value) {
	const words = value.split(",")[0].toUpperCase().replace(/\s*#.*$/, "").replace(/\s+(UNIT|APT|SUITE)\b.*$/, "").replace(/[^A-Z0-9' -]/g, " ").trim().split(/\s+/);
	if (words.length > 2 && directions[words[0]]) words[0] = directions[words[0]];
	const last = words.length - 1;
	if (words.length > 2 && directions[words[last]]) words[last] = directions[words[last]];
	const suffixIndex = Object.values(directions).includes(words[last] ?? "") ? last - 1 : last;
	const tail = words[suffixIndex];
	if (tail && suffixes[tail]) words[suffixIndex] = suffixes[tail];
	return words.join(" ");
}
function propertyAddress(value) {
	const match = value.split(",")[0].trim().toUpperCase().match(/^(\d+[A-Z]?(?:[-/]\d+[A-Z]?)?)\s+(.+)$/);
	return match ? {
		number: match[1],
		street: normalizeStreet(match[2])
	} : null;
}
function streetVariants(value) {
	const words = normalizeStreet(value).split(" ");
	const suffixIndex = Object.values(directions).includes(words[words.length - 1] ?? "") ? words.length - 2 : words.length - 1;
	let variants = [[]];
	words.forEach((word, i) => {
		const options = [word];
		if (i === suffixIndex) options.push(...Object.entries(suffixes).filter(([, full]) => full === word).map(([short]) => short));
		if (i === 0 || i === words.length - 1) options.push(...Object.entries(directions).filter(([, full]) => full === word).map(([short]) => short));
		variants = variants.flatMap((prefix) => [...new Set(options)].map((part) => [...prefix, part]));
	});
	return [...new Set(variants.map((parts) => parts.join(" ")))];
}
function matchedAddressFootprints(collection, address) {
	const wanted = propertyAddress(address);
	if (!wanted) return [];
	return [...new Set(collection.features.filter((f) => {
		const actual = propertyAddress(f.properties.address);
		return actual?.number === wanted.number && actual.street === wanted.street;
	}).map((f) => f.properties.footprint))];
}
function makeParcelScope(kind, label, collection, corridor) {
	const features = parcelDisplayCollection(collection).features.map((f) => ({
		type: "Feature",
		geometry: f.geometry,
		properties: {}
	}));
	if (corridor) features.push(corridor);
	if (!features.length) throw new Error("No geographic boundary was found for this search");
	const geometry = features.length === 1 ? features[0] : union({
		type: "FeatureCollection",
		features
	});
	if (!geometry) throw new Error("Could not build search boundary");
	const mask = difference({
		type: "FeatureCollection",
		features: [{
			type: "Feature",
			properties: {},
			geometry: {
				type: "Polygon",
				coordinates: [[
					[-180, -85],
					[180, -85],
					[180, 85],
					[-180, 85],
					[-180, -85]
				]]
			}
		}, geometry]
	});
	if (!mask) throw new Error("Could not build search mask");
	return {
		kind,
		label,
		geometry,
		mask,
		bounds: parcelBounds({ geometry: geometry.geometry }),
		footprints: [...new Set(collection.features.map((f) => f.properties.footprint))]
	};
}
// src/lib/parcel-scope.server.ts
var ROADS_SERVICE = "https://services1.arcgis.com/hGdibHYSPO59RG1h/arcgis/rest/services/MassGIS_Roads_Hosted_Feature_Layer/FeatureServer/0";
var SearchScopeError = class extends Error {};
var quote = (s) => `'${s.replaceAll("'", "''")}'`;
async function readJSON(url, params, signal) {
	const response = await fetch(`${url}/query`, {
		method: "POST",
		body: params,
		signal
	});
	if (!response.ok) throw new Error("Geographic source unavailable");
	return response.json();
}
async function readCompleteParcels(params, signal, method = "POST") {
	const features = [];
	params.set("resultRecordCount", "500");
	params.delete("maxAllowableOffset");
	for (let offset = 0; offset < 5e3; offset += 500) {
		params.set("resultOffset", String(offset));
		const page = normalizeParcelResponse(method === "GET" ? await fetch(`${PARCEL_SERVICE}/query?${params}`, { signal }).then((response) => {
			if (!response.ok) throw new Error("Parcel data is unavailable. Try again shortly.");
			return response.json();
		}) : await readJSON(PARCEL_SERVICE, params, signal));
		features.push(...page.collection.features);
		if (!page.truncated) return {
			collection: {
				type: "FeatureCollection",
				features: [...new Map(features.map((f) => [f.properties.objectId, f])).values()]
			},
			truncated: false,
			retrievedAt: page.retrievedAt
		};
		if (!page.collection.features.length) break;
	}
	throw new SearchScopeError("This search has too many records to establish a complete boundary. The previous search area has been kept.");
}
async function readStreetParcels(street, townId, signal) {
	const name = normalizeStreet(street);
	if (!name) throw new SearchScopeError("Choose a street with a recorded name.");
	const params = parcelQueryParams();
	params.set("where", `TOWN_ID=${townId} AND FULL_STR IN (${streetVariants(name).map(quote).join(",")})`);
	const result = await readCompleteParcels(params, signal, "GET");
	return {
		...result,
		collection: {
			...result.collection,
			features: result.collection.features.filter((f) => f.properties.townId === townId && normalizeStreet(f.properties.street) === name)
		}
	};
}
async function resolvePropertyScope(feature, signal) {
	const { townId, locId, footprint } = feature.properties;
	if (!townId || !locId) throw new SearchScopeError("This property has incomplete parcel identifiers and cannot be locked safely.");
	const [w, s, e, n] = parcelBounds(feature);
	const params = buildParcelParams({
		mode: "viewport",
		bounds: [
			w - 1e-5,
			s - 1e-5,
			e + 1e-5,
			n + 1e-5
		],
		category: "all"
	});
	params.set("where", `TOWN_ID=${townId} AND LOC_ID=${quote(locId)}`);
	const result = await readCompleteParcels(params, signal);
	result.collection.features = result.collection.features.filter((f) => f.properties.footprint === footprint);
	if (!result.collection.features.length) throw new SearchScopeError("The property changed at the source. Search again to confirm its boundary.");
	const label = [feature.properties.address || locId, feature.properties.town].filter(Boolean).join(", ");
	return {
		...result,
		scope: makeParcelScope("address", label, result.collection),
		notice: "Only this property's assessments can be selected. Drag the map freely to view the surroundings."
	};
}
var coordinate = z.tuple([z.number().finite(), z.number().finite()]);
var lineGeometry = z.discriminatedUnion("type", [z.object({
	type: z.literal("LineString"),
	coordinates: z.array(coordinate).min(2)
}), z.object({
	type: z.literal("MultiLineString"),
	coordinates: z.array(z.array(coordinate).min(2)).min(1)
})]);
var roadPage = z.object({
	type: z.literal("FeatureCollection"),
	features: z.array(z.object({
		type: z.literal("Feature"),
		geometry: lineGeometry,
		properties: z.record(z.string(), z.unknown())
	})).max(2e3),
	exceededTransferLimit: z.boolean().optional(),
	properties: z.object({ exceededTransferLimit: z.boolean().optional() }).optional()
});
async function readStreetCorridor(name, townName, townId, signal) {
	const roadParams = new URLSearchParams({
		f: "geojson",
		where: `ST_NAME_STD=${quote(name)} AND (MUNI_L=${quote(townName)} OR MUNI_R=${quote(townName)})`,
		outFields: "OBJECTID,ST_NAME_STD,STNAME_ID",
		outSR: "4326",
		returnGeometry: "true",
		resultRecordCount: "500",
		orderByFields: "OBJECTID ASC"
	});
	const roads = [];
	let complete = false;
	for (let offset = 0; offset < 5e3; offset += 500) {
		roadParams.set("resultOffset", String(offset));
		const page = roadPage.parse(await readJSON(ROADS_SERVICE, roadParams, signal));
		roads.push(...page.features);
		if (!page.exceededTransferLimit && !page.properties?.exceededTransferLimit) {
			complete = true;
			break;
		}
		if (!page.features.length) break;
	}
	if (!complete) throw new SearchScopeError("The full street boundary could not be loaded. The previous search area has been kept.");
	if (!roads.length) throw new SearchScopeError("No exact street boundary was found in this town. Choose a full street suggestion or search a specific property.");
	const townParams = new URLSearchParams({
		f: "geojson",
		where: `TOWN_ID=${townId}`,
		outFields: "TOWN_ID",
		outSR: "4326",
		returnGeometry: "true"
	});
	const townFeature = z.object({
		type: z.literal("FeatureCollection"),
		features: z.array(z.object({ geometry: geometrySchema }))
	}).parse(await readJSON(MUNICIPALITY_SERVICE, townParams, signal)).features[0];
	if (!townFeature) throw new SearchScopeError("The town boundary is unavailable. The previous search area has been kept.");
	const townPolygon = {
		type: "Feature",
		properties: {},
		geometry: townFeature.geometry
	};
	const corridors = roads.map((road) => buffer(road, 8, {
		units: "meters",
		steps: 6
	})).filter((f) => Boolean(f));
	const roadArea = corridors.length === 1 ? corridors[0] : union({
		type: "FeatureCollection",
		features: corridors
	});
	if (!roadArea) throw new SearchScopeError("The street boundary could not be established.");
	const corridor = intersect({
		type: "FeatureCollection",
		features: [roadArea, townPolygon]
	});
	if (!corridor) throw new SearchScopeError("This street does not intersect the selected town.");
	return corridor;
}
async function readMapRoads(bounds, detail) {
	const params = new URLSearchParams({
		f: "geojson",
		where: detail ? "ROAD_CLASS BETWEEN 1 AND 5" : "ROAD_CLASS BETWEEN 1 AND 3",
		geometry: bounds.join(","),
		geometryType: "esriGeometryEnvelope",
		inSR: "4326",
		outSR: "4326",
		outFields: "OBJECTID,ROAD_CLASS,ST_NAME_STD",
		returnGeometry: "true",
		maxAllowableOffset: detail ? "0.000014" : "0.00008",
		resultRecordCount: "1000",
		orderByFields: "ROAD_CLASS ASC,OBJECTID ASC"
	});
	const roads = [];
	const signal = AbortSignal.timeout(1e4);
	for (const offset of [0, 1e3]) {
		params.set("resultOffset", String(offset));
		const page = roadPage.parse(await readJSON(ROADS_SERVICE, params, signal));
		for (const feature of page.features) {
			const { ROAD_CLASS, ST_NAME_STD } = feature.properties;
			const roadClass = Number(ROAD_CLASS);
			if (!Number.isInteger(roadClass) || roadClass < 1 || roadClass > (detail ? 5 : 3)) continue;
			roads.push({
				...feature,
				properties: {
					roadClass,
					name: typeof ST_NAME_STD === "string" ? ST_NAME_STD.trim() : ""
				}
			});
		}
		if (!page.exceededTransferLimit && !page.properties?.exceededTransferLimit) break;
	}
	return roads;
}
async function resolveStreetScope(street, town, municipality, signal) {
	const name = normalizeStreet(street);
	const townName = town.trim().toUpperCase();
	const [corridor, result] = await Promise.all([readStreetCorridor(name, townName, municipality.townId, signal), readStreetParcels(name, municipality.townId, signal)]);
	return {
		...result,
		scope: makeParcelScope("street", `${name}, ${townName}`, result.collection, corridor),
		notice: "Only properties on this street within this town can be selected. Drag the map freely to view the surroundings."
	};
}
// src/lib/parcels.server.ts
var municipalities = /* @__PURE__ */ new Map();
z.tuple([
	z.number().int().positive(),
	z.string().min(1),
	z.string().min(1)
]);
var municipalityOverviews = /* @__PURE__ */ new Map();
z.object({ features: z.array(z.object({ attributes: z.object({
	TOWN_ID: z.number().int().min(1).max(351),
	TOWN: z.string().trim().min(1)
}) })) });
async function fetchMunicipalityOverview(townId) {
	const cacheKey = townId ?? 0;
	const cached = municipalityOverviews.get(cacheKey);
	if (cached && cached.expires > Date.now()) return cached.features;
	const params = new URLSearchParams({
		f: "geojson",
		where: townId ? `TOWN_ID=${townId}` : "TOWN_ID BETWEEN 1 AND 351",
		outFields: "TOWN_ID,TOWN",
		outSR: "4326",
		returnGeometry: "true",
		maxAllowableOffset: "0.0004",
		resultRecordCount: "1000"
	});
	const response = await fetch(`${MUNICIPALITY_SERVICE}/query?${params}`, { signal: AbortSignal.timeout(12e3) });
	if (!response.ok) throw new Error("Municipality boundaries are unavailable.");
	const features = z.object({
		type: z.literal("FeatureCollection"),
		features: z.array(z.object({
			type: z.literal("Feature"),
			geometry: geometrySchema,
			properties: z.object({
				TOWN_ID: z.number().int().min(1).max(351),
				TOWN: z.string().trim().min(1)
			})
		}))
	}).parse(await response.json()).features.map(({ type, geometry, properties }) => ({
		type,
		geometry,
		properties: {
			id: properties.TOWN_ID,
			name: properties.TOWN
		}
	}));
	if (townId ? !features.length || features.some(({ properties }) => properties.id !== townId) : new Set(features.map(({ properties }) => properties.id)).size !== 351) throw new Error("Municipality boundaries are incomplete.");
	if (municipalityOverviews.size >= 64) municipalityOverviews.delete(municipalityOverviews.keys().next().value);
	municipalityOverviews.set(cacheKey, {
		features,
		expires: Date.now() + 864e5
	});
	return features;
}
async function fetchParcels(input, townId) {
	try {
		const signal = AbortSignal.timeout(input.mode === "search" || input.mode === "property" ? 3e4 : 15e3);
		if (input.mode === "town") try {
			return {
				townId: (await findMunicipality(input.town, signal)).townId,
				collection: {
					type: "FeatureCollection",
					features: []
				},
				truncated: false,
				retrievedAt: (/* @__PURE__ */ new Date()).toISOString()
			};
		} catch (error) {
			if (!(error instanceof Error) || error.message !== "Town not found") throw error;
			if (input.withinTown) return fetchParcels({
				mode: "search",
				field: "address",
				town: input.withinTown,
				term: input.town,
				category: "all"
			});
			throw new SearchScopeError("Town not found. Enter a Massachusetts town, or add the town after a street or address.");
		}
		const municipality = input.mode === "search" ? await findMunicipality(input.town, signal) : void 0;
		if (input.mode === "search" && input.field === "address" && municipality) {
			const result = await findAddressParcels(input, municipality, signal);
			return result.scope || result.collection.features.length ? {
				...result,
				townId: municipality.townId
			} : result;
		}
		const params = buildParcelParams(input, municipality);
		if (townId && (input.mode === "viewport" || input.mode === "point")) params.set("where", `TOWN_ID=${townId} AND (${params.get("where")})`);
		const readPage = async () => {
			const response = await fetch(`${PARCEL_SERVICE}/query?${params}`, {
				signal,
				headers: { Accept: "application/geo+json,application/json" }
			});
			if (!response.ok) throw new Error("Upstream unavailable");
			return normalizeParcelResponse(await response.json());
		};
		const result = await readPage();
		if (input.mode === "viewport" && result.truncated) {
			params.set("resultOffset", String(500));
			const next = await readPage();
			const byId = new Map([...result.collection.features, ...next.collection.features].map((feature) => [feature.properties.objectId, feature]));
			result.collection.features = [...byId.values()];
			result.truncated = next.truncated;
		}
		if (input.mode === "property") {
			const feature = result.collection.features[0];
			if (!feature || feature.properties.footprint !== input.expectedFootprint) throw new SearchScopeError("The source property changed. Search again to confirm the correct property.");
			return await resolvePropertyScope(feature, signal);
		}
		if (input.mode === "search" && result.collection.features.length) {
			if (new Set(result.collection.features.map((f) => f.properties.footprint)).size === 1) return await resolvePropertyScope(result.collection.features[0], signal);
			return {
				...result,
				requiresParcelChoice: true,
				notice: "Several properties match. Select the correct property to lock its boundary."
			};
		}
		return result;
	} catch (error) {
		if (error instanceof SearchScopeError) throw error;
		throw new Error("MassGIS could not respond to this search. Check the town and full street address, try a smaller area, or retry shortly.");
	}
}
async function findAddressParcels(input, municipality, signal) {
	const params = new URLSearchParams({
		f: "json",
		SingleLine: addressSearchText(input.term, input.town),
		outSR: "4326",
		maxLocations: "3",
		forStorage: "false",
		outFields: "Addr_type"
	});
	if (input.magicKey) params.set("magicKey", input.magicKey);
	let response = await fetch(`${ADDRESS_LOCATOR}/findAddressCandidates?${params}`, { signal });
	if (!response.ok) throw new Error("Address locator unavailable");
	let raw = await response.json();
	const tokenResult = z.object({ candidates: z.array(z.unknown()) }).safeParse(raw);
	if (input.magicKey && (!tokenResult.success || tokenResult.data.candidates.length === 0)) {
		params.delete("magicKey");
		response = await fetch(`${ADDRESS_LOCATOR}/findAddressCandidates?${params}`, { signal });
		if (!response.ok) throw new Error("Address locator unavailable");
		raw = await response.json();
	}
	const candidates = z.object({ candidates: z.array(z.object({
		score: z.number(),
		attributes: z.object({ Addr_type: z.string().optional() }).passthrough().optional(),
		location: z.object({
			x: z.number().min(-73.6).max(-69.8),
			y: z.number().min(41).max(43)
		})
	})).max(10) }).parse(raw).candidates.filter((c) => c.score >= 90).slice(0, 3);
	if (candidates.some((c) => c.attributes?.Addr_type === "StreetName")) return resolveStreetScope(input.term.split(",")[0], input.town, municipality, signal);
	const results = await Promise.all(candidates.map(async ({ location: { x, y }, attributes }) => {
		const radius = attributes?.Addr_type === "StreetName" ? .002 : 15e-5;
		const p = buildParcelParams({
			mode: "viewport",
			bounds: [
				x - radius,
				y - radius,
				x + radius,
				y + radius
			],
			category: "all"
		});
		p.set("where", `TOWN_ID=${municipality.townId} AND (${p.get("where")})`);
		p.set("resultRecordCount", "50");
		const r = await fetch(`${PARCEL_SERVICE}/query?${p}`, { signal });
		if (!r.ok) throw new Error("Parcels unavailable");
		return normalizeParcelResponse(await r.json());
	}));
	const features = [...new Map(results.flatMap((r) => r.collection.features).map((f) => [f.properties.objectId, f])).values()];
	const footprints = matchedAddressFootprints({
		type: "FeatureCollection",
		features
	}, input.term);
	if (footprints.length === 1) return resolvePropertyScope(features.find((f) => f.properties.footprint === footprints[0]), signal);
	return {
		collection: {
			type: "FeatureCollection",
			features: features.slice(0, 50)
		},
		retrievedAt: (/* @__PURE__ */ new Date()).toISOString(),
		truncated: features.length > 50 || results.some((r) => r.truncated),
		requiresParcelChoice: features.length > 0,
		notice: features.length ? "Confirm the correct property below to lock its boundary. Nearby parcels are candidates, not confirmed address matches." : "No confirmed property was found. The previous search area has been kept.",
		...candidates[0] ? { focusBounds: [
			candidates[0].location.x - .002,
			candidates[0].location.y - .002,
			candidates[0].location.x + .002,
			candidates[0].location.y + .002
		] } : {}
	};
}
async function findMunicipality(town, signal) {
	const cacheKey = town.trim().toUpperCase();
	const cached = municipalities.get(cacheKey);
	if (cached && cached.expires > Date.now()) return cached.value;
	const params = new URLSearchParams({
		f: "json",
		where: `UPPER(TOWN)='${town.trim().toUpperCase().replaceAll("'", "''")}'`,
		outFields: "TOWN_ID",
		outSR: "4326",
		returnGeometry: "true",
		maxAllowableOffset: "0.0002",
		resultRecordCount: "1"
	});
	const response = await fetch(`${MUNICIPALITY_SERVICE}/query?${params}`, { signal });
	if (!response.ok) throw new Error("Town lookup unavailable");
	const feature = z.object({ features: z.array(z.object({
		attributes: z.object({ TOWN_ID: z.number().int().min(1).max(351) }),
		geometry: z.object({ rings: z.array(z.array(z.tuple([z.number().finite(), z.number().finite()]))).min(1) })
	})) }).parse(await response.json()).features[0];
	if (!feature) throw new Error("Town not found");
	let w = Infinity, s = Infinity, e = -Infinity, n = -Infinity;
	for (const [x, y] of feature.geometry.rings.flat()) {
		w = Math.min(w, x);
		s = Math.min(s, y);
		e = Math.max(e, x);
		n = Math.max(n, y);
	}
	if (![
		w,
		s,
		e,
		n
	].every(Number.isFinite)) throw new Error("Town boundary unavailable");
	const value = {
		townId: feature.attributes.TOWN_ID,
		bounds: [
			w - .001,
			s - .001,
			e + .001,
			n + .001
		]
	};
	if (municipalities.size >= 64) municipalities.delete(municipalities.keys().next().value);
	municipalities.set(cacheKey, {
		value,
		expires: Date.now() + 36e5
	});
	return value;
}
// src/lib/parcel-pilot.server.ts
var bucket = () => getSupabaseAdmin().storage.from(TOWN_PARCEL_BUCKET);
var downloadPilotObject = (path) => bucket().download(path, {}, { signal: AbortSignal.timeout(8e3) });
var manifests = /* @__PURE__ */ new Map();
async function readParcelPilot(townId) {
	if (!Object.hasOwn(PARCEL_PILOT_TOWNS, townId)) return null;
	const cached = manifests.get(townId);
	if (cached && cached.expires > Date.now()) return cached.result;
	const result = (async () => {
		const { data, error } = await downloadPilotObject(parcelPilotPath(townId));
		if (error || !data) return null;
		const manifest = JSON.parse(await data.text());
		return /^[a-f0-9]{64}$/.test(manifest.version) && manifest.cells ? manifest : null;
	})().catch(() => null);
	manifests.set(townId, {
		expires: Date.now() + 6e4,
		result
	});
	return result;
}
var files = /* @__PURE__ */ new Map();
async function readFile(path, decode) {
	let result = files.get(path);
	if (result) files.delete(path);
	else {
		result = (async () => {
			const { data, error } = await downloadPilotObject(path);
			if (error || !data) throw new Error("A stored property map file could not be loaded.");
			return decode(JSON.parse(gunzipSync(Buffer.from(await data.arrayBuffer())).toString()));
		})();
		result.catch(() => {
			if (files.get(path) === result) files.delete(path);
		});
	}
	files.set(path, result);
	if (files.size > 48) files.delete(files.keys().next().value);
	return result;
}
async function readCells(townId, manifest, cells) {
	const paths = cells.flatMap((cell) => Array.from({ length: manifest.cells[cell] ?? 0 }, (_, i) => parcelPilotPath(townId, manifest.version, `${cell}-${i}`)));
	const features = /* @__PURE__ */ new Map();
	for (let i = 0; i < paths.length; i += 8) {
		const parts = await Promise.all(paths.slice(i, i + 8).map((path) => readFile(path, (raw) => normalizeParcelResponse(raw).collection.features)));
		for (const part of parts) for (const feature of part) features.set(feature.properties.objectId, feature);
	}
	return [...features.values()];
}
var readSearch = (townId, manifest) => readFile(parcelPilotPath(townId, manifest.version, "search"), (raw) => raw.map(([address, street, cell, id]) => {
	const parsed = propertyAddress(address);
	return {
		address,
		street,
		cell,
		id,
		number: parsed?.number,
		addressStreet: parsed?.street,
		streetKey: normalizeStreet(street),
		addressKey: normalizeStreet(address)
	};
}));
function parcelResult(manifest, features) {
	return {
		collection: {
			type: "FeatureCollection",
			features
		},
		retrievedAt: manifest.publishedAt,
		truncated: false
	};
}
async function queryParcelPilot(townId, query, fullAssessments = false, snapshotVersion) {
	const manifest = await readParcelPilot(townId);
	if (!manifest || snapshotVersion && manifest.version !== snapshotVersion) return null;
	if (query.mode === "viewport") {
		const [west, south, east, north] = query.bounds;
		const available = manifest.displayCells && !fullAssessments ? new Set(manifest.displayCells) : null;
		const rows = available ? (await Promise.all(parcelPilotCells(query.bounds, 400).filter((cell) => available.has(cell)).map((cell) => readFile(parcelPilotPath(townId, manifest.version, `display-${cell}`), (raw) => raw.flatMap((part) => normalizeParcelResponse(part).collection.features))))).flat() : await readCells(townId, manifest, parcelPilotCells(query.bounds));
		const seen = /* @__PURE__ */ new Set();
		return parcelResult(manifest, rows.filter((feature) => {
			if (query.category !== "all" && feature.properties.category !== query.category) return false;
			const id = feature.properties.objectId;
			if (seen.has(id)) return false;
			seen.add(id);
			const [left, bottom, right, top] = parcelBounds(feature);
			return left <= east && right >= west && bottom <= north && top >= south;
		}));
	}
	if (query.mode === "point") {
		const { longitude, latitude } = query;
		return parcelResult(manifest, (await readCells(townId, manifest, parcelPilotCells([
			longitude,
			latitude,
			longitude,
			latitude
		]))).filter((feature) => booleanPointInPolygon([longitude, latitude], feature)));
	}
	if (query.mode === "detail" || query.mode === "property") {
		const entry = (await readSearch(townId, manifest)).find(({ id }) => id === query.objectId);
		if (!entry) return null;
		const rows = await readCells(townId, manifest, [entry.cell]);
		const matched = rows.find(({ properties }) => properties.objectId === query.objectId && (query.mode === "detail" || properties.footprint === query.expectedFootprint));
		if (!matched) return null;
		if (query.mode === "detail") return parcelResult(manifest, [matched]);
		const result = parcelResult(manifest, rows.filter(({ properties }) => properties.footprint === query.expectedFootprint));
		return {
			...result,
			scope: makeParcelScope("address", matched.properties.address || matched.properties.mapId, result.collection)
		};
	}
	if (query.mode !== "search" || query.field !== "address") return null;
	const index = await readSearch(townId, manifest);
	const address = propertyAddress(query.term);
	const street = address?.street ?? normalizeStreet(query.term);
	const matches = index.filter(({ number, addressStreet, streetKey }) => address ? number === address.number && addressStreet === street : streetKey === street || addressStreet === street);
	if (!matches.length) return {
		...parcelResult(manifest, []),
		notice: "No matching property in the monthly map."
	};
	const ids = new Set(matches.map(({ id }) => id));
	const rows = await readCells(townId, manifest, [...new Set(matches.map(({ cell }) => cell))]);
	const matched = rows.filter((feature) => ids.has(feature.properties.objectId));
	const footprints = new Set(matched.map(({ properties }) => properties.footprint));
	const result = parcelResult(manifest, address ? rows.filter((f) => footprints.has(f.properties.footprint)) : matched);
	if (address && footprints.size > 1) return {
		...result,
		requiresParcelChoice: true
	};
	if (!matched.length) return result;
	const label = `${query.term.split(",")[0].trim()}, ${PARCEL_PILOT_TOWNS[townId]}`;
	return {
		...result,
		scope: makeParcelScope(address ? "address" : "street", label, result.collection)
	};
}
export { fetchMunicipalityOverview, fetchParcels, queryParcelPilot, readMapRoads, readParcelPilot };
