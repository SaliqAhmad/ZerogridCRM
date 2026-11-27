import { expect, it } from "vitest";
import { parseMassGisAssessments } from "./massgis-assessment-import.server";

it("preserves individual assessment IDs and official assessor fields from the town export", () => {
  const names = ["TOWN_ID", "LOC_ID", "PROP_ID", "OWNER1", "YEAR_BUILT"];
  const headerLength = 33 + names.length * 32;
  const recordLength = 1 + names.length * 8;
  const data = Buffer.alloc(headerLength + recordLength * 3);
  data.writeUInt32LE(3, 4);
  data.writeUInt16LE(headerLength, 8);
  data.writeUInt16LE(recordLength, 10);
  for (const [index, name] of names.entries()) {
    data.write(name, 32 + index * 32, "ascii");
    data[48 + index * 32] = 8;
  }
  data[headerLength - 1] = 13;
  for (const [index, unit] of ["A", "B", "C"].entries()) {
    const offset = headerLength + index * recordLength;
    data.write(
      (index === 2 ? "*" : " ") +
        ["160", "shared", unit, `Owner ${unit}`, "1949"].map((field) => field.padEnd(8)).join(""),
      offset,
    );
  }
  const rows = parseMassGisAssessments(data, "utf-8");
  expect(rows.map((row) => [row["PROP_ID"], row["OWNER1"], row["YEAR_BUILT"]])).toEqual([
    ["A", "Owner A", "1949"],
    ["B", "Owner B", "1949"],
  ]);
  expect(() => parseMassGisAssessments(data.subarray(0, data.length - 1), "utf-8")).toThrow(
    "incomplete",
  );
});
