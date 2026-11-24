import { visionTownPaths } from "./vision-towns";
import type { FuelObservation } from "./parcel-fuel";

export function assessorTown(townId: number | null) {
  const entry = townId === null ? undefined : visionTownPaths[townId];
  return entry ? { name: entry[0], url: `https://gis.vgsi.com/${entry[1]}/` } : undefined;
}

export type AssessorSection = {
  title: string;
  headers: string[];
  rows: string[][];
};

export type AssessorRecord = {
  url: string;
  retrievedAt: string;
  heating: { building: string; fuel: string; type: string }[];
  sections: AssessorSection[];
  media: { label: string; url: string }[];
};

export type AssessorResult =
  | { status: "found"; record: AssessorRecord; savedFuel?: FuelObservation }
  | { status: "unmatched" | "ambiguous" | "unavailable" };
