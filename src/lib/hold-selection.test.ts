import { afterEach, expect, it, vi } from "vitest";
import { createHoldSelection } from "./hold-selection";
afterEach(() => vi.useRealTimers());
it("selects once after holding and suppresses the following navigation click", () => {
  vi.useFakeTimers();
  const select = vi.fn();
  const gesture = createHoldSelection(select);
  gesture.start("lead", 0, 0);
  vi.advanceTimersByTime(499);
  expect(select).not.toHaveBeenCalled();
  vi.advanceTimersByTime(1);
  gesture.cancel();
  expect(select).toHaveBeenCalledExactlyOnceWith("lead");
  expect(gesture.consumeClick("lead")).toBe(true);
  expect(gesture.consumeClick("lead")).toBe(false);
});
it("preserves normal taps and scrolling without selecting", () => {
  vi.useFakeTimers();
  const select = vi.fn();
  const gesture = createHoldSelection(select);
  gesture.start("tap", 0, 0);
  gesture.cancel();
  vi.advanceTimersByTime(600);
  expect(gesture.consumeClick("tap")).toBe(false);
  gesture.start("scroll", 0, 0);
  gesture.move(0, 15);
  vi.advanceTimersByTime(600);
  expect(select).not.toHaveBeenCalled();
});
