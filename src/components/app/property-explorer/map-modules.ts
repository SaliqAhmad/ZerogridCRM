export function loadMapCanvas() {
  // Explorer always enables streets on the fallback canvas. Start both requests
  // together, without making canvas rendering wait for the street engine.
  const canvas = import("../parcel-map");
  void import("../property-street-map").catch(() => {});
  return canvas;
}

export const loadMapboxMap = () => import("./mapbox-property-map");
export const mapboxToken = (() => {
  const token = (import.meta.env["VITE_MAPBOX_PUBLIC_TOKEN"] as string | undefined)?.trim();
  return token?.startsWith("pk.") ? token : "";
})();

export const loadExplorer = () => import("../property-explorer");

// Fetch code only. Map creation and data access remain inside the workspace.
export function warmMapModules() {
  void loadExplorer().catch(() => {});
  void (mapboxToken ? loadMapboxMap() : loadMapCanvas()).catch(() => {});
}
