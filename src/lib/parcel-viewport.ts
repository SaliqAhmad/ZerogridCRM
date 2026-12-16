import type { ParcelFeature, ParcelProperties, ParcelResult } from "./parcels";

type Viewport = {
  meta: Omit<ParcelResult, "collection">;
  shapes: ParcelFeature["geometry"][];
  fields: (keyof ParcelProperties)[];
  rows: [number, ...unknown[]][];
};

// One shape per exact geometry, never per street address or footprint. Condo units
// retain separate keys and facts even when their polygons are identical.
export function packViewport({ collection, ...meta }: ParcelResult) {
  const index = new Map<string, number>();
  const shapes: Viewport["shapes"] = [];
  const fields = [
    ...new Set(collection.features.flatMap((f) => Object.keys(f.properties))),
  ] as Viewport["fields"];
  const rows = collection.features.map(({ geometry, properties }): Viewport["rows"][number] => {
    const key = JSON.stringify(geometry);
    let id = index.get(key);
    if (id === undefined) {
      id = shapes.length;
      shapes.push(geometry);
      index.set(key, id);
    }
    return [id, ...fields.map((field) => properties[field])];
  });
  return JSON.stringify({ meta, fields, shapes, rows } satisfies Viewport);
}

export function unpackViewport(payload: string): ParcelResult {
  const { meta, fields, shapes, rows } = JSON.parse(payload) as Viewport;
  const features = rows.map(([shape, ...values]): ParcelFeature => {
    const properties = Object.fromEntries(
      fields.map((field, i) => [field, values[i]]),
    ) as ParcelProperties;
    return { type: "Feature", id: properties.objectId, geometry: shapes[shape]!, properties };
  });
  return { ...meta, collection: { type: "FeatureCollection", features } };
}
