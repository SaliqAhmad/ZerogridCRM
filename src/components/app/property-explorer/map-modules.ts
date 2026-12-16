export const loadMapCanvas = () => import("../parcel-map");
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
