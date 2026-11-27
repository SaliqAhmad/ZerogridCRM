import { expect, it } from "vitest";
import { matchBulkParcelFuels } from "./bulk-parcel-fuel.server";

it("publishes fuel only for unique residential assessment IDs, preserving unit IDs", () => {
  const shared = '[49,"same-lot","10-2"]';
  const condo = '[49,"same-lot","10-2-1"]';
  const result = matchBulkParcelFuels(
    [
      { id: "10-2", fuel: "gas" },
      { id: "10-2", fuel: undefined },
      { id: "10-2-1", fuel: "oil" },
      { id: "10-2-2", fuel: undefined },
      { id: "11-1", fuel: "electricity" },
      { id: "99-9", fuel: "gas" },
    ],
    [
      [1, shared, "10 Example St", "Example", "", "residential", 0],
      [2, condo, "10 Example St #1", "Example", "", "residential", 0],
      [3, '[49,"same-lot","10-2-2"]', "10 Example St #2", "Example", "", "residential", 0],
      [4, '[49,"shop","11-1"]', "11 Example St", "Example", "", "commercial", 0],
    ],
  );
  expect(result).toEqual({ known: 4, rows: [[condo, "oil"]] });
});
