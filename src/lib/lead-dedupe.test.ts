import type { SupabaseClient } from "@supabase/supabase-js";
import { expect, it, vi } from "vitest";
import { findDuplicateLead } from "./lead-dedupe";

function client(rows: { id: string }[] = []) {
  const query = {
    select: vi.fn().mockReturnThis(),
    eq: vi.fn().mockReturnThis(),
    is: vi.fn().mockReturnThis(),
    or: vi.fn().mockReturnThis(),
    limit: vi.fn().mockResolvedValue({ data: rows }),
  };
  const from = vi.fn(() => query);
  return { query, from, db: { from } as unknown as Pick<SupabaseClient, "from"> };
}

it("uses the same active organization and normalized contact rule for API and CSV duplicates", async () => {
  const { query, from, db } = client([{ id: "existing-lead" }]);
  expect(await findDuplicateLead(db, "workspace", " USER@Example.com ", "(978) 555-0100")).toBe(
    "existing-lead",
  );
  expect(from).toHaveBeenCalledWith("leads");
  expect(query.eq).toHaveBeenCalledWith("org_id", "workspace");
  expect(query.is).toHaveBeenCalledWith("deleted_at", null);
  expect(query.or).toHaveBeenCalledWith(
    'email.ilike."user@example.com",phone.eq."(978) 555-0100",phone.eq."9785550100"',
  );
});

it("does not query when both contacts are absent, and returns null for no match", async () => {
  const { db, from } = client();
  expect(await findDuplicateLead(db, "workspace", "", null)).toBeNull();
  expect(from).not.toHaveBeenCalled();
  expect(await findDuplicateLead(db, "workspace", "other@example.com", null)).toBeNull();
});
