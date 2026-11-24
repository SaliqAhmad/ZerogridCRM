import { QueryClient } from "@tanstack/react-query";
import { expect, it } from "vitest";
import { syncPropertyCardFuel, syncTownMapFuel } from "./property-card-fuel-cache";
import type { PropertyCardPage } from "./parcels";
import type { FuelObservation } from "./parcel-fuel";

const fuel = (key: string, value: FuelObservation["fuel"], checkedAt: string): FuelObservation => ({
  parcel_key: key,
  fuel: value,
  checked_at: checkedAt,
  source_url: null,
});

it("updates cached pages for the exact unit without refetching or replacing newer data", () => {
  const client = new QueryClient();
  const first = ["property-card-page", "org", 347, "", 0];
  const second = ["property-card-page", "org", 347, "", 24];
  const otherOrg = ["property-card-page", "another-org", 347, "", 24];
  const page = (key: string): PropertyCardPage => ({
    cards: [
      {
        properties: {
          objectId: 1,
          key,
          address: "10 Example St",
          category: "residential",
          useDescription: "",
        },
      },
    ],
    next: null,
  });
  client.setQueryData(first, page("first"));
  client.setQueryData(second, page("second"));
  client.setQueryData(otherOrg, page("second"));
  const updatedAt = client.getQueryState(second)?.dataUpdatedAt;
  syncPropertyCardFuel(client, "org", [
    fuel("first", "unknown", "2026-11-24"),
    fuel("second", "oil", "2026-11-24"),
  ]);
  syncPropertyCardFuel(client, "org", [fuel("second", "gas", "2026-11-23")]);
  expect(client.getQueryData<PropertyCardPage>(first)?.cards[0]?.fuel).toBeUndefined();
  expect(client.getQueryData<PropertyCardPage>(otherOrg)?.cards[0]?.fuel).toBeUndefined();
  expect(client.getQueryData<PropertyCardPage>(second)?.cards[0]?.fuel).toBe("oil");
  expect(client.getQueryState(second)?.dataUpdatedAt).toBe(updatedAt);
});

it("updates existing map data from saved cards while preserving newer and unrelated fuel", () => {
  const client = new QueryClient();
  const key = ["town-map-fuel", "org", 347];
  const original = fuel("one", "oil", "2026-11-24");
  const added = fuel("two", "gas", "2026-11-24");
  client.setQueryData(key, { rows: [original], unavailable: false });
  syncTownMapFuel(client, "org", 347, [
    fuel("one", "gas", "2026-11-23"),
    added,
    fuel("three", "unknown", "2026-11-24"),
  ]);
  expect(client.getQueryData(key)).toEqual({ rows: [original, added], unavailable: false });
});

it("updates the heating system without replacing confirmed fuel", () => {
  const client = new QueryClient();
  const pageKey = ["property-card-page", "org", 347, "", 0];
  client.setQueryData<PropertyCardPage>(pageKey, {
    cards: [
      {
        properties: {
          objectId: 1,
          key: "unit",
          address: "1 Example St",
          category: "residential",
          useDescription: "",
        },
        fuel: "gas",
        fuelCheckedAt: "2026-11-24",
      },
    ],
    next: null,
  });
  syncPropertyCardFuel(client, "org", [
    {
      ...fuel("unit", "unknown", "2026-11-25"),
      heating_type: "Hot Water",
      heating_checked_at: "2026-11-25",
    },
  ]);
  expect(client.getQueryData<PropertyCardPage>(pageKey)?.cards[0]).toMatchObject({
    fuel: "gas",
    fuelCheckedAt: "2026-11-24",
    heatingType: "Hot Water",
  });
});
