import { userErrorMessage } from "@/lib/user-error";
import { booleanPointInPolygon } from "@turf/boolean-point-in-polygon";
import { LOWELL_PARCEL_TOWN_ID } from "@/lib/parcel-town-snapshot";
import { ExplorerPropertyFilters } from "./explorer-fuel-filters";
import { useExplorerFuel } from "./use-explorer-fuel";
import { useExplorerCrmFilter } from "./use-explorer-crm-filter";
import { useNearbyParcels } from "./use-nearby-parcels";
import { useOrgMembers } from "./leads-ui";
import type { ParcelCrmStage } from "@/lib/parcel-crm-filter";
import {
  assessorHeatingType,
  combineParcelFuels,
  FUEL_STYLES,
  matchesParcelFuel,
  parcelFuelLabel,
  type ParcelFuel,
} from "@/lib/parcel-fuel";
import { LoadingSpinner } from "@/components/ui/loading-spinner";
import { PendingLabel } from "./prelead-feedback";
import { AssignStreet } from "./assign-street";
import { AssignExplorerHousehold, type AssignmentSelection } from "./household-sales";
import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertCircle,
  Bookmark,
  Camera,
  Check,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  Layers,
  List,
  MapPin,
  Map as MapIcon,
  Search,
  X,
} from "lucide-react";
import { toast } from "sonner";
import {
  queryParcels,
  getExactPropertyParcel,
  getSavedAssessmentParcel,
  getPropertyCardTowns,
  getParcelMunicipalities,
  getParcelMapRoads,
  listPropertyProspects,
  savePropertyProspect,
  removePropertyProspect,
  getPropertyProspect,
} from "@/lib/parcels.functions";
import { getEstimateMapStatus } from "@/lib/household-estimates.functions";
import type { AssessorResult } from "@/lib/assessor";
import { OUTREACH_LABELS, type OutreachStatus } from "@/lib/household-sales";
import { getPropertyAssignments, getTownMapMatches } from "@/lib/household-sales.functions";
import type { ParcelHoverTarget } from "./property-explorer/parcel-hover-details";
import {
  collectTownMapMatches,
  isMapPointInBounds,
  pickTownMapMatch,
  townMapParcel,
  type TownMapMarkers,
  type TownMapPoint,
} from "@/lib/town-map-overview";
import {
  boundsSchema,
  searchLocation,
  parcelMunicipality,
  PARCEL_COLORS,
  PARCEL_ESTIMATE_STYLES,
  PARCEL_MIN_ZOOM,
  parcelCollectionBounds,
  parcelBounds,
  parcelDisplayCollection,
  singleParcelSelection,
  type AddressSuggestion,
  type ParcelCategory,
  type ParcelCollection,
  type ParcelFeature,
  type ParcelQuery,
  type PropertyProspect,
  type ParcelResult,
} from "@/lib/parcels";
import { useWorkspace } from "@/components/app/workspace";
import { Button } from "@/components/ui/button";
import { LeadLinker } from "./property-explorer/lead-linker";
import { Label } from "@/components/ui/label";
import { ParcelAddressSearch } from "./parcel-address-search";
import { useSyncAssessorFuel } from "./parcel-assessor";
import { useParcelAssessor } from "./use-parcel-assessor";
import { countLabel } from "@/lib/count-label";
import { mapBoundsCenter, mapGeometryBounds, mapLabel, roadViewport } from "@/lib/parcel-map-view";
import {
  DEFAULT_NEIGHBORHOOD,
  DEFAULT_TOWN_ID,
  INITIAL_PARCEL_BOUNDS,
  loadMapboxMap,
  loadMapCanvas,
  mapboxToken,
  municipalityOptions,
} from "./property-explorer/startup";
const MapCanvas = lazy(loadMapCanvas);
const MapboxPropertyMap = lazy(loadMapboxMap);
const RESULT_PAGE_SIZE = 50;
const empty: ParcelCollection = { type: "FeatureCollection", features: [] };
const noMunicipalities: NonNullable<Awaited<ReturnType<typeof getParcelMunicipalities>>> = [];
const currencyFormat = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
  maximumFractionDigits: 0,
});
const money = (v: number | null | undefined) =>
  v == null ? "Not recorded" : currencyFormat.format(v);
const number = (v: number | null | undefined) =>
  v == null ? "Not recorded" : v.toLocaleString("en-US");

