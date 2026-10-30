import { expect, it, vi } from "vitest";
import { defaultQuote, loadQuoteIntoStore, useStore } from "./store";

vi.mock("react", () => ({
  useSyncExternalStore: (_subscribe: unknown, snapshot: () => unknown) => snapshot(),
}));

it("publishes a new snapshot when loading a saved proposal so contract subscribers rerender", () => {
  const before = useStore();
  const saved = { ...defaultQuote("SAVED-QUOTE"), mode: "single" as const };
  loadQuoteIntoStore(saved);
  const after = useStore();
  expect(after).not.toBe(before);
  expect(after.quote.number).toBe("SAVED-QUOTE");
  expect(before.quote.number).not.toBe("SAVED-QUOTE");
});
