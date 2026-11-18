import { expect, it } from "vitest";
import { crmUuid } from "./validation";
import { leadListInputSchema } from "./lead-list-input";
import { leadInputSchema, taskInputSchema, memberInviteSchema } from "./schemas";
import { zodResolver } from "@hookform/resolvers/zod";

it("preserves the CRM's hexadecimal identifier syntax without adding RFC bit restrictions", () => {
  for (const id of [
    "11111111-1111-1111-1111-111111111111",
    "aabbccdd-0000-0000-0000-aabbccddeeff",
    "00000000-0000-0000-0000-000000000000",
    "123e4567-e89b-42d3-a456-426614174000",
  ])
    expect(crmUuid().parse(id)).toBe(id);
  for (const id of ["not-an-id", "123e4567-e89b-42d3-a456-42661417400Z", "123", "", null])
    expect(crmUuid().safeParse(id).success).toBe(false);
  expect(crmUuid("Choose an owner").safeParse("bad").error?.issues[0]?.message).toBe(
    "Choose an owner",
  );
});

it("keeps an omitted inquiry tab omitted rather than silently limiting results to pending", () => {
  const orgId = "11111111-1111-1111-1111-111111111111";
  expect(leadListInputSchema.parse({ orgId, mode: "inbox" })).toEqual({
    orgId,
    page: 1,
    mode: "inbox",
  });
  for (const inboxTab of ["pending", "archived", "all"])
    expect(leadListInputSchema.parse({ orgId, mode: "inbox", inboxTab }).inboxTab).toBe(inboxTab);
});

it("retains contact rules, form coercion, defaults, task assignments and invitation roles", () => {
  const owner = "aabbccdd-0000-0000-0000-aabbccddeeff";
  const lead = leadInputSchema.parse({
    name: " Test ",
    email: " person+tag@example.com ",
    estimated_value: "12500",
    assigned_to: owner,
  });
  expect(lead).toMatchObject({
    name: "Test",
    email: "person+tag@example.com",
    estimated_value: 12500,
    assigned_to: owner,
    service_type: "solar",
    status: "new",
  });
  expect(leadInputSchema.safeParse({ name: "Test", email: "", phone: "" }).success).toBe(false);
  expect(leadInputSchema.safeParse({ name: "Test", phone: "9785550100" }).success).toBe(true);
  expect(
    taskInputSchema.parse({ title: " Follow up ", due_date: "2026-11-16", assignee_ids: [owner] })
      .assignee_ids,
  ).toEqual([owner]);
  expect(taskInputSchema.safeParse({ title: "Follow up", due_date: "2026-11-16" }).success).toBe(
    false,
  );
  expect(
    taskInputSchema.safeParse({ title: "Follow up", due_date: "2026-11-16", assignee_ids: [] })
      .success,
  ).toBe(false);
  expect(
    memberInviteSchema.parse({ full_name: "New Member", email: "member@example.com" }).role,
  ).toBe("sales");
});

it("keeps the real React Hook Form resolver working with the upgraded schemas", async () => {
  const resolve = zodResolver(leadInputSchema);
  const options = { fields: {}, shouldUseNativeValidation: false };
  const valid = await resolve(
    { name: "Homeowner", email: "person@example.com", estimated_value: "12500" },
    undefined,
    options,
  );
  expect(valid.errors).toEqual({});
  expect(valid.values).toMatchObject({ name: "Homeowner", estimated_value: 12500, status: "new" });
  const missingContact = await resolve(
    { name: "Homeowner", email: "", phone: "" },
    undefined,
    options,
  );
  expect(missingContact.errors.email?.message).toBe("Provide at least an email or a phone number");
});
