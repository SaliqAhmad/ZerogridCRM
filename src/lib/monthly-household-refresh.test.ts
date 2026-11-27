import { expect, it } from "vitest";
import vercel from "../../vercel.json";
import {
  monthlyHouseholdTown,
  monthlyRefreshDays,
  monthlySlotsPerDay,
} from "./monthly-household-refresh.server";
import { priorityTowns } from "./weekly-household-refresh.server";

it("registers a monthly slot for every non-priority town exactly once", () => {
  const schedules = vercel.crons.filter(({ path }) =>
    path.startsWith("/api/internal/monthly-household-refresh/"),
  );
  expect(schedules).toHaveLength(monthlySlotsPerDay);
  const monthly = [];
  for (let day = 1; day <= monthlyRefreshDays; day++) {
    for (let slot = 0; slot < monthlySlotsPerDay; slot++) {
      expect(schedules[slot]).toEqual({
        path: `/api/internal/monthly-household-refresh/${slot}`,
        schedule: `37 ${slot + 4} 1-${monthlyRefreshDays} * *`,
      });
      const town = monthlyHouseholdTown(day, slot);
      if (town !== undefined) monthly.push(town);
    }
  }
  expect(monthly).toHaveLength(347);
  expect([...monthly, ...priorityTowns.map(({ id }) => id)].sort((a, b) => a - b)).toEqual(
    Array.from({ length: 351 }, (_, index) => index + 1),
  );
  expect(monthlyHouseholdTown(monthlyRefreshDays + 1, 0)).toBeUndefined();
});
