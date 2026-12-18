import { mapboxToken } from "./map-styles";
export { mapboxToken };
export const loadMapboxMap = () => import("./mapbox-property-map");

export const loadExplorer = () => import("../property-explorer");

// Fetch code only. Map creation and data access remain inside the workspace.
export function warmMapModules() {
  void loadExplorer().catch(() => {});
  if (mapboxToken) void loadMapboxMap().catch(() => {});
}
