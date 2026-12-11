import { expect, it } from "vitest";
import { mobileFormHeight, snapMobileForm } from "./mobile-form-drag";

it("expands upward, reduces downward, and stays within the viewport", () => {
  expect(mobileFormHeight(500, -150, 800, 480)).toBe(650);
  expect(mobileFormHeight(800, 200, 800, 480)).toBe(600);
  expect(mobileFormHeight(500, -600, 800, 480)).toBe(800);
  expect(mobileFormHeight(500, 600, 800, 480)).toBe(480);
});
it("settles at the nearest full or reduced height", () => {
  expect(snapMobileForm(700, 800, 480)).toBe(800);
  expect(snapMobileForm(550, 800, 480)).toBe(480);
});
