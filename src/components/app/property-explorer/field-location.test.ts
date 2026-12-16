import { expect, it, vi } from "vitest";
import { watchFieldLocation } from "./field-location";

function device(mode: "follow" | "locate" = "follow") {
  let callback!: PositionCallback;
  let failCallback: PositionErrorCallback | null | undefined;
  const clearWatch = vi.fn(),
    center = vi.fn(),
    failure = vi.fn();
  const stop = watchFieldLocation(
    {
      watchPosition(success, error) {
        callback = success;
        failCallback = error;
        return 0;
      },
      clearWatch,
    },
    mode,
    center,
    failure,
  );
  const fix = (longitude: number, latitude: number) =>
    callback({ coords: { longitude, latitude } } as GeolocationPosition);
  return {
    clearWatch,
    center,
    failure,
    stop,
    fix,
    error: (code: number) => failCallback?.({ code } as GeolocationPositionError),
  };
}
it.each(["follow", "locate"] as const)(
  "keeps the previous map view for out-of-area %s readings",
  (mode) => {
    const gps = device(mode);
    gps.fix(77.21, 28.61);
    gps.fix(-71.3, 42.6);
    expect(gps.center).not.toHaveBeenCalled();
    expect(gps.failure).toHaveBeenCalledWith("outside");
    expect(gps.clearWatch).toHaveBeenCalledWith(0);
    gps.stop();
    expect(gps.clearWatch).toHaveBeenCalledTimes(1);
  },
);
it("follows meaningful movement, ignores GPS jitter and stops at the map boundary", () => {
  const gps = device();
  gps.fix(-71.3, 42.6);
  gps.fix(-71.3, 42.600001);
  gps.fix(-71.3, 42.601);
  gps.fix(-69, 42.601);
  expect(gps.center.mock.calls).toEqual([[[-71.3, 42.6]], [[-71.3, 42.601]]]);
  expect(gps.failure).toHaveBeenCalledWith("outside");
});
it("locates once and ignores later callbacks", () => {
  const gps = device("locate");
  gps.fix(-71.3, 42.6);
  gps.fix(-71.4, 42.6);
  expect(gps.center).toHaveBeenCalledExactlyOnceWith([-71.3, 42.6]);
  expect(gps.clearWatch).toHaveBeenCalledTimes(1);
});
it("rejects invalid GPS coordinates and handles unavailable geolocation", () => {
  const gps = device();
  gps.fix(NaN, 42.6);
  expect(gps.center).not.toHaveBeenCalled();
  expect(gps.failure).toHaveBeenCalledWith("unavailable");
  const failure = vi.fn();
  watchFieldLocation(
    {
      watchPosition() {
        throw new Error("denied");
      },
      clearWatch: vi.fn(),
    },
    "follow",
    gps.center,
    failure,
  );
  expect(failure).toHaveBeenCalledWith("unavailable");
});

it.each([
  [1, "denied"],
  [2, "unavailable"],
  [3, "timeout"],
])("reports GPS error %s clearly", (code, reason) => {
  const gps = device();
  gps.error(Number(code));
  expect(gps.failure).toHaveBeenCalledExactlyOnceWith(reason);
  expect(gps.clearWatch).toHaveBeenCalledOnce();
});
