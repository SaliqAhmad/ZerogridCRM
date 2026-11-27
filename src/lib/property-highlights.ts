import type { AssessorResult } from "./assessor";
import type { ParcelProperties } from "./parcels";

/** Display source facts without inventing totals across buildings or sections. */
export function propertyHighlights(property: ParcelProperties, assessor?: AssessorResult) {
  const record = assessor?.status === "found" ? assessor.record : null;
  const buildings = new Set(
    record?.sections.flatMap((section) => {
      const match = /building\s*(\d+)/i.exec(section.title);
      return match ? [match[1]] : [];
    }),
  );
  const multipleBuildings = buildings.size > 1;
  const key = (value: string) => value.toLowerCase().replace(/[^a-z]/g, "");
  function fact(labels: string[], minimum: number, maximum: number, integer = true) {
    if (!record || multipleBuildings) return null;
    const values: number[] = [];
    const add = (raw: string | undefined) => {
      if (!raw || !/^\s*\d[\d,.]*(?:\s*(?:sq\.?\s*ft\.?|sf|ft²))?\s*$/i.test(raw)) return;
      const value = Number(
        raw
          .trim()
          .match(/^[\d,.]+/)![0]
          .replace(/,/g, ""),
      );
      if (
        Number.isFinite(value) &&
        value >= minimum &&
        value <= maximum &&
        (!integer || Number.isInteger(value))
      )
        values.push(value);
    };
    for (const section of record.sections) {
      for (const row of section.rows)
        row.forEach((cell, index) => {
          if (labels.includes(key(cell))) add(row[index + 1]);
        });
      section.headers.forEach((header, index) => {
        if (labels.includes(key(header))) for (const row of section.rows) add(row[index]);
      });
    }
    const distinct = [...new Set(values)];
    return distinct.length === 1 ? distinct[0]! : null;
  }
  const livingArea = fact(["livingarea", "totallivingarea", "finishedarea"], 1, 100000, false);
  return {
    livingArea:
      livingArea ??
      (property.residentialArea && property.residentialArea > 0 ? property.residentialArea : null),
    areaSource: livingArea !== null ? "Municipal assessor" : "MassGIS residential area",
    rooms: fact(["rooms", "totalrooms", "numberofrooms", "numrooms"], 1, 100),
    bedrooms: fact(["bedrooms", "totalbedrooms", "numberofbedrooms"], 0, 100),
    fullBaths: fact(["fullbaths", "fullbathrooms", "fullbath"], 0, 100),
    multipleBuildings,
  };
}
