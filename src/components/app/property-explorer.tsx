import { MapUnavailable, ParcelMapCredits } from "./parcel-map-credits";
import { gridMarkers } from "@/lib/statewide-overview";
import {
  useViewportTowns,
  useBorderParcels,
  useBorderMarkers,
} from "./property-explorer/use-viewport-towns";
import { clipArea, townSearchCoverage } from "@/lib/visible-towns";
import { useAssignedQueue } from "./property-explorer/use-assigned-queue";
import { useParcelOwners } from "./use-parcel-owners";
import { useTeamLocations } from "./property-explorer/live-locations";
import type { MapBounds } from "@/lib/parcel-map-view";
import { isTownSearchInput } from "@/lib/parcel-search-input";
import { userErrorMessage } from "@/lib/user-error";
import { booleanPointInPolygon } from "@turf/boolean-point-in-polygon";
import { LOWELL_PARCEL_TOWN_ID, PARCEL_PILOT_TOWNS } from "@/lib/parcel-town-snapshot";
import { ExplorerPropertyFilters } from "./explorer-fuel-filters";
import { MobileMapSheetHandle } from "./property-explorer/mobile-map-sheet";
import {
  finishMobileMapSheetMotion,
  useMobileMapSheetPresence,
} from "./property-explorer/mobile-map-sheet-motion";
import { useExplorerFuel } from "./use-explorer-fuel";
import { useExplorerCrmFilter } from "./use-explorer-crm-filter";
import { useNearbyParcels } from "./use-nearby-parcels";
import { useOrgMembers } from "@/components/app/use-org-members";
import { MAP_FILTER_LIMIT, type ParcelCrmStage } from "@/lib/parcel-crm-filter";
import { householdAssignmentEligibility } from "@/lib/properties/household";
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
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { AssignStreet } from "./assign-street";
import { FuelIcon } from "./fuel-icon";
import {
  AssignHouseholds,
  AssignExplorerHousehold,
  HouseholdRecordActions,
  HouseholdStatus,
  type AssignmentSelection,
} from "./household-sales";
import { AssignmentNavigator } from "./assignment-navigator";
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
  ChevronDown,
  ChevronLeft,
  ClipboardList,
  ExternalLink,
  Flame,
  Home,
  Lasso,
  LocateFixed,
  Layers,
  List,
  MapPin,
  Map as MapIcon,
  MousePointerClick,
  Navigation,
  Search,
  X,
  Maximize2,
  Minimize2,
} from "lucide-react";
import { toast } from "sonner";
import {
  queryParcels,
  getExactPropertyParcel,
  getSavedAssessmentParcel,
  getPropertyCardTowns,
  getParcelMunicipalities,
  listPropertyProspects,
  savePropertyProspect,
  removePropertyProspect,
  getPropertyProspect,
  suggestParcelAddresses,
} from "@/lib/parcels.functions";
import { getEstimateMapStatus } from "@/lib/household-estimates.functions";
import type { AssessorResult } from "@/lib/assessor";
import { useField } from "./property-explorer/use-field";
import { DoorPanel, FieldBar } from "./property-explorer/canvassing";
import {
  HOUSEHOLD_MAP_STATUS,
  householdLabels,
  householdMarker,
  type HouseholdMarker,
} from "@/lib/household-sales";
import { StatusIcon, StatusLabel } from "./property-explorer/status-marker";
import {
  getParcelListSummary,
  getPropertyAssignments,
  getTownHouseholdStatuses,
  getTownMapMatches,
  getStatewideOverview,
} from "@/lib/household-sales.functions";
import { ProfileAvatar } from "@/components/app/profile-avatar";
import { cn } from "@/lib/utils";
import type {
  ParcelHoverLocation,
  ParcelHoverTarget,
} from "./property-explorer/parcel-hover-details";
import { mapboxHoverParcel } from "./property-explorer/mapbox-property-map-data";
import {
  isResidentialParcel,
  residentialAddressNotice,
  residentialExplorerResult,
} from "./property-explorer/residential";
import {
  collectTownMapMatches,
  groupTownMapPoints,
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
  type ParcelCollection,
  type ParcelFeature,
  type ParcelProperties,
  type ParcelQuery,
  type PropertyProspect,
  type ParcelResult,
} from "@/lib/parcels";
import { useWorkspace } from "@/components/app/workspace";
import { Button } from "@/components/ui/button";
import { LeadLinker } from "./property-explorer/lead-linker";
import { Label } from "@/components/ui/label";
import { ParcelAddressSearch } from "./parcel-address-search";
import { useSyncAssessorFuel } from "@/components/app/use-sync-assessor-fuel";
import { useParcelAssessor } from "./use-parcel-assessor";
import { countLabel } from "@/lib/count-label";
import { mapBoundsCenter, mapGeometryBounds, mapLabel } from "@/lib/parcel-map-view";
import {
  initialParcelBounds,
  explorerStart,
  rememberExplorerArea,
  loadMapboxMap,
  mapboxToken,
  municipalityOptions,
  parcelSearchOptions,
  townNeighborhoodBounds,
} from "./property-explorer/startup";
const MapboxPropertyMap = lazy(() =>
  loadMapboxMap().catch(() => ({
    default: () => <MapUnavailable retry={() => window.location.reload()} />,
  })),
);
const RESULT_PAGE_SIZE = 50;
const category = "residential";
const noEstimates: Record<string, "estimated" | "updated"> = {};
const emptyMarkers: TownMapMarkers = { type: "FeatureCollection", features: [] };
const empty: ParcelCollection = { type: "FeatureCollection", features: [] };
const currencyFormat = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
  maximumFractionDigits: 0,
});
const money = (v: number | null | undefined) =>
  v == null ? "Not recorded" : currencyFormat.format(v);
const number = (v: number | null | undefined) =>
  v == null ? "Not recorded" : v.toLocaleString("en-US");

