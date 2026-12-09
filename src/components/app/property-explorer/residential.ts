import { makeParcelScope } from "@/lib/parcel-scope";
import type { ParcelFeature, ParcelResult } from "@/lib/parcels";

export function isResidentialParcel({ properties }: ParcelFeature) {
  return properties.category === "residential";
}

export function residentialAddressNotice(matches: ParcelFeature[]) {
  const category = matches[0]?.properties.category;
  if (category === "commercial" || category === "industrial") {
    if (matches.every((parcel) => parcel.properties.category === category))
      return `This address is classified as ${category}. Property Explorer shows residential properties only.`;
  }
  return "This address has no residential assessment. Property Explorer shows residential properties only.";
}

export function residentialExplorerResult(result: ParcelResult, footprint?: string): ParcelResult {
  const matches = footprint
    ? result.collection.features.filter((parcel) => parcel.properties.footprint === footprint)
    : result.collection.features;
  const features = matches.filter(isResidentialParcel);
  if (features.length === result.collection.features.length) return result;

  const { scope, ...rest } = result;
  const collection = { ...result.collection, features };
  if (matches.length && !features.length) {
    return {
      ...rest,
      collection,
      notice:
        scope?.kind === "address"
          ? residentialAddressNotice(matches)
          : "No residential properties matched this search.",
    };
  }
  return scope?.kind === "street" && features.length
    ? { ...result, collection, scope: makeParcelScope("street", scope.label, collection) }
    : { ...result, collection };
}
