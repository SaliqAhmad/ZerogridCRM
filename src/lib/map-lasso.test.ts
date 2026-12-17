import { expect, it } from "vitest";
import { isInsideLasso, type ScreenPoint } from "./map-lasso";
it("selects inside and boundary markers while excluding outside markers", () => {
  const path: ScreenPoint[] = [
    [300, 300],
    [600, 300],
    [600, 600],
    [300, 600],
  ];
  expect(isInsideLasso([400, 400], path)).toBe(true);
  expect(isInsideLasso([300, 400], path)).toBe(true);
  expect(isInsideLasso([650, 400], path)).toBe(false);
  expect(isInsideLasso([400, 400], path.slice(0, 2))).toBe(false);
});
it("uses the drawn shape, not just its bounding box", () => {
  expect(
    isInsideLasso(
      [9, 9],
      [
        [0, 0],
        [10, 0],
        [0, 10],
      ],
    ),
  ).toBe(false);
});
