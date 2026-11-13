export const ASSESSOR_TOWNS = {
  56: { name: "Chelmsford", url: "https://gis.vgsi.com/ChelmsfordMA/" },
  160: { name: "Lowell", url: "https://gis.vgsi.com/LowellMA/" },
} as const;

export function assessorTown(townId: number | null) {
  return townId === 56 || townId === 160 ? ASSESSOR_TOWNS[townId] : undefined;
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
  | { status: "found"; record: AssessorRecord }
  | { status: "unmatched" | "ambiguous" | "unavailable" };