export default function PropertyExplorer({
  navigation,
  destinationId,
}: {
  navigation: ReactNode;
  destinationId?: string | undefined;
}) {
  const { activeOrg, hasPermission, isAdmin, session } = useWorkspace();
  const [mobileSearchOpen, setMobileSearchOpen] = useState(false);
  const [assignmentBasket, setAssignmentBasket] = useState<AssignmentSelection[]>([]);
  const [mapSelecting, setMapSelecting] = useState(false);
  const [lasso, setLasso] = useState(false);
  const orgId = activeOrg.org_id;
  const [personal, setPersonal] = useState(Boolean(destinationId));
  const management = isAdmin && !personal;
  const fieldAccess = !management && (isAdmin || activeOrg.role === "sales");
  const requestedStop = useRef(destinationId);
  const members = useOrgMembers(orgId, management && hasPermission("team.view"));
  const team = useTeamLocations(
    orgId,
    session.userId,
    management && ["admin", "super_admin"].includes(activeOrg.custom_role ?? activeOrg.role),
    members.data,
    () => {
      if (panelOpen || selected) dismissResults();
    },
  );
  const [followLng, followLat] = team.follow ?? [];
  const homeBounds = useMemo(
    () => (team.homeFocus ? parcelBounds(team.homeFocus) : null),
    [team.homeFocus],
  );
  const trackingCollection = useMemo(
    () => ({ type: "FeatureCollection" as const, features: team.parcels }),
    [team.parcels],
  );
  const followBounds = useMemo<MapBounds | null>(() => {
    if (team.followPaused) return null;
    if (team.routeFocus && team.route?.coordinates.length) {
      const lngs = team.route.coordinates.map(([lng]) => lng);
      const lats = team.route.coordinates.map(([, lat]) => lat);
      return [Math.min(...lngs), Math.min(...lats), Math.max(...lngs), Math.max(...lats)];
    }
    if (team.overview && team.enabled && team.locations.length) {
      const lngs = team.locations.map((l) => l.point[0]);
      const lats = team.locations.map((l) => l.point[1]);
      return [Math.min(...lngs), Math.min(...lats), Math.max(...lngs), Math.max(...lats)];
    }
    return followLng === undefined || followLat === undefined
      ? null
      : [followLng, followLat, followLng, followLat];
    // Reapply bounds even when the rep has not moved since the last center request.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    followLng,
    followLat,
    team.centerRequest,
    team.overview,
    team.enabled,
    team.locations,
    team.route,
    team.routeFocus,
    team.followPaused,
  ]);
  const queue = useAssignedQueue(orgId, session.userId, !management && hasPermission("inbox.view"));
  const field = useField(
    orgId,
    session.userId,
    hasPermission("inbox.view"),
    queue.data?.records,
    queue.data?.parcels,
  );
  const navigationBounds = useMemo<MapBounds | null>(() => {
    if (!field.active || field.cameraMode === "free") return null;
    if (field.cameraMode === "route" && field.route.data) {
      const points = field.route.data.coordinates;
      const lngs = points.map(([lng]) => lng);
      const lats = points.map(([, lat]) => lat);
      return [Math.min(...lngs), Math.min(...lats), Math.max(...lngs), Math.max(...lats)];
    }
    return field.position ? [...field.position, ...field.position] : null;
    // A manual recenter must work even when the GPS coordinates are unchanged.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [field.active, field.cameraMode, field.position, field.route.data, field.cameraRequest]);
  const [activeAssignment, setActiveAssignment] = useState<string | null>(null);
  const openedQueue = useRef(false);
  const assignmentIndex = useRef(0);
  const canViewLeads = hasPermission("leads.view");
  const [start] = useState(() => explorerStart(orgId, session.userId));
  const [townId, setTownId] = useState<number | null>(start.townId);
  const [mapboxUnavailable, setMapboxUnavailable] = useState(false);
  const [basemap, setBasemap] = useState<"streets" | "satellite">("satellite");
  const useMapbox = Boolean(mapboxToken) && !mapboxUnavailable;
  useEffect(() => {
    if (useMapbox) void loadMapboxMap().catch(() => setMapboxUnavailable(true));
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

  const [ownerFilter, setOwnerFilter] = useState("all");
  const [stageFilter, setStageFilter] = useState<ParcelCrmStage>("all");
  const owner = management ? ownerFilter : "mine";
  const stage = !canViewLeads && stageFilter === "lead" ? "all" : stageFilter;
  const crmActive = owner !== "all" || stage !== "all";
  const canSave = hasPermission("inbox.qualify");
  const fetchParcels = useServerFn(queryParcels);
  const suggestAddress = useServerFn(suggestParcelAddresses);
  const fetchMunicipalities = useServerFn(getParcelMunicipalities);
  const fetchSaved = useServerFn(listPropertyProspects);
  const save = useServerFn(savePropertyProspect);
  const remove = useServerFn(removePropertyProspect);
  const fetchProspect = useServerFn(getPropertyProspect);
  const getSavedAssessment = useServerFn(getSavedAssessmentParcel);
  const client = useQueryClient();
  const fetchEstimateStatus = useServerFn(getEstimateMapStatus);
  const fetchAssignments = useServerFn(getPropertyAssignments);
  const fetchParcelListSummary = useServerFn(getParcelListSummary);
  const [hoverTarget, setHoverParcel] = useState<ParcelHoverTarget | ParcelHoverLocation | null>(
    null,
  );
  const [panelOpen, setPanelOpen] = useState(false);
  const [mapColor, setMapColor] = useState<"default" | "fuel">("default");
  const colorByFuel = mapColor === "fuel";
  const [activeFuels, setActiveFuels] = useState<ParcelFuel[]>([]);
  const [visibleResultCount, setVisibleResultCount] = useState(RESULT_PAGE_SIZE);
  const fuelFilterActive = activeFuels.length > 0;
  const localFiltersActive = fuelFilterActive;
  const townFiltersActive = localFiltersActive || crmActive;
  const fuelMode = colorByFuel || fuelFilterActive;
  const resultsToggle = useRef<HTMLButtonElement>(null);
  const savedToggle = useRef<HTMLButtonElement>(null);
  const mobileResultsToggle = useRef<HTMLButtonElement>(null);
  const mobileSavedToggle = useRef<HTMLButtonElement>(null);
  const searchForm = useRef<HTMLFormElement>(null);
  const mapLegend = useRef<HTMLDetailsElement>(null);
  const dismissMapLegend = (legend: HTMLDetailsElement) => {
    if (!legend.open || legend.dataset["mapSheetState"] === "closing") return;
    const finish = () => {
      legend.open = false;
      delete legend.dataset["mapSheetState"];
      legend.querySelector("summary")?.focus({ preventScroll: true });
    };
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) finish();
    else {
      legend.dataset["mapSheetState"] = "closing";
      window.setTimeout(finish, 200);
    }
  };
  useEffect(() => {
    if (team.open && window.matchMedia("(max-width: 639px)").matches && mapLegend.current)
      mapLegend.current.open = false;
  }, [team.open]);
  useEffect(() => {
    if (!mobileSearchOpen) return;
    const closeOutside = (event: PointerEvent) => {
      if (event.target instanceof Node && !searchForm.current?.contains(event.target))
        setMobileSearchOpen(false);
    };
    document.addEventListener("pointerdown", closeOutside);
    return () => document.removeEventListener("pointerdown", closeOutside);
  }, [mobileSearchOpen]);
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
  const beforeTracking = useRef<MapBounds | null>(null);
  const trackingWasEnabled = useRef(false);
  const [restoredBounds, setRestoredBounds] = useState<MapBounds | null>(null);
  useEffect(() => {
    if (team.enabled && !trackingWasEnabled.current) {
      beforeTracking.current = viewport?.bounds ?? null;
      setRestoredBounds(null);
    }
    if (!team.enabled && trackingWasEnabled.current) setRestoredBounds(beforeTracking.current);
    trackingWasEnabled.current = team.enabled;
  }, [team.enabled, viewport]);
  const privateViewport = useRef<typeof viewport>(null);
  useEffect(() => {
    if (field.active) privateViewport.current = viewport;
    if (
      !field.active &&
      viewport !== privateViewport.current &&
      town &&
      viewport &&
      viewport.zoom >= PARCEL_MIN_ZOOM &&
      !viewport.filterFit
    ) {
      rememberExplorerArea(orgId, session.userId, town, viewport.bounds);
    }
  }, [orgId, session.userId, town, viewport, field.active]);
  const boundaries = individualTown;
  const boundariesError = !town && boundaries.isError;
  const townBounds = useMemo(() => (town ? mapGeometryBounds(town.geometry) : null), [town]);
  const townNeighborhood = useMemo(() => (town ? townNeighborhoodBounds(town) : null), [town]);
  const viewportCenter = useMemo(
    () => (viewport ? mapBoundsCenter(viewport.bounds) : null),
    [viewport],
  );
  const [searchedTownId, setSearchedTownId] = useState<number | null>(null);
  const lockedTownId = management && searchedTownId === townId ? searchedTownId : null;
  const outsideCenter = useMemo<[number, number] | undefined>(() => {
    if (lockedTownId || !viewportCenter || !town || booleanPointInPolygon(viewportCenter, town))
      return undefined;
    return [Number(viewportCenter[0].toFixed(3)), Number(viewportCenter[1].toFixed(3))];
  }, [viewportCenter, town, lockedTownId]);
  const [searchQuery, setSearchQuery] = useState<ParcelQuery | null>(null);
  const [searchPropertyTown, setSearchPropertyTown] = useState<number | null>(null);
  const [point, setPoint] = useState<ParcelQuery | null>(null);
  const [pointTownHint, setPointTownHint] = useState<typeof LOWELL_PARCEL_TOWN_ID>();
  const [pointFootprint, setPointFootprint] = useState<string>();
  const [mobileHouseholdFocus, setMobileHouseholdFocus] = useState<{
    footprint: string;
    position: [number, number];
  } | null>(null);
  const [term, setTerm] = useState("");
  const [pickedAddress, setPickedAddress] = useState<AddressSuggestion | null>(null);
  const [searchRevision, setSearchRevision] = useState(0);
  const [view, setView] = useState<"area" | "search" | "saved" | "point">("area");
  const [selected, setSelected] = useState<ParcelFeature | null>(null);
  const [mobileMarkerEntry, setMobileMarkerEntry] = useState(false);
  const [retryingMap, setRetryingMap] = useState(false);
  const [scopeFeedback, setScopeFeedback] = useState("");
  const scopeFeedbackTimer = useRef<number>(undefined);
  useEffect(() => () => window.clearTimeout(scopeFeedbackTimer.current), []);
  const [autoSelect, setAutoSelect] = useState(false);
  const [focus, setFocus] = useState<ParcelFeature | null>(null);
  const [savedPage, setSavedPage] = useState(1);
  const [returnToSaved, setReturnToSaved] = useState(false);
  const [detailOrigin, setDetailOrigin] = useState<"map" | "results" | "navigation">("map");
  const [selectedSaved, setSelectedSaved] = useState<PropertyProspect | null>(null);
  const [lockedResult, setLockedResult] = useState<ParcelResult | null>(null);
  const [mapTownFocus, setMapTownFocus] = useState<[number, number, number, number] | null>(
    start.focus,
  );
  const activeScope = lockedResult?.scope ?? null;
  const streetSearchActive = view === "search" && activeScope?.kind === "street";
  const searchFocus = useMemo(
    () =>
      lockedResult?.scope?.bounds ??
      (lockedResult ? parcelCollectionBounds(lockedResult.collection) : null) ??
      mapTownFocus ??
      townNeighborhood,
    [lockedResult, mapTownFocus, townNeighborhood],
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
    townId === start.townId && mapTownFocus === start.focus && !showWholeTown;
  const initialBounds = useMemo(() => initialParcelBounds(start.focus), [start]);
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
  const snapshotHint = useCallback(
    (longitude: number, latitude: number) => {
      if (!useMapbox) return undefined;
      const lowell =
        town?.properties.id === LOWELL_PARCEL_TOWN_ID
          ? town
          : client
              .getQueryData<Awaited<ReturnType<typeof getParcelMunicipalities>>>([
                "parcel-municipality",
                orgId,
                LOWELL_PARCEL_TOWN_ID,
              ])
              ?.find(({ properties }) => properties.id === LOWELL_PARCEL_TOWN_ID);
      return lowell && booleanPointInPolygon([longitude, latitude], lowell)
        ? LOWELL_PARCEL_TOWN_ID
        : undefined;
    },
    [client, orgId, town, useMapbox],
  );
  const onPoint = useCallback(
    (longitude: number, latitude: number, footprint?: string) => {
      if (!useMapbox) return;
      setDetailOrigin("map");
      const mobileMarker =
        footprint && !field.active && window.matchMedia("(max-width: 639px)").matches
          ? { footprint, position: [longitude, latitude] as [number, number] }
          : null;
      setMobileMarkerEntry(Boolean(mobileMarker));
      setMobileHouseholdFocus(mobileMarker);
      setPointTownHint(snapshotHint(longitude, latitude));
      setPointFootprint(footprint);
      setHoverParcel(null);
      setPoint({ mode: "point", longitude, latitude });
      setView("point");
      setPanelOpen(true);
      setAutoSelect(true);
      openedQueue.current = true;
      setActiveAssignment(null);
      setSelected(null);
      setSelectedSaved(null);
      setFocus(null);
    },
    [field.active, snapshotHint, useMapbox],
  );
  // Keep the camera target stable while the data follows manual pans.
  const roaming = useMapbox && searchScope === "area" && !streetSearchActive && !team.enabled;
  const [settled, setSettled] = useState(viewport);
  useEffect(() => {
    if (viewport === settled) return;
    if (!viewport || !settled) {
      setSettled(viewport);
      return;
    }
    const timer = setTimeout(() => setSettled(viewport), 180);
    return () => clearTimeout(timer);
  }, [viewport, settled]);
  // The first camera fit has no prior view to retain. Debounce subsequent pans only.
  const areaView = roaming && viewport ? (settled ?? viewport) : viewport;
  const coverage = useViewportTowns(
    orgId,
    session.userId,
    townSearchCoverage(roaming ? (areaView?.bounds ?? null) : null, lockedTownId),
    town,
  );
  const areaTownId = coverage.primary?.id ?? townId;
  const areaTownBounds = coverage.primary?.bounds ?? townBounds;
  useEffect(() => {
    if (
      !field.active &&
      coverage.primary &&
      areaView &&
      areaView.zoom >= PARCEL_MIN_ZOOM &&
      !areaView.filterFit &&
      areaView !== privateViewport.current &&
      areaTownId !== townId
    )
      rememberExplorerArea(orgId, session.userId, coverage.primary.town, areaView.bounds);
  }, [areaView, areaTownId, coverage.primary, orgId, session.userId, townId, field.active]);
  const parcelViewport = useMemo(() => {
    if (!areaView || !areaTownBounds) return startingNeighborhood ? start.focus : null;
    if (areaView.zoom < PARCEL_MIN_ZOOM) return null;
    const clipped = boundsSchema.safeParse(clipArea(areaView.bounds, areaTownBounds));
    return clipped.success ? clipped.data : null;
  }, [areaView, areaTownBounds, startingNeighborhood, start.focus]);
  const zoomedIn = Boolean(parcelViewport);
  const visibleBounds = coverage.primary && zoomedIn && areaView ? areaView.bounds : parcelViewport;
  const settledWideArea = searchScope === "area" && !zoomedIn ? areaView?.bounds : undefined;
  const readRegional = useServerFn(getStatewideOverview);
  const regionalMode =
    coverage.limited && !zoomedIn && management && !crmActive && !fuelMode && !field.active;
  const regional = useQuery({
    queryKey: ["statewide-overview", orgId, session.userId],
    enabled: regionalMode,
    queryFn: ({ signal }) => readRegional({ data: { orgId }, signal }),
    staleTime: 5 * 60_000,
    retry: false,
  });
  const regionalGrid = regionalMode ? regional.data : null;
  const useLocalReads = !regionalMode || (!regional.isPending && !regionalGrid);
  const shareTownRead =
    searchScope === "town" &&
    crmActive &&
    !fuelMode &&
    !streetSearchActive &&
    hasPermission("inbox.view");
  const fetchTownStatuses = useServerFn(getTownHouseholdStatuses);
  const statusFilters = {
    orgId,
    townId: areaTownId!,
    owner,
    stage,
    category,
    includeMatches: shareTownRead,
    showRestricted: false,
  };
  const townStatuses = useQuery({
    queryKey: ["property-assignments", orgId, "outreach-map", statusFilters, session.userId],
    queryFn: ({ signal }) => fetchTownStatuses({ data: statusFilters, signal }),
    enabled: useLocalReads && areaTownId !== null && !fuelMode && hasPermission("inbox.view"),
    retry: false,
    staleTime: 30_000,
    refetchInterval: 60_000,
    refetchOnWindowFocus: true,
  });
  // The authorized queue already contains parcel shapes for personal review.
  // Keep the normal viewport path for results, filters and incomplete queues.
  // While the initial assignment opens, avoid a transient viewport request.
  // An empty queue can still have converted leads. Fetch their shapes if
  // statuses exist, a neighboring town is visible, or the status read failed.
  const [queueOpened, setQueueOpened] = useState(false);
  useEffect(() => {
    if (activeAssignment) setQueueOpened(true);
  }, [activeAssignment]);
  const queueOnlyArea =
    !panelOpen &&
    ((!queueOpened && Boolean(queue.data?.records.length)) ||
      (!townStatuses.isError &&
        !coverage.others.length &&
        !Object.keys(townStatuses.data?.statuses ?? {}).length));
  const reviewingQueue =
    !management &&
    !team.enabled &&
    !fuelMode &&
    stage === "all" &&
    searchScope === "area" &&
    view === "area" &&
    !queue.isError &&
    !queue.incomplete &&
    (queue.isPending || queueOnlyArea || Boolean(activeAssignment && panelOpen));
  const {
    query: nearby,
    bounds: nearbyBounds,
    outlines,
  } = useNearbyParcels(
    orgId,
    session.userId,
    areaTownId,
    streetSearchActive || reviewingQueue ? null : parcelViewport,
    areaTownBounds,
    startingNeighborhood && areaTownId === start.townId ? initialBounds : null,
  );
  const border = useBorderParcels(
    orgId,
    session.userId,
    coverage.others,
    zoomedIn && !reviewingQueue,
    coverage.schedule,
  );
  const nearbyFeatures = useMemo(() => {
    if (reviewingQueue) return queue.data?.parcels.filter(isResidentialParcel) ?? empty.features;
    const primary = nearby.data?.collection.features ?? empty.features;
    return (border.features.length ? primary.concat(border.features) : primary).filter(
      (feature) =>
        (!lockedTownId || feature.properties.townId === lockedTownId) &&
        isResidentialParcel(feature),
    );
  }, [nearby.data, border.features, reviewingQueue, queue.data?.parcels, lockedTownId]);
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
  const neighborhoodBounds = useMemo(() => townFeatures.map(parcelBounds), [townFeatures]);
  const neighborhood = useMemo(() => {
    if (!visibleBounds) return empty.features;
    const [west, south, east, north] = visibleBounds;
    return townFeatures.filter((_, index) => {
      const [w, s, e, n] = neighborhoodBounds[index]!;
      return e >= west && w <= east && n >= south && s <= north;
    });
  }, [visibleBounds, townFeatures, neighborhoodBounds]);
  const activeQuery = view === "search" ? searchQuery : view === "point" ? point : null;
  const pointHint = activeQuery?.mode === "point" ? pointTownHint : undefined;
  const queryTown =
    activeQuery?.mode === "property"
      ? searchPropertyTown
      : activeQuery?.mode === "point"
        ? lockedTownId
        : null;
  const selectResidentialResult = useCallback(
    (result: ParcelResult) =>
      residentialExplorerResult(result, view === "point" ? pointFootprint : undefined),
    [view, pointFootprint],
  );
  const results = useQuery({
    ...parcelSearchOptions(
      fetchParcels,
      orgId,
      activeQuery,
      queryTown,
      queryTown ? undefined : pointHint,
    ),
    select: selectResidentialResult,
    enabled: Boolean(activeQuery),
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
      if (!result.collection.features.length && result.notice && !result.scope) return;
      if (matchedTown !== townId) {
        setViewport(null);
        setTownId(matchedTown);
      }
      setEntryParcel(null);
      setLockedResult(result);
      setMapTownFocus(null);
      if (searchQuery.mode === "town" && !result.scope && !result.collection.features.length) {
        if (management) {
          setSearchedTownId(matchedTown);
          setSearchQuery(null);
        }
        setShowWholeTown(false);
        setSearchScope("area");
        setFocusRequest((n) => n + 1);
        setViewport(null);
        setView("area");
        setPanelOpen(false);
      } else {
        if (matchedTown !== townId) setSearchedTownId(null);
        setShowWholeTown(!result.scope);
        if (result.scope?.kind === "street") setPanelOpen(false);
        else if (result.collection.features.length > 0) setPanelOpen(true);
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
    management,
    searchQuery,
    townId,
  ]);
  const savedPageRequest = view === "saved" ? savedPage : null;
  const saved = useQuery({
    queryKey: [
      "property-prospects",
      orgId,
      savedPageRequest ?? "count",
      session.userId,
      !management,
    ],
    queryFn: ({ signal }) =>
      fetchSaved({
        data: {
          orgId,
          page: savedPageRequest ?? 1,
          countOnly: savedPageRequest === null,
          residentialOnly: true,
          mine: !management,
        },
        signal,
      }),
    enabled: townId !== null || view === "saved",
    staleTime: 60_000,
    retry: false,
  });
  const prospectOptions = useCallback(
    (key: string | null | undefined) => ({
      queryKey: ["property-prospects", orgId, "selection", session.userId, key],
      queryFn: ({ signal }: { signal: AbortSignal }) =>
        fetchProspect({ data: { orgId, key: key! }, signal }),
      staleTime: 60_000,
      retry: false as const,
    }),
    [fetchProspect, orgId, session.userId],
  );
  const selectedProspect = useQuery({
    ...prospectOptions(selected?.properties.key),
    enabled: Boolean(selected?.properties.key),
  });
  const savedAssessmentOptions = useCallback(
    (property: ParcelProperties | undefined) => ({
      queryKey: [
        "saved-parcel-assessment",
        orgId,
        property?.townId,
        property?.key,
        property?.objectId,
      ],
      queryFn: ({ signal }: { signal: AbortSignal }) =>
        getSavedAssessment({
          data: {
            orgId,
            townId: property!.townId!,
            key: property!.key!,
            objectId: property!.objectId,
          },
          signal,
        }),
      staleTime: 60_000,
      refetchOnWindowFocus: false,
      retry: false as const,
    }),
    [getSavedAssessment, orgId],
  );
  const warmProperty = useCallback(
    (property: ParcelProperties) => {
      if (!property.key) return;
      if (property.townId && !property.savedAssessment)
        void client.prefetchQuery(savedAssessmentOptions(property));
      if (canSave) void client.prefetchQuery(prospectOptions(property.key));
    },
    [canSave, client, prospectOptions, savedAssessmentOptions],
  );
  const rowWarmTimer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(rowWarmTimer.current), [orgId, townId, view]);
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
      client.setQueryData(prospectOptions(prospect.parcel_key).queryKey, {
        prospect,
        unavailable: false,
      });
      void client.invalidateQueries({
        queryKey: ["property-prospects", orgId],
        predicate: ({ queryKey }) => queryKey[2] !== "selection",
      });
      void client.invalidateQueries({ queryKey: ["parcel-list-summary", orgId] });
      toast.success("Property saved to prospects");
    },
    onError: (e) => toast.error(userErrorMessage(e, "We couldn’t update the property. Try again.")),
  });
  const showAreaMatches = searchScope === "town" && localFiltersActive && !crmActive;
  const parcelListPending =
    view === "saved"
      ? saved.isPending
      : view === "area"
        ? !reviewingQueue && zoomedIn && !nearby.data && nearby.isPending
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
  // Reuse one CRM filter result across short pans inside this buffered area.
  const crmSources = useMemo(
    () =>
      view === "area" && zoomedIn && townFeatures.length <= MAP_FILTER_LIMIT
        ? [townFeatures]
        : [neighborhood, baseFeatures],
    [view, zoomedIn, townFeatures, neighborhood, baseFeatures],
  );
  const crm = useExplorerCrmFilter(orgId, session.userId, crmSources, owner, stage);
  const matchesCrm = (key: string | null) => !crmActive || Boolean(key && crm.matches.has(key));
  const hoverLocation =
    useMapbox && hoverTarget && "coordinates" in hoverTarget ? hoverTarget : null;
  const hoverPointQuery = hoverLocation
    ? {
        mode: "point" as const,
        longitude: hoverLocation.coordinates[0],
        latitude: hoverLocation.coordinates[1],
      }
    : null;
  const hoverPoint = useQuery({
    ...parcelSearchOptions(
      fetchParcels,
      orgId,
      hoverPointQuery,
      lockedTownId,
      hoverLocation && !lockedTownId ? snapshotHint(...hoverLocation.coordinates) : undefined,
    ),
    enabled: hoverPointQuery !== null,
    select: residentialExplorerResult,
  });
  const hoverPointFeatures = hoverLocation
    ? (hoverPoint.data?.collection.features ?? empty.features)
    : empty.features;
  const pointHoverProperty = mapboxHoverParcel(hoverPointFeatures, hoverLocation?.footprint);
  const hoverParcel = useMemo(() => {
    if (hoverTarget && "key" in hoverTarget) return hoverTarget;
    if (!pointHoverProperty?.key) return null;
    const { key, footprint, objectId } = pointHoverProperty;
    return { key, footprint, objectId };
  }, [hoverTarget, pointHoverProperty]);
  const fuel = useExplorerFuel(
    orgId,
    areaTownId,
    fuelFeatures,
    neighborhood,
    fuelMode,
    selected?.properties.key ?? hoverParcel?.key,
  );
  const fuelState = {
    pending: fuelMode && fuel.townFuel.isFetching,
    unavailable: fuelMode && (fuel.townFuel.isError || fuel.townFuel.data?.unavailable),
  };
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
        ? [
            ...new Set([
              ...(hoverKeys.get(hoverParcel.footprint) ?? []),
              ...hoverPointFeatures.flatMap(({ properties }) =>
                properties.footprint === hoverParcel.footprint && properties.key
                  ? [properties.key]
                  : [],
              ),
            ]),
          ]
            .filter((key) => key !== hoverParcel.key)
            .sort()
            .slice(0, 100)
        : [],
    [hoverKeys, hoverParcel, hoverPointFeatures],
  );
  const hoverAssignments = useQuery({
    queryKey: ["property-assignments", orgId, hoverParcel, relatedHoverKeys, session.userId],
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
  const hoveredProperty = useMemo(() => {
    if (pointHoverProperty) return pointHoverProperty;
    if (!hoverParcel) return undefined;
    const matches = ({ properties }: ParcelFeature) =>
      properties.objectId === hoverParcel.objectId && properties.key === hoverParcel.key;
    return (baseFeatures.find(matches) ?? townFeatures.find(matches))?.properties;
  }, [baseFeatures, hoverParcel, pointHoverProperty, townFeatures]);
  useEffect(() => {
    if (!hoveredProperty) return;
    const timer = window.setTimeout(() => warmProperty(hoveredProperty), 450);
    return () => window.clearTimeout(timer);
  }, [hoveredProperty, warmProperty]);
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
    return {
      ...hoverParcel,
      property: hoveredProperty,
      fuel: fuel.rows.get(hoverParcel.key)?.fuel,
      heatingType:
        hoverAssessor?.status === "found" && hoverAssessor.record.heating.length === 1
          ? hoverAssessor.record.heating[0]?.type
          : undefined,
      crmError: hoverAssignments.isError,
      records: rows?.slice(0, 2).map((row) => ({
        id: row.id,
        unit: row.property_unit?.startsWith("unit:") ? row.property_unit.slice(5) : null,
        placement: !row.is_prelead ? "" : row.status === "lost" ? "Archived inquiry" : "Pre-Lead",
        status: row.status === "lost" ? "Archived" : householdLabels[householdMarker(row)],
        marker: row.status === "lost" ? undefined : householdMarker(row),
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
    (parcel: ParcelFeature) =>
      isResidentialParcel(parcel) &&
      (!fuelFilterActive ||
        (fuelDataAvailable &&
          matchesParcelFuel(
            fuelSelection,
            (parcel.properties.key && fuelRows?.get(parcel.properties.key)?.fuel) || "unknown",
            filterFuels?.[parcel.properties.footprint],
          ))) &&
      (!crmActive || Boolean(parcel.properties.key && crm.matches.has(parcel.properties.key))),
    [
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
  const visibleFeatureKeys = useMemo(
    () =>
      [
        ...new Set(
          features
            .slice(0, visibleResultCount)
            .map(({ properties }) => properties.key)
            .filter((key): key is string => Boolean(key)),
        ),
      ].slice(0, 100),
    [features, visibleResultCount],
  );
  const showParcelSummary =
    panelOpen &&
    !activeAssignment &&
    !(selected && matchesCrm(selected.properties.key)) &&
    visibleFeatureKeys.length > 0 &&
    hasPermission("inbox.view");
  const propertyOwners = useParcelOwners(
    orgId,
    session.userId,
    showParcelSummary ? visibleFeatureKeys : [],
  );
  const parcelListSummary = useQuery({
    queryKey: ["parcel-list-summary", orgId, visibleFeatureKeys, session.userId],
    queryFn: ({ signal }) =>
      fetchParcelListSummary({
        data: { orgId, keys: visibleFeatureKeys },
        signal,
      }),
    enabled: showParcelSummary,
    staleTime: 30_000,
    retry: false,
  });
  const savedKeySet = useMemo(
    () => new Set(parcelListSummary.data?.savedKeys ?? []),
    [parcelListSummary.data?.savedKeys],
  );
  const hasCachedAreaResults = view === "area" && features.length > 0;
  const mapFeatures = streetSearchActive ? features : neighborhood;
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
  const mapboxCollection = useMemo(() => {
    const pointOverlay =
      view === "point" ? results.data?.collection.features.filter(filterProperty) : undefined;
    return pointOverlay?.length
      ? parcelDisplayCollection({
          type: "FeatureCollection",
          features: [...pointOverlay, ...collection.features],
        })
      : collection;
  }, [collection, filterProperty, results.data, view]);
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
  // Only fetch backup dots if the detail request is slow or fails.
  const [slowArea, setSlowArea] = useState<MapBounds | null>(null);
  const waitingForDetail =
    roaming && localAreaSearch && nearby.isFetching && (!nearby.data || nearby.isPlaceholderData);
  useEffect(() => {
    if (!waitingForDetail || !parcelViewport) {
      setSlowArea(null);
      return;
    }
    // Live-only towns have no cached geometry. Give short pans time to settle first.
    const delay = areaTownId && Object.hasOwn(PARCEL_PILOT_TOWNS, areaTownId) ? 2500 : 350;
    const timer = setTimeout(() => setSlowArea(parcelViewport), delay);
    return () => clearTimeout(timer);
  }, [waitingForDetail, parcelViewport, areaTownId]);
  const backupDots =
    roaming &&
    localAreaSearch &&
    !coverage.pending &&
    (nearby.isError || (waitingForDetail && slowArea === parcelViewport));
  const areaWaiting =
    searchScope === "area" && !localAreaSearch && (!settledWideArea || coverage.pending);
  const fetchTownMatches = useServerFn(getTownMapMatches);
  const townFilters = {
    orgId,
    townId: areaTownId!,
    owner,
    stage,
    category,
    fuels: activeFuels,
    colorByFuel,
    bounds: backupDots ? parcelViewport! : searchScope === "area" ? settledWideArea : undefined,
    ...(backupDots ? { compactOnly: true } : {}),
  } as const;
  const separateMatches = useQuery({
    queryKey: ["property-assignments", orgId, "town-map", townFilters, session.userId],
    queryFn: ({ signal }) => fetchTownMatches({ data: townFilters, signal }),
    enabled:
      useLocalReads &&
      Boolean(town) &&
      !shareTownRead &&
      (!localAreaSearch || backupDots) &&
      !areaWaiting &&
      !streetSearchActive,
    staleTime: 30_000,
    retry: false,
  });
  const townMatches = shareTownRead ? townStatuses : separateMatches;
  const primaryOverview = shareTownRead
    ? townStatuses.data?.matches
    : (!localAreaSearch || backupDots) && !areaWaiting
      ? separateMatches.data
      : null;
  const neighbors = useBorderMarkers(
    useLocalReads ? coverage.others : [],
    townFilters,
    session.userId,
    !zoomedIn,
    fuelMode,
    coverage.schedule,
  );
  const mapOverview = useMemo(() => {
    if (regionalGrid && areaView) {
      const points = gridMarkers(regionalGrid).filter((p) =>
        isMapPointInBounds(p.location, areaView.bounds),
      );
      return {
        points: groupTownMapPoints(points, false, (360 * 46) / (512 * 2 ** areaView.zoom)),
        count: points.reduce((sum, p) => sum + p.count, 0),
        complete: false,
        fuelIncomplete: false,
      };
    }
    if (!useLocalReads) return null;
    if (!neighbors.matches.length) return primaryOverview;
    const parts = primaryOverview ? [primaryOverview, ...neighbors.matches] : neighbors.matches;
    return {
      points: groupTownMapPoints(
        parts.flatMap((part) => part.points),
        fuelMode,
        (360 * 36) / (512 * 2 ** (areaView?.zoom ?? PARCEL_MIN_ZOOM)),
      ),
      count: parts.reduce((total, part) => total + part.count, 0),
      fuelIncomplete: parts.some((part) => part.fuelIncomplete),
      complete: !!primaryOverview?.complete && !neighbors.incomplete,
    };
  }, [
    regionalGrid,
    areaView,
    useLocalReads,
    primaryOverview,
    neighbors.matches,
    neighbors.incomplete,
    fuelMode,
  ]);
  const outreachData = useMemo(() => {
    if (!useLocalReads) return undefined;
    if (!neighbors.outreach.length) return townStatuses.data;
    const parts = townStatuses.data
      ? [townStatuses.data, ...neighbors.outreach]
      : neighbors.outreach;
    return {
      statuses: Object.assign(
        {},
        ...parts.map((part) => part.statuses),
      ) as (typeof parts)[number]["statuses"],
      points: parts.flatMap((part) => part.points),
      restricted: parts.flatMap((part) => part.restricted ?? []),
    };
  }, [useLocalReads, townStatuses.data, neighbors.outreach]);
  const [highlight, setHighlight] = useState<HouseholdMarker | null>(null);
  const [showAllMobileStatuses, setShowAllMobileStatuses] = useState(false);
  const allMarkers = useMemo<TownMapMarkers>(() => {
    const grouped = new Map<
      string,
      { location: [number, number]; status: keyof typeof HOUSEHOLD_MAP_STATUS }
    >();
    if (!fuelMode && outreachData) {
      const { points, statuses } = outreachData;
      const localPoints = mapMatches.flatMap((feature) => {
        const point = townMapParcel(feature);
        return point ? [point] : [];
      });
      for (const { key, footprint, location } of [...points, ...localPoints]) {
        const original = key ? statuses[key] : undefined;
        const status =
          key && field.blocked.has(key)
            ? "blocked"
            : key && original === "not_contacted" && field.attempted.has(key)
              ? "attempted"
              : original;
        if (!status) continue;
        const prior = grouped.get(footprint);
        grouped.set(footprint, {
          location,
          status:
            prior?.status === "blocked" || status === "blocked"
              ? "blocked"
              : prior && prior.status !== status
                ? "mixed"
                : status,
        });
      }
      const restricted = new Map(
        outreachData.restricted?.map(({ footprint, location }) => [footprint, location] as const),
      );
      for (const feature of townFeatures) {
        if (
          feature.properties.key &&
          (management || statuses[feature.properties.key]) &&
          field.blocked.has(feature.properties.key)
        ) {
          const point = townMapParcel(feature);
          if (point) grouped.set(point.footprint, { location: point.location, status: "blocked" });
        }
        const { footprint } = feature.properties;
        if (!restricted.has(footprint) || restricted.get(footprint)) continue;
        const point = townMapParcel(feature);
        if (point) restricted.set(footprint, point.location);
      }
      for (const [footprint, location] of restricted) {
        // A rep's own unit always remains accessible on a shared building.
        if (location && !grouped.has(footprint))
          grouped.set(footprint, { location, status: "restricted" });
      }
    }
    return {
      type: "FeatureCollection",
      features: [...grouped].map(([footprint, { location, status }]) => ({
        type: "Feature",
        geometry: { type: "Point", coordinates: location },
        properties: {
          footprint,
          status,
          label: householdLabels[status],
          count: 1,
          fill: HOUSEHOLD_MAP_STATUS[status],
          outline: "#fff",
        },
      })),
    };
  }, [
    management,
    fuelMode,
    mapMatches,
    townFeatures,
    outreachData,
    field.attempted,
    field.blocked,
  ]);
  const markerByFootprint = useMemo(
    () =>
      new Map(
        allMarkers.features.map(({ properties }) => [properties.footprint, properties.status]),
      ),
    [allMarkers],
  );
  const markerCounts = useMemo(() => {
    const counts = new Map<HouseholdMarker, number>();
    for (const { geometry, properties } of allMarkers.features) {
      const [lng, lat] = geometry.coordinates;
      if (
        properties.status &&
        lng !== undefined &&
        lat !== undefined &&
        (!viewport || isMapPointInBounds([lng, lat], viewport.bounds))
      )
        counts.set(properties.status, (counts.get(properties.status) ?? 0) + 1);
    }
    return counts;
  }, [allMarkers, viewport]);
  const outreachMarkers = useMemo<TownMapMarkers>(
    () =>
      highlight
        ? {
            type: "FeatureCollection",
            features: allMarkers.features.filter(
              ({ properties }) => properties.status === highlight,
            ),
          }
        : allMarkers,
    [allMarkers, highlight],
  );
  const openMapPoint = useCallback(
    (lng: number, lat: number, footprint?: string) => {
      if (!management && !footprint) return;
      if (footprint && markerByFootprint.get(footprint) === "restricted") {
        toast.info("Already assigned", {
          description: "Another team member is handling this property.",
        });
        return;
      }
      onPoint(lng, lat, footprint);
    },
    [management, markerByFootprint, onPoint],
  );
  const outreachColors = useMemo(
    () =>
      Object.fromEntries(
        outreachMarkers.features.map(({ properties }) => [properties.footprint, properties.fill]),
      ),
    [outreachMarkers],
  );
  const stageColor = stage === "lead" ? "#3565c5" : stage === "prelead" ? "#aa5a17" : undefined;
  const overviewMarkers = useMemo<TownMapMarkers>(
    () => ({
      type: "FeatureCollection",
      features: (mapOverview?.points ?? []).map(
        ({ location, footprint, category, fuel, count }) => ({
          type: "Feature",
          geometry: { type: "Point", coordinates: location },
          properties: {
            footprint,
            count,
            fill: fuelMode ? FUEL_STYLES[fuel].color : PARCEL_COLORS[category],
            outline: stageColor ?? "#173c2b",
          },
        }),
      ),
    }),
    [mapOverview, fuelMode, stageColor],
  );
  const townMatch = useMemo(
    () => (viewport && mapOverview ? pickTownMapMatch(mapOverview.points, viewport.bounds) : null),
    [viewport, mapOverview],
  );
  const focusTownMatch = (match: TownMapPoint) => {
    const [x, y] = match.location;
    setFilterFocus([x, y, x, y]);
    setFuelMatchFootprint(match.footprint);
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
    [townId, view, activeFuels, owner, stage],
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
    if (
      (view === "point" && mobileMarkerEntry) ||
      (view === "search" && searchForm.current?.contains(document.activeElement))
    )
      focusAfterSelection.current = true;
    setSelected(automaticMatch);
  }, [autoSelect, automaticMatch, mobileMarkerEntry, selectionResult, view, crm.pending]);
  // The startup bounds are provisional. Query badges only for the settled map.
  const estimateFootprints = useMemo(
    () =>
      zoomedIn && areaView && areaTownBounds && !nearby.isPlaceholderData
        ? [...new Set(neighborhood.map((f) => f.properties.footprint))].sort().slice(0, 5000)
        : [],
    [neighborhood, zoomedIn, areaView, areaTownBounds, nearby.isPlaceholderData],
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
      !estimateStatus.data?.statuses?.length
        ? noEstimates
        : Object.fromEntries(
            estimateStatus.data.statuses.map(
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
    setMobileHouseholdFocus(null);
    setDetailOrigin(view === "point" ? "map" : "results");
    openedQueue.current = true;
    setActiveAssignment(null);
    if (fromSaved) {
      setReturnToSaved(true);
      setPendingSaved(null);
      setLockedResult(null);
      setSearchedTownId(null);
      setTownId(feature.properties.townId);
      setShowWholeTown(false);
      setMapTownFocus(parcelBounds(feature));
      setFocus(feature);
      setFocusRequest((n) => n + 1);
      focusAfterSelection.current = moveFocus;
      openPropertyScope(feature, fromSaved);
      return;
    }
    setReturnToSaved(false);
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
    setFocus(feature);
    if (townId === null) setTownId(feature.properties.townId);
    setSearchPropertyTown(feature.properties.townId);
    setSearchQuery(query);
    setView("search");
    setPanelOpen(true);
    setSearchRevision((n) => n + 1);
  };
  const [searchError, setSearchError] = useState("");
  const openAssignment = useCallback(
    (id: string, focusPanel = true) => {
      const index = queue.data?.records.findIndex((row) => row.id === id) ?? -1;
      const record = queue.data?.records[index];
      if (!record) return;
      assignmentIndex.current = index;
      setMobileHouseholdFocus(null);
      const parcel = record.parcelKeys
        .map((key) => queue.data?.parcels.find((feature) => feature.properties.key === key))
        .find(Boolean);
      setDetailOrigin("map");
      setReturnToSaved(false);
      setActiveAssignment(id);
      setAutoSelect(false);
      setPanelOpen(true);
      setSelectedSaved(null);
      setSearchQuery(null);
      setPoint(null);
      setPointFootprint(undefined);
      setLockedResult(null);
      setEntryParcel(null);
      setView("area");
      setShowWholeTown(false);
      setFilterFocus(null);
      setSelected(parcel ?? null);
      setFocus(parcel ?? null);
      focusAfterSelection.current = focusPanel;
      if (parcel) {
        setTownId(parcel.properties.townId);
        setFocusRequest((current) => current + 1);
      }
    },
    [queue.data],
  );
  const { goTo, destinations, summary, active } = field;
  useEffect(() => {
    const records = queue.data?.records;
    if (management || !records) return;
    const requested = requestedStop.current;
    if (!active && !openedQueue.current && (records[0] || requested)) {
      openedQueue.current = true;
      if (requested) {
        if (summary.isPending || (queue.locating && !records.some((r) => r.id === requested))) {
          openedQueue.current = false;
          return;
        }
        requestedStop.current = undefined;
        const stop = destinations.find((s) => s.record.id === requested);
        if (stop) {
          const parcel = queue.data?.parcels.find(
            (p) => p.properties.key === stop.record.directKey,
          );
          if (parcel) setTownId(parcel.properties.townId);
          goTo(requested);
        } else {
          toast.info(
            "This household is unavailable for canvassing. Check its assignment, visits and follow-up date.",
          );
          if (records.some((r) => r.id === requested)) openAssignment(requested, false);
        }
      } else if (records[0]) openAssignment(records[0].id, false);
    } else if (activeAssignment && !records.some(({ id }) => id === activeAssignment)) {
      const next = records[Math.min(assignmentIndex.current, records.length - 1)];
      if (next && panelOpen) openAssignment(next.id, false);
      else setActiveAssignment(null);
    }
  }, [
    activeAssignment,
    panelOpen,
    openAssignment,
    queue.data,
    active,
    destinationId,
    management,
    summary.isPending,
    destinations,
    goTo,
    queue.locating,
  ]);
  const queueRecord = queue.data?.records.find(({ id }) => id === activeAssignment);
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
    if ((selected || activeAssignment) && focusAfterSelection.current) {
      detailHeading.current?.focus();
      focusAfterSelection.current = false;
    }
  }, [activeAssignment, selected]);
  const browseTown = (nextTownId: number | null, center?: [number, number]) => {
    setActiveAssignment(null);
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
    setMobileHouseholdFocus(null);
    setTownId(nextTownId);
    setMapTownFocus(center ? [center[0], center[1], center[0], center[1]] : null);
    setShowWholeTown(false);
    setFocusRequest((n) => n + 1);
    setViewport(null);
    setPanelOpen(false);
  };
  // Keep unqualified address searches aligned with the town under the map center.
  const searchTown = coverage.primary?.containsCenter ? coverage.primary.town : town;
  const townName = searchTown ? mapLabel(searchTown.properties.name) : "";
  const searchRequest = useRef(0);
  const [findingExactParcel, setFindingExactParcel] = useState(false);
  const clearSearch = () => {
    setSearchedTownId(null);
    setMobileHouseholdFocus(null);
    searchRequest.current += 1;
    setFindingExactParcel(false);
    setActiveAssignment(null);
    setHoverParcel(null);
    setPendingSaved(null);
    setFilterFocus(null);
    setMapSelecting(false);
    setLasso(false);
    setAssignmentBasket([]);
    setLockedResult(null);
    setSearchQuery(null);
    setSelected(null);
    setSelectedSaved(null);
    setPoint(null);
    setPointFootprint(undefined);
    setEntryParcel(null);
    setFocus(null);
    setAutoSelect(false);
    setTerm("");
    setPickedAddress(null);
    setSearchError("");
    setView("area");
    setShowWholeTown(false);
    setMapTownFocus(viewport?.bounds ?? null);
    setPanelOpen(false);
  };
  const startSearch = (input: string, suggestion?: AddressSuggestion) => {
    setReturnToSaved(false);
    const townTerm = parcelMunicipality(input.replace(/,\s*(?:MA|Massachusetts)$/i, ""));
    const townSearch = isTownSearchInput(input, suggestion?.kind, Boolean(suggestion));
    const searchText =
      !input.includes(",") && townName && !townSearch ? `${input}, ${townName}` : input;
    const location = searchLocation(searchText);
    if (!townSearch && (!location || location.query.length < 2)) {
      setSearchError("Enter a town name, or choose or enter an address or street with its town.");
      return;
    }
    setActiveAssignment(null);
    openedQueue.current = true;
    setSearchError("");
    setMobileHouseholdFocus(null);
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
    setAssignmentBasket([]);
    setMapSelecting(false);
    setLasso(false);
    setSearchQuery(query);
    setSearchRevision((n) => n + 1);
    setView("search");
    setPanelOpen(!townSearch && window.matchMedia("(max-width: 639px)").matches);
    void client.invalidateQueries({ queryKey: ["parcel-search", orgId, query] });
  };
  const searchProperties = async (input: string, suggestion?: AddressSuggestion) => {
    const request = ++searchRequest.current;
    setFindingExactParcel(false);
    if (!input) {
      clearSearch();
      return;
    }
    const suggestedTown =
      suggestion?.kind === "town" ? Number(suggestion.magicKey.split(":")[1]) : null;
    if (
      suggestedTown &&
      Number.isInteger(suggestedTown) &&
      suggestedTown <= 351 &&
      suggestedTown > 0
    ) {
      setSearchScope("area");
      browseTown(suggestedTown);
      if (management) {
        setSearchedTownId(suggestedTown);
        setTerm(input);
      }
      return;
    }
    const location = searchLocation(input);
    const address = location?.query ?? input;
    if (/^\d/.test(address) && address.length >= 3) {
      setSearchError("");
      setFindingExactParcel(true);
      try {
        const id =
          location && location.town.toLowerCase() !== townName.toLowerCase()
            ? (await client.ensureQueryData(townDirectoryOptions)).find(
                ({ name }) => name.toLowerCase() === location.town.toLowerCase(),
              )?.id
            : (searchTown?.properties.id ?? townId);
        if (request !== searchRequest.current) return;
        const parcel = id
          ? await getExactParcel({ data: { orgId, townId: id, text: address } })
          : null;
        if (request !== searchRequest.current) return;
        if (parcel && !isResidentialParcel(parcel)) {
          closeResults();
          setLockedResult(null);
          setEntryParcel(null);
          setSearchQuery(null);
          setView("area");
          setSearchError(residentialAddressNotice([parcel]));
          return;
        }
        if (parcel?.properties.townId) {
          if (parcel.properties.townId !== townId) setSearchedTownId(null);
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
    if (
      !suggestion &&
      !input.includes(",") &&
      !isTownSearchInput(input, undefined, false) &&
      input.trim().length >= 3
    ) {
      try {
        const matches = await suggestAddress({
          data: {
            orgId,
            search: {
              text: input.trim(),
              town: outsideCenter ? "" : townName,
              includeTowns: true,
              ...(outsideCenter ? { center: outsideCenter } : {}),
            },
          },
        });
        if (request !== searchRequest.current) return;
        const first = matches[0];
        if (first && first.kind !== "town") {
          setTerm(first.text);
          setPickedAddress(first);
          startSearch(first.text, first);
          return;
        }
      } catch {
        // Fall through to standard search when autocomplete is unavailable.
      }
    }
    if (request === searchRequest.current) startSearch(input, suggestion);
  };
  const submitSearch = (event: React.FormEvent) => {
    event.preventDefault();
    void searchProperties(pickedAddress?.text ?? term.trim(), pickedAddress ?? undefined);
  };
  const visibleSelected =
    selected && (queueRecord || matchesCrm(selected.properties.key)) ? selected : null;
  const matchedParcel =
    lockedResult?.scope?.kind === "address"
      ? lockedResult.collection.features.find(filterProperty)
      : undefined;
  const selectedProperties = visibleSelected?.properties;
  const savedSelection = useQuery({
    ...savedAssessmentOptions(selectedProperties),
    enabled: Boolean(
      selectedProperties?.townId && selectedProperties.key && !selectedProperties.savedAssessment,
    ),
  });
  const currentAssessment = savedSelection.data;
  const p =
    currentAssessment && isResidentialParcel(currentAssessment)
      ? currentAssessment.properties
      : selectedProperties;
  const selectedAssessor = useParcelAssessor(orgId, p, false);
  useSyncAssessorFuel(orgId, p?.townId, selectedAssessor.data);
  const mapFuel = p?.key ? fuel.rows.get(p.key) : undefined;
  const assessorSavedFuel =
    selectedAssessor.data?.status === "found" ? selectedAssessor.data.savedFuel : undefined;
  const savedFuel =
    assessorSavedFuel &&
    assessorSavedFuel.fuel !== "unknown" &&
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
  const showMap = mapReady || (useMapbox && townId !== null && !boundariesError);
  const searchBusy = searching || findingExactParcel;
  const showMapFocus = Boolean(activeScope || zoomedIn);
  const townLoadError = townId !== null && !mapReady && boundariesError;
  const loadingTown = townId !== null && !mapReady && !locatingTown && !townLoadError;
  const waitingForResultsTown = view === "area" && loadingTown;
  const resultsTownError = view === "area" && townLoadError;
  const resultsPanelPending = listPending || waitingForResultsTown;
  const searchNotice =
    view === "search" && !searching
      ? results.isError
        ? userErrorMessage(results.error, "We couldn’t complete the property search. Try again.")
        : results.isSuccess &&
            !results.data.collection.features.length &&
            (searchQuery?.mode !== "town" || results.data.notice)
          ? (results.data.notice ?? "No residential properties found.")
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
    !resultsPanelPending &&
    !resultsTownError &&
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
    ...activeFuels.map((fuel) => ({
      id: fuel,
      label: FUEL_STYLES[fuel].label,
      clear: () => setActiveFuels((previous) => previous.filter((item) => item !== fuel)),
    })),
    ...(stage === "all"
      ? []
      : [
          {
            id: "stage",
            label: stage === "prelead" ? "Pre-Leads" : "Leads",
            clear: () => setStageFilter("all"),
          },
        ]),
    ...(!management || owner === "all"
      ? []
      : [
          {
            id: "owner",
            label:
              owner === "mine"
                ? "Assigned to me"
                : owner === "unassigned"
                  ? "Unassigned"
                  : (members.data?.find((member) => member.user_id === owner)?.full_name ??
                    "Selected owner"),
            clear: () => setOwnerFilter("all"),
          },
        ]),
  ];
  const canClearFilters = localFiltersActive || (management && owner !== "all") || stage !== "all";
  const clearMapFilters = () => {
    filterFocusRequested.current = false;
    setActiveFuels([]);
    setOwnerFilter("all");
    setStageFilter("all");
    setFilterFocus(null);
    setFuelMatchFootprint(null);
    setNeighborhoodFuelMatches(null);
  };
  const markerParcels = crm.error ? empty : collection;
  const coversArea = Boolean(
    nearbyBounds &&
    parcelViewport &&
    isMapPointInBounds([parcelViewport[0], parcelViewport[1]], nearbyBounds) &&
    isMapPointInBounds([parcelViewport[2], parcelViewport[3]], nearbyBounds),
  );
  const localAreaCanCount =
    localAreaSearch &&
    coversArea &&
    nearby.data &&
    !nearby.isPlaceholderData &&
    !crm.pending &&
    !crm.error &&
    (!fuelFilterActive || fuelDataAvailable);
  const localMatches = useMemo(() => {
    if (!localAreaCanCount || !visibleBounds) return null;
    return collectTownMapMatches(
      nearbyFeatures.flatMap((feature) => townMapParcel(feature) ?? []),
      category,
      activeFuels,
      new Map(Array.from(fuelRows ?? [], ([key, row]) => [key, row.fuel])),
      (key) => !crmActive || Boolean(key && crm.matches.has(key)),
      false,
      visibleBounds,
    );
  }, [
    localAreaCanCount,
    visibleBounds,
    nearbyFeatures,
    activeFuels,
    fuelRows,
    crmActive,
    crm.matches,
  ]);
  const matchesPending =
    !streetSearchActive &&
    (coverage.pending ||
      (regionalMode && regional.isPending) ||
      border.pending ||
      (!zoomedIn && neighbors.pending && !mapOverview) ||
      (localAreaSearch
        ? !nearby.isError &&
          !crm.error &&
          (!coversArea ||
            nearby.isPending ||
            nearby.isPlaceholderData ||
            crm.pending ||
            (fuelFilterActive && !fuelDataAvailable && mapFuelQuery.isFetching))
        : areaWaiting || (!mapOverview && townMatches.isFetching)));
  // Ignore background refreshes and short cache hits. Neighboring towns may
  // still be arriving after the first set of overview markers is visible.
  const areaPending =
    showMap &&
    !team.enabled &&
    !streetSearchActive &&
    (loadingTown ||
      matchesPending ||
      (zoomedIn && nearby.isFetching && !nearby.data) ||
      (!zoomedIn && neighbors.pending));
  // Personal maps already have the assignment queue. Panning refreshes background
  // parcel data independently and must not restart the assignment indicator.
  const mapPending = management
    ? areaPending
    : showMap && !team.enabled && hasPermission("inbox.view") && queue.isPending;
  const [showProgress, setShowProgress] = useState(false);
  useEffect(() => {
    if (!mapPending) {
      setShowProgress(false);
      return;
    }
    const timer = window.setTimeout(() => setShowProgress(true), 300);
    return () => window.clearTimeout(timer);
  }, [mapPending]);
  const loadingProperties = mapPending && showProgress;
  const matchCount = localAreaSearch ? localMatches?.count : mapOverview?.count;
  const completeCoverage =
    !coverage.pending &&
    !coverage.limited &&
    !coverage.failed &&
    !neighbors.pending &&
    !neighbors.incomplete &&
    !border.incomplete &&
    (localAreaSearch
      ? Boolean(
          localMatches &&
          !localMatches.fuelIncomplete &&
          !nearby.data?.truncated &&
          !nearby.isError &&
          !crm.error &&
          (!fuelFilterActive || !mapFuelQuery.isError),
        )
      : Boolean(mapOverview?.complete && !townMatches.isError));
  const matchScope = searchScope === "area" ? "in this area" : `in ${townName || "this town"}`;
  const matchCountLabel =
    regionalGrid && matchCount
      ? `About ${matchCount.toLocaleString()} households`
      : matchesPending
        ? "Counting matches…"
        : completeCoverage && !matchCount
          ? "No matches"
          : matchCount
            ? `${matchCount.toLocaleString()} ${completeCoverage ? "" : "known "}${countLabel(matchCount, "match", "matches")}`
            : "Match count unavailable";
  const coverageNotice = regionalGrid
    ? "Approximate household counts. Zoom in for details."
    : matchesPending || completeCoverage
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
    if (scope === "town" && coverage.primary && coverage.primary.id !== townId) {
      setTownId(coverage.primary.id);
      setMapTownFocus(null);
    }
    setSearchScope(scope);
  };
  const resultsCount =
    view === "saved" && !filtersActive ? (saved.data?.total ?? 0) : features.length;
  const backToSaved = () => {
    setActiveAssignment(null);
    setSelected(null);
    setSelectedSaved(null);
    setAutoSelect(false);
    setFocus(null);
    setLockedResult(null);
    setSearchQuery(null);
    setView("saved");
    setPanelOpen(true);
    setReturnToSaved(false);
    window.requestAnimationFrame(restoreResultFocus);
  };
  const dismissResults = (keepAssignmentCursor = false) => {
    setReturnToSaved(false);
    if (!keepAssignmentCursor) setActiveAssignment(null);
    setPendingSaved(null);
    setSelected(null);
    setSelectedSaved(null);
    setAutoSelect(false);
    setFocus(null);
    if (view === "point" || view === "saved") setView(searchQuery ? "search" : "area");
    setPanelOpen(false);
  };
  const closeResults = () => {
    const keepAssignmentCursor =
      Boolean(activeAssignment) && !field.active && window.matchMedia("(max-width: 639px)").matches;
    dismissResults(keepAssignmentCursor);
    const desktopToggle = view === "saved" ? savedToggle : resultsToggle;
    const mobileToggle = view === "saved" ? mobileSavedToggle : mobileResultsToggle;
    window.requestAnimationFrame(() => {
      const toggle = mobileToggle.current?.getClientRects().length
        ? mobileToggle.current
        : desktopToggle.current;
      toggle?.focus();
    });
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
  const markerOwnsPanel = mobileMarkerEntry && view === "point" && detailOrigin === "map";
  const mobileHouseholdSheet = markerOwnsPanel || Boolean(p && selected);
  const mobileMapFailure =
    coverage.failed ||
    border.failed ||
    neighbors.failed ||
    (zoomedIn && nearby.isError) ||
    (useLocalReads && townMatches.isError) ||
    (localAreaSearch && crm.error) ||
    (fuelMode && mapFuelQuery.isError) ||
    (regionalMode && regional.isError);
  const mobileMapZoom =
    Boolean(regionalGrid) ||
    coverage.limited ||
    border.incomplete ||
    neighbors.incomplete ||
    Boolean(zoomedIn && nearby.data?.truncated && !nearby.isPlaceholderData);
  const mobileMapEmpty = management && Boolean(viewport) && completeCoverage && matchCount === 0;
  const retryMobileMap = async () => {
    setRetryingMap(true);
    try {
      await Promise.allSettled([
        ...(coverage.failed ? [coverage.retry()] : []),
        ...(border.failed ? [border.retry()] : []),
        ...(neighbors.failed ? [neighbors.retry()] : []),
        ...(zoomedIn && nearby.isError ? [nearby.refetch()] : []),
        ...(useLocalReads && townMatches.isError ? [townMatches.refetch()] : []),
        ...(localAreaSearch && crm.error ? [crm.refetch()] : []),
        ...(fuelMode && mapFuelQuery.isError ? [mapFuelQuery.refetch()] : []),
        ...(regionalMode && regional.isError ? [regional.refetch()] : []),
      ]);
    } finally {
      setRetryingMap(false);
    }
  };
  const resultsPresent = useMobileMapSheetPresence(panelVisible);
  const navigationVisible =
    !panelVisible && !management && field.active && hasPermission("inbox.view");
  const showMobileAssignmentNav =
    !field.active &&
    !management &&
    hasPermission("inbox.view") &&
    (queue.isError || Boolean(queue.data?.records.length));
  const assignmentControls = !management && hasPermission("inbox.view") && (
    <section aria-label="My assigned pre-leads" className="space-y-1">
      <p className="text-[11px] font-medium text-muted-foreground">My assigned pre-leads</p>
      {queue.incomplete && !queue.isError && (
        <Button variant="ghost" size="sm" onClick={() => void queue.refetch()}>
          Retry missing locations
        </Button>
      )}
      {queue.locating && !queue.isPending && (
        <p role="status" className="text-xs">
          Finding more homes…
        </p>
      )}
      {queue.isPending ? (
        <p role="status" className="flex items-center gap-2 text-xs">
          <LoadingSpinner /> Loading assignments…
        </p>
      ) : queue.isError ? (
        <Button variant="outline" size="sm" onClick={() => void queue.refetch()}>
          Retry loading assignments
        </Button>
      ) : queue.data?.records.length ? (
        <AssignmentNavigator
          records={queue.data.records}
          activeId={activeAssignment}
          onOpen={openAssignment}
          allowStart
        />
      ) : (
        <p className="text-xs text-muted-foreground">No residential pre-leads assigned to you.</p>
      )}
    </section>
  );
  const fieldPanel = (property: ParcelProperties) => (
    <DoorPanel
      key={JSON.stringify([orgId, property.key, activeAssignment, field.active])}
      field={field}
      property={property}
      records={queue.data?.records ?? []}
      admin={isAdmin}
      canEdit={hasPermission("leads.edit")}
      open={openAssignment}
      selected={activeAssignment}
      onVisitSaved={dismissResults}
    />
  );
  const startTrackingTo = (id: string) => {
    if (!fieldAccess) return;
    const stop = field.destinations.find((stop) => stop.record.id === id);
    if (!stop) return;
    const parcel = queue.data?.parcels.find((p) => p.properties.key === stop.record.directKey);
    if (parcel) setTownId(parcel.properties.townId);
    dismissResults();
    if (field.destination === id) {
      field.setPanelOpen(true);
      field.recenter();
    } else field.goTo(id);
  };
  const detailTrackingStops =
    fieldAccess && p?.key
      ? field.destinations.filter(
          (stop) =>
            stop.record.id === activeAssignment ||
            (!activeAssignment && stop.record.parcelKeys.includes(p.key!)),
        )
      : [];
  const renderTrackingActions = (mobile = false, hideOnMobile = false) =>
    detailTrackingStops.length > 0 && (
      <div
        className={
          mobile ? "grid gap-2 sm:hidden" : hideOnMobile ? "hidden sm:contents" : "contents"
        }
        role={mobile ? "group" : undefined}
        aria-label={mobile ? "Tracking for this household" : undefined}
      >
        {detailTrackingStops.map(({ record }) => (
          <Button
            key={record.id}
            size="sm"
            className={cn(
              "min-h-11 sm:min-h-9",
              mobile && "h-auto w-full whitespace-normal px-3 py-2 text-sm",
            )}
            onClick={() => startTrackingTo(record.id)}
          >
            <Navigation className="size-4 shrink-0" aria-hidden="true" />{" "}
            {field.destination === record.id ? "Resume route" : "Start tracking"}
            {detailTrackingStops.length > 1 &&
              record.unit?.startsWith("unit:") &&
              ` · ${record.unit.slice(5)}`}
          </Button>
        ))}
      </div>
    );
  const queueActions = queueRecord && (
    <div className="space-y-2">
      {(queueRecord.unit?.startsWith("unit:") || !p || !markerByFootprint.has(p.footprint)) && (
        <div className="flex flex-wrap items-center gap-2 text-xs">
          {queueRecord.unit?.startsWith("unit:") && <span>Unit {queueRecord.unit.slice(5)}</span>}
          {(!p || !markerByFootprint.has(p.footprint)) && (
            <HouseholdStatus
              record={{ is_prelead: queueRecord.isPrelead, outreach_status: queueRecord.outcome }}
            />
          )}
        </div>
      )}
      <div className="grid grid-cols-2 items-stretch gap-2 [&>button]:w-full [&>button]:min-h-11 [&>p]:col-span-full [&>p]:order-last [&>a]:col-span-full">
        {renderTrackingActions(false, Boolean(p && selected))}
        <HouseholdRecordActions
          key={queueRecord.id}
          record={{
            ...queueRecord,
            is_prelead: queueRecord.isPrelead,
            outreach_status: queueRecord.outcome,
          }}
        />
        <Button
          size="sm"
          variant="ghost"
          className="justify-start px-0 text-xs text-muted-foreground"
          asChild
        >
          <Link to="/leads/$leadId" params={{ leadId: queueRecord.id }}>
            Details &amp; history
          </Link>
        </Button>
      </div>
    </div>
  );
  const fitLabel = activeScope && showWholeTown ? "Zoom to match" : "Fit town on map";
  const fitMap = showMapFocus
    ? () => {
        if (!activeScope && coverage.primary && areaTownId !== townId) {
          setTownId(areaTownId);
          setMapTownFocus(null);
        }
        setShowWholeTown(!activeScope || !showWholeTown);
        setFocusRequest((n) => n + 1);
      }
    : undefined;
  const renderResultsTabs = (inPanel: boolean, mobile = false) => (
    <div className="flex items-center gap-0.5" role="group" aria-label="Property results view">
      <Button
        size="sm"
        className={cn("h-9 min-w-9 gap-1.5 px-2.5 shadow-none", inPanel && "h-8 text-xs")}
        variant={panelOpen && view !== "saved" ? "secondary" : "ghost"}
        ref={inPanel ? undefined : mobile ? mobileResultsToggle : resultsToggle}
        title="Results"
        aria-label="Results"
        aria-controls={resultsId}
        aria-expanded={(panelOpen || Boolean(selected)) && view !== "saved"}
        onClick={(event) => {
          if (!inPanel && panelOpen && view !== "saved" && !selected) {
            closeResults();
            return;
          }
          team.close();
          setPendingSaved(null);
          setActiveAssignment(null);
          if (view === "saved" || view === "point") setView(searchQuery ? "search" : "area");
          setPanelOpen(true);
          setSelected(null);
          setSelectedSaved(null);
          if (event.detail === 0)
            window.requestAnimationFrame(() => resultsHeading.current?.focus());
        }}
      >
        <MapPin className="size-3.5 shrink-0" aria-hidden="true" />
        {inPanel && <span>Results</span>}
      </Button>
      <Button
        size="sm"
        className={cn("h-9 min-w-9 gap-1.5 px-2.5 shadow-none", inPanel && "h-8 text-xs")}
        variant={panelOpen && view === "saved" ? "secondary" : "ghost"}
        ref={inPanel ? undefined : mobile ? mobileSavedToggle : savedToggle}
        aria-label={
          saved.data && !saved.data.unavailable
            ? `Saved properties (${saved.data.total})`
            : "Saved properties"
        }
        title="Saved properties"
        aria-controls={resultsId}
        aria-expanded={(panelOpen || Boolean(selected)) && view === "saved"}
        onClick={(event) => {
          if (!inPanel && panelOpen && view === "saved" && !selected) {
            closeResults();
            return;
          }
          team.close();
          setActiveAssignment(null);
          setView("saved");
          setPanelOpen(true);
          setSelected(null);
          setSelectedSaved(null);
          if (event.detail === 0)
            window.requestAnimationFrame(() => resultsHeading.current?.focus());
        }}
      >
        <Bookmark className="size-3.5 shrink-0" aria-hidden="true" />
        {inPanel && <span>Saved</span>}
        {inPanel && saved.data && !saved.data.unavailable && (
          <span className="text-[11px] font-medium tabular-nums text-muted-foreground">
            {saved.data.total}
          </span>
        )}
      </Button>
    </div>
  );
  function changeScope(mine: boolean, keepExpanded = false) {
    if (mine === personal) return;
    field.endDirections({ keepExpanded });
    requestedStop.current = undefined;
    clearSearch();
    clearMapFilters();
    setMobileSearchOpen(false);
    openedQueue.current = false;
    setPersonal(mine);
  }
  const showMapScopeToggle = isAdmin && hasPermission("inbox.view");
  const mobileResults = (
    <div className="map-results pointer-events-auto flex shrink-0 items-center rounded-xl border border-border bg-card p-1 shadow-sm sm:hidden">
      {showMapScopeToggle && (
        <button
          type="button"
          aria-label="Show my assignments"
          aria-pressed={personal}
          disabled={!personal && assignmentBasket.length > 0}
          title={
            !personal && assignmentBasket.length > 0
              ? "Finish or cancel your selection first"
              : personal
                ? "Show all households"
                : "Show my assignments"
          }
          className="map-scope-picker flex size-11 shrink-0 items-center justify-center rounded-lg text-primary focus-visible:outline-2 focus-visible:outline-ring disabled:opacity-50 aria-pressed:bg-brand-soft"
          onClick={() => {
            changeScope(!personal, true);
            setScopeFeedback(personal ? "Showing all households" : "Showing my assignments");
            window.clearTimeout(scopeFeedbackTimer.current);
            scopeFeedbackTimer.current = window.setTimeout(() => setScopeFeedback(""), 2200);
          }}
        >
          <ClipboardList className="size-[1.125rem]" aria-hidden="true" />
        </button>
      )}
      {renderResultsTabs(false, true)}
    </div>
  );
  return (
    <div
      data-searching={mobileSearchOpen}
      data-map-scope-toolbar={showMapScopeToggle || undefined}
      data-map-ready={mapReady}
      data-explorer={field.expanded ? "expanded" : "normal"}
      onKeyDown={(e) => {
        if (
          field.expanded &&
          e.key === "Escape" &&
          !e.defaultPrevented &&
          e.target instanceof Element &&
          !e.target.closest('[role="dialog"],input,textarea,select')
        )
          field.setExpanded(false);
      }}
      className={cn(
        "@container flex min-h-0 flex-1 flex-col",
        field.expanded ? "fixed inset-0 z-40 bg-card" : "relative",
      )}
    >
      {!field.expanded && navigation}
      {showMapScopeToggle && !field.expanded && (
        <div className="explorer-scope flex shrink-0 justify-center border-b bg-card px-2 py-1.5 sm:justify-start">
          <div
            role="group"
            aria-label="Household map view"
            className="grid w-full max-w-sm grid-cols-2 gap-1 rounded-xl bg-muted p-1 sm:w-auto"
          >
            {(["All households", "My assignments"] as const).map((label, index) => {
              const mine = index === 1;
              return (
                <button
                  key={label}
                  type="button"
                  aria-pressed={mine === personal}
                  disabled={assignmentBasket.length > 0 && mine}
                  title={
                    assignmentBasket.length > 0 && mine
                      ? "Finish or cancel your selection first"
                      : undefined
                  }
                  className="min-h-10 rounded-lg px-2 text-xs font-medium text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring disabled:opacity-50 aria-pressed:bg-primary aria-pressed:text-primary-foreground sm:min-h-8 sm:px-4 sm:text-sm"
                  onClick={() => {
                    changeScope(mine);
                  }}
                >
                  {label}
                </button>
              );
            })}
          </div>
        </div>
      )}
      <section
        className={`property-map-surface relative isolate flex min-h-0 flex-1 flex-col overflow-hidden bg-muted [--property-sheet-height:54%] max-sm:has-[[data-household-details]]:[--property-sheet-height:min(76%,calc(100%_-_5.75rem))] [--property-panel-width:clamp(22rem,31vw,29rem)] lg:[--property-panel-width:clamp(21rem,38cqw,31rem)] ${panelVisible ? "[--property-map-inset:var(--property-sheet-height)] lg:[--property-map-inset:0px]" : navigationVisible ? (field.panelOpen ? "[--property-map-inset:45%] lg:[--property-map-inset:0px]" : "[--property-map-inset:4rem] lg:[--property-map-inset:0px]") : "[--property-map-inset:0px]"}`}
        aria-label="Massachusetts property explorer"
        data-tracking-open={team.open || undefined}
        data-map-bottom-sheet={
          resultsPresent
            ? "results"
            : team.panelPresent
              ? "tracking"
              : navigationVisible && field.panelOpen
                ? "directions"
                : undefined
        }
        data-parcel-state={
          reviewingQueue
            ? townStatuses.isError || crm.error
              ? "error"
              : queue.isPending || townStatuses.isPending || crm.pending
                ? "loading"
                : "ready"
            : nearby.isError || crm.error
              ? "error"
              : nearby.data && !nearby.isPlaceholderData && !crm.pending && coversArea
                ? "ready"
                : "loading"
        }
        data-parcel-count={collection.features.length}
      >
        <div
          className={`explorer-toolbar @container pointer-events-none absolute inset-x-3 top-3 z-20 space-y-2 sm:inset-x-4 sm:top-4 ${panelVisible || navigationVisible ? "lg:right-[calc(var(--property-panel-width)+1rem)]" : ""}`}
        >
          <div className="flex items-start justify-between gap-2">
            {showMapScopeToggle && mobileResults}
            <div
              className={`map-tools pointer-events-auto flex min-w-0 max-w-full flex-col rounded-xl border border-border bg-card p-1 shadow-sm transition-[width] duration-200 motion-reduce:transition-none sm:w-fit sm:max-w-full lg:flex-[0_1_clamp(27rem,58cqw,37rem)] ${mobileSearchOpen ? "w-full sm:w-fit" : "w-auto"}`}
            >
              <div className="map-actions flex h-9 w-full min-w-0 flex-nowrap items-center gap-1 lg:h-11 lg:gap-1.5">
                <form
                  ref={searchForm}
                  role="search"
                  aria-label="Find a property"
                  onSubmit={(event) => {
                    submitSearch(event);
                    setMobileSearchOpen(false);
                  }}
                  onBlur={(event) => {
                    if (!event.currentTarget.contains(event.relatedTarget))
                      setMobileSearchOpen(false);
                  }}
                  onKeyDown={(event) => {
                    if (event.key === "Escape" && window.matchMedia("(max-width: 639px)").matches) {
                      event.preventDefault();
                      setMobileSearchOpen(false);
                      searchForm.current
                        ?.querySelector<HTMLButtonElement>('button[type="submit"]')
                        ?.focus();
                    }
                  }}
                  className={`relative z-10 min-w-0 max-sm:order-2 sm:w-52 sm:flex-none md:w-60 lg:w-auto lg:flex-1 ${mobileSearchOpen ? "flex-1" : "max-sm:flex-none"}`}
                  aria-busy={searchBusy}
                >
                  <Label htmlFor="parcel-search" className="sr-only">
                    Town, address, or street
                  </Label>
                  <div
                    className={`relative flex h-9 items-center rounded-lg bg-muted/45 transition-shadow focus-within:ring-2 focus-within:ring-ring/25 lg:h-11 ${searchError ? "ring-1 ring-destructive" : ""}`}
                  >
                    <span
                      aria-hidden="true"
                      className="pointer-events-none absolute top-1/2 left-2 z-10 hidden -translate-y-1/2 text-muted-foreground sm:block lg:hidden"
                    >
                      <Search className="size-3.5" />
                    </span>
                    {mobileSearchOpen && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="size-11 shrink-0 sm:hidden"
                        aria-label="Close property search"
                        onClick={() => {
                          setMobileSearchOpen(false);
                          searchForm.current
                            ?.querySelector<HTMLButtonElement>('button[type="submit"]')
                            ?.focus();
                        }}
                      >
                        <ChevronLeft aria-hidden />
                      </Button>
                    )}
                    <div className={`min-w-0 flex-1 ${mobileSearchOpen ? "" : "max-sm:hidden"}`}>
                      <ParcelAddressSearch
                        mobileMapSearch={mobileSearchOpen}
                        orgId={orgId}
                        includeTowns
                        placeholder="Town or address"
                        inputClassName="h-9 border-0 bg-transparent pl-2.5 text-xs shadow-none focus-visible:ring-0 sm:pl-8 sm:text-sm lg:h-11 lg:pl-3"
                        town={term.includes(",") || outsideCenter ? "" : townName}
                        center={term.includes(",") ? undefined : outsideCenter}
                        value={term}
                        onClear={term || activeScope || lockedTownId ? clearSearch : undefined}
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
                          setMobileSearchOpen(false);
                        }}
                      />
                    </div>
                    <Button
                      type="submit"
                      aria-label="Search properties"
                      aria-expanded={mobileSearchOpen}
                      onClick={(event) => {
                        if (window.matchMedia("(max-width: 639px)").matches && !mobileSearchOpen) {
                          event.preventDefault();
                          setMobileSearchOpen(true);
                          window.requestAnimationFrame(() =>
                            searchForm.current
                              ?.querySelector<HTMLInputElement>("input")
                              ?.focus({ preventScroll: true }),
                          );
                        }
                      }}
                      className="relative size-9 shrink-0 rounded-md px-0 shadow-none max-sm:bg-transparent max-sm:text-foreground max-sm:hover:bg-muted max-sm:active:bg-muted sm:w-auto sm:px-3 lg:size-11 lg:px-0"
                    >
                      {searchBusy && <LoadingSpinner className="absolute" />}
                      <span className={searchBusy ? "opacity-0" : undefined}>
                        <Search className="size-4 sm:hidden lg:block" aria-hidden="true" />
                        <span className="hidden sm:inline lg:hidden">Search</span>
                      </span>
                    </Button>
                  </div>
                </form>
                <div
                  className="flex shrink-0 items-center max-sm:order-1 lg:gap-1 lg:[&>button]:h-11"
                  role="group"
                  aria-label="Property search filters"
                >
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="size-9 lg:w-auto lg:gap-1.5 lg:px-2.5"
                    title={field.expanded ? "Exit expanded map" : "Expand map"}
                    aria-label={field.expanded ? "Exit expanded map" : "Expand map"}
                    onClick={() => field.setExpanded(!field.expanded)}
                  >
                    {field.expanded ? (
                      <Minimize2 aria-hidden="true" />
                    ) : (
                      <Maximize2 aria-hidden="true" />
                    )}
                    <span className="hidden text-xs lg:inline">
                      {field.expanded ? "Exit expanded" : "Expand"}
                    </span>
                  </Button>
                  <ExplorerPropertyFilters
                    basemap={basemap}
                    expanded={field.expanded}
                    onBasemapChange={setBasemap}
                    fuels={activeFuels}
                    onFuels={(next) => {
                      filterFocusRequested.current = next.length > 0;
                      setFuelMatchFootprint(null);
                      setNeighborhoodFuelMatches(null);
                      setActiveFuels(next);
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
                </div>
              </div>
              {filterChips.length > 0 && (
                <div
                  className="mt-1 hidden flex-wrap items-center gap-x-1 gap-y-1 border-t px-1 pt-1 sm:flex"
                  aria-label="Active filters"
                >
                  {filterChips.map(({ id, label, clear }) =>
                    clear ? (
                      <button
                        key={id}
                        type="button"
                        aria-label={`Remove ${label} filter`}
                        className="inline-flex min-h-8 items-center gap-1 rounded-full bg-muted px-2.5 text-xs focus-visible:outline-2 focus-visible:outline-ring"
                        onClick={() => {
                          resetFilterFocus();
                          clear();
                        }}
                      >
                        {label} <X className="size-3" aria-hidden="true" />
                      </button>
                    ) : (
                      <span key={id} className="px-2 py-1 text-xs text-muted-foreground">
                        {label}
                      </span>
                    ),
                  )}
                  {canClearFilters && (
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      className="min-h-8 text-xs"
                      onClick={clearMapFilters}
                    >
                      Clear filters
                    </Button>
                  )}
                </div>
              )}
            </div>
            {!showMapScopeToggle && mobileResults}
            {(!panelVisible || team.open) && (
              <div className="pointer-events-auto hidden h-[46px] shrink-0 items-center self-start rounded-xl border border-border bg-card p-1 shadow-sm sm:flex lg:h-[54px]">
                {renderResultsTabs(false)}
                {mapReady && team.button && (
                  <div
                    className="inline-flex items-center"
                    onClick={() => {
                      if (!team.open) closeResults();
                    }}
                  >
                    {team.button}
                    {team.controls}
                  </div>
                )}
              </div>
            )}
          </div>
          {isAdmin && searchQuery?.mode === "search" && activeScope?.kind === "street" && (
            <div
              role="toolbar"
              aria-label="Street selection and assignment"
              className="pointer-events-auto flex w-fit max-w-full flex-wrap items-center gap-1 rounded-xl border border-border bg-card p-1 shadow-sm animate-in fade-in-0 slide-in-from-top-1 duration-150"
            >
              {useMapbox && (
                <div className="inline-flex shrink-0 items-center">
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button
                        type="button"
                        size="sm"
                        variant={mapSelecting ? "default" : "outline"}
                        className={cn(
                          "h-8 min-h-8 whitespace-nowrap gap-1 px-2 text-xs sm:h-9 sm:min-h-9 sm:gap-1.5 sm:px-2.5",
                          (mapSelecting || assignmentBasket.length > 0) &&
                            "rounded-r-none border-r-0",
                        )}
                      >
                        {lasso ? (
                          <Lasso className="size-3.5" aria-hidden="true" />
                        ) : (
                          <MousePointerClick className="size-3.5" aria-hidden="true" />
                        )}
                        <span>{mapSelecting ? (lasso ? "Lasso" : "Click") : "Select"}</span>
                        <ChevronDown className="size-3 opacity-70" aria-hidden="true" />
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="start" className="w-36">
                      <DropdownMenuItem
                        onClick={() => {
                          setMapSelecting(true);
                          setLasso(false);
                          setSelected(null);
                          setPanelOpen(false);
                        }}
                      >
                        <MousePointerClick className="size-4" aria-hidden="true" />
                        <span>Click</span>
                        {mapSelecting && !lasso && <Check className="ml-auto size-3.5" />}
                      </DropdownMenuItem>
                      <DropdownMenuItem
                        onClick={() => {
                          setMapSelecting(true);
                          setLasso(true);
                          setSelected(null);
                          setPanelOpen(false);
                        }}
                      >
                        <Lasso className="size-4" aria-hidden="true" />
                        <span>Lasso</span>
                        {mapSelecting && lasso && <Check className="ml-auto size-3.5" />}
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                  {(mapSelecting || assignmentBasket.length > 0) && (
                    <TooltipProvider delayDuration={150}>
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <Button
                            type="button"
                            size="icon"
                            variant={mapSelecting ? "default" : "outline"}
                            aria-label="Clear selection"
                            className="size-8 rounded-l-none border-l border-current/20 sm:size-9"
                            onClick={() => {
                              setAssignmentBasket([]);
                              setMapSelecting(false);
                              setLasso(false);
                            }}
                          >
                            <X className="size-3.5" aria-hidden="true" />
                          </Button>
                        </TooltipTrigger>
                        <TooltipContent>Clear selection</TooltipContent>
                      </Tooltip>
                    </TooltipProvider>
                  )}
                </div>
              )}
              {assignmentBasket.length > 0 && (
                <AssignHouseholds
                  primary
                  className="h-8 min-h-8 whitespace-nowrap px-2.5 text-xs sm:h-9 sm:min-h-9 sm:px-3"
                  properties={assignmentBasket.map((item) => ({
                    ...item,
                    wholeBuilding: Boolean(item.requiresUnit),
                  }))}
                  label={
                    <>
                      <span className="sm:hidden">{`Assign (${assignmentBasket.length})`}</span>
                      <span className="hidden sm:inline">{`Assign selected (${assignmentBasket.length})`}</span>
                    </>
                  }
                  onDone={() => {
                    setAssignmentBasket([]);
                    setMapSelecting(false);
                    setLasso(false);
                  }}
                />
              )}
              <AssignStreet
                key={`${searchQuery.town}:${searchQuery.term}`}
                town={searchQuery.town}
                street={searchQuery.term}
                magicKey={searchQuery.magicKey}
                residentialOnly={category === "residential"}
                prefetch
                className={cn(
                  "h-8 min-h-8 whitespace-nowrap px-2.5 text-xs sm:h-9 sm:min-h-9",
                  assignmentBasket.length > 0 && "hidden",
                )}
              />
            </div>
          )}
          {isAdmin &&
            !management &&
            !panelVisible &&
            !field.active &&
            !queue.isPending &&
            !queue.isError &&
            !queue.data?.records.length && (
              <p
                role="status"
                className="w-fit rounded-lg border bg-card px-3 py-2 text-xs shadow-sm sm:hidden"
              >
                No residential pre-leads assigned to you.
              </p>
            )}
          {!panelVisible && assignmentControls && (
            <div className="pointer-events-auto hidden w-fit max-w-full rounded-lg border border-border bg-card p-1.5 shadow-sm animate-in fade-in-0 slide-in-from-top-1 duration-150 sm:block">
              {assignmentControls}
            </div>
          )}
          <span
            role="status"
            className={cn(
              "sm:hidden",
              scopeFeedback && !mobileSearchOpen
                ? "inline-flex rounded-lg border bg-card px-2.5 py-1.5 text-xs font-medium shadow-sm"
                : "sr-only",
            )}
          >
            {scopeFeedback}
          </span>
          {townStatuses.isError && !fuelMode && (
            <div
              role="status"
              className="pointer-events-auto hidden w-fit sm:flex items-center gap-2 rounded-xl border bg-card px-3 py-1 text-xs shadow-sm"
            >
              Household markers unavailable
              <Button size="sm" variant="ghost" onClick={() => void townStatuses.refetch()}>
                Retry
              </Button>
            </div>
          )}
          {searchStatus && (!loadingTown || statusError || searchNotice || locatingTown) && (
            <div className="pointer-events-auto flex w-fit max-w-lg flex-wrap items-center gap-x-3 gap-y-2 rounded-xl border bg-card px-3 py-2 text-xs shadow-sm max-sm:max-w-[calc(100vw-8.5rem)] max-sm:gap-1.5 max-sm:rounded-lg max-sm:px-2 max-sm:py-1.5 max-sm:text-[11px]">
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
          {(!localAreaSearch || backupDots) && nearby.isError && zoomedIn && (
            <div
              role="alert"
              className="pointer-events-auto w-fit rounded-xl border bg-card px-3 py-2 text-xs shadow-sm"
            >
              {backupDots && primaryOverview
                ? "Showing saved markers. Parcel boundaries unavailable."
                : "Nearby parcels could not load."}{" "}
              <button type="button" className="underline" onClick={() => void nearby.refetch()}>
                Retry
              </button>
            </div>
          )}
          {!localAreaSearch && nearby.data?.truncated && !nearby.isPlaceholderData && zoomedIn && (
            <p
              role="status"
              className="w-fit rounded-xl border bg-card px-3 py-2 text-xs shadow-sm"
            >
              Zoom in to see more parcels.
            </p>
          )}
        </div>
        {loadingTown && !showMap && !panelVisible && (
          <div className="grid flex-1 place-items-center text-sm text-muted-foreground">
            <span className="flex items-center gap-2">
              <LoadingSpinner /> Loading map…
            </span>
          </div>
        )}
        {(showMap || panelVisible) && (
          <div className="relative grid min-h-0 flex-1 grid-cols-1 grid-rows-[minmax(0,1fr)] overflow-hidden">
            <div
              className={cn(
                "relative min-h-0 overflow-hidden",
                navigationVisible && "lg:mr-[var(--property-panel-width)]",
                !showMap && "hidden",
              )}
            >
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
                {!showMap ? null : useMapbox ? (
                  <MapboxPropertyMap
                    outlines={
                      !reviewingQueue &&
                      zoomedIn &&
                      view === "area" &&
                      !streetSearchActive &&
                      !crmActive &&
                      !fuelFilterActive
                        ? outlines
                        : undefined
                    }
                    territory={null}
                    fieldRoute={team.enabled ? team.route : field.route.data}
                    routePosition={team.enabled ? team.routePosition : field.position}
                    fitRoute={!team.enabled && !field.active}
                    drawTerritory={undefined}
                    fieldActive={field.active}
                    position={field.position}
                    {...(fitMap ? { fitLabel, onFit: fitMap } : {})}
                    token={mapboxToken}
                    basemap={basemap}
                    onBasemapChange={field.expanded ? undefined : setBasemap}
                    selection={
                      isAdmin && mapSelecting && view === "search" && activeScope?.kind === "street"
                        ? {
                            features: features.filter(
                              (f) =>
                                f.properties.key && householdAssignmentEligibility(f.properties),
                            ),
                            selected: assignmentBasket.map((item) => item.key),
                            lasso,
                            onFinish: () => setLasso(false),
                            onSelect: (picked, toggle) =>
                              setAssignmentBasket((items) => {
                                const next = new Map(items.map((item) => [item.key, item]));
                                for (const { properties: p } of picked) {
                                  if (!p.key) continue;
                                  if (toggle && next.has(p.key)) next.delete(p.key);
                                  else if (next.size < 100)
                                    next.set(p.key, {
                                      objectId: p.objectId,
                                      key: p.key,
                                      address: p.address,
                                      unit: "",
                                      requiresUnit: householdAssignmentEligibility(p) === "unit",
                                    });
                                }
                                return [...next.values()];
                              }),
                          }
                        : undefined
                    }
                    collection={team.enabled ? trackingCollection : mapboxCollection}
                    matchingParcels={team.enabled ? trackingCollection : markerParcels}
                    overviewMarkers={
                      team.enabled ||
                      streetSearchActive ||
                      ((viewport?.zoom ?? 0) >= PARCEL_MIN_ZOOM && !backupDots)
                        ? emptyMarkers
                        : overviewMarkers
                    }
                    outreachMarkers={team.enabled ? emptyMarkers : outreachMarkers}
                    outreachColors={outreachColors}
                    stageColor={stageColor}
                    estimateStatus={mapEstimateStatus}
                    parcelColors={fuelColors}
                    selectedFootprint={
                      team.homeFocus?.properties.footprint ??
                      visibleSelected?.properties.footprint ??
                      (view === "point"
                        ? pointFootprint
                        : (matchedParcel ?? (management ? entryParcel : null))?.properties
                            .footprint)
                    }
                    activeMatch={currentFuelMatch?.properties.footprint}
                    streetOutline={
                      !team.enabled && activeScope?.kind === "street"
                        ? activeScope.geometry
                        : undefined
                    }
                    viewBounds={showWholeTown ? townBounds : searchFocus}
                    detailBounds={mapboxDetailBounds}
                    filterBounds={
                      team.enabled
                        ? (homeBounds ?? followBounds)
                        : field.active
                          ? navigationBounds
                          : (restoredBounds ?? filterFocus)
                    }
                    teamLocations={team.locations}
                    onSelectSalesperson={team.showRoute}
                    wholeTown={showWholeTown}
                    showParcelZoom={false}
                    panelOpen={panelVisible}
                    mobileMarkerPreview={!team.enabled && !field.active}
                    preservePanelCamera={markerOwnsPanel}
                    mobileHouseholdFocus={
                      team.enabled || field.active ? null : mobileHouseholdFocus
                    }
                    trackingPanelOpen={
                      team.open || (!panelVisible && field.active && field.panelOpen)
                    }
                    focusRequest={focusRequest}
                    onViewport={onViewport}
                    onUserMove={() => {
                      if (team.enabled) team.pauseFollow();
                      if (field.active) field.setCameraMode("free");
                      if (!team.enabled) setRestoredBounds(null);
                    }}
                    onPoint={team.enabled ? () => {} : openMapPoint}
                    onHoverParcel={setHoverParcel}
                    crmPreview={crmPreview}
                    hoverPointProperty={pointHoverProperty}
                    hoverPointPending={hoverPoint.isPending}
                    onUnavailable={() => setMapboxUnavailable(true)}
                  />
                ) : (
                  <MapUnavailable retry={() => setMapboxUnavailable(false)} />
                )}
                {useMapbox && loadingProperties && (
                  <div
                    aria-hidden="true"
                    className={`pointer-events-none absolute inset-x-0 top-0 bottom-[var(--property-map-inset)] z-10 grid place-items-center ${panelVisible ? "lg:right-[var(--property-panel-width)]" : field.active ? "lg:bottom-0" : ""}`}
                  >
                    <span
                      data-property-loading=""
                      className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-border bg-card text-xs font-medium text-card-foreground motion-safe:animate-in motion-safe:fade-in motion-safe:duration-150 lg:w-auto lg:gap-1.5 lg:px-2.5"
                    >
                      <span
                        data-property-loading-ring=""
                        className="size-5 shrink-0 rounded-full border-2 border-primary/20 border-t-primary border-r-primary motion-safe:animate-spin lg:size-4"
                      />
                      <span className="hidden lg:inline">Loading homes</span>
                    </span>
                  </div>
                )}
              </Suspense>
              <span role="status" className="sr-only">
                {loadingProperties ? "Loading households in this area." : ""}
              </span>
              {showMobileAssignmentNav && (
                <div
                  data-map-dock-control
                  className="absolute right-3 bottom-[var(--property-map-mobile-baseline)] z-30 sm:hidden"
                >
                  {queue.isError ? (
                    <Button
                      size="sm"
                      variant="outline"
                      className="min-h-11 rounded-xl bg-card"
                      onClick={() => void queue.refetch()}
                    >
                      Retry assignments
                    </Button>
                  ) : queue.data?.records.length ? (
                    <AssignmentNavigator
                      records={queue.data.records}
                      activeId={activeAssignment}
                      onOpen={openAssignment}
                      allowStart
                      compact
                    />
                  ) : null}
                </div>
              )}
              {!team.enabled &&
                !panelVisible &&
                !navigationVisible &&
                !mobileSearchOpen &&
                !streetSearchActive &&
                (retryingMap ||
                  (!mapPending && (mobileMapFailure || mobileMapZoom || mobileMapEmpty))) && (
                  <div
                    data-mobile-map-feedback
                    className="absolute inset-x-3 bottom-[calc(var(--property-map-mobile-baseline)+3.5rem)] z-10 mx-auto flex w-fit max-w-[calc(100%-1.5rem)] items-center gap-2 rounded-xl border bg-card py-1 pr-1 pl-3 text-xs shadow-sm sm:hidden"
                  >
                    <p role="status" className="py-1.5 font-medium">
                      {retryingMap
                        ? "Retrying household data…"
                        : mobileMapFailure
                          ? "Some households couldn’t load."
                          : mobileMapZoom
                            ? "Zoom in for more household detail."
                            : filtersActive
                              ? "No households match your filters."
                              : "No households in this area."}
                    </p>
                    {(mobileMapFailure || retryingMap) && (
                      <Button
                        size="sm"
                        variant="ghost"
                        className="min-h-11 shrink-0 px-3"
                        onClick={() => void retryMobileMap()}
                        disabled={retryingMap}
                      >
                        Retry
                      </Button>
                    )}
                  </div>
                )}
              {(coverage.limited ||
                coverage.failed ||
                border.incomplete ||
                (neighbors.incomplete && !neighbors.pending)) &&
                !(regionalMode && regional.isPending) &&
                !panelVisible && (
                  <div
                    role="status"
                    className="pointer-events-none absolute bottom-20 left-1/2 z-10 hidden max-w-[80%] -translate-x-1/2 rounded-lg border bg-card px-3 py-2 text-xs shadow-sm sm:block"
                  >
                    {regionalGrid
                      ? "Approximate household counts. Zoom in for CRM status."
                      : coverage.limited
                        ? "Showing nearby towns. Zoom in for more coverage."
                        : "Some properties could not load. Zoom in or try again."}
                  </div>
                )}
              {searchScope === "town" &&
                filtersActive &&
                townMatch &&
                !townMatch.visible &&
                !matchesPending && (
                  <div className="absolute right-3 bottom-[calc(var(--property-map-inset)+5.5rem)] z-10 flex max-w-[calc(100%-1.5rem)] flex-wrap items-center gap-2 rounded-xl border bg-card px-3 py-2 text-xs shadow-sm max-sm:bottom-[calc(var(--property-map-mobile-baseline)+3.5rem)]">
                    <button
                      type="button"
                      className="font-semibold underline"
                      onClick={() => focusTownMatch(townMatch.point)}
                    >
                      Go to nearest match
                    </button>
                  </div>
                )}
              <details
                ref={mapLegend}
                data-map-legend
                data-map-dock-control
                data-map-sheet="layers"
                onToggle={(event) => {
                  if (
                    event.currentTarget.open &&
                    team.open &&
                    window.matchMedia("(max-width: 639px)").matches
                  )
                    team.close();
                  if (!event.currentTarget.open) setShowAllMobileStatuses(false);
                }}
                onKeyDown={(event) => {
                  if (
                    event.key !== "Escape" ||
                    !event.currentTarget.open ||
                    !window.matchMedia("(max-width: 639px)").matches
                  )
                    return;
                  event.preventDefault();
                  dismissMapLegend(event.currentTarget);
                }}
                className={`absolute bottom-[calc(var(--property-map-inset)+2rem)] left-3 z-10 max-h-[min(17.5rem,45dvh)] max-w-[min(20rem,calc(100vw-1.5rem))] overflow-y-auto overscroll-contain rounded-xl border bg-card shadow-sm open:z-30 max-sm:bottom-[var(--property-map-mobile-baseline)] max-sm:p-0.5 ${panelVisible ? "max-lg:hidden" : ""}`}
              >
                <summary
                  aria-label="Map legend"
                  title="Map legend"
                  onClick={(event) => {
                    if (
                      mapLegend.current?.open &&
                      window.matchMedia("(max-width: 639px)").matches
                    ) {
                      event.preventDefault();
                      dismissMapLegend(mapLegend.current);
                    }
                  }}
                  className="flex h-11 cursor-pointer list-none items-center justify-center gap-2 px-3 text-xs font-semibold focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring max-sm:w-11 max-sm:px-0 [&::-webkit-details-marker]:hidden"
                >
                  <Layers className="size-4 shrink-0" aria-hidden="true" />
                  <span className="map-legend-mobile-title hidden min-w-0 flex-1 text-left text-sm">
                    Map layers
                  </span>
                  <X
                    className="map-legend-mobile-close hidden size-4 shrink-0 text-muted-foreground"
                    aria-hidden="true"
                  />
                  <span className="hidden sm:inline">
                    {fuelMode ? "Map key" : highlight ? householdLabels[highlight] : "Status"}
                  </span>
                </summary>
                {overviewMarkers.features.some(({ properties }) => properties.count > 1) && (
                  <p className="border-t px-2.5 py-1.5 text-[11px] text-muted-foreground">
                    Select a numbered dot to zoom into its group of properties.
                  </p>
                )}
                <div className="space-y-2 px-3 py-3 sm:hidden">
                  <p className="text-xs font-semibold text-foreground">Map colors</p>
                  <div
                    role="group"
                    aria-label="Map colors"
                    className="grid grid-cols-2 gap-1 rounded-xl bg-muted p-0.5"
                  >
                    <button
                      type="button"
                      aria-pressed={!fuelMode}
                      className="flex min-h-11 items-center justify-center gap-1.5 rounded-[0.6875rem] px-1.5 text-xs font-semibold text-muted-foreground focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring aria-pressed:bg-card aria-pressed:text-primary aria-pressed:shadow-sm"
                      disabled={fuelFilterActive}
                      onClick={() => setMapColor("default")}
                    >
                      <MapIcon className="size-3.5 shrink-0" aria-hidden="true" />
                      Default
                    </button>
                    <button
                      type="button"
                      aria-pressed={fuelMode}
                      className="flex min-h-11 items-center justify-center gap-1.5 rounded-[0.6875rem] px-1.5 text-xs font-semibold text-muted-foreground focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring aria-pressed:bg-card aria-pressed:text-primary aria-pressed:shadow-sm"
                      disabled={fuelFilterActive}
                      onClick={() => setMapColor("fuel")}
                    >
                      <Flame className="size-3.5 shrink-0" aria-hidden="true" />
                      Heating fuel
                    </button>
                  </div>
                  {fuelFilterActive && (
                    <p className="text-xs text-muted-foreground">
                      Heating fuel colors are on while a fuel filter is active.
                    </p>
                  )}
                </div>
                <label className="hidden items-center justify-between gap-2 border-t p-2 text-xs font-medium sm:flex">
                  Map colors
                  <select
                    className="h-7 rounded-md border bg-card px-2 text-xs"
                    value={fuelMode ? "fuel" : mapColor}
                    disabled={fuelFilterActive}
                    onChange={(event) => setMapColor(event.target.value as typeof mapColor)}
                  >
                    <option value="default">Default</option>
                    <option value="fuel">Heating fuel</option>
                  </select>
                </label>
                {!fuelMode && (
                  <div className="border-t p-2 max-sm:px-3 max-sm:pt-1.5 max-sm:pb-3">
                    <div className="flex items-center justify-between px-1 pb-1 text-xs text-muted-foreground max-sm:px-0">
                      <span className="max-sm:font-semibold max-sm:text-foreground">
                        Markers in view
                      </span>
                      <button
                        type="button"
                        className="hidden rounded px-2 py-1 font-medium text-primary hover:bg-muted sm:block"
                        onClick={() => setHighlight(null)}
                      >
                        Show all
                      </button>
                      <div className="flex flex-wrap items-center justify-end gap-1 sm:hidden">
                        {highlight && (
                          <Button
                            variant="ghost"
                            size="sm"
                            className="min-h-11"
                            onClick={() => setHighlight(null)}
                          >
                            Clear highlight
                          </Button>
                        )}
                        <Button
                          variant="ghost"
                          size="sm"
                          className="min-h-11"
                          aria-expanded={showAllMobileStatuses}
                          onClick={() => setShowAllMobileStatuses((current) => !current)}
                        >
                          {showAllMobileStatuses ? "Show in view" : "Show all"}
                        </Button>
                      </div>
                    </div>
                    {!showAllMobileStatuses &&
                      ![...markerCounts.keys()].some(
                        (status) => status !== "converted" && status !== "restricted",
                      ) && (
                        <p className="px-1 pb-2 text-xs text-muted-foreground sm:hidden">
                          No status markers in this view.
                        </p>
                      )}
                    <div className="grid grid-cols-2 gap-1">
                      {(Object.keys(HOUSEHOLD_MAP_STATUS) as HouseholdMarker[])
                        .filter((status) => status !== "converted" && status !== "restricted")
                        .map((status) => (
                          <button
                            key={status}
                            type="button"
                            aria-pressed={highlight === status}
                            onClick={() => setHighlight(highlight === status ? null : status)}
                            className={cn(
                              "flex min-h-10 min-w-0 items-center gap-1.5 rounded-lg px-1.5 text-left text-[11px] font-medium hover:bg-muted aria-pressed:bg-brand-soft aria-pressed:ring-1 aria-pressed:ring-primary max-sm:min-h-11 max-sm:border max-sm:border-border max-sm:bg-muted/30 max-sm:px-2 max-sm:aria-pressed:bg-brand-soft max-sm:aria-pressed:ring-inset",
                              !showAllMobileStatuses &&
                                highlight !== status &&
                                !markerCounts.get(status) &&
                                "max-sm:hidden",
                            )}
                          >
                            <StatusIcon status={status} />
                            <span className="flex-1">{householdLabels[status]}</span>
                            <span className="tabular-nums text-muted-foreground">
                              {markerCounts.get(status) ?? 0}
                            </span>
                          </button>
                        ))}
                    </div>
                  </div>
                )}
                <p className="border-t px-3 pt-3 text-xs font-semibold sm:hidden">Map key</p>
                <ul className="grid grid-cols-2 gap-x-2.5 gap-y-1.5 border-t border-border p-2.5 text-[11px] max-sm:border-t-0 max-sm:px-3 max-sm:pb-3 sm:text-xs">
                  {(fuelMode
                    ? Object.values(FUEL_STYLES).map(({ label, color }) => [label, color] as const)
                    : [["Residential", PARCEL_COLORS.residential] as const]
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
                <ParcelMapCredits />
              </details>
            </div>
            {field.active && (
              <div
                role="group"
                aria-label="Navigation view"
                className="absolute right-3 bottom-[calc(var(--property-map-inset)+2rem)] z-30 flex items-center gap-1 rounded-full border bg-card p-1 shadow-md lg:right-[calc(var(--property-panel-width)+1rem)] lg:bottom-20"
              >
                <Button
                  size="sm"
                  variant={
                    field.cameraMode === "follow" && field.position ? "secondary" : "default"
                  }
                  className="size-11 shrink-0 rounded-full p-0"
                  aria-label={field.position ? "Recenter on my location" : "Use GPS"}
                  title={field.position ? "Recenter on my location" : "Use GPS"}
                  onClick={() => field.recenter()}
                >
                  <LocateFixed className="size-4" />
                </Button>
                {field.route.data && (
                  <Button
                    size="sm"
                    variant={field.cameraMode === "route" ? "secondary" : "ghost"}
                    className="rounded-full"
                    aria-label="Route overview"
                    aria-pressed={field.cameraMode === "route"}
                    onClick={() =>
                      field.setCameraMode(field.cameraMode === "route" ? "follow" : "route")
                    }
                  >
                    <MapIcon className="size-4" /> Route
                  </Button>
                )}
              </div>
            )}
            {navigationVisible && (
              <FieldBar
                field={field}
                open={(id) => {
                  openAssignment(id);
                  setDetailOrigin("navigation");
                }}
                close={dismissResults}
                current={
                  activeAssignment ??
                  queue.data?.records.find((r) => r.directKey === p?.key)?.id ??
                  null
                }
                mapbox={useMapbox}
                queueError={queue.isError}
              />
            )}
            {mapReady && team.mobileBar}
            {team.panel}
            <aside
              id={resultsId}
              ref={resultsPanel}
              hidden={!resultsPresent}
              aria-hidden={!panelVisible || undefined}
              inert={!panelVisible}
              data-map-sheet="results"
              onAnimationEnd={finishMobileMapSheetMotion}
              data-map-sheet-state={panelVisible ? "open" : "closing"}
              data-household-details={(panelVisible && mobileHouseholdSheet) || undefined}
              className={`${resultsPresent ? "flex sm:animate-in sm:fade-in-0 sm:slide-in-from-bottom-2 lg:slide-in-from-bottom-0 lg:slide-in-from-right-3 duration-150" : "hidden"} absolute inset-x-0 bottom-0 z-30 h-[var(--property-sheet-height)] min-h-0 flex-col overflow-hidden rounded-t-2xl border-t border-border bg-card shadow-xl lg:inset-y-0 lg:left-auto lg:right-0 lg:z-20 lg:h-auto lg:w-[var(--property-panel-width)] lg:rounded-none lg:border-l lg:border-t-0 lg:shadow-lg`}
              aria-label="Property details and results"
              onKeyDown={(event) => {
                if (
                  event.key === "Escape" &&
                  !event.defaultPrevented &&
                  event.currentTarget.contains(event.target as Node)
                ) {
                  event.preventDefault();
                  closeResults();
                }
              }}
            >
              <MobileMapSheetHandle
                label="Dismiss property details and results"
                onDismiss={closeResults}
              />
              {assignmentControls && (
                <div className="hidden shrink-0 border-b px-4 py-2 sm:block sm:px-5">
                  {assignmentControls}
                </div>
              )}
              {p && selected && (
                <header className="shrink-0 space-y-2.5 border-b border-border bg-card px-4 pb-3.5 pt-2.5 max-sm:space-y-0 max-sm:pb-2.5 max-sm:pt-0 sm:px-5">
                  <div className="flex items-center justify-between gap-2">
                    <Button
                      size="sm"
                      variant="ghost"
                      className="h-8 -ml-2 gap-1 px-2 text-xs text-muted-foreground hover:text-foreground max-sm:h-11"
                      onClick={() => {
                        if (returnToSaved) {
                          backToSaved();
                          return;
                        }
                        if (detailOrigin !== "results") {
                          if (detailOrigin === "navigation") field.setPanelOpen(true);
                          dismissResults();
                          return;
                        }
                        setActiveAssignment(null);
                        setAutoSelect(false);
                        setSelected(null);
                        setSelectedSaved(null);
                        if (view === "point") setView(searchQuery ? "search" : "area");
                        window.requestAnimationFrame(restoreResultFocus);
                      }}
                    >
                      <ChevronLeft className="size-4" aria-hidden="true" />
                      {returnToSaved || view === "saved"
                        ? "Saved properties"
                        : detailOrigin === "navigation"
                          ? "Household navigation"
                          : detailOrigin === "map"
                            ? "Map"
                            : "Results"}
                    </Button>
                    <Button
                      size="icon"
                      variant="ghost"
                      className="size-8 -mr-1.5 text-muted-foreground hover:text-foreground max-sm:size-11"
                      aria-label="Close property details"
                      onClick={closeResults}
                    >
                      <X className="size-4" aria-hidden="true" />
                    </Button>
                  </div>
                  <div className="max-sm:grid max-sm:grid-cols-[minmax(0,1fr)_auto] max-sm:items-start max-sm:gap-x-2">
                    {markerByFootprint.get(p.footprint) && (
                      <span className="max-sm:col-start-2 max-sm:row-start-1 max-sm:inline-flex max-sm:max-w-32 max-sm:self-center max-sm:justify-self-end max-sm:rounded-full max-sm:border max-sm:border-border/70 max-sm:bg-muted/40 max-sm:px-2 max-sm:py-1 max-sm:[&>span]:gap-1 max-sm:[&>span]:leading-tight max-sm:[&>span>span]:size-4 max-sm:[&_svg]:size-2.5">
                        <StatusLabel status={markerByFootprint.get(p.footprint)!} />
                      </span>
                    )}
                    <h2
                      ref={detailHeading}
                      tabIndex={-1}
                      className="break-words font-display text-xl font-semibold leading-tight tracking-tight max-sm:col-start-1 max-sm:row-start-1 max-sm:[overflow-wrap:anywhere] sm:text-2xl"
                    >
                      {p.address ? mapLabel(p.address) : "Address not recorded"}
                    </h2>
                    <p className="mt-0.5 text-xs text-muted-foreground max-sm:col-span-full">
                      {mapLabel(p.town.trim())}, MA {p.zip} ·{" "}
                      {p.useDescription || p.useCode || "Unclassified"}
                    </p>
                  </div>
                </header>
              )}
              {!p && queueRecord ? (
                <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-4 py-3 sm:px-5">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <h2
                        ref={detailHeading}
                        tabIndex={-1}
                        className="font-display text-xl font-semibold"
                      >
                        {queueRecord.name}
                      </h2>
                      {queueRecord.address && (
                        <p className="text-sm text-muted-foreground">{queueRecord.address}</p>
                      )}
                    </div>
                    <Button
                      size="icon"
                      variant="ghost"
                      aria-label="Close assignment details"
                      onClick={closeResults}
                    >
                      <X aria-hidden="true" />
                    </Button>
                  </div>
                  <p className="text-sm text-muted-foreground">
                    Map location unavailable for this assignment.
                  </p>
                  {queueActions}
                </div>
              ) : p && selected ? (
                <div
                  key={p.key ?? p.objectId}
                  data-household-scroll
                  className="min-h-0 flex-1 space-y-3 overflow-y-auto overscroll-contain bg-muted/20 px-4 py-3.5 pb-6 max-sm:space-y-2.5 max-sm:bg-card max-sm:pt-2.5 max-sm:pb-[max(1.5rem,env(safe-area-inset-bottom))] sm:px-5"
                >
                  {renderTrackingActions(true)}
                  {!queueRecord && renderTrackingActions(false, true)}
                  {queueActions}
                  {fieldPanel(p)}
                  <AssignExplorerHousehold
                    mobileDetail
                    mobileHeaderStatus={markerByFootprint.get(p.footprint)}
                    property={p}
                    activeAssignment={activeAssignment}
                    saveAction={
                      currentSaved || canSave ? (
                        <TooltipProvider delayDuration={150}>
                          <Tooltip>
                            <TooltipTrigger asChild>
                              {currentSaved ? (
                                <span
                                  tabIndex={0}
                                  aria-label="Saved prospect"
                                  className={cn(
                                    "inline-flex h-9 shrink-0 items-center justify-center gap-1.5 rounded-md border border-positive/35 bg-positive-soft text-xs font-medium text-positive dark:border-positive/40 dark:bg-positive/20 dark:text-emerald-300",
                                    isAdmin && householdAssignmentEligibility(p) ? "w-9" : "px-3",
                                    "max-sm:h-7 max-sm:w-auto max-sm:rounded-full max-sm:px-2.5",
                                  )}
                                >
                                  <span className="sm:hidden">Saved</span>
                                  <Bookmark
                                    className="size-4 fill-current max-sm:hidden"
                                    aria-hidden="true"
                                  />
                                  {!(isAdmin && householdAssignmentEligibility(p)) && (
                                    <span className="max-sm:hidden">Saved prospect</span>
                                  )}
                                </span>
                              ) : (
                                <Button
                                  size={
                                    isAdmin && householdAssignmentEligibility(p) ? "icon" : "sm"
                                  }
                                  variant="outline"
                                  className={cn(
                                    "h-9 shrink-0 border-positive/35 bg-positive-soft/70 text-xs font-medium text-positive hover:bg-positive-soft hover:text-positive dark:border-positive/40 dark:bg-positive/15 dark:text-emerald-300",
                                    isAdmin && householdAssignmentEligibility(p) ? "w-9" : "px-3",
                                    "max-sm:min-h-11 max-sm:w-auto max-sm:rounded-lg max-sm:px-2.5 max-sm:[&>svg]:size-4",
                                  )}
                                  aria-label={
                                    saveMutation.isPending
                                      ? "Saving prospect"
                                      : selectedProspect.isFetching
                                        ? "Checking saved status"
                                        : "Save prospect"
                                  }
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
                                      isAdmin && householdAssignmentEligibility(p) ? "" : "Saving…"
                                    }
                                  >
                                    <Bookmark className="size-4" aria-hidden="true" />
                                    <span className="sm:hidden">Save</span>
                                    {!(isAdmin && householdAssignmentEligibility(p)) && (
                                      <span className="max-sm:hidden">Save prospect</span>
                                    )}
                                  </PendingLabel>
                                </Button>
                              )}
                            </TooltipTrigger>
                            <TooltipContent>
                              {currentSaved
                                ? "Saved prospect"
                                : saveMutation.isPending
                                  ? "Saving prospect…"
                                  : selectedProspect.isFetching
                                    ? "Checking saved status…"
                                    : "Save prospect"}
                            </TooltipContent>
                          </Tooltip>
                        </TooltipProvider>
                      ) : null
                    }
                  />
                  {!p.key && (
                    <p className="text-xs text-muted-foreground">
                      Saving and assignment require a complete assessment ID.
                    </p>
                  )}
                  {canSave && selectedProspect.data?.unavailable && (
                    <p className="rounded-xl bg-muted p-3 text-xs text-muted-foreground">
                      Saving properties has not been enabled for this workspace yet.
                    </p>
                  )}
                  {canSave && selectedProspect.isError && (
                    <div
                      role="status"
                      className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground"
                    >
                      <span>Could not check this property’s saved status.</span>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => void selectedProspect.refetch()}
                      >
                        Retry
                      </Button>
                    </div>
                  )}
                  <section
                    aria-labelledby={`${resultsId}-ownership`}
                    className="rounded-xl border border-border bg-muted/35 px-3 py-2.5 sm:hidden"
                  >
                    <h3 id={`${resultsId}-ownership`} className="text-sm font-semibold">
                      Assessment summary
                    </h3>
                    <p className="mt-1.5 text-xs font-medium text-muted-foreground">
                      Recorded owner
                    </p>
                    <p className="mt-0.5 text-base font-semibold leading-snug [overflow-wrap:anywhere]">
                      {p.owner?.trim() ||
                        (savedSelection.isFetching
                          ? "Checking property records…"
                          : savedSelection.isError
                            ? "Owner not available"
                            : "Not recorded")}
                    </p>
                    <p className="sr-only">From the property assessment</p>
                    <dl className="mt-2 grid grid-cols-2 gap-2 border-t border-border/70 pt-2 text-sm">
                      <Detail
                        label="Year built"
                        value={
                          p.yearBuilt && p.yearBuilt > 0 ? String(p.yearBuilt) : "Not recorded"
                        }
                      />
                      <Detail
                        label="Residential area"
                        value={
                          p.residentialArea && p.residentialArea > 0
                            ? `${number(p.residentialArea)} sq ft`
                            : "Not recorded"
                        }
                      />
                    </dl>
                  </section>
                  <section
                    aria-labelledby={`${resultsId}-property-details`}
                    className="overflow-hidden rounded-xl border border-border bg-card shadow-xs"
                  >
                    <header className="flex items-center gap-2 border-b border-border bg-muted/30 px-3.5 py-2.5">
                      <Home className="size-4 text-muted-foreground" aria-hidden="true" />
                      <h3 id={`${resultsId}-property-details`} className="text-sm font-semibold">
                        Property details
                      </h3>
                    </header>
                    <dl className="grid grid-cols-2 gap-x-4 gap-y-3 px-3.5 py-3 text-sm">
                      <Detail
                        className="max-sm:hidden"
                        label="Year built"
                        value={
                          p.yearBuilt && p.yearBuilt > 0 ? String(p.yearBuilt) : "Not recorded"
                        }
                      />
                      <Detail
                        className="max-sm:hidden"
                        label="Residential area"
                        value={
                          p.residentialArea && p.residentialArea > 0
                            ? `${number(p.residentialArea)} sq ft`
                            : "Not recorded"
                        }
                      />
                      <Detail
                        label="Heating system"
                        value={
                          prepared?.heatingType ??
                          savedFuel?.heating_type ??
                          (selectedAssessor.data
                            ? assessorHeatingType(selectedAssessor.data)
                            : null) ??
                          (savedSelection.isFetching ? "Checking…" : "Not recorded")
                        }
                      />
                      <Detail
                        label="Heating fuel"
                        value={
                          <span className="inline-flex items-center gap-1.5">
                            <FuelIcon
                              fuel={prepared?.fuel ?? savedFuel?.fuel ?? "unknown"}
                              className="size-3.5 shrink-0"
                            />
                            <span>
                              {parcelFuelLabel(prepared?.fuel ?? savedFuel?.fuel, {
                                unavailable:
                                  !prepared &&
                                  (fuelState.unavailable || fuel.selectedFuelUnavailable),
                                pending:
                                  !prepared &&
                                  (savedSelection.isFetching ||
                                    fuelState.pending ||
                                    fuel.selectedFuelPending),
                              })}
                            </span>
                          </span>
                        }
                      />
                    </dl>
                    <dl className="grid grid-cols-1 gap-x-4 gap-y-3 border-t border-border px-3.5 py-3 text-sm sm:grid-cols-2">
                      <Detail
                        label={`Total assessed value${p.fiscalYear ? ` · FY ${p.fiscalYear}` : ""}`}
                        value={p.assessedValue == null ? "Not recorded" : money(p.assessedValue)}
                      />
                      <Detail
                        className="max-sm:hidden"
                        label="Recorded owner"
                        value={p.owner?.trim() || "Not recorded"}
                      />
                      <Detail
                        label="Owner mailing address"
                        value={p.mailingAddress?.trim() || "Not recorded"}
                        wide
                      />
                    </dl>
                    {savedSelection.isError && (
                      <p
                        role="status"
                        className="border-t border-border px-3.5 py-2 text-xs text-muted-foreground"
                      >
                        Additional assessment details could not load.{" "}
                        <button
                          type="button"
                          className="font-medium underline"
                          onClick={() => void savedSelection.refetch()}
                        >
                          Retry
                        </button>
                      </p>
                    )}
                  </section>
                  {propertyLocation && (
                    <div className="flex flex-wrap items-center gap-2">
                      <Button
                        asChild
                        size="sm"
                        variant="outline"
                        className="h-9 bg-card px-3 text-xs shadow-xs max-sm:min-h-11"
                      >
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
                          <MapIcon className="size-3.5" aria-hidden="true" />
                          <span>Map view</span>
                          <ExternalLink className="size-3 opacity-60" aria-hidden="true" />
                        </a>
                      </Button>
                      <Button
                        asChild
                        size="sm"
                        variant="outline"
                        className="h-9 bg-card px-3 text-xs shadow-xs max-sm:min-h-11"
                      >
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
                          <Camera className="size-3.5" aria-hidden="true" />
                          <span>Street View</span>
                          <ExternalLink className="size-3 opacity-60" aria-hidden="true" />
                        </a>
                      </Button>
                    </div>
                  )}
                  <a
                    href="https://www.mass.gov/info-details/massgis-data-property-tax-parcels"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground underline"
                  >
                    About the source data
                    <ExternalLink className="size-3" />
                  </a>
                </div>
              ) : (
                <>
                  <div className="shrink-0 space-y-2 border-b border-border px-4 pb-3 pt-2 sm:px-5">
                    <div className="flex items-center justify-between gap-2">
                      {renderResultsTabs(true)}
                      <Button
                        size="icon"
                        variant="ghost"
                        className="size-8 shrink-0 text-muted-foreground hover:text-foreground"
                        aria-label="Hide results panel"
                        onClick={closeResults}
                      >
                        <X className="size-4" />
                      </Button>
                    </div>
                    {view !== "saved" && (
                      <>
                        <h2
                          ref={resultsHeading}
                          tabIndex={-1}
                          className="flex items-center gap-2 rounded text-sm font-semibold"
                        >
                          <List className="size-4 shrink-0" aria-hidden="true" />
                          {view === "search"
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
                              : "Choose a property below or select a dot on the map."}
                        </p>
                      </>
                    )}
                    {view === "search" && !lockedResult?.scope && (
                      <Button variant="ghost" size="sm" className="mt-2" onClick={clearSearch}>
                        <X className="mr-1 size-3" />
                        Clear search
                      </Button>
                    )}
                  </div>
                  <div className="flex-1 overflow-y-auto max-lg:pb-20">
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
                              void searchProperties(text, {
                                text,
                                magicKey: "monthly-parcels:saved",
                              });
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
                    {(resultsPanelPending || automaticMatch) && (
                      <p
                        role="status"
                        className="flex items-center gap-2 p-5 text-sm text-muted-foreground"
                      >
                        <LoadingSpinner />
                        {automaticMatch
                          ? "Opening property…"
                          : view === "saved"
                            ? "Loading saved properties…"
                            : hasCachedAreaResults
                              ? "Updating properties…"
                              : "Loading properties…"}
                      </p>
                    )}
                    {resultsTownError && (
                      <div role="alert" className="space-y-3 p-5 text-sm">
                        <p>Could not load the town map.</p>
                        <Button
                          size="sm"
                          variant="outline"
                          className="min-h-11"
                          onClick={() => void boundaries.refetch()}
                        >
                          Try again
                        </Button>
                      </div>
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
                    {(resultsPanelPending && !hasCachedAreaResults) ||
                    resultsTownError ||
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
                        ) : searchScope === "area" && !matchesPending ? (
                          completeCoverage ? (
                            "No properties match in this area."
                          ) : (
                            "The match count for this area is incomplete. Zoom in for local results."
                          )
                        ) : town ? (
                          "Select a parcel on the map for its household record, or zoom in to list the neighborhood."
                        ) : (
                          "Choose a town, zoom into a neighborhood, or search by address."
                        )}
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
                        const trackingStops = fieldAccess
                          ? field.destinations.filter((stop) =>
                              stop.record.parcelKeys.includes(feature.properties.key ?? ""),
                            )
                          : [];
                        const estimate = mapEstimateStatus[feature.properties.footprint];
                        const recordedFuel = fuel.rows.get(feature.properties.key ?? "")?.fuel;
                        const owners = feature.properties.key
                          ? (parcelListSummary.data?.ownersByKey[feature.properties.key] ?? [])
                          : [];
                        const rowMarker =
                          parcelListSummary.data?.statusesByKey[feature.properties.key ?? ""];
                        const isSaved =
                          view === "saved" ||
                          Boolean(
                            feature.properties.key && savedKeySet.has(feature.properties.key),
                          );
                        return (
                          <div key={feature.properties.objectId} className="border-b border-border">
                            <button
                              type="button"
                              data-parcel-result={feature.properties.objectId}
                              className="group flex w-full gap-3 px-4 py-3 text-left transition-colors hover:bg-muted/60 focus-visible:bg-muted focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
                              onPointerEnter={(event) => {
                                if (event.pointerType !== "mouse") return;
                                window.clearTimeout(rowWarmTimer.current);
                                rowWarmTimer.current = window.setTimeout(
                                  () => warmProperty(feature.properties),
                                  150,
                                );
                              }}
                              onPointerLeave={() => window.clearTimeout(rowWarmTimer.current)}
                              onFocus={() => warmProperty(feature.properties)}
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
                                {(propertyOwners?.[feature.properties.key ?? ""] ||
                                  feature.properties.owner?.trim()) && (
                                  <span className="mt-1 block text-xs text-muted-foreground">
                                    {propertyOwners?.[feature.properties.key ?? ""] ||
                                      feature.properties.owner}
                                  </span>
                                )}
                                {fuelMode && (
                                  <span className="mt-1 inline-flex items-center gap-1.5 text-xs font-medium">
                                    <FuelIcon
                                      fuel={recordedFuel ?? "unknown"}
                                      className="size-3.5 shrink-0"
                                    />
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
                              {
                                <TooltipProvider delayDuration={150}>
                                  <span className="ml-auto flex shrink-0 flex-col items-end gap-1.5 self-start pt-0.5">
                                    {rowMarker ? (
                                      <StatusLabel status={rowMarker} />
                                    ) : (
                                      <span className="rounded-full border bg-card px-2 py-1 text-[11px] font-medium">
                                        {parcelListSummary.isPending
                                          ? "Checking..."
                                          : parcelListSummary.isError
                                            ? "Status unavailable"
                                            : "Unassigned"}
                                      </span>
                                    )}
                                    {owners.length > 0 && (
                                      <Tooltip>
                                        <TooltipTrigger asChild>
                                          <span className="inline-flex items-center">
                                            {owners.slice(0, 3).map((person, index) => (
                                              <ProfileAvatar
                                                key={person.id}
                                                name={person.name}
                                                path={person.avatarPath}
                                                className={cn(
                                                  "size-7 border-2 border-card text-[10px]",
                                                  index > 0 && "-ml-1.5",
                                                )}
                                              />
                                            ))}
                                            {owners.length > 3 && (
                                              <span className="-ml-1.5 grid size-7 shrink-0 place-items-center rounded-full border-2 border-card bg-muted text-[10px] font-semibold text-foreground">
                                                +{owners.length - 3}
                                              </span>
                                            )}
                                          </span>
                                        </TooltipTrigger>
                                        <TooltipContent>
                                          Assigned to {owners.map((o) => o.name).join(", ")}
                                        </TooltipContent>
                                      </Tooltip>
                                    )}
                                    {isSaved && (
                                      <Tooltip>
                                        <TooltipTrigger asChild>
                                          <span
                                            aria-label="Saved prospect"
                                            className="inline-flex size-7 items-center justify-center rounded-md border border-positive/35 bg-positive-soft text-positive dark:border-positive/40 dark:bg-positive/20 dark:text-emerald-300"
                                          >
                                            <Bookmark
                                              className="size-3.5 fill-current"
                                              aria-hidden="true"
                                            />
                                          </span>
                                        </TooltipTrigger>
                                        <TooltipContent>Saved prospect</TooltipContent>
                                      </Tooltip>
                                    )}
                                  </span>
                                </TooltipProvider>
                              }
                            </button>
                            {trackingStops.length > 0 && (
                              <div className="flex flex-wrap gap-2 px-4 pb-3">
                                {trackingStops.map(({ record }) => (
                                  <Button
                                    key={record.id}
                                    size="sm"
                                    onClick={() => startTrackingTo(record.id)}
                                    aria-label={`Start tracking to ${record.address || record.name}${record.unit?.startsWith("unit:") ? " " + record.unit.slice(5) : ""}`}
                                  >
                                    <Navigation className="size-4" /> Start tracking
                                    {trackingStops.length > 1 &&
                                      record.unit?.startsWith("unit:") &&
                                      ` · ${record.unit.slice(5)}`}
                                  </Button>
                                ))}
                              </div>
                            )}
                          </div>
                        );
                      })
                    )}
                    {!resultsPanelPending &&
                      !resultsTownError &&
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

function Detail({
  label,
  value,
  wide,
  className,
}: {
  label: string;
  value: ReactNode;
  wide?: boolean;
  className?: string;
}) {
  return (
    <div className={cn(wide && "col-span-2", className)}>
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="mt-1 break-words font-medium">{value}</dd>
    </div>
  );
}
