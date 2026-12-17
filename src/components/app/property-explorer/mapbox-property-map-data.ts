import { booleanPointInPolygon } from "@turf/boolean-point-in-polygon";
import type { Feature, FeatureCollection, Geometry, MultiPolygon, Point, Polygon } from "geojson";
import { mapGeometryBounds } from "@/lib/parcel-map-view";
import { PARCEL_MARKER_BORDER, parcelMarkerPosition } from "@/lib/parcel-map-marker";
import { parcelPilotCells } from "@/lib/parcel-town-snapshot";
import {
  PARCEL_COLORS,
  PARCEL_ESTIMATE_STYLES,
  type ParcelCollection,
  type ParcelEstimateState,
  type ParcelFeature,
} from "@/lib/parcels";

type MapParcel = {
  footprint: string;
  fill: string;
  estimateColor: string;
  outreachColor: string;
};

type BuildingMarker = { footprint: string; fill: string; outline: string };

export function mapboxHoverParcel(features: ParcelFeature[], footprint?: string) {
  const expected = footprint ?? features[0]?.properties.footprint;
  if (
    !expected ||
    (!footprint && features.some(({ properties }) => properties.footprint !== expected))
  ) {
    return undefined;
  }
  const matches = features.filter(({ properties }) => properties.footprint === expected);
  return (matches.find(({ properties }) => properties.key) ?? matches[0])?.properties;
}

export function createBuildingMarkerMatcher(
  parcels: FeatureCollection<Polygon | MultiPolygon, MapParcel>,
  stageColor?: string,
) {
  const parcelsByCell = new Map<string, typeof parcels.features>();
  for (const parcel of parcels.features) {
    for (const cell of parcelPilotCells(mapGeometryBounds(parcel.geometry), 400)) {
      const matches = parcelsByCell.get(cell);
      if (matches) matches.push(parcel);
      else parcelsByCell.set(cell, [parcel]);
    }
  }

  // Tile coverage changes as the map moves, but the matching parcels keep the same index.
  return (buildings: readonly Feature<Geometry>[]): FeatureCollection<Point, BuildingMarker> => {
    const features: Feature<Point, BuildingMarker>[] = [];
    const seen = new Set<string>();
    for (const { id, geometry } of buildings) {
      if (geometry.type !== "Polygon" && geometry.type !== "MultiPolygon") continue;
      const coordinates = parcelMarkerPosition(geometry);
      if (!coordinates) continue;
      const [x, y] = coordinates;
      const cell = parcelPilotCells([x, y, x, y], 400)[0]!;
      const parcel = parcelsByCell
        .get(cell)
        ?.find((item) => booleanPointInPolygon(coordinates, item));
      if (!parcel) continue;
      const markerId = JSON.stringify([id || coordinates, parcel.properties.footprint]);
      if (seen.has(markerId)) continue;
      seen.add(markerId);
      const { footprint, fill, estimateColor } = parcel.properties;
      features.push({
        type: "Feature",
        geometry: { type: "Point", coordinates },
        properties: {
          footprint,
          fill,
          outline: estimateColor || stageColor || PARCEL_MARKER_BORDER,
        },
      });
    }
    return { type: "FeatureCollection", features };
  };
}

export function mapboxParcelOverlay(
  collection: ParcelCollection,
  estimates: Record<string, ParcelEstimateState>,
  colors?: Record<string, string>,
  outreachColors?: Record<string, string>,
): FeatureCollection<Polygon | MultiPolygon, MapParcel> {
  return {
    type: "FeatureCollection",
    features: collection.features.map(({ geometry, properties }) => {
      const { footprint, category } = properties;
      const status = estimates[footprint];
      return {
        type: "Feature",
        id: footprint,
        geometry,
        properties: {
          footprint,
          fill: colors?.[footprint] ?? PARCEL_COLORS[category],
          estimateColor: status ? PARCEL_ESTIMATE_STYLES[status].color : "",
          outreachColor: outreachColors?.[footprint] ?? "",
        },
      };
    }),
  };
}
