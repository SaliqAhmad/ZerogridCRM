import type { SupabaseClient } from "@supabase/supabase-js";
import { expect, it, vi } from "vitest";
import { findDuplicateLead } from "./lead-dedupe";

function client(data: string | null = null) {
  const rpc = vi.fn().mockResolvedValue({ data, error: null });
  return { rpc, db: { rpc } as unknown as Pick<SupabaseClient, "rpc"> };
}

it("uses the shared database contact lookup for CSV duplicates", async () => {
  const { rpc, db } = client("existing-lead");
  expect(await findDuplicateLead(db, "workspace", " USER@Example.com ", "(978) 555-0100")).toBe(
    "existing-lead",
  );
  expect(rpc).toHaveBeenCalledExactlyOnceWith("find_duplicate_lead", {
    p_org: "workspace",
    p_email: "user@example.com",
    p_phone: "(978) 555-0100",
  });
});

it("does not query when both contacts are absent, and returns null for no match", async () => {
  const { db, rpc } = client();
  expect(await findDuplicateLead(db, "workspace", "", null)).toBeNull();
  expect(rpc).not.toHaveBeenCalled();
  expect(await findDuplicateLead(db, "workspace", "other@example.com", null)).toBeNull();
});

it("stops import when the database cannot check a contact", async () => {
  const { db, rpc } = client();
  rpc.mockResolvedValue({ data: null, error: { message: "Database unavailable" } });
  await expect(findDuplicateLead(db, "workspace", "owner@example.com", null)).rejects.toThrow(
    "Could not check for existing leads.",
  );
});
