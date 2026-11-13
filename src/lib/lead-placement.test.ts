import { expect, it, vi } from "vitest";
import { leadPlacementFilter, withLeadPlacement } from "./lead-placement";

it("uses disjoint placement filters and keeps archived inquiries inside intake", () => {
  expect(leadPlacementFilter("pipeline")).toBe("is_prelead.eq.false");
  expect(leadPlacementFilter("inbox", "all")).toBe("is_prelead.eq.true");
  expect(leadPlacementFilter("inbox", "pending")).toBe("and(is_prelead.eq.true,status.neq.lost)");
  expect(leadPlacementFilter("inbox", "archived")).toBe("and(is_prelead.eq.true,status.eq.lost)");
});

it("only retries with legacy placement if the new column is unavailable", async () => {
  const missing = { error: { code: "42703", message: "column leads.is_prelead does not exist" } };
  const denied = { error: { code: "42501", message: "permission denied" } };
  const success = { error: null };
  const load = vi.fn().mockResolvedValueOnce(missing).mockResolvedValueOnce(success);
  await expect(withLeadPlacement(load)).resolves.toEqual(success);
  expect(load.mock.calls).toEqual([[false], [true]]);
  const unauthorized = vi.fn().mockResolvedValue(denied);
  await expect(withLeadPlacement(unauthorized)).resolves.toEqual(denied);
  expect(unauthorized).toHaveBeenCalledTimes(1);
});
