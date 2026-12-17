import { expect, it, vi } from "vitest";
import { cachedLiveViewport, compressDirectory } from "./parcel-transfer.server";

it("round trips precise town boundaries through browser gzip decoding", async () => {
  const raw = JSON.stringify([[-71.333333333, 42.821112345]]);
  const bytes = Uint8Array.from(atob(await compressDirectory(raw)), (c) => c.charCodeAt(0));
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip"));
  expect(await new Response(stream).text()).toBe(raw);
});

it("only reuses successful complete views in the same scope for a minute", async () => {
  const read = vi.fn().mockResolvedValue({ payload: "ok", complete: true });
  vi.useFakeTimers();
  try {
    read.mockRejectedValueOnce(Error("timeout"));
    await expect(cachedLiveViewport("a", read)).rejects.toThrow();
    read.mockResolvedValueOnce({ payload: "partial", complete: false });
    expect(await cachedLiveViewport("a", read)).toBe("partial");
    expect(await cachedLiveViewport("a", read)).toBe("ok");
    await cachedLiveViewport("a", read);
    await cachedLiveViewport("b", read);
    expect(read).toHaveBeenCalledTimes(4);
    vi.advanceTimersByTime(60_001);
    await cachedLiveViewport("a", read);
    expect(read).toHaveBeenCalledTimes(5);
  } finally {
    vi.useRealTimers();
  }
});
