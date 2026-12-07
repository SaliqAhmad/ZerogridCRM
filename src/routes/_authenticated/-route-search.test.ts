import { expect, it } from "vitest";
import { getRouter } from "@/router";

function readSearch(path: string, search: Record<string, unknown>) {
  return getRouter().matchRoutes(path, search, { throwOnError: true }).at(-1)?.search;
}

it("keeps the Chat mention filter when the room link is invalid", () => {
  expect(readSearch("/chat", { room: "bad", mentions: true })).toEqual({
    room: undefined,
    mentions: true,
  });
});

it("keeps the property evaluation return view when the record link is invalid", () => {
  expect(
    readSearch("/property-evaluation", { intake: 123, parcel: "bad", from: "inquiries" }),
  ).toEqual({
    intake: undefined,
    parcel: undefined,
    from: "inquiries",
  });
});

it("keeps a linked lead when the proposal link is malformed", () => {
  expect(readSearch("/proposals/builder", { leadId: "lead-1", proposalId: 123 })).toEqual({
    leadId: "lead-1",
    proposalId: undefined,
  });
});

it("shows the agreement unavailable state for a malformed proposal link", () => {
  expect(readSearch("/proposals/contract", { proposalId: [123] })).toEqual({
    proposalId: undefined,
  });
});
