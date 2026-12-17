import { parcelMunicipality } from "./parcels";
import { normalizeStreet } from "./parcel-scope";

// Plain street names should go directly to the current town's address search.
// Other plain names retain server-side municipality lookup (and street fallback).
export function isTownSearchInput(input: string, suggestionKind?: string, hasSuggestion = false) {
  if (suggestionKind === "town") return true;
  if (hasSuggestion) return false;
  const name = parcelMunicipality(input.replace(/,\s*(?:MA|Massachusetts)$/i, ""));
  return (
    /^[a-z .'-]{2,40}$/i.test(name) &&
    !/\b(STREET|ROAD|AVENUE|DRIVE|LANE|COURT|WAY|BOULEVARD|PLACE|TERRACE|CIRCLE|PARKWAY|HIGHWAY|TRAIL)(?: (?:NORTH|SOUTH|EAST|WEST))?$/.test(
      normalizeStreet(name),
    )
  );
}
