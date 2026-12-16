import { QueryClient } from "@tanstack/react-query";
import { expect, it } from "vitest";
import { AUTH_UNAVAILABLE, retryHouseholdRead } from "./auth-availability";

it("retries a temporary auth failure only once", () => {
  const error = new Error(AUTH_UNAVAILABLE);
  expect(retryHouseholdRead(0, error)).toBe(true);
  expect(retryHouseholdRead(1, error)).toBe(false);
});

it.each(["Unauthorized", "Permission denied", "Invalid JWT", "Database error"])(
  "does not retry %s",
  (message) => expect(retryHouseholdRead(0, new Error(message))).toBe(false),
);

it("recovers a household read after one transient authentication error", async () => {
  const client = new QueryClient();
  let attempts = 0;
  const rows = await client.fetchQuery({
    queryKey: ["sales-households"],
    retry: retryHouseholdRead,
    retryDelay: 0,
    queryFn: async () => {
      if (++attempts === 1) throw new Error(AUTH_UNAVAILABLE);
      return ["household"];
    },
  });
  expect(rows).toEqual(["household"]);
  expect(attempts).toBe(2);
  client.clear();
});