export default function PropertyExplorer({ navigation }: { navigation: ReactNode }) {
  const { activeOrg, hasPermission, isAdmin } = useWorkspace();
  const [assignmentBasket, setAssignmentBasket] = useState<AssignmentSelection[]>([]);
  const orgId = activeOrg.org_id;
  const management = isAdmin || activeOrg.custom_role === "manager";
  const canViewLeads = hasPermission("leads.view");
  const [townId, setTownId] = useState<number | null>(DEFAULT_TOWN_ID);
  const [mapboxUnavailable, setMapboxUnavailable] = useState(false);
  const [basemap, setBasemap] = useState<"streets" | "satellite">("satellite");
  const useMapbox = Boolean(mapboxToken) && !mapboxUnavailable;
  useEffect(() => {
    void (useMapbox ? loadMapboxMap() : loadMapCanvas()).catch(() => {});
  }, [useMapbox]);
  const [entryParcel, setEntryParcel] = useState<ParcelFeature | null>(null);
  const getTownDirectory = useServerFn(getPropertyCardTowns);
  const getExactParcel = useServerFn(getExactPropertyParcel);
  const townDirectoryOptions = {
    queryKey: ["property-card-towns", orgId],
    queryFn: ({ signal }: { signal: AbortSignal }) => getTownDirectory({ data: { orgId }, signal }),
    staleTime: 24 * 60 * 60_000,
    retry: false as const,
  };

  const members = useOrgMembers(orgId, townId !== null && management && hasPermission("team.view"));
  const [ownerFilter, setOwnerFilter] = useState("all");
  const [stageFilter, setStageFilter] = useState<ParcelCrmStage>("all");
  const owner = management ? ownerFilter : "mine";
  const stage = !canViewLeads && stageFilter === "lead" ? "all" : stageFilter;
  const crmActive = owner !== "all" || stage !== "all";
  const canSave = hasPermission("inbox.qualify");
  const fetchParcels = useServerFn(queryParcels);
  const fetchMunicipalities = useServerFn(getParcelMunicipalities);
  const fetchRoads = useServerFn(getParcelMapRoads);
  const fetchSaved = useServerFn(listPropertyProspects);
  const save = useServerFn(savePropertyProspect);
  const remove = useServerFn(removePropertyProspect);
  const fetchProspect = useServerFn(getPropertyProspect);
  const client = useQueryClient();
  const fetchEstimateStatus = useServerFn(getEstimateMapStatus);
  const fetchAssignments = useServerFn(getPropertyAssignments);
  const [hoverParcel, setHoverParcel] = useState<ParcelHoverTarget | null>(null);
  const [category, setCategory] = useState<ParcelCategory>("all");
  const [panelOpen, setPanelOpen] = useState(false);
  const [mapColor, setMapColor] = useState<"default" | "property" | "fuel">("default");
  const colorByFuel = mapColor === "fuel";
  const [activeFuels, setActiveFuels] = useState<ParcelFuel[]>([]);
  const [visibleResultCount, setVisibleResultCount] = useState(RESULT_PAGE_SIZE);
  const fuelFilterActive = activeFuels.length > 0;
  const localFiltersActive = category !== "all" || fuelFilterActive;
  const townFiltersActive = localFiltersActive || crmActive;
  const fuelMode = colorByFuel || fuelFilterActive;
  const resultsToggle = useRef<HTMLButtonElement>(null);
  const savedToggle = useRef<HTMLButtonElement>(null);
  const searchForm = useRef<HTMLFormElement>(null);
  const resultsId = useId();
  const [viewport, setViewport] = useState<{
    bounds: [number, number, number, number];
    zoom: number;
    filterFit: boolean;
  } | null>(null);

  const individualTown = useQuery({
    ...municipalityOptions(fetchMunicipalities, orgId, townId),
    enabled: townId !== null,
  });
  const town = individualTown.data?.find(({ properties }) => properties.id === townId);
  const boundaries = individualTown;
  const boundariesError = !town && boundaries.isError;
  const townBounds = useMemo(() => (town ? mapGeometryBounds(town.geometry) : null), [town]);
  const [streetReady, setStreetReady] = useState<boolean | null>(null);
  const overviewRoadArea = townBounds && roadViewport(townBounds, 10);
  const [fallbackArea, setFallbackArea] = useState<ReturnType<typeof roadViewport>>(null);
  useEffect(() => {
    if (streetReady !== false || !viewport || !townBounds) return;
    const timer = window.setTimeout(() => {
      const [w, s, e, n] = viewport.bounds;
      const area = roadViewport(
        [
          Math.max(w, townBounds[0]),
          Math.max(s, townBounds[1]),
          Math.min(e, townBounds[2]),
          Math.min(n, townBounds[3]),
        ],
        viewport.zoom,
      );
      setFallbackArea(area?.detail ? area : null);
    }, 250);
    return () => window.clearTimeout(timer);
  }, [streetReady, viewport, townBounds]);
  const roadArea = fallbackArea ?? overviewRoadArea;
  const fallbackRoads = useQuery({
    queryKey: ["parcel-map-fallback-roads", orgId, townId, roadArea],
    queryFn: ({ signal }) => fetchRoads({ data: { orgId, ...roadArea! }, signal }),
    enabled: !useMapbox && streetReady === false && Boolean(town && roadArea),
    staleTime: 30 * 60_000,
    retry: false,
    placeholderData: (previous, prior) => (prior?.queryKey[2] === townId ? previous : undefined),
  });
  const [searchQuery, setSearchQuery] = useState<ParcelQuery | null>(null);
  const [searchPropertyTown, setSearchPropertyTown] = useState<number | null>(null);
  const [point, setPoint] = useState<ParcelQuery | null>(null);
  const [pointTownHint, setPointTownHint] = useState<typeof LOWELL_PARCEL_TOWN_ID>();
  const [pointFootprint, setPointFootprint] = useState<string>();
  const [term, setTerm] = useState("");
  const [pickedAddress, setPickedAddress] = useState<AddressSuggestion | null>(null);
  const [searchRevision, setSearchRevision] = useState(0);
  const [view, setView] = useState<"area" | "search" | "saved" | "point">("area");
  const [selected, setSelected] = useState<ParcelFeature | null>(null);
  const [autoSelect, setAutoSelect] = useState(false);
  const [focus, setFocus] = useState<ParcelFeature | null>(null);
  const [savedPage, setSavedPage] = useState(1);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const [selectedSaved, setSelectedSaved] = useState<PropertyProspect | null>(null);
  const [lockedResult, setLockedResult] = useState<ParcelResult | null>(null);
  const [mapTownFocus, setMapTownFocus] = useState<[number, number, number, number] | null>(DEFAULT_NEIGHBORHOOD);
  const activeScope = lockedResult?.scope ?? null;
  const searchFocus = useMemo(
    () =>
      lockedResult?.scope?.bounds ??
      (lockedResult ? parcelCollectionBounds(lockedResult.collection) : null) ??
      mapTownFocus ??
      townBounds,
    [lockedResult, mapTownFocus, townBounds],
  );
  const mapboxDetailBounds = useMemo(() => (focus ? parcelBounds(focus) : null), [focus]);
  const [pendingSaved, setPendingSaved] = useState<PropertyProspect | null>(null);
  const [focusRequest, setFocusRequest] = useState(0);
  const [filterFocus, setFilterFocus] = useState<[number, number, number, number] | null>(null);
  const [fuelMatchFootprint, setFuelMatchFootprint] = useState<string | null>(null);
  const [neighborhoodFuelMatches, setNeighborhoodFuelMatches] = useState<ParcelFeature[] | null>(
    null,
  );
  const filterFocusRequested = useRef(false);
  const [searchScope, setSearchScope] = useState<"area" | "town">("area");
  const [showWholeTown, setShowWholeTown] = useState(false);
  const startingNeighborhood =
    townId === DEFAULT_TOWN_ID && mapTownFocus === DEFAULT_NEIGHBORHOOD && !showWholeTown;
  const onViewport = useCallback(
    (bounds: [number, number, number, number], zoom: number, filterFit = false) =>
      setViewport((previous) =>
        previous?.zoom === zoom &&
        previous.filterFit === filterFit &&
        previous.bounds.every((value, index) => value === bounds[index])
          ? previous
          : { bounds, zoom, filterFit },
      ),
    [],
  );
  const onPoint = useCallback(
    (longitude: number, latitude: number, footprint?: string) => {
      if (!useMapbox && !town) return;
      const lowell = town?.properties.id === LOWELL_PARCEL_TOWN_ID
        ? town
        : client.getQueryData<Awaited<ReturnType<typeof getParcelMunicipalities>>>([
            "parcel-municipality", orgId, LOWELL_PARCEL_TOWN_ID,
          ])?.find(({ properties }) => properties.id === LOWELL_PARCEL_TOWN_ID);
      setPointTownHint(
        useMapbox && lowell && booleanPointInPolygon([longitude, latitude], lowell)
          ? LOWELL_PARCEL_TOWN_ID
          : undefined,
      );
      setPointFootprint(footprint);
      setHoverParcel(null);
      setPoint({ mode: "point", longitude, latitude });
      setView("point");
      setPanelOpen(true);
      setAutoSelect(true);
      setSelected(null);
      setSelectedSaved(null);
      setFocus(null);
    },
    [client, orgId, town, useMapbox],
  );
  const parcelViewport = useMemo(() => {
    if (!viewport || !townBounds) return startingNeighborhood ? DEFAULT_NEIGHBORHOOD : null;
    if (viewport.zoom < PARCEL_MIN_ZOOM) return null;
    const [w, s, e, n] = viewport.bounds;
    const clipped = boundsSchema.safeParse([
      Math.max(w, townBounds[0]),
      Math.max(s, townBounds[1]),
      Math.min(e, townBounds[2]),
      Math.min(n, townBounds[3]),
    ]);
    return clipped.success ? clipped.data : null;
  }, [viewport, townBounds, startingNeighborhood]);
  const zoomedIn = Boolean(parcelViewport);
  const [settledViewport, setSettledViewport] = useState<typeof parcelViewport>(DEFAULT_NEIGHBORHOOD);
  useEffect(() => {
    const timer = window.setTimeout(() => setSettledViewport(parcelViewport), 180);
    return () => window.clearTimeout(timer);
  }, [parcelViewport]);
  const wideAreaBounds = searchScope === "area" && !zoomedIn ? viewport?.bounds : undefined;
  const [settledWideArea, setSettledWideArea] = useState(wideAreaBounds);
  useEffect(() => {
    const timer = window.setTimeout(() => setSettledWideArea(wideAreaBounds), 180);
    return () => window.clearTimeout(timer);
  }, [wideAreaBounds]);
  const needsNearbyParcels =
    !useMapbox ||
    searchScope === "area" ||
    (panelOpen && view === "area") ||
    localFiltersActive ||
    mapColor !== "default" ||
    crmActive;
  const { query: nearby, bounds: nearbyBounds } = useNearbyParcels(
    orgId,
    townId,
    needsNearbyParcels ? settledViewport : null,
    townBounds,
    startingNeighborhood ? INITIAL_PARCEL_BOUNDS : null,
  );
  const nearbyFeatures = nearby.data?.collection.features ?? empty.features;
  const townFeatures = useMemo(
    () =>
      entryParcel &&
      !nearbyFeatures.some(
        ({ properties }) => properties.objectId === entryParcel.properties.objectId,
      )
        ? [entryParcel, ...nearbyFeatures]
        : nearbyFeatures,
    [entryParcel, nearbyFeatures],
  );
  const neighborhood = useMemo(() => {
    if (!parcelViewport) return empty.features;
    const [west, south, east, north] = parcelViewport;
    return townFeatures.filter((feature) => {
      const [w, s, e, n] = parcelBounds(feature);
      return e >= west && w <= east && n >= south && s <= north;
    });
  }, [parcelViewport, townFeatures]);
  const activeQuery = view === "search" ? searchQuery : view === "point" ? point : null;
  const pointHint = activeQuery?.mode === "point" ? pointTownHint : undefined;
  const queryTown =
    activeQuery?.mode === "point" && !useMapbox
      ? townId
      : activeQuery?.mode === "property"
        ? searchPropertyTown
        : null;
  const selectPointResult = useCallback(
    (result: ParcelResult) => {
      if (view !== "point" || !pointFootprint) return result;
      const matches = result.collection.features.filter(
        ({ properties }) => properties.footprint === pointFootprint,
      );
      return { ...result, collection: { ...result.collection, features: matches } };
    },
    [view, pointFootprint],
  );
  const results = useQuery({
    queryKey: queryTown
      ? ["parcel-search", orgId, activeQuery, queryTown]
      : pointHint
        ? ["parcel-search", orgId, activeQuery, "snapshot", pointHint]
        : ["parcel-search", orgId, activeQuery],
    queryFn: ({ signal }) =>
      fetchParcels({
        data: {
          orgId, query: activeQuery!,
          ...(queryTown ? { townId: queryTown } : {}),
          ...(pointHint ? { pointTownHint: pointHint } : {}),
        },
        signal,
      }),
    select: selectPointResult,
    enabled: Boolean(activeQuery),
    staleTime: 5 * 60_000,
    retry: false,
  });
  useEffect(() => {
    if (view !== "search" || !results.isSuccess || results.isFetching) return;
    const result = results.data;
    const matchedTown =
      result.townId ??
      result.collection.features.find(({ properties }) => properties.townId !== null)?.properties
        .townId;
    if (!matchedTown) return;
    if (searchQuery?.mode === "search" || searchQuery?.mode === "town") {
      if (matchedTown !== townId) {
        setSettledViewport(null);
        setViewport(null);
        setFallbackArea(null);
        setTownId(matchedTown);
      }
      setEntryParcel(null);
      setLockedResult(result);
      setMapTownFocus(null);
      setShowWholeTown(!result.scope);
      if (searchQuery.mode === "town" && !result.scope && !result.collection.features.length) {
        setView("area");
        setPanelOpen(false);
      } else if (result.collection.features.length > 0) {
        setPanelOpen(true);
      }
    } else if (matchedTown === townId && searchQuery?.mode === "property") {
      if (result.scope) setLockedResult(result);
      setSelected((current) =>
        current
          ? (result.collection.features.find(
              ({ properties }) => properties.key === current.properties.key,
            ) ?? current)
          : current,
      );
    }
    setPendingSaved(null);
  }, [
    results.data,
    results.isSuccess,
    results.isFetching,
    view,
    searchRevision,
    searchQuery,
    townId,
  ]);
  const saved = useQuery({
    queryKey: ["property-prospects", orgId, savedPage],
    queryFn: () => fetchSaved({ data: { orgId, page: savedPage } }),
    enabled: townId !== null,
    staleTime: 60_000,
    retry: false,
  });
  const selectedProspect = useQuery({
    queryKey: ["property-prospects", orgId, "selection", selected?.properties.key],
    queryFn: () => fetchProspect({ data: { orgId, key: selected!.properties.key! } }),
    enabled: Boolean(selected?.properties.key),
    staleTime: 60_000,
    retry: false,
  });
  const saveMutation = useMutation({
    mutationFn: (feature: ParcelFeature) =>
      save({
        data: {
          orgId,
          objectId: feature.properties.objectId,
          expectedKey: feature.properties.key!,
        },
      }),
    onSuccess: ({ prospect }) => {
      setSavedPage(1);
      client.setQueryData(["property-prospects", orgId, "selection", prospect.parcel_key], {
        prospect,
        unavailable: false,
      });
      void client.invalidateQueries({
        queryKey: ["property-prospects", orgId],
        predicate: ({ queryKey }) => queryKey[2] !== "selection",
      });
      toast.success("Property saved to prospects");
    },
    onError: (e) => toast.error(userErrorMessage(e, "We couldn’t update the property. Try again.")),
  });
  const removeMutation = useMutation({
    mutationFn: (id: string) => remove({ data: { orgId, id } }),
    onSuccess: () => {
      toast.success("Property removed from saved prospects");
      setSelectedSaved(null);
      setSelected(null);
      setConfirmRemove(false);
      void client.invalidateQueries({ queryKey: ["property-prospects", orgId] });
    },
    onError: (e) => toast.error(userErrorMessage(e, "We couldn’t update the property. Try again.")),
  });
  const showAreaMatches = searchScope === "town" && localFiltersActive && !crmActive;
  const parcelListPending =
    view === "saved"
      ? saved.isPending
      : view === "area"
        ? zoomedIn && !nearby.data && nearby.isPending
        : Boolean(activeQuery) && results.isPending;
  const listError = view === "saved" ? saved.isError : view !== "area" && results.isError;
  const listNotice = view === "area" ? undefined : results.data?.notice;
  const baseFeatures = useMemo(
    () =>
      view === "saved"
        ? (saved.data?.prospects.map((prospect) => prospect.snapshot) ?? empty.features)
        : view === "area"
          ? showAreaMatches
            ? townFeatures
            : neighborhood
          : (results.data?.collection.features ?? empty.features),
    [view, saved.data, neighborhood, results.data, showAreaMatches, townFeatures],
  );
  const fuelFeatures = useMemo(
    () =>
      view === "area"
        ? townFeatures
        : [
            ...townFeatures,
            ...baseFeatures.filter((feature) => feature.properties.townId !== townId),
          ],
    [townFeatures, baseFeatures, townId, view],
  );
  const fuel = useExplorerFuel(
    orgId,
    townId,
    fuelFeatures,
    neighborhood,
    fuelMode,
    needsNearbyParcels,
    selected?.properties.key,
  );
  const fuelState = {
    pending: fuel.townFuel.isFetching,
    unavailable: fuel.townFuel.isError || fuel.townFuel.data?.unavailable,
  };
  const crmSources = useMemo(() => [neighborhood, baseFeatures], [neighborhood, baseFeatures]);
  const crm = useExplorerCrmFilter(orgId, crmSources, owner, stage);
  const matchesCrm = (key: string | null) => !crmActive || Boolean(key && crm.matches.has(key));
  const hoverKeys = useMemo(() => {
    const byFootprint = new Map<string, Set<string>>();
    for (const {
      properties: { footprint, key },
    } of townFeatures) {
      if (!key) continue;
      const keys = byFootprint.get(footprint) ?? new Set<string>();
      keys.add(key);
      byFootprint.set(footprint, keys);
    }
    return byFootprint;
  }, [townFeatures]);
  const relatedHoverKeys = useMemo(
    () =>
      hoverParcel
        ? [...(hoverKeys.get(hoverParcel.footprint) ?? [])]
            .filter((key) => key !== hoverParcel.key)
            .sort()
            .slice(0, 100)
        : [],
    [hoverKeys, hoverParcel],
  );
  const hoverAssignments = useQuery({
    queryKey: ["property-assignments", orgId, hoverParcel, relatedHoverKeys],
    queryFn: ({ signal }) =>
      fetchAssignments({
        data: {
          orgId,
          key: hoverParcel!.key,
          map: { footprint: hoverParcel!.footprint, relatedKeys: relatedHoverKeys },
        },
        signal,
      }),
    enabled: Boolean(hoverParcel),
    staleTime: 30_000,
    retry: false,
  });
  const hoveredSearchProperty =
    hoverParcel &&
    results.data?.collection.features.find(
      ({ properties }) =>
        properties.objectId === hoverParcel.objectId && properties.key === hoverParcel.key,
    )?.properties;
  const parcelDetailOptions = (target: Pick<ParcelHoverTarget, "key" | "objectId"> | null) => ({
    queryKey: ["parcel-hover-details", orgId, townId, target?.key, target?.objectId],
    queryFn: ({ signal }: { signal: AbortSignal }) =>
      fetchParcels({
        data: {
          orgId,
          townId: townId!,
          query: { mode: "detail", objectId: target!.objectId },
        },
        signal,
      }),
    staleTime: 5 * 60_000,
    retry: false as const,
  });
  const hoverDetails = useQuery({
    ...parcelDetailOptions(hoverParcel),
    enabled: Boolean(townId && hoverParcel && !hoveredSearchProperty),
  });
  const hoverAssessor =
    hoverParcel &&
    client.getQueryData<AssessorResult>([
      "parcel-assessor",
      orgId,
      hoverParcel.key,
      hoverParcel.objectId,
    ]);
  const crmPreview = (() => {
    if (!hoverParcel) return undefined;
    const rows = hoverAssignments.data;
    const property =
      hoveredSearchProperty ||
      hoverDetails.data?.collection.features.find(
        ({ properties }) => properties.key === hoverParcel.key,
      )?.properties;
    return {
      ...hoverParcel,
      property,
      detailsPending: !hoveredSearchProperty && hoverDetails.isPending,
      detailsUnavailable: !property && (hoverDetails.isError || hoverDetails.isSuccess),
      fuelPending: fuelState.pending,
      fuelUnavailable: Boolean(fuelState.unavailable),
      fuel: fuel.rows.get(hoverParcel.key)?.fuel,
      heatingType:
        hoverAssessor?.status === "found" && hoverAssessor.record.heating.length === 1
          ? hoverAssessor.record.heating[0]?.type
          : undefined,
      crmError: hoverAssignments.isError,
      records: rows?.slice(0, 2).map((row) => ({
        id: row.id,
        unit: row.property_unit?.startsWith("unit:") ? row.property_unit.slice(5) : null,
        placement: !row.is_prelead
          ? "Lead"
          : row.status === "lost"
            ? "Archived inquiry"
            : "Pre-Lead",
        status:
          row.is_prelead && row.status !== "lost"
            ? (OUTREACH_LABELS[row.outreach_status as OutreachStatus] ??
              row.status.replaceAll("_", " "))
            : row.status !== "lost" || !row.is_prelead
              ? row.status.replaceAll("_", " ")
              : "",
        assignee: row.assigned_to ? row.owner.name : "Unassigned",
      })),
      extraRecords: Math.max(0, (rows?.length ?? 0) - 2),
    };
  })();
  const mapFuels = fuel.byFootprint;
  const mapFuelQuery = fuel.query;
  const fuelDataAvailable = Boolean(
    fuelFilterActive && mapFuelQuery.data && !mapFuelQuery.data.unavailable,
  );
  const filterFuels = fuelFilterActive ? mapFuels : undefined;
  const fuelRows = fuelFilterActive ? fuel.rows : undefined;
  const fuelSelection = useMemo(() => new Set(activeFuels), [activeFuels]);
  const filterProperty = useCallback(
    ({ properties }: ParcelFeature) =>
      (category === "all" || properties.category === category) &&
      (!fuelFilterActive ||
        (fuelDataAvailable &&
          matchesParcelFuel(
            fuelSelection,
            (properties.key && fuelRows?.get(properties.key)?.fuel) || "unknown",
            filterFuels?.[properties.footprint],
          ))) &&
      (!crmActive || Boolean(properties.key && crm.matches.has(properties.key))),
    [
      category,
      fuelFilterActive,
      fuelDataAvailable,
      fuelSelection,
      fuelRows,
      filterFuels,
      crmActive,
      crm.matches,
    ],
  );
  const listPending =
    parcelListPending ||
    crm.pending ||
    (fuelFilterActive && mapFuelQuery.isFetching && !fuelDataAvailable);
  const features = useMemo(
    () => baseFeatures.filter(filterProperty),
    [baseFeatures, filterProperty],
  );
  const mapFeatures = useMapbox || crmActive ? neighborhood : townFeatures;
  const mapMatches = useMemo(
    () => mapFeatures.filter(filterProperty),
    [mapFeatures, filterProperty],
  );
  const collection = useMemo(
    () =>
      parcelDisplayCollection({
        type: "FeatureCollection",
        features: mapMatches,
      }),
    [mapMatches],
  );
  const mapboxCollection = useMemo(
    () => {
      const pointOverlay = view === "point"
        ? results.data?.collection.features.filter(filterProperty)
        : undefined;
      return pointOverlay?.length
        ? parcelDisplayCollection({
            type: "FeatureCollection",
            features: [...pointOverlay, ...collection.features],
          })
        : collection;
    },
    [collection, filterProperty, results.data, view],
  );
  const mapFuelSummary = useMemo(() => {
    const fuels = Object.values(mapFuels);
    const unknown = fuels.filter((value) => value === "unknown").length;
    return { known: fuels.length - unknown, unknown };
  }, [mapFuels]);
  const fuelColors = useMemo(() => {
    if (!colorByFuel && !fuelFilterActive) return undefined;
    if (!fuelFilterActive)
      return Object.fromEntries(
        mapMatches.map(({ properties: { footprint } }) => [
          footprint,
          FUEL_STYLES[mapFuels[footprint] ?? "unknown"].color,
        ]),
      );
    const matchingFuels = new Map<string, ParcelFuel[]>();
    for (const {
      properties: { key, footprint },
    } of mapMatches) {
      const observed = (key && fuelRows?.get(key)?.fuel) || "unknown";
      const value = fuelSelection.has(observed) ? observed : "mixed";
      const fuels = matchingFuels.get(footprint) ?? [];
      fuels.push(value);
      matchingFuels.set(footprint, fuels);
    }
    return Object.fromEntries(
      [...matchingFuels].map(([key, fuels]) => [key, FUEL_STYLES[combineParcelFuels(fuels)].color]),
    );
  }, [colorByFuel, fuelFilterActive, mapFuels, mapMatches, fuelRows, fuelSelection]);
  const fuelMatches =
    crmActive && neighborhoodFuelMatches ? neighborhoodFuelMatches : collection.features;
  const fuelMatchIndex =
    fuelFilterActive && fuelDataAvailable
      ? fuelMatches.findIndex(({ properties }) => properties.footprint === fuelMatchFootprint)
      : -1;
  const currentFuelMatch = fuelMatches[fuelMatchIndex];
  const localAreaSearch = searchScope === "area" && zoomedIn;
  const areaWaiting = searchScope === "area" && !localAreaSearch &&
    (!wideAreaBounds || wideAreaBounds !== settledWideArea);
  const fetchTownMatches = useServerFn(getTownMapMatches);
  const townFilters = {
    orgId, townId: townId!, owner, stage, category, fuels: activeFuels, colorByFuel,
    bounds: searchScope === "area" ? settledWideArea : undefined,
  };
  const townMatches = useQuery({
    queryKey: ["property-assignments", orgId, "town-map", townFilters],
    queryFn: ({ signal }) => fetchTownMatches({ data: townFilters, signal }),
    enabled: Boolean(town) && !localAreaSearch && !areaWaiting,
    staleTime: 30_000,
    retry: false,
  });
  const mapOverview = !localAreaSearch && !areaWaiting ? townMatches.data : null;
  const stageColor = stage === "lead" ? "#3565c5" : stage === "prelead" ? "#aa5a17" : undefined;
  const overviewMarkers = useMemo<TownMapMarkers>(
    () => ({
      type: "FeatureCollection",
      features: (mapOverview?.points ?? []).map(({ location, footprint, category, fuel, count }) => ({
        type: "Feature",
        geometry: { type: "Point", coordinates: location },
        properties: {
          footprint, count,
          fill: fuelMode
            ? FUEL_STYLES[fuel].color
            : townFiltersActive || mapColor !== "default" ? PARCEL_COLORS[category] : "#c6f279",
          outline: stageColor ?? "#173c2b",
        },
      })),
    }), [mapOverview, fuelMode, mapColor, stageColor, townFiltersActive],
  );
  const townMatch = useMemo(
    () => viewport && mapOverview ? pickTownMapMatch(mapOverview.points, viewport.bounds) : null,
    [viewport, mapOverview],
  );
  const focusTownMatch = (match: TownMapPoint) => {
    const [x, y] = match.location;
    setFilterFocus([x, y, x, y]);
    setFuelMatchFootprint(match.footprint);
  };
  const moveToFuelMatch = (offset: number) => {
    const next = fuelMatches[fuelMatchIndex < 0 ? 0 : fuelMatchIndex + offset];
    if (!next) return;
    setFuelMatchFootprint(next.properties.footprint);
    setFilterFocus(parcelBounds(next));
    const { key, objectId } = next.properties;
    if (townId && key) void client.prefetchQuery(parcelDetailOptions({ key, objectId }));
  };
  useEffect(() => {
    if (!townFiltersActive) {
      filterFocusRequested.current = false;
      setFilterFocus(null);
      return;
    }
    if (
      !viewport ||
      !town ||
      listPending ||
      (!filterFocusRequested.current && (!fuelFilterActive || fuelMatchFootprint !== null))
    )
      return;
    const shouldMove = searchScope === "town" && filterFocusRequested.current;
    const [west, south, east, north] = viewport.bounds;
    const center = mapBoundsCenter(viewport.bounds);
    const longitudeScale = Math.cos((center[1] * Math.PI) / 180);
    let nearest:
      | { bounds: typeof viewport.bounds; footprint: string; visible: boolean; distance: number }
      | undefined;
    for (const feature of collection.features) {
      const bounds = parcelBounds(feature);
      const [w, s, e, n] = bounds;
      const visible = e >= west && w <= east && n >= south && s <= north;
      const [longitude, latitude] = mapBoundsCenter(bounds);
      const distance = Math.hypot((longitude - center[0]) * longitudeScale, latitude - center[1]);
      if (nearest ? (visible === nearest.visible ? distance < nearest.distance : visible) : true) {
        nearest = { bounds, footprint: feature.properties.footprint, visible, distance };
      }
    }
    if (!nearest) {
      if (!shouldMove) return;
      if (townMatch) {
        filterFocusRequested.current = false;
        if (!townMatch.visible) focusTownMatch(townMatch.point);
      } else if (!townMatches.isFetching && (townMatches.isSuccess || townMatches.isError)) {
        filterFocusRequested.current = false;
      }
      return;
    }
    filterFocusRequested.current = false;
    if (fuelFilterActive) {
      setFuelMatchFootprint(nearest.footprint);
      if (crmActive) setNeighborhoodFuelMatches(collection.features);
    }
    if (shouldMove && !nearest.visible) setFilterFocus(nearest.bounds);
  }, [
    townFiltersActive,
    fuelFilterActive,
    fuelDataAvailable,
    fuelMatchFootprint,
    viewport,
    town,
    listPending,
    collection,
    crmActive,
    searchScope,
    townMatch,
    townMatches.isFetching,
    townMatches.isSuccess,
    townMatches.isError,
  ]);
  useEffect(
    () => setVisibleResultCount(RESULT_PAGE_SIZE),
    [townId, view, category, activeFuels, owner, stage],
  );
  const selectionResult = !results.isFetching && results.isSuccess ? results.data : null;
  // Explicit address searches may open a parcel hidden by a visual filter.
  const automaticMatch =
    autoSelect && selectionResult && (view === "point" || view === "search")
      ? singleParcelSelection(
          selectionResult,
          view === "search" && !crmActive ? selectionResult.collection.features : features,
          view,
          category,
        )
      : null;
  useEffect(() => {
    if (!autoSelect || (view !== "point" && view !== "search") || !selectionResult || crm.pending)
      return;
    setAutoSelect(false);
    if (!automaticMatch) return;
    if (view === "search" && searchForm.current?.contains(document.activeElement))
      focusAfterSelection.current = true;
    setSelected(automaticMatch);
    setConfirmRemove(false);
  }, [autoSelect, automaticMatch, selectionResult, view, crm.pending]);
  const estimateFootprints = useMemo(
    () =>
      zoomedIn
        ? [...new Set(neighborhood.map((f) => f.properties.footprint))].sort().slice(0, 5000)
        : [],
    [neighborhood, zoomedIn],
  );
  const estimateStatus = useQuery({
    queryKey: ["household-estimates", orgId, "map", estimateFootprints],
    queryFn: () => fetchEstimateStatus({ data: { orgId, footprints: estimateFootprints } }),
    enabled: estimateFootprints.length > 0,
    retry: false,
    staleTime: 30_000,
  });
  const mapEstimateStatus = useMemo(
    () =>
      Object.fromEntries(
        (estimateStatus.data?.statuses ?? []).map(
          (s) => [s.footprint, s.recalculated ? "updated" : "estimated"] as const,
        ),
      ),
    [estimateStatus.data],
  );
  const currentSaved = selectedProspect.data
    ? selectedProspect.data.prospect
    : (saved.data?.prospects.find((p) => p.parcel_key === selected?.properties.key) ??
      selectedSaved);
  const choose = (feature: ParcelFeature, fromSaved?: PropertyProspect, moveFocus = true) => {
    if (fromSaved && townId !== null && feature.properties.townId !== townId) {
      setPendingSaved(fromSaved);
      return;
    }
    if (
      (view === "search" && results.data?.requiresParcelChoice) ||
      (fromSaved && !activeScope) ||
      view === "area"
    ) {
      focusAfterSelection.current = true;
      openPropertyScope(feature, fromSaved);
      return;
    }
    focusAfterSelection.current = moveFocus;
    setPanelOpen(true);
    setSelected(feature);
    setAutoSelect(false);
    setFocus(feature);
    setConfirmRemove(false);
    setSelectedSaved(fromSaved ?? null);
  };
  const openPropertyScope = (feature: ParcelFeature, fromSaved?: PropertyProspect) => {
    const query: ParcelQuery = {
      mode: "property",
      objectId: feature.properties.objectId,
      expectedFootprint: feature.properties.footprint,
    };
    setAutoSelect(false);
    setPanelOpen(true);
    setSelected(feature);
    setSelectedSaved(fromSaved ?? null);
    setConfirmRemove(false);
    setFocus(null);
    if (townId === null) setTownId(feature.properties.townId);
    setSearchPropertyTown(feature.properties.townId);
    setSearchQuery(query);
    setView("search");
    setPanelOpen(true);
    setSearchRevision((n) => n + 1);
    void client.invalidateQueries({ queryKey: ["parcel-search", orgId, query] });
  };
  const [searchError, setSearchError] = useState("");
  const detailHeading = useRef<HTMLHeadingElement>(null);
  const resultsHeading = useRef<HTMLHeadingElement>(null);
  const resultsPanel = useRef<HTMLElement>(null);
  const confirmSavedButton = useRef<HTMLButtonElement>(null);
  const lastResult = useRef<number | null>(null);
  const focusAfterSelection = useRef(false);
  const restoreResultFocus = () => {
    const previous = lastResult.current;
    const row =
      previous === null
        ? null
        : resultsPanel.current?.querySelector<HTMLButtonElement>(
            `[data-parcel-result="${previous}"]`,
          );
    (row ?? resultsHeading.current)?.focus();
    lastResult.current = null;
  };
  useEffect(() => {
    if (view === "saved" && panelOpen && pendingSaved) confirmSavedButton.current?.focus();
  }, [view, panelOpen, pendingSaved]);
  useEffect(() => {
    if (selected && focusAfterSelection.current) {
      detailHeading.current?.focus();
      focusAfterSelection.current = false;
    }
  }, [selected]);
  const browseTown = (nextTownId: number | null, center?: [number, number]) => {
    filterFocusRequested.current = false;
    setHoverParcel(null);
    setEntryParcel(null);
    setFilterFocus(null);
    setFuelMatchFootprint(null);
    setNeighborhoodFuelMatches(null);
    setSearchError("");
    setAutoSelect(false);
    setLockedResult(null);
    setPendingSaved(null);
    setSearchQuery(null);
    setPoint(null);
    setSelected(null);
    setSelectedSaved(null);
    setFocus(null);
    setTerm("");
    setPickedAddress(null);
    setView("area");
    setTownId(nextTownId);
    setMapTownFocus(center ? [center[0], center[1], center[0], center[1]] : null);
    setShowWholeTown(true);
    setFocusRequest((n) => n + 1);
    setSettledViewport(null);
    setViewport(null);
    setFallbackArea(null);
    setPanelOpen(false);
  };
  const townName = town ? mapLabel(town.properties.name) : "";
  const searchRequest = useRef(0);
  const [findingExactParcel, setFindingExactParcel] = useState(false);
  const clearSearch = () => {
    searchRequest.current += 1;
    setFindingExactParcel(false);
    browseTown(townId ?? DEFAULT_TOWN_ID);
  };
  const startSearch = (input: string, suggestion?: AddressSuggestion) => {
    const townTerm = parcelMunicipality(input.replace(/,\s*(?:MA|Massachusetts)$/i, ""));
    const townSearch =
      suggestion?.kind === "town" || (!suggestion && /^[a-z .'-]{2,40}$/i.test(townTerm));
    const searchText =
      !input.includes(",") && townName && !townSearch ? `${input}, ${townName}` : input;
    const location = searchLocation(searchText);
    if (!townSearch && (!location || location.query.length < 2)) {
      setSearchError("Enter a town name, or choose or enter an address or street with its town.");
      return;
    }
    setSearchError("");
    setHoverParcel(null);
    setEntryParcel(null);
    setFuelMatchFootprint(null);
    setNeighborhoodFuelMatches(null);
    filterFocusRequested.current = false;
    setAutoSelect(!townSearch && /^\d/.test(location?.query ?? ""));
    setSelected(null);
    setSelectedSaved(null);
    setFocus(null);
    const query: ParcelQuery = townSearch
      ? {
          mode: "town",
          town: townTerm,
          ...(townName && !input.includes(",") ? { withinTown: townName } : {}),
        }
      : {
          mode: "search",
          town: location!.town,
          term: searchText,
          field: "address",
          category: "all",
          ...(suggestion && !suggestion.magicKey.startsWith("monthly-parcels:")
            ? { magicKey: suggestion.magicKey }
            : {}),
        };
    setSearchQuery(query);
    setSearchRevision((n) => n + 1);
    setView("search");
    setPanelOpen(false);
    void client.invalidateQueries({ queryKey: ["parcel-search", orgId, query] });
  };
  const searchProperties = async (input: string, suggestion?: AddressSuggestion) => {
    const request = ++searchRequest.current;
    setFindingExactParcel(false);
    if (!input) {
      clearSearch();
      return;
    }
    const suggestedTown = suggestion?.kind === "town" ? Number(suggestion.magicKey.split(":")[1]) : null;
    if (suggestedTown && Number.isInteger(suggestedTown) && suggestedTown <= 351 && suggestedTown > 0) {
      browseTown(suggestedTown);
      return;
    }
    const location = searchLocation(input);
    const address = location?.query ?? input;
    if (/^\d/.test(address) && address.length >= 3) {
      setSearchError("");
      setFindingExactParcel(true);
      try {
        const id = location && location.town.toLowerCase() !== townName.toLowerCase()
          ? (await client.ensureQueryData(townDirectoryOptions)).find(
              ({ name }) => name.toLowerCase() === location.town.toLowerCase(),
            )?.id
          : townId;
        if (request !== searchRequest.current) return;
        const parcel = id
          ? await getExactParcel({ data: { orgId, townId: id, text: address } })
          : null;
        if (request !== searchRequest.current) return;
        if (parcel?.properties.townId) {
          browseTown(parcel.properties.townId);
          setEntryParcel(parcel);
          setMapTownFocus(parcelBounds(parcel));
          setShowWholeTown(false);
          setTerm(parcel.properties.address);
          focusAfterSelection.current = true;
          openPropertyScope(parcel);
          return;
        }
      } catch {
        // The map search also supports addresses outside the stored property catalog.
      } finally {
        if (request === searchRequest.current) setFindingExactParcel(false);
      }
    }
    if (request === searchRequest.current) startSearch(input, suggestion);
  };
  const submitSearch = (event: React.FormEvent) => {
    event.preventDefault();
    void searchProperties(pickedAddress?.text ?? term.trim(), pickedAddress ?? undefined);
  };
  const visibleSelected = selected && matchesCrm(selected.properties.key) ? selected : null;
  const matchedParcel =
    lockedResult?.scope?.kind === "address" ? lockedResult.collection.features[0] : undefined;
  const selectedProperties = visibleSelected?.properties;
  const getSavedAssessment = useServerFn(getSavedAssessmentParcel);
  const savedSelection = useQuery({
    queryKey: ["saved-parcel-assessment", orgId, selectedProperties?.townId, selectedProperties?.key, selectedProperties?.objectId],
    queryFn: ({ signal }) => getSavedAssessment({
      data: {
        orgId,
        townId: selectedProperties!.townId!,
        key: selectedProperties!.key!,
        objectId: selectedProperties!.objectId,
      },
      signal,
    }),
    enabled: Boolean(selectedProperties?.townId && selectedProperties.key && !selectedProperties.savedAssessment),
    staleTime: 60_000,
    refetchOnWindowFocus: false,
    retry: false,
  });
  const p = savedSelection.data?.properties ?? selectedProperties;
  const selectedAssessor = useParcelAssessor(orgId, p, false);
  useSyncAssessorFuel(orgId, p?.townId, selectedAssessor.data);
  const mapFuel = p?.key ? fuel.rows.get(p.key) : undefined;
  const assessorSavedFuel =
    selectedAssessor.data?.status === "found" ? selectedAssessor.data.savedFuel : undefined;
  const savedFuel =
    assessorSavedFuel && assessorSavedFuel.fuel !== "unknown" &&
    (!mapFuel || Date.parse(assessorSavedFuel.checked_at) > Date.parse(mapFuel.checked_at))
      ? assessorSavedFuel
      : mapFuel;
  const prepared = p?.savedAssessment;
  const coordinates = visibleSelected ? mapBoundsCenter(parcelBounds(visibleSelected)) : null;
  const propertyLocation = coordinates
    ? `${coordinates[1].toFixed(6)},${coordinates[0].toFixed(6)}`
    : null;
  const searching = view === "search" && Boolean(activeQuery) && results.isFetching;
  const locatingTown =
    searching && (searchQuery?.mode === "search" || searchQuery?.mode === "town");
  const mapReady = Boolean(town);
  const showMap = mapReady || (useMapbox && startingNeighborhood && !boundariesError);
  const searchBusy = searching || findingExactParcel;
  const showMapFocus = Boolean(activeScope || zoomedIn);
  const townLoadError = townId !== null && !mapReady && boundariesError;
  const loadingTown = townId !== null && !mapReady && !locatingTown && !townLoadError;
  const searchNotice =
    view === "search" && !searching
      ? results.isError
        ? userErrorMessage(results.error, "We couldn’t complete the property search. Try again.")
        : results.isSuccess && !results.data.townId && !results.data.collection.features.length
          ? (results.data.notice ?? "No matching properties found.")
          : ""
      : "";
  const searchStatus =
    searchError ||
    searchNotice ||
    (townLoadError
      ? townName
        ? `Could not load properties for ${townName}.`
        : "Could not load the town map."
      : locatingTown
        ? "Finding your search…"
        : loadingTown
          ? townName
            ? `Loading ${townName} properties…`
            : "Loading town and properties…"
          : "");
  const statusError = Boolean(searchError || results.isError || townLoadError);
  const showResultsCount =
    !listPending &&
    !listError &&
    !automaticMatch &&
    (view === "saved"
      ? Boolean(saved.data && !saved.data.unavailable)
      : Boolean(activeQuery || zoomedIn || showAreaMatches));
  const filtersActive = townFiltersActive;
  const resetFilterFocus = () => {
    setFuelMatchFootprint(null);
    setNeighborhoodFuelMatches(null);
    setFilterFocus(null);
    filterFocusRequested.current = false;
  };
  const filterChips = [
    ...(category === "all" ? [] : [{
      id: "category",
      label: mapLabel(category.toUpperCase()),
      clear: () => setCategory("all"),
    }]),
    ...activeFuels.map((fuel) => ({
      id: fuel,
      label: FUEL_STYLES[fuel].label,
      clear: () => setActiveFuels((previous) => previous.filter((item) => item !== fuel)),
    })),
    ...(stage === "all" ? [] : [{
      id: "stage",
      label: stage === "prelead" ? "Pre-Leads" : "Leads",
      clear: () => setStageFilter("all"),
    }]),
    ...(owner === "all" ? [] : [{
      id: "owner",
      label: owner === "mine" ? "Assigned to me" : owner === "unassigned" ? "Unassigned"
        : (members.data?.find((member) => member.user_id === owner)?.full_name ?? "Selected owner"),
      clear: management ? () => setOwnerFilter("all") : undefined,
    }]),
  ];
  const canClearFilters = localFiltersActive || (management && owner !== "all") || stage !== "all";
  const clearMapFilters = () => {
    filterFocusRequested.current = false;
    setCategory("all");
    setActiveFuels([]);
    setOwnerFilter("all");
    setStageFilter("all");
    setFilterFocus(null);
    setFuelMatchFootprint(null);
    setNeighborhoodFuelMatches(null);
  };
  const matchingMarkers = filtersActive || mapColor !== "default";
  const markersPending =
    (zoomedIn && ((!nearby.data && nearby.isPending) || nearby.isPlaceholderData)) ||
    crm.pending ||
    (fuelFilterActive && !fuelDataAvailable && mapFuelQuery.isFetching);
  const markerParcels = markersPending || crm.error ? empty : collection;
  const coversArea = Boolean(nearbyBounds && parcelViewport &&
    isMapPointInBounds([parcelViewport[0], parcelViewport[1]], nearbyBounds) &&
    isMapPointInBounds([parcelViewport[2], parcelViewport[3]], nearbyBounds));
  const localAreaCanCount = localAreaSearch && coversArea && nearby.data &&
    !nearby.isPlaceholderData && !crm.pending && !crm.error &&
    (!fuelFilterActive || fuelDataAvailable);
  const localMatches = useMemo(() => {
    if (!localAreaCanCount || !parcelViewport) return null;
    return collectTownMapMatches(
      nearbyFeatures.flatMap((feature) => townMapParcel(feature) ?? []),
      category,
      activeFuels,
      new Map(Array.from(fuelRows ?? [], ([key, row]) => [key, row.fuel])),
      (key) => !crmActive || Boolean(key && crm.matches.has(key)),
      false,
      parcelViewport,
    );
  }, [localAreaCanCount, parcelViewport, nearbyFeatures, category, activeFuels, fuelRows, crmActive, crm.matches]);
  const matchesPending = localAreaSearch
    ? !nearby.isError && !crm.error && (
      !coversArea || nearby.isPending || nearby.isPlaceholderData || crm.pending ||
      (fuelFilterActive && !fuelDataAvailable && mapFuelQuery.isFetching)
    )
    : areaWaiting || (!mapOverview && townMatches.isFetching);
  const matchCount = localAreaSearch ? localMatches?.count : mapOverview?.count;
  const completeCoverage = localAreaSearch
    ? Boolean(localMatches && !localMatches.fuelIncomplete && !nearby.data?.truncated &&
      !nearby.isError && !crm.error && (!fuelFilterActive || !mapFuelQuery.isError))
    : Boolean(mapOverview?.complete && !townMatches.isError);
  const matchScope = searchScope === "area" ? "in this area" : `in ${townName || "this town"}`;
  const matchCountLabel = matchesPending
    ? "Counting matches…"
    : completeCoverage && !matchCount
      ? "No matches"
      : matchCount
        ? `${matchCount.toLocaleString()} ${completeCoverage ? "" : "known "}${countLabel(matchCount, "match", "matches")}`
        : "Match count unavailable";
  const coverageNotice = matchesPending || completeCoverage
    ? ""
    : (localAreaSearch ? localMatches?.fuelIncomplete : mapOverview?.fuelIncomplete)
      ? "Heating fuel is missing for some properties."
      : localAreaSearch && nearby.data?.truncated
        ? "Zoom in for a complete count in a smaller area."
        : !localAreaSearch && !mapOverview
          ? searchScope === "town" && zoomedIn
            ? "Use Search this area for local results."
            : "Zoom in and use Search this area for local results."
          : "Some property data could not be counted.";
  const matchLoadError = localAreaSearch
    ? nearby.isError || crm.error || (fuelFilterActive && mapFuelQuery.isError)
    : townMatches.isError;
  const changeSearchScope = (scope: typeof searchScope) => {
    if (scope === searchScope) return;
    filterFocusRequested.current = scope === "town" && townFiltersActive;
    if (scope === "area") setFilterFocus(null);
    setSearchScope(scope);
  };
  const resultsCount =
    view === "saved" && !filtersActive ? (saved.data?.total ?? 0) : features.length;
  const closeResults = () => {
    setPendingSaved(null);
    setSelected(null);
    setSelectedSaved(null);
    setAutoSelect(false);
    setFocus(null);
    if (view === "point") setView("area");
    setPanelOpen(false);
    (view === "saved" ? savedToggle : resultsToggle).current?.focus();
  };
  const fuelStatus = fuelMode && (
    <div className="space-y-2 rounded-lg border bg-card p-2.5 text-xs shadow-sm">
      <p role="status" className="font-medium">
        {mapFuelQuery.isFetching
          ? "Loading heating fuel…"
          : mapFuelQuery.isError
            ? "Could not load recorded fuels."
            : `${mapFuelSummary.known} parcels with fuel · ${mapFuelSummary.unknown} unknown`}
      </p>
      {mapFuelQuery.data?.unavailable && (
        <p className="text-muted-foreground">Apply migration 0031 to enable saved heating fuel.</p>
      )}
      {mapFuelQuery.isError && (
        <Button size="sm" variant="outline" onClick={() => void mapFuelQuery.refetch()}>
          Retry fuel data
        </Button>
      )}
      {isAdmin &&
        !fuel.query.data?.unavailable &&
        !fuel.query.isError &&
        !fuel.query.isFetching && (
          <div className="flex flex-wrap items-center gap-2">
            <Button
              size="sm"
              variant="outline"
              disabled={!fuel.available || fuel.mutation.isPending}
              onClick={() => fuel.mutation.mutate()}
            >
              <PendingLabel
                pending={fuel.mutation.isPending}
                label={`Checking ${fuel.progress.checked} of ${fuel.progress.total}…`}
              >
                {fuel.available
                  ? `Check fuel · up to ${Math.min(40, fuel.available)} properties`
                  : "No unchecked Vision properties"}
              </PendingLabel>
            </Button>
            {fuel.mutation.isPending && (
              <Button size="sm" variant="ghost" onClick={fuel.stop}>
                Stop
              </Button>
            )}
            {!fuel.mutation.isPending && fuel.progress.unavailable > 0 && (
              <Button size="sm" variant="ghost" onClick={fuel.retryUnchecked}>
                Retry unavailable
              </Button>
            )}
          </div>
        )}
      {fuel.mutation.isError && (
        <p role="alert" className="text-destructive">
          {userErrorMessage(fuel.mutation.error, "We couldn’t check heating fuel. Try again.")}
        </p>
      )}
      {activeFuels.length > 0 && (
        <p className="text-muted-foreground">
          {mapFuelQuery.isFetching
            ? "Checking heating fuel for this search."
            : `${collection.features.length.toLocaleString()} ${countLabel(collection.features.length, "matching parcel")} on the map.`}{" "}
          Street assignment covers the full street.
        </p>
      )}
      {fuel.progress.unavailable > 0 && (
        <p className="text-muted-foreground">{fuel.progress.unavailable} could not be checked.</p>
      )}
    </div>
  );
  const panelVisible = panelOpen || Boolean(selected);
  const fitLabel = activeScope && showWholeTown ? "Zoom to match" : "Fit town on map";
  const fitMap = showMapFocus ? () => {
    setShowWholeTown(!activeScope || !showWholeTown);
    setFocusRequest((n) => n + 1);
  } : undefined;
  const contextActions = (activeScope?.kind === "street" || (lockedResult?.scope && view !== "area")) && (
    <div className="flex flex-wrap gap-1.5">
      {activeScope?.kind === "street" && searchQuery?.mode === "search" && (
        <AssignStreet
          key={`${searchQuery.town}:${searchQuery.term}`}
          town={searchQuery.town}
          street={searchQuery.term}
          magicKey={searchQuery.magicKey}
        />
      )}
      {lockedResult?.scope && view !== "area" && (
        <Button
          size="sm"
          variant="outline"
          className="min-h-11 bg-card"
          onClick={() => {
            setView("area");
            setSelected(null);
            setFocus(null);
            setPanelOpen(true);
          }}
        >
          Nearby properties
        </Button>
      )}
    </div>
  );
  const fuelNavigation = mapReady && fuelFilterActive && fuelDataAvailable && fuelMatches.length > 0 && (
    <div
      role="group"
      aria-label="Heating fuel matches"
      className="flex w-full max-w-xs items-center gap-1.5 rounded-xl border bg-card px-1 shadow-sm"
    >
      <Button
        type="button"
        size="icon"
        variant="ghost"
        className="size-11 shrink-0"
        aria-label="Previous fuel match"
        disabled={fuelMatchIndex <= 0}
        onClick={() => moveToFuelMatch(-1)}
      >
        <ChevronLeft aria-hidden="true" />
      </Button>
      <div
        className="min-w-0 flex-1 text-left leading-tight"
        role="status"
        aria-atomic="true"
      >
        <p className="truncate text-sm font-medium">
          {currentFuelMatch?.properties.address
            ? mapLabel(currentFuelMatch.properties.address)
            : "Heating fuel matches"}
        </p>
        <p className="text-xs tabular-nums text-muted-foreground">
          {fuelMatchIndex < 0
            ? fuelMatches.length.toLocaleString() + " matches"
            : `Match ${(fuelMatchIndex + 1).toLocaleString()} of ${fuelMatches.length.toLocaleString()}`}
        </p>
      </div>
      <Button
        type="button"
        size="icon"
        variant="ghost"
        className="size-11 shrink-0"
        aria-label="Next fuel match"
        disabled={fuelMatchIndex >= fuelMatches.length - 1}
        onClick={() => moveToFuelMatch(1)}
      >
        <ChevronRight aria-hidden="true" />
      </Button>
    </div>
  );
  const mobileMapActions = (contextActions || fuelNavigation) && (
    <details className="rounded-xl border border-border px-3 lg:hidden">
      <summary className="min-h-11 cursor-pointer py-3 text-sm font-semibold">Map actions</summary>
      <div className="space-y-2 pb-3">
        {contextActions}
        {fuelNavigation}
      </div>
    </details>
  );
  return (
    <div className="@container flex min-h-0 flex-1 flex-col">
      {navigation}
      <section
        className={`relative isolate flex min-h-0 flex-1 flex-col overflow-hidden bg-muted [--property-sheet-height:54%] [--property-panel-width:clamp(22rem,31vw,29rem)] ${panelVisible ? "[--property-map-inset:var(--property-sheet-height)] lg:[--property-map-inset:0px]" : "[--property-map-inset:0px]"}`}
        aria-label="Massachusetts property explorer"
      >
        <div
          className={`@container pointer-events-none absolute inset-x-3 top-3 z-20 space-y-2 sm:inset-x-4 sm:top-4 ${panelVisible ? "lg:right-[calc(var(--property-panel-width)+1rem)]" : ""}`}
        >
          <div className="pointer-events-auto w-fit max-w-full rounded-xl border border-border bg-card p-1.5 shadow-md max-sm:w-full">
            <div className="flex flex-wrap items-center gap-1.5">
              <form
                ref={searchForm}
                role="search"
                aria-label="Find a property"
                onSubmit={submitSearch}
                className="pointer-events-auto relative z-10 min-w-0 flex-1 basis-full @min-[40rem]:basis-64"
                aria-busy={searchBusy}
              >
                <Label htmlFor="parcel-search" className="sr-only">
                  Town, address, or street
                </Label>
                <div
                  className={`relative flex items-center rounded-lg border bg-muted/40 p-0.5 transition-[border-color,box-shadow] focus-within:ring-2 focus-within:ring-ring/25 ${searchError ? "border-destructive" : "border-border focus-within:border-ring"}`}
                >
                  <span
                    aria-hidden="true"
                    className="pointer-events-none absolute top-1/2 left-3 z-10 hidden size-8 -translate-y-1/2 place-items-center rounded-lg bg-muted text-muted-foreground @min-[48rem]:grid"
                  >
                    <Search className="size-4" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <ParcelAddressSearch
                      orgId={orgId}
                      includeTowns
                      placeholder="Town or address"
                      inputClassName="border-0 bg-transparent pl-2 shadow-none focus-visible:ring-0 @min-[48rem]:pl-12"
                      town={term.includes(",") ? "" : townName}
                      value={term}
                      onClear={term || activeScope ? clearSearch : undefined}
                      invalid={Boolean(searchError)}
                      descriptionId={searchError ? "parcel-search-error" : undefined}
                      onChange={(value) => {
                        searchRequest.current += 1;
                        setFindingExactParcel(false);
                        setSearchError("");
                        setTerm(value);
                        setPickedAddress(null);
                      }}
                      onPick={(suggestion) => {
                        setTerm(suggestion.text);
                        setPickedAddress(suggestion);
                        void searchProperties(suggestion.text, suggestion);
                      }}
                    />
                  </div>
                  <Button
                    type="submit"
                    aria-label="Search properties"
                    className="relative size-11 shrink-0 rounded-lg px-0 @min-[48rem]:w-auto @min-[48rem]:px-4"
                  >
                    {searchBusy && <LoadingSpinner className="absolute" />}
                    <span className={searchBusy ? "opacity-0" : undefined}>
                      <Search className="@min-[48rem]:hidden" aria-hidden="true" />
                      <span className="hidden @min-[48rem]:inline">Search</span>
                    </span>
                  </Button>
                </div>
              </form>
              {mapReady && (
                <div className="flex min-w-0 flex-wrap items-center gap-1" role="group" aria-label="Property search actions">
                  <ExplorerPropertyFilters
                    fuels={activeFuels}
                    onFuels={(next) => {
                      filterFocusRequested.current = next.length > 0;
                      setFuelMatchFootprint(null);
                      setNeighborhoodFuelMatches(null);
                      setActiveFuels(next);
                    }}
                    category={category}
                    onCategory={(next) => {
                      if (next !== category) {
                        filterFocusRequested.current = true;
                        setFuelMatchFootprint(null);
                        setNeighborhoodFuelMatches(null);
                      }
                      setCategory(next);
                    }}
                    owner={owner}
                    onOwner={(next) => {
                      filterFocusRequested.current = true;
                      setOwnerFilter(next);
                      setFuelMatchFootprint(null);
                      setNeighborhoodFuelMatches(null);
                      setSelected(null);
                      setFocus(null);
                      if (next !== "all" && next !== "unassigned") setPanelOpen(true);
                    }}
                    stage={stage}
                    onStage={(next) => {
                      filterFocusRequested.current = true;
                      setStageFilter(next);
                      setFuelMatchFootprint(null);
                      setNeighborhoodFuelMatches(null);
                    }}
                    management={management}
                    canViewLeads={canViewLeads}
                    owners={(members.data ?? []).map((member) => ({
                      id: member.user_id,
                      name: member.full_name ?? member.email,
                    }))}
                  />
                  <div
                    className="flex min-h-11 gap-0.5 border-l border-border pl-1"
                    role="group"
                    aria-label="Property results view"
                  >
                    <Button
                      size="sm"
                      className="min-h-11 px-2 shadow-none sm:px-3"
                      variant={panelOpen && view !== "saved" ? "secondary" : "ghost"}
                      ref={resultsToggle}
                      aria-label="Results"
                      aria-controls={resultsId}
                      aria-expanded={(panelOpen || Boolean(selected)) && view !== "saved"}
                      onClick={(event) => {
                        if (panelOpen && view !== "saved" && !selected) {
                          closeResults();
                          return;
                        }
                        setPendingSaved(null);
                        if (view === "saved" || view === "point") setView("area");
                        setPanelOpen(true);
                        setSelected(null);
                        setSelectedSaved(null);
                        if (event.detail === 0)
                          window.requestAnimationFrame(() => resultsHeading.current?.focus());
                      }}
                    >
                      <MapPin className="size-3.5" aria-hidden="true" />
                      <span>Results</span>
                    </Button>
                    <Button
                      size="sm"
                      className="min-h-11 px-2 shadow-none sm:px-3"
                      variant={panelOpen && view === "saved" ? "secondary" : "ghost"}
                      ref={savedToggle}
                      aria-label={saved.data && !saved.data.unavailable ? `Saved properties (${saved.data.total})` : "Saved properties"}
                      aria-controls={resultsId}
                      aria-expanded={(panelOpen || Boolean(selected)) && view === "saved"}
                      onClick={(event) => {
                        if (panelOpen && view === "saved" && !selected) {
                          closeResults();
                          return;
                        }
                        setView("saved");
                        setPanelOpen(true);
                        setSelected(null);
                        setSelectedSaved(null);
                        if (event.detail === 0)
                          window.requestAnimationFrame(() => resultsHeading.current?.focus());
                      }}
                    >
                      <Bookmark className="size-3.5" aria-hidden="true" />
                      <span>Saved</span>
                      {saved.data && !saved.data.unavailable && (
                        <span className="hidden text-muted-foreground tabular-nums @min-[40rem]:inline">
                          {saved.data.total}
                        </span>
                      )}
                    </Button>
                  </div>
                </div>
              )}
            </div>
            {mapReady && (
              <div className="mt-1.5 flex flex-wrap items-center gap-x-1.5 border-t border-border px-1 pt-1.5">
                <label className="sr-only" htmlFor={`${resultsId}-scope`}>Property search scope</label>
                <select id={`${resultsId}-scope`} value={searchScope}
                  onChange={(event) => changeSearchScope(event.target.value === "area" ? "area" : "town")}
                  className="min-h-11 max-w-full rounded-md border border-border bg-card px-2 text-xs font-medium focus-visible:outline-2 focus-visible:outline-ring">
                  <option value="town">Whole town</option>
                  <option value="area">Search this area</option>
                </select>
                <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2 gap-y-1 px-2 py-1 text-xs">
                  <p role="status" aria-atomic="true">
                    <span className="font-semibold tabular-nums">{matchCountLabel}</span>{" "}
                    <span className="text-muted-foreground">{matchScope}</span>
                    {coverageNotice && (
                      <span className="block text-muted-foreground">
                        <strong className="font-semibold">Incomplete data.</strong> {coverageNotice}
                      </span>
                    )}
                  </p>
                  {matchLoadError && !matchesPending && (
                    <button type="button" className="min-h-8 font-medium underline" onClick={() => {
                      if (!localAreaSearch) void townMatches.refetch();
                      else {
                        if (nearby.isError) void nearby.refetch();
                        if (crm.error) void crm.refetch();
                        if (mapFuelQuery.isError) void mapFuelQuery.refetch();
                      }
                    }}>
                      Retry
                    </button>
                  )}
                </div>
                {filterChips.length > 0 && (
                  <div className="flex w-full flex-wrap items-center gap-x-2 gap-y-1" aria-label="Active filters">
                    {filterChips.map(({ id, label, clear }) => clear ? (
                      <button key={id} type="button" aria-label={`Remove ${label} filter`}
                        className="inline-flex min-h-8 items-center gap-1 rounded-full bg-muted px-2.5 text-xs focus-visible:outline-2 focus-visible:outline-ring"
                        onClick={() => { resetFilterFocus(); clear(); }}>
                        {label} <X className="size-3" aria-hidden="true" />
                      </button>
                    ) : (
                      <span key={id} className="px-2 py-1 text-xs text-muted-foreground">{label}</span>
                    ))}
                    {canClearFilters && (
                      <Button type="button" size="sm" variant="ghost" className="min-h-9 text-xs"
                        onClick={clearMapFilters}>Clear filters</Button>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>
            {mapReady && mapboxUnavailable && (
              <div className="pointer-events-auto flex w-fit flex-wrap items-center gap-2 rounded-xl border bg-card px-3 py-1 text-xs shadow-sm" role="status">
                <span>Mapbox is unavailable. Showing the existing map.</span>
                <Button size="sm" variant="ghost" onClick={() => setMapboxUnavailable(false)}>
                  Retry Mapbox
                </Button>
              </div>
            )}
          {(contextActions || fuelNavigation) && (
            <div className={`pointer-events-auto w-fit max-w-full space-y-2 ${panelVisible ? "hidden lg:block" : ""}`}>
              {contextActions}
              {fuelNavigation}
            </div>
          )}
          {searchStatus && (
            <div className="pointer-events-auto flex w-fit max-w-lg flex-wrap items-center gap-x-3 gap-y-2 rounded-xl border bg-card px-3 py-2 text-xs shadow-sm">
              <div
                id="parcel-search-error"
                role={statusError ? "alert" : "status"}
                className="flex min-w-0 flex-1 items-start gap-2.5"
              >
                {statusError ? (
                  <AlertCircle
                    aria-hidden="true"
                    className="mt-0.5 size-4 shrink-0 text-destructive"
                  />
                ) : locatingTown || loadingTown ? (
                  <LoadingSpinner className="mt-0.5 size-4" />
                ) : (
                  <Search
                    aria-hidden="true"
                    className="mt-0.5 size-4 shrink-0 text-muted-foreground"
                  />
                )}
                <span className="font-medium">{searchStatus}</span>
              </div>
              {!searchError && (townLoadError || results.isError) && (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    if (boundariesError) void boundaries.refetch();
                    if (results.isError) void results.refetch();
                  }}
                >
                  Retry
                </Button>
              )}
            </div>
          )}
          {!localAreaSearch && needsNearbyParcels && nearby.isError && zoomedIn && (
            <div
              role="alert"
              className="pointer-events-auto w-fit rounded-xl border bg-card px-3 py-2 text-xs shadow-sm"
            >
              Nearby parcels could not load.{" "}
              <button type="button" className="underline" onClick={() => void nearby.refetch()}>
                Retry
              </button>
            </div>
          )}
          {!localAreaSearch && nearby.data?.truncated &&
            !nearby.isPlaceholderData &&
            zoomedIn && (
              <p
                role="status"
                className="w-fit rounded-xl border bg-card px-3 py-2 text-xs shadow-sm"
              >
                Zoom in to see more parcels.
              </p>
            )}
        </div>
        {loadingTown && !showMap && (
          <div className="grid flex-1 place-items-center text-sm text-muted-foreground">
            <span className="flex items-center gap-2">
              <LoadingSpinner /> Loading map…
            </span>
          </div>
        )}
        {showMap && (
          <div
            className={`relative grid min-h-0 flex-1 grid-rows-[minmax(0,1fr)] overflow-hidden ${panelVisible ? "lg:grid-cols-[minmax(0,1fr)_var(--property-panel-width)]" : "grid-cols-1"}`}
          >
            <div className="relative min-h-0 overflow-hidden">
              <Suspense
                fallback={
                  <div
                    className="grid h-full place-items-center text-sm text-muted-foreground"
                    role="status"
                  >
                    <span className="flex items-center gap-2">
                      <LoadingSpinner /> Loading map…
                    </span>
                  </div>
                }
              >
                {useMapbox ? (
                  <MapboxPropertyMap
                    {...(fitMap ? { fitLabel, onFit: fitMap } : {})}
                    token={mapboxToken}
                    basemap={basemap}
                    onBasemapChange={setBasemap}
                    collection={mapboxCollection}
                    matchingParcels={matchingMarkers ? markerParcels : null}
                    overviewMarkers={overviewMarkers}
                    stageColor={stageColor}
                    estimateStatus={mapEstimateStatus}
                    parcelColors={fuelColors}
                    townLoading={!matchesPending && needsNearbyParcels && zoomedIn && !nearby.data && !nearby.isError}
                    selectedFootprint={
                      visibleSelected?.properties.footprint ??
                      (view === "point"
                        ? pointFootprint
                        : (matchedParcel ?? entryParcel)?.properties.footprint)
                    }
                    activeMatch={currentFuelMatch?.properties.footprint}
                    streetOutline={activeScope?.kind === "street" ? activeScope.geometry : undefined}
                    viewBounds={showWholeTown ? townBounds : searchFocus}
                    detailBounds={mapboxDetailBounds}
                    filterBounds={filterFocus}
                    wholeTown={showWholeTown}
                    showParcelZoom={Boolean(town && !zoomedIn && !panelOpen)}
                    focusRequest={focusRequest}
                    onViewport={onViewport}
                    onPoint={onPoint}
                    onFallback={() => setMapboxUnavailable(true)}
                  />
                ) : (
                  <MapCanvas
                    collection={collection}
                    municipalities={individualTown.data ?? noMunicipalities}
                    townOnly
                    showPropertyMarkers
                    {...(fitMap ? { fitLabel, onFit: fitMap } : {})}
                    colorPropertyMarkers={matchingMarkers}
                    markerStageColor={stageColor}
                    {...(town ? { townBoundary: town } : {})}
                    initialFocus={searchFocus}
                    fitWholeTown={showWholeTown}
                    focusTownParcels={
                      !mapTownFocus && !activeScope && !lockedResult?.collection.features.length
                    }
                    streetBasemap
                    onStreetReady={setStreetReady}
                    {...(streetReady === false && fallbackRoads.data
                      ? { roads: fallbackRoads.data }
                      : {})}
                    showParcelZoom={Boolean(town && !zoomedIn && !panelOpen)}
                    estimateStatus={mapEstimateStatus}
                    selected={visibleSelected ?? matchedParcel ?? entryParcel}
                    focus={focus}
                    scope={null}
                    {...(activeScope?.kind === "street"
                      ? { searchOutline: activeScope.geometry }
                      : {})}
                    focusRequest={focusRequest}
                    filterBounds={filterFocus}
                    activeMatch={
                      (view === "point" ? pointFootprint : undefined) ??
                      currentFuelMatch?.properties.footprint
                    }
                    panelOpen={panelOpen || Boolean(selected)}
                    townId={townId}
                    onBrowse={browseTown}
                    {...(fuelColors ? { parcelColors: fuelColors } : {})}
                    {...(colorByFuel ? { parcelFuels: mapFuels } : {})}
                    restrictToVisible={filtersActive}
                    {...(crmPreview ? { crmPreview } : {})}
                    onHoverParcel={setHoverParcel}
                    onViewport={onViewport}
                    townLoading={!matchesPending && zoomedIn && !nearby.data && !nearby.isError}
                    onPoint={onPoint}
                  />
                )}
              </Suspense>
              {mapReady && matchesPending && (
                <div
                  role="status"
                  className="pointer-events-none absolute left-1/2 top-[calc((100%_-_var(--property-map-inset))/2)] z-10 flex w-max max-w-[calc(100%-1.5rem)] -translate-x-1/2 -translate-y-1/2 items-center gap-2 rounded-xl border bg-card px-4 py-3 text-sm font-medium shadow-md"
                >
                  <LoadingSpinner />
                  <span>{`Looking for matches ${matchScope}…`}</span>
                </div>
              )}
              {searchScope === "town" && filtersActive && townMatch && !townMatch.visible && !matchesPending && (
                <div
                  className="absolute right-3 bottom-[calc(var(--property-map-inset)+5.5rem)] z-10 flex max-w-[calc(100%-1.5rem)] flex-wrap items-center gap-2 rounded-xl border bg-card px-3 py-2 text-xs shadow-sm"
                >
                  <button type="button" className="font-semibold underline" onClick={() => focusTownMatch(townMatch.point)}>
                    Go to nearest match
                  </button>
                </div>
              )}
              <details
                className="absolute bottom-[calc(var(--property-map-inset)+2rem)] left-3 z-10 max-w-[calc(100%-1.5rem)] rounded-xl border bg-card shadow-sm max-sm:bottom-[calc(var(--property-map-inset)+1.25rem)]"
              >
                <summary className="flex min-h-10 cursor-pointer list-none items-center gap-1.5 px-3 text-xs font-medium focus-visible:outline-2 focus-visible:outline-ring [&::-webkit-details-marker]:hidden">
                  <Layers className="size-3.5" aria-hidden="true" /> Legend
                  <span className="hidden text-muted-foreground sm:inline">
                    · {fuelMode ? "Heating fuel" : matchingMarkers ? "Property type" : "Building markers"}
                  </span>
                </summary>
                {overviewMarkers.features.some(({ properties }) => properties.count > 1) && (
                  <p className="border-t px-3 py-2 text-xs text-muted-foreground">
                    Select a numbered dot to zoom into its group of properties.
                  </p>
                )}
                <label className="flex items-center justify-between gap-3 border-t p-2.5 text-xs font-medium">
                  Map colors
                  <select
                    className="rounded-md border bg-card px-2 py-1"
                    value={fuelMode ? "fuel" : mapColor}
                    disabled={fuelFilterActive}
                    onChange={(event) => setMapColor(event.target.value as typeof mapColor)}
                  >
                    <option value="default">Default</option>
                    <option value="property">Property type</option>
                    <option value="fuel">Heating fuel</option>
                  </select>
                </label>
                <ul className="grid grid-cols-2 gap-x-3 gap-y-2 border-t border-border p-2.5 text-xs">
                  {(fuelMode
                    ? Object.values(FUEL_STYLES).map(({ label, color }) => [label, color] as const)
                    : Object.entries(PARCEL_COLORS)
                  ).map(([label, color]) => (
                    <li key={label} className="flex items-center gap-1.5 capitalize">
                      <span
                        aria-hidden="true"
                        className="size-2.5 shrink-0 rounded-sm"
                        style={{ background: color }}
                      />
                      {label}
                    </li>
                  ))}
                  {Object.values(PARCEL_ESTIMATE_STYLES).map(({ label, color }) => (
                    <li key={label} className="flex items-center gap-1.5">
                      <span
                        aria-hidden="true"
                        className="size-3 shrink-0 rounded-sm border-2 border-dashed"
                        style={{ borderColor: color }}
                      />
                      {label}
                    </li>
                  ))}
                  {stageColor && (
                    <li className="flex items-center gap-1.5">
                      <span
                        aria-hidden="true"
                        className="size-3 shrink-0 rounded-full border-2"
                        style={{ borderColor: stageColor }}
                      />
                      {stage === "lead" ? "Lead" : "Pre-Lead"}
                    </li>
                  )}
                  <li className="flex items-center gap-1.5">
                    <span
                      aria-hidden="true"
                      className="size-2.5 shrink-0 rounded-sm bg-[#c6f279]"
                    />
                    Selected
                  </li>
                </ul>
                <p className="max-w-xs space-y-1 border-t px-2.5 py-2 text-xs text-muted-foreground">
                  <span className="block">
                    MassGIS and municipal assessor data · Approximate parcel boundaries
                  </span>
                  <span>
                    <a className="underline" href="https://openfreemap.org/">
                      OpenFreeMap
                    </a>
                    {" · "}
                    <a className="underline" href="https://www.openmaptiles.org/">
                      © OpenMapTiles
                    </a>
                    {" · "}
                    <a className="underline" href="https://www.openstreetmap.org/copyright">
                      © OpenStreetMap contributors
                    </a>
                  </span>
                </p>
              </details>
            </div>
            <aside
              id={resultsId}
              ref={resultsPanel}
              hidden={!panelOpen && !selected}
              className={`${panelOpen || selected ? "flex" : "hidden"} absolute inset-x-0 bottom-0 z-30 h-[var(--property-sheet-height)] min-h-0 flex-col overflow-hidden rounded-t-2xl border-t border-border bg-card shadow-xl lg:static lg:z-10 lg:h-auto lg:rounded-none lg:border-l lg:border-t-0 lg:shadow-none`}
              aria-label="Property details and results"
              onKeyDown={(event) => {
                if (
                  event.key === "Escape" &&
                  !event.defaultPrevented &&
                  event.currentTarget.contains(event.target as Node)
                )
                  closeResults();
              }}
            >
              {p && selected && (
                <header className="shrink-0 space-y-2 border-b border-border px-4 pb-3 pt-2 sm:px-5">
                  <div className="flex items-center justify-between gap-2">
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => {
                        setAutoSelect(false);
                        setSelected(null);
                        setSelectedSaved(null);
                        if (view === "point") setView("area");
                        window.requestAnimationFrame(restoreResultFocus);
                      }}
                    >
                      <ChevronLeft className="size-4" aria-hidden="true" />
                      Results
                    </Button>
                    <Button
                      size="icon"
                      variant="ghost"
                      aria-label="Close property details"
                      onClick={closeResults}
                    >
                      <X className="size-4" aria-hidden="true" />
                    </Button>
                  </div>
                  <div>
                    <h2
                      ref={detailHeading}
                      tabIndex={-1}
                      className="break-words font-display text-xl font-semibold leading-tight sm:text-2xl"
                    >
                      {p.address ? mapLabel(p.address) : "Address not recorded"}
                    </h2>
                    <p className="mt-0.5 text-xs text-muted-foreground">
                      {mapLabel(p.town.trim())}, MA {p.zip} · {p.useDescription || p.useCode || "Unclassified"}
                    </p>
                  </div>
                </header>
              )}
              {p && selected ? (
                <div
                  key={p.key ?? p.objectId}
                  className="min-h-0 flex-1 space-y-3 overflow-y-auto overscroll-contain px-4 py-3 pb-6 sm:px-5"
                >
                  <AssignExplorerHousehold
                    property={p}
                    basket={assignmentBasket}
                    setBasket={setAssignmentBasket}
                    saveAction={currentSaved || canSave ? (
                      <div className="flex flex-wrap items-center gap-2">
                        {currentSaved ? (
                          <span className="inline-flex min-h-11 items-center gap-1.5 px-1 text-sm font-medium">
                            <Check className="size-4 text-emerald-600" aria-hidden="true" />
                            Saved prospect
                          </span>
                        ) : canSave && (
                          <Button
                            size="sm"
                            variant={isAdmin && p.category === "residential" ? "outline" : "default"}
                            className="min-h-11 gap-1.5"
                            disabled={
                              !p.key ||
                              saveMutation.isPending ||
                              selectedProspect.data?.unavailable ||
                              selectedProspect.isError ||
                              selectedProspect.isPending ||
                              selectedProspect.isFetching
                            }
                            onClick={() => saveMutation.mutate(selected)}
                          >
                            <PendingLabel
                              pending={
                                saveMutation.isPending ||
                                (Boolean(p.key) && selectedProspect.isFetching)
                              }
                              label={
                                saveMutation.isPending ? "Saving prospect…" : "Checking saved status…"
                              }
                            >
                              <Bookmark className="size-3.5" aria-hidden="true" /> Save prospect
                            </PendingLabel>
                          </Button>
                        )}
                      </div>
                    ) : null}
                  />
                  {!p.key && (
                    <p className="text-xs text-muted-foreground">
                      Saving requires a complete assessment ID.
                    </p>
                  )}
                  {canSave && selectedProspect.data?.unavailable && (
                    <p className="rounded-xl bg-muted p-3 text-xs text-muted-foreground">
                      Saving properties has not been enabled for this workspace yet.
                    </p>
                  )}
                  {canSave && selectedProspect.isError && (
                    <div role="status" className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                      <span>Could not check this property’s saved status.</span>
                      <Button type="button" size="sm" variant="outline"
                        onClick={() => void selectedProspect.refetch()}>
                        Retry
                      </Button>
                    </div>
                  )}
                  <section aria-labelledby={`${resultsId}-property-details`} className="rounded-xl border border-border bg-muted/25">
                    <header className="border-b border-border px-3.5 py-3">
                      <h3 id={`${resultsId}-property-details`} className="text-sm font-semibold">
                        Property details
                      </h3>
                    </header>
                    <dl className="grid grid-cols-2 gap-x-4 gap-y-3 px-3.5 py-3 text-sm">
                      <Detail label="Year built" value={p.yearBuilt && p.yearBuilt > 0 ? String(p.yearBuilt) : "Not recorded"} />
                      <Detail label="Residential area" value={p.residentialArea && p.residentialArea > 0 ? `${number(p.residentialArea)} sq ft` : "Not recorded"} />
                      <Detail label="Heating system" value={
                        prepared?.heatingType ??
                        savedFuel?.heating_type ??
                        (selectedAssessor.data ? assessorHeatingType(selectedAssessor.data) : null) ??
                        (savedSelection.isFetching ? "Checking…" : "Not recorded")
                      } />
                      <Detail label="Heating fuel" value={parcelFuelLabel(
                        prepared?.fuel ?? savedFuel?.fuel,
                        {
                          unavailable: !prepared && (fuelState.unavailable || fuel.selectedFuelUnavailable),
                          pending: !prepared && (savedSelection.isFetching || fuelState.pending || fuel.selectedFuelPending),
                        },
                      )} />
                    </dl>
                    <dl className="grid grid-cols-2 gap-x-4 gap-y-3 border-t border-border px-3.5 py-3 text-sm">
                      <Detail label={`Total assessed value${p.fiscalYear ? ` · FY ${p.fiscalYear}` : ""}`}
                        value={p.assessedValue == null ? "Not recorded" : money(p.assessedValue)} />
                      <Detail label="Recorded owner" value={p.owner?.trim() || "Not recorded"} />
                      <Detail label="Owner mailing address" value={p.mailingAddress?.trim() || "Not recorded"} wide />
                    </dl>
                    {savedSelection.isError && (
                      <p role="status" className="border-t border-border px-3.5 py-2 text-xs text-muted-foreground">
                        Additional assessment details could not load.{" "}
                        <button type="button" className="font-medium underline" onClick={() => void savedSelection.refetch()}>
                          Retry
                        </button>
                      </p>
                    )}
                  </section>
                  {propertyLocation && <div className="flex flex-wrap items-center gap-1">
                    {propertyLocation && (
                      <>
                        <Button asChild size="sm" variant="ghost" className="min-h-11 px-2 shadow-none">
                          <a
                            href={`https://www.google.com/maps/search/?${new URLSearchParams({
                              api: "1",
                              query:
                                p.address && p.town
                                  ? `${p.address}, ${p.town}, MA ${p.zip}`.trim()
                                  : propertyLocation,
                            })}`}
                            target="_blank"
                            rel="noreferrer"
                            aria-label="Open map view in Google Maps"
                          >
                            <MapIcon aria-hidden="true" /> Map view{" "}
                            <ExternalLink aria-hidden="true" />
                          </a>
                        </Button>
                        <Button asChild size="sm" variant="ghost" className="min-h-11 px-2 shadow-none">
                          <a
                            href={`https://www.google.com/maps/@?${new URLSearchParams({
                              api: "1",
                              map_action: "pano",
                              viewpoint: propertyLocation,
                            })}`}
                            target="_blank"
                            rel="noreferrer"
                            aria-label="Open Street View in Google Maps"
                          >
                            <Camera aria-hidden="true" /> Street View{" "}
                            <ExternalLink aria-hidden="true" />
                          </a>
                        </Button>
                      </>
                    )}
                  </div>}
                  {mobileMapActions}
                  {currentSaved && (
                    <details className="rounded-xl border border-border px-3">
                      <summary className="min-h-11 cursor-pointer py-3 text-sm font-semibold">Saved prospect options</summary>
                      <div className="space-y-3 pb-3">
                      {currentSaved.lead_id ? (
                        <Button variant="outline" size="sm" asChild>
                          <Link to="/leads/$leadId" params={{ leadId: currentSaved.lead_id }}>
                            Open CRM lead
                            <ExternalLink className="ml-2 size-3" />
                          </Link>
                        </Button>
                      ) : (
                        <p className="text-xs text-muted-foreground">
                          No contact linked. Public parcel data does not include owner phone or
                          email.
                        </p>
                      )}
                      {canSave && hasPermission("leads.edit") && (
                        <LeadLinker
                          key={currentSaved.id}
                          prospect={currentSaved}
                          orgId={orgId}
                          onLinked={() => {
                            setSelectedSaved(null);
                            void client.invalidateQueries({
                              queryKey: ["property-prospects", orgId],
                            });
                            void client.invalidateQueries({
                              queryKey: ["property-assignments", orgId],
                            });
                          }}
                        />
                      )}
                      {canSave &&
                        (confirmRemove ? (
                          <div className="space-y-2">
                            <p className="text-xs">
                              Remove from saved prospects? Linked CRM leads will be kept.
                            </p>
                            <div className="flex gap-2">
                              <Button
                                size="sm"
                                variant="destructive"
                                disabled={removeMutation.isPending}
                                onClick={() => removeMutation.mutate(currentSaved.id)}
                              >
                                <PendingLabel pending={removeMutation.isPending} label="Removing…">
                                  Remove
                                </PendingLabel>
                              </Button>
                              <Button
                                size="sm"
                                variant="ghost"
                                onClick={() => setConfirmRemove(false)}
                              >
                                Cancel
                              </Button>
                            </div>
                          </div>
                        ) : (
                          <Button
                            size="sm"
                            variant="ghost"
                            className="text-muted-foreground"
                            onClick={() => setConfirmRemove(true)}
                          >
                            Remove saved property
                          </Button>
                        ))}
                      </div>
                    </details>
                  )}
                  <a
                    href="https://www.mass.gov/info-details/massgis-data-property-tax-parcels"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-xs text-muted-foreground underline"
                  >
                    About the source data
                    <ExternalLink className="size-3" />
                  </a>
                </div>
              ) : (
                <>
                  <div className="shrink-0 border-b border-border px-4 pb-3 pt-2 sm:px-5">
                    <Button
                      size="sm"
                      variant="ghost"
                      className="float-right ml-2 min-h-10 min-w-10"
                      aria-label="Hide results panel"
                      onClick={closeResults}
                    >
                      <X className="size-4" />
                    </Button>
                    <h2
                      ref={resultsHeading}
                      tabIndex={-1}
                      className="flex items-center gap-2 rounded text-base font-semibold"
                    >
                      <List className="size-4 shrink-0" aria-hidden="true" />
                      {view === "saved"
                        ? "Saved properties"
                        : view === "search"
                          ? "Search results"
                          : view === "point"
                            ? "Assessments at this location"
                            : lockedResult?.scope
                              ? "Search properties"
                              : "Properties in view"}
                      {showResultsCount && !(view === "area" && searchScope === "area") && (
                        <span
                          className="rounded-full bg-muted px-2 py-0.5 text-xs font-medium tabular-nums text-muted-foreground"
                          role="status"
                        >
                          {resultsCount.toLocaleString()}
                          <span className="sr-only">
                            {" "}
                            {countLabel(resultsCount, "property", "properties")}
                          </span>
                        </span>
                      )}
                    </h2>
                    <p className="mt-1 text-xs text-muted-foreground">
                      {view === "point" && listPending
                        ? "Looking up property assessments…"
                        : view === "point" && features.length > 1
                          ? "Select the assessment for the property or unit you want to open."
                        : view === "saved"
                          ? filtersActive
                            ? "Showing matches on this page."
                            : "Open a saved property to continue."
                            : "Choose a property below or select a dot on the map."}
                    </p>
                    {view === "search" && !lockedResult?.scope && (
                      <Button variant="ghost" size="sm" className="mt-2" onClick={clearSearch}>
                        <X className="mr-1 size-3" />
                        Clear search
                      </Button>
                    )}
                  </div>
                  <div className="flex-1 overflow-y-auto max-lg:pb-20">
                    {(contextActions || fuelNavigation) && (
                      <div className="px-3 pt-2 lg:hidden">{mobileMapActions}</div>
                    )}
                    {view === "saved" && pendingSaved && (
                      <div className="space-y-2 border-b bg-muted/35 px-4 py-3 text-sm">
                        <p role="status">Search for this property to switch towns.</p>
                        <div className="flex flex-wrap gap-2">
                          <Button
                            ref={confirmSavedButton}
                            size="sm"
                            onClick={() => {
                              const property = pendingSaved.snapshot.properties;
                              const text = `${property.address}, ${property.town}`;
                              setTerm(text);
                              void searchProperties(text, { text, magicKey: "monthly-parcels:saved" });
                            }}
                          >
                            Search this address
                          </Button>
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => {
                              setPendingSaved(null);
                              window.requestAnimationFrame(restoreResultFocus);
                            }}
                          >
                            Cancel
                          </Button>
                        </div>
                      </div>
                    )}
                    {fuelStatus && <div className="mx-3 mt-3">{fuelStatus}</div>}
                    {view === "saved" && saved.data?.unavailable && (
                      <p className="m-2 rounded-lg bg-muted p-2 text-[11px] text-muted-foreground">
                        Saving prospects is not enabled for this workspace yet.
                      </p>
                    )}
                    {(listPending || automaticMatch) && (
                      <p
                        role="status"
                        className="flex items-center gap-2 p-5 text-sm text-muted-foreground"
                      >
                        <LoadingSpinner />
                        {automaticMatch
                          ? "Opening property…"
                          : view === "saved"
                            ? "Loading saved properties…"
                            : "Loading properties…"}
                      </p>
                    )}
                    {listError && (
                      <div role="alert" className="space-y-3 p-5 text-xs">
                        <p>
                          {view === "saved"
                            ? "Saved properties could not be loaded."
                            : results.error?.message}
                        </p>
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => {
                            void (view === "saved" ? saved.refetch() : results.refetch());
                          }}
                        >
                          Try again
                        </Button>
                      </div>
                    )}
                    {(view === "point" || view === "search") && results.data?.truncated && (
                      <p className="m-4 rounded-xl bg-muted p-3 text-xs">
                        Showing a limited set of records. Zoom in or narrow your search to see all
                        matches.
                      </p>
                    )}
                    {view !== "saved" && listNotice && (
                      <p className="m-2 rounded-lg bg-muted p-2 text-[11px] text-muted-foreground">
                        {listNotice}
                      </p>
                    )}
                    {crm.error && (
                      <p className="p-5 text-sm text-muted-foreground">
                        CRM filter results are unavailable. Reopen Filters to change the selection.
                      </p>
                    )}
                    {listPending ||
                    listError ||
                    crm.error ||
                    automaticMatch ||
                    (activeFuels.length > 0 && !fuelDataAvailable) ? null : view === "area" &&
                      !zoomedIn &&
                      !showAreaMatches ? (
                      <div className="p-6 text-center text-sm text-muted-foreground">
                        <MapPin className="mx-auto mb-3 size-8 opacity-50" />
                        {townMatch ? (
                          <>
                            <p>Zoom in to see individual properties {matchScope}.</p>
                            <Button
                              size="sm"
                              variant="outline"
                              className="mt-3"
                              onClick={() => focusTownMatch(townMatch.point)}
                            >
                              {filtersActive ? "Go to a matching property" : "Zoom to properties"}
                            </Button>
                          </>
                        ) : searchScope === "area" && !matchesPending
                          ? completeCoverage
                            ? "No properties match in this area."
                            : "The match count for this area is incomplete. Zoom in for local results."
                          : town
                          ? "Select a parcel on the map for its household record, or zoom in to list the neighborhood."
                          : "Choose a town, zoom into a neighborhood, or search by address."}
                      </div>
                    ) : features.length === 0 ? (
                      <p className="p-5 text-sm text-muted-foreground">
                        {view === "area" && searchScope === "area"
                          ? matchesPending
                            ? "Looking for matches in this area…"
                            : completeCoverage
                              ? "No properties match in this area."
                              : "The match count for this area is incomplete."
                          : crmActive
                          ? "No properties match the CRM filters in these results."
                          : activeFuels.length
                            ? "No recorded matches in these results. Try including Unknown or clear the fuel filter."
                            : view === "saved"
                              ? saved.data?.total && filtersActive
                                ? "No saved properties on this page match the filters."
                                : "No saved properties yet. Select a parcel to start your shortlist."
                              : view === "point" && useMapbox
                                ? "No assessment matched this building. Try another dot or search by street address."
                                : lockedResult?.scope
                                  ? lockedResult.collection.features.length
                                    ? "No properties in the locked area match this filter or selected point."
                                    : "No matching property records were returned for this street. The boundary follows its mapped road geometry."
                                  : "No parcel records found. Check the full street address and town, or try a nearby location."}
                      </p>
                    ) : (
                      features.slice(0, visibleResultCount).map((feature) => {
                        const estimate = mapEstimateStatus[feature.properties.footprint];
                        const recordedFuel = fuel.rows.get(feature.properties.key ?? "")?.fuel;
                        return (
                          <button
                            key={feature.properties.objectId}
                            type="button"
                            data-parcel-result={feature.properties.objectId}
                            className="group flex w-full gap-3 border-b border-border px-4 py-3 text-left transition-colors hover:bg-muted/60 focus-visible:bg-muted focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
                            onClick={() => {
                              lastResult.current = feature.properties.objectId;
                              choose(
                                feature,
                                view === "saved"
                                  ? saved.data?.prospects.find(
                                      (s) => s.parcel_key === feature.properties.key,
                                    )
                                  : undefined,
                              );
                            }}
                          >
                            <span
                              className="mt-1 size-2.5 shrink-0 rounded-full"
                              style={{
                                background: colorByFuel
                                  ? FUEL_STYLES[recordedFuel ?? "unknown"].color
                                  : PARCEL_COLORS[feature.properties.category],
                              }}
                            />
                            <span className="min-w-0 flex-1">
                              <span className="block text-sm font-semibold">
                                {feature.properties.address ||
                                  feature.properties.mapId ||
                                  "Unaddressed parcel"}
                              </span>
                              <span className="mt-0.5 block text-xs text-muted-foreground">
                                {feature.properties.town} ·{" "}
                                {feature.properties.useDescription ||
                                  feature.properties.useCode ||
                                  "Unclassified"}
                              </span>
                              <span className="mt-1 block text-[11px] text-muted-foreground">
                                {feature.properties.propertyId || feature.properties.locId} ·{" "}
                                {money(feature.properties.assessedValue)}
                              </span>
                              {fuelMode && (
                                <span className="mt-1 block text-xs font-medium">
                                  {parcelFuelLabel(recordedFuel, {
                                    ...fuelState,
                                    unavailable: !feature.properties.key || fuelState.unavailable,
                                  })}
                                </span>
                              )}
                              {estimate && (
                                <span className="mt-1.5 inline-flex rounded-full bg-muted px-2 py-0.5 text-[11px] font-medium">
                                  {PARCEL_ESTIMATE_STYLES[estimate].label}
                                </span>
                              )}
                            </span>
                          </button>
                        );
                      })
                    )}
                    {!listPending &&
                      !listError &&
                      !automaticMatch &&
                      !crm.error &&
                      features.length > visibleResultCount && (
                        <div className="p-3">
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={() =>
                              setVisibleResultCount((count) => count + RESULT_PAGE_SIZE)
                            }
                          >
                            Show more properties
                          </Button>
                        </div>
                      )}
                  </div>
                  {view === "saved" && (saved.data?.total ?? 0) > 50 && (
                    <div className="flex items-center justify-between border-t border-border p-3 text-xs">
                      <Button
                        size="sm"
                        variant="ghost"
                        disabled={savedPage === 1}
                        onClick={() => setSavedPage((n) => n - 1)}
                      >
                        Previous
                      </Button>
                      <span>Page {savedPage}</span>
                      <Button
                        size="sm"
                        variant="ghost"
                        disabled={savedPage * 50 >= (saved.data?.total ?? 0)}
                        onClick={() => setSavedPage((n) => n + 1)}
                      >
                        Next
                      </Button>
                    </div>
                  )}
                </>
              )}
            </aside>
          </div>
        )}
      </section>
      {estimateStatus.isError && (
        <p role="alert" className="text-xs text-muted-foreground">
          Estimate indicators could not load.{" "}
          <button className="underline" onClick={() => void estimateStatus.refetch()}>
            Retry indicators
          </button>
        </p>
      )}
    </div>
  );
}

function Detail({ label, value, wide }: { label: string; value: string; wide?: boolean }) {
  return (
    <div className={wide ? "col-span-2" : ""}>
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="mt-1 break-words font-medium">{value}</dd>
    </div>
  );
}
