export const mapStyles = {
  streets: "mapbox://styles/mapbox/streets-v12",
  satellite: "mapbox://styles/mapbox/satellite-streets-v12",
} as const;

export const mapboxToken = (() => {
  const token = (import.meta.env["VITE_MAPBOX_PUBLIC_TOKEN"] as string | undefined)?.trim();
  return token?.startsWith("pk.") ? token : "";
})();
