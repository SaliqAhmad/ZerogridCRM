import { expect, it } from "vitest";
import { calculatePipelineValue, isOpenLeadStatus } from "./pipeline";

it("counts only new, contacted, qualified and quoted leads, excluding won and lost", () => {
  expect(
    calculatePipelineValue([
      { status: "new", estimated_value: 100 },
      { status: "contacted", estimated_value: 200 },
      { status: "qualified", estimated_value: 300 },
      { status: "quoted", estimated_value: 400 },
      { status: "won", estimated_value: 5000 },
      { status: "lost", estimated_value: 6000 },
    ]),
  ).toBe(1000);
});

it("uses the same open classification for counts and opportunities", () => {
  for (const status of ["new", "contacted", "qualified", "quoted"] as const) {
    expect(isOpenLeadStatus(status)).toBe(true);
  }
  expect(isOpenLeadStatus("won")).toBe(false);
  expect(isOpenLeadStatus("lost")).toBe(false);
});

it("removes an open lead's value on won and keeps it excluded on lost", () => {
  expect(calculatePipelineValue([{ status: "quoted", estimated_value: 2500 }])).toBe(2500);
  expect(calculatePipelineValue([{ status: "won", estimated_value: 2500 }])).toBe(0);
  expect(calculatePipelineValue([{ status: "lost", estimated_value: 2500 }])).toBe(0);
});
