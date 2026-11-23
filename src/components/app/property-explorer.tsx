import { ExplorerFuelFilters, ExplorerPropertyFilters } from "./explorer-fuel-filters";
import { useExplorerFuel } from "./use-explorer-fuel";
import { useExplorerCrmFilter } from "./use-explorer-crm-filter";
import { useParcelBlocks } from "./use-parcel-blocks";
import { useOrgMembers } from "./leads-ui";
import type { ParcelCrmStage } from "@/lib/parcel-crm-filter";
import { FUEL_STYLES, type ParcelFuel } from "@/lib/parcel-fuel";
import { LoadingSpinner } from "@/components/ui/loading-spinner";
import { PendingLabel } from "./prelead-feedback";
import { AssignStreet } from "./assign-street";
import { AssignExplorerHousehold, type AssignmentSelection } from "./household-sales";
import { lazy, Suspense, useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Bookmark,
  Camera,
  Check,
  ChevronLeft,
  ExternalLink,
  Layers,
  LocateFixed,
  List,
  MapPin,
  Map as MapIcon,
  Search,
  X,
} from "lucide-react";
import { toast } from "sonner";
import {
  queryParcels,
  getParcelMunicipalities,
  getParcelMapRoads,
  getTownParcelSnapshot,
  listPropertyProspects,
  savePropertyProspect,
  removePropertyProspect,
  linkPropertyLead,
  getPropertyProspect,
} from "@/lib/parcels.functions";
import { getEstimateMapStatus } from "@/lib/household-estimates.functions";
import { listParcelFuels } from "@/lib/parcel-fuel.functions";
import type { AssessorResult } from "@/lib/assessor";
import { OUTREACH_LABELS, type OutreachStatus } from "@/lib/household-sales";
import { getPropertyAssignments } from "@/lib/household-sales.functions";
import type { ParcelHoverTarget } from "./parcel-map";
import { listLeads } from "@/lib/leads.functions";
import {
  boundsSchema,
  searchLocation,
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
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ParcelAddressSearch } from "./parcel-address-search";
import { ParcelAssessor } from "./parcel-assessor";
import { countLabel } from "@/lib/count-label";
import { mapBoundsCenter, mapGeometryBounds, mapLabel, roadViewport } from "@/lib/parcel-map-view";
import { PARCEL_PILOT_TOWNS, parcelPilotViewport } from "@/lib/parcel-town-snapshot";
const MapCanvas = lazy(() => import("./parcel-map"));
const empty: ParcelCollection = { type: "FeatureCollection", features: [] };
const noMunicipalities: NonNullable<Awaited<ReturnType<typeof getParcelMunicipalities>>> = [];
const money = (v: number | null | undefined) =>
  v == null
    ? "Not recorded"
    : new Intl.NumberFormat("en-US", {
        style: "currency",
        currency: "USD",
        maximumFractionDigits: 0,
      }).format(v);
const number = (v: number | null | undefined) =>
  v == null ? "Not recorded" : v.toLocaleString("en-US");

export default function PropertyExplorer() {
  const { activeOrg, hasPermission, isAdmin } = useWorkspace();
  const [assignmentBasket, setAssignmentBasket] = useState<AssignmentSelection[]>([]);
  const orgId = activeOrg.org_id;
  const management = isAdmin || activeOrg.custom_role === "manager";
  const canViewLeads = hasPermission("leads.view");
  const [townId, setTownId] = useState<number | null>(null);
  const members = useOrgMembers(orgId, management && hasPermission("team.view"));
  const [ownerFilter, setOwnerFilter] = useState("all");
  const [stageFilter, setStageFilter] = useState<ParcelCrmStage>("all");
  const owner = management ? ownerFilter : "mine";
  const stage = !canViewLeads && stageFilter === "lead" ? "all" : stageFilter;
  const crmActive = owner !== "all" || stage !== "all";
  const canSave = hasPermission("inbox.qualify");
  const fetchParcels = useServerFn(queryParcels);
  const fetchMunicipalities = useServerFn(getParcelMunicipalities);
  const fetchRoads = useServerFn(getParcelMapRoads);
  const fetchParcelFuel = useServerFn(listParcelFuels);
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
  const [colorByFuel, setColorByFuel] = useState(false);
  const [activeFuels, setActiveFuels] = useState<ParcelFuel[]>([]);
  const fuelMode = colorByFuel || activeFuels.length > 0;
  const resultsToggle = useRef<HTMLButtonElement>(null);
  const savedToggle = useRef<HTMLButtonElement>(null);
  const searchForm = useRef<HTMLFormElement>(null);
  const resultsId = useId();
  const [viewport, setViewport] = useState<{
    bounds: [number, number, number, number];
    zoom: number;
    filterFit: boolean;
  } | null>(null);

  const municipalities = useQuery({
    queryKey: ["parcel-municipality", orgId, "overview"],
    queryFn: ({ signal }) => fetchMunicipalities({ data: { orgId }, signal }),
    staleTime: 24 * 60 * 60_000,
    retry: false,
  });
  const overviewTown = municipalities.data?.find(({ properties }) => properties.id === townId);
  const individualTown = useQuery({
    queryKey: ["parcel-municipality", orgId, townId],
    queryFn: ({ signal }) => fetchMunicipalities({ data: { orgId, townId: townId! }, signal }),
    enabled: townId !== null && !overviewTown,
    staleTime: 24 * 60 * 60_000,
    retry: false,
  });
  const town =
    overviewTown ?? individualTown.data?.find(({ properties }) => properties.id === townId);
  const townOptions = useMemo(
    () =>
      (municipalities.data ?? (town ? [town] : []))
        .map(({ properties }) => ({
          id: properties.id,
          name: mapLabel(properties.name),
        }))
        .sort((a, b) => a.name.localeCompare(b.name)),
    [municipalities.data, town],
  );
  const boundaries = townId === null ? municipalities : individualTown;
  const boundariesPending = !town && boundaries.isPending;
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
    enabled: streetReady === false && Boolean(town && roadArea),
    staleTime: 30 * 60_000,
    retry: false,
    placeholderData: (previous, prior) => (prior?.queryKey[2] === townId ? previous : undefined),
  });
  const [area, setArea] = useState<ParcelQuery | null>(null);
  const [searchQuery, setSearchQuery] = useState<ParcelQuery | null>(null);
  const [searchPropertyTown, setSearchPropertyTown] = useState<number | null>(null);
  const [point, setPoint] = useState<ParcelQuery | null>(null);
  const [term, setTerm] = useState("");
  const [pickedAddress, setPickedAddress] = useState<AddressSuggestion | null>(null);
  const [searchRevision, setSearchRevision] = useState(0);
  const [view, setView] = useState<"area" | "search" | "saved" | "point">("area");
  const [selected, setSelected] = useState<ParcelFeature | null>(null);
  const [autoSelect, setAutoSelect] = useState(false);
  const [focus, setFocus] = useState<ParcelFeature | null>(null);
  const [savedPage, setSavedPage] = useState(1);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const [snapshotAt, setSnapshotAt] = useState<string | null>(null);
  const [isSavedSnapshot, setIsSavedSnapshot] = useState(false);
  const [selectedSaved, setSelectedSaved] = useState<PropertyProspect | null>(null);
  const [lockedResult, setLockedResult] = useState<ParcelResult | null>(null);
  const [mapTownFocus, setMapTownFocus] = useState<[number, number, number, number] | null>(null);
  const activeScope = lockedResult?.scope ?? null;
  const searchFocus = useMemo(
    () =>
      lockedResult?.scope?.bounds ??
      (lockedResult ? parcelCollectionBounds(lockedResult.collection) : null) ??
      mapTownFocus ??
      townBounds,
    [lockedResult, mapTownFocus, townBounds],
  );
  const spatialTown = townId !== null && Object.hasOwn(PARCEL_PILOT_TOWNS, townId) ? townId : null;
  const [pendingSaved, setPendingSaved] = useState<PropertyProspect | null>(null);
  const [focusRequest, setFocusRequest] = useState(0);
  const [showWholeTown, setShowWholeTown] = useState(true);
  const onViewport = useCallback(
    (bounds: [number, number, number, number], zoom: number, filterFit = false) =>
      setViewport({ bounds, zoom, filterFit }),
    [],
  );
  const onPoint = useCallback(
    (longitude: number, latitude: number) => {
      if (!town) return;
      setPoint({ mode: "point", longitude, latitude });
      setView("point");
      setPanelOpen(true);
      setAutoSelect(true);
      setSelected(null);
      setSelectedSaved(null);
    },
    [town],
  );
  const parcelViewport = useMemo(() => {
    if (!viewport || !townBounds || viewport.zoom < PARCEL_MIN_ZOOM) return null;
    const [w, s, e, n] = viewport.bounds;
    const clipped = boundsSchema.safeParse([
      Math.max(w, townBounds[0]),
      Math.max(s, townBounds[1]),
      Math.min(e, townBounds[2]),
      Math.min(n, townBounds[3]),
    ]);
    return clipped.success ? clipped.data : null;
  }, [viewport, townBounds]);
  const zoomedIn = Boolean(parcelViewport);
  const fetchSnapshot = useServerFn(getTownParcelSnapshot);
  const snapshot = useQuery({
    queryKey: ["parcel-block-snapshot", orgId, spatialTown],
    queryFn: ({ signal }) =>
      fetchSnapshot({ data: { orgId, townId: spatialTown!, spatialOnly: true }, signal }),
    enabled: spatialTown !== null,
    staleTime: 60_000,
    retry: false,
  });
  const pilotBlocks = useParcelBlocks({
    orgId,
    townId: spatialTown,
    version: snapshot.data?.spatial ? snapshot.data.version : undefined,
    bounds: parcelViewport,
    townBounds,
    category,
    fullAssessments: fuelMode,
  });
  useEffect(() => {
    if (!parcelViewport || !town) return;
    const timer = window.setTimeout(() => {
      const snapped = spatialTown ? parcelPilotViewport(parcelViewport) : parcelViewport;
      const bounds = boundsSchema.safeParse(snapped).success ? snapped : parcelViewport;
      setArea((previous) => {
        if (
          previous?.mode === "viewport" &&
          previous.category === category &&
          !bounds.some((bound, index) => Math.abs(bound - previous.bounds[index]!) > 0.0001)
        )
          return previous;
        return { mode: "viewport", bounds, category };
      });
    }, 220);
    return () => window.clearTimeout(timer);
  }, [parcelViewport, category, town, spatialTown]);
  const viewportQuery = useQuery({
    queryKey: ["parcels", orgId, townId, area, Boolean(spatialTown && fuelMode)],
    queryFn: ({ signal }) =>
      fetchParcels({
        data: { orgId, query: area!, townId: townId!, fullAssessments: fuelMode },
        signal,
      }),
    enabled: Boolean(
      area && town && zoomedIn && !pilotBlocks.active && !(spatialTown && snapshot.isPending),
    ),
    placeholderData: (previous, prior) =>
      prior?.queryKey[2] === townId && prior?.queryKey[4] === Boolean(spatialTown && fuelMode)
        ? previous
        : undefined,
    staleTime: 5 * 60_000,
    gcTime: 5 * 60_000,
    retry: false,
  });
  const areaQuery = pilotBlocks.active ? pilotBlocks : viewportQuery;
  const activeQuery = view === "search" ? searchQuery : view === "point" ? point : null;
  const queryTown =
    activeQuery?.mode === "point"
      ? townId
      : activeQuery?.mode === "property"
        ? searchPropertyTown
        : null;
  const results = useQuery({
    queryKey: queryTown
      ? ["parcel-search", orgId, activeQuery, queryTown]
      : ["parcel-search", orgId, activeQuery],
    queryFn: ({ signal }) =>
      fetchParcels({
        data: { orgId, query: activeQuery!, ...(queryTown ? { townId: queryTown } : {}) },
        signal,
      }),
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
        setArea(null);
        setViewport(null);
        setFallbackArea(null);
        setTownId(matchedTown);
      }
      setLockedResult(result);
      setMapTownFocus(null);
      setShowWholeTown(false);
      if (searchQuery.mode === "town" && !result.scope && !result.collection.features.length) {
        setView("area");
        setPanelOpen(false);
      }
    } else if (matchedTown === townId && result.scope) {
      setLockedResult(result);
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
    staleTime: 60_000,
    retry: false,
  });
  const selectedProspect = useQuery({
    queryKey: ["property-prospects", orgId, "selection", selected?.properties.key],
    queryFn: () => fetchProspect({ data: { orgId, key: selected!.properties.key! } }),
    enabled: Boolean(selected?.properties.key && saved.data && !saved.data.unavailable),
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
    onSuccess: () => {
      toast.success("Property saved to prospects");
      setSavedPage(1);
      void client.invalidateQueries({ queryKey: ["property-prospects", orgId] });
    },
    onError: (e) => toast.error(e.message),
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
    onError: (e) => toast.error(e.message),
  });
  const data = view === "area" ? areaQuery : results;
  const mapAreaFeatures = areaQuery.data?.collection.features ?? empty.features;
  const parcelListPending =
    view === "saved"
      ? saved.isPending
      : Boolean(activeQuery || (town && zoomedIn)) && data.isPending;
  const listError = view === "saved" ? saved.isError : data.isError;
  const listNotice = data.data?.notice;
  const baseFeatures =
    view === "saved"
      ? (saved.data?.prospects.map((prospect) => prospect.snapshot) ?? [])
      : view === "area"
        ? zoomedIn
          ? mapAreaFeatures
          : empty.features
        : (data.data?.collection.features ?? empty.features);
  const neighborhood = zoomedIn ? mapAreaFeatures : empty.features;
  const fuelFeatures = useMemo(() => {
    const source =
      view === "saved"
        ? [...neighborhood, ...(saved.data?.prospects.map((prospect) => prospect.snapshot) ?? [])]
        : [...neighborhood, ...(view === "area" ? [] : (results.data?.collection.features ?? []))];
    return [
      ...new Map(
        source
          .filter(({ properties }) => category === "all" || properties.category === category)
          .map((feature) => [feature.properties.objectId, feature]),
      ).values(),
    ];
  }, [view, saved.data, results.data, neighborhood, category]);
  const fuel = useExplorerFuel(orgId, fuelFeatures, fuelMode);
  const rawMapFeatures =
    zoomedIn && pilotBlocks.active && !fuelMode && !crmActive
      ? pilotBlocks.mapFeatures
      : neighborhood;
  const crm = useExplorerCrmFilter(orgId, [neighborhood, baseFeatures], owner, stage);
  const listPending = parcelListPending || crm.pending;
  const matchesCrm = (key: string | null) => !crmActive || Boolean(key && crm.matches.has(key));
  const hoverKeys = useMemo(() => {
    if (!hoverParcel) return [];
    return [
      ...new Set(
        fuelFeatures.flatMap(({ properties }) =>
          properties.footprint === hoverParcel.footprint &&
          properties.key &&
          properties.key !== hoverParcel.key
            ? [properties.key]
            : [],
        ),
      ),
    ]
      .sort()
      .slice(0, 100);
  }, [fuelFeatures, hoverParcel]);
  const hoverAssignments = useQuery({
    queryKey: ["property-assignments", orgId, hoverParcel, hoverKeys],
    queryFn: ({ signal }) =>
      fetchAssignments({
        data: {
          orgId,
          key: hoverParcel!.key,
          map: { footprint: hoverParcel!.footprint, relatedKeys: hoverKeys },
        },
        signal,
      }),
    enabled: Boolean(hoverParcel),
    staleTime: 30_000,
    retry: false,
  });
  const hoverFuel = useQuery({
    queryKey: ["parcel-hover-fuel", orgId, hoverParcel?.key],
    queryFn: ({ signal }) => fetchParcelFuel({ data: { orgId, keys: [hoverParcel!.key] }, signal }),
    enabled: Boolean(hoverParcel) && !fuelMode,
    staleTime: 60_000,
    retry: false,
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
    return {
      ...hoverParcel,
      fuel:
        hoverFuel.data && !hoverFuel.data.unavailable
          ? (hoverFuel.data.rows[0]?.fuel ?? "unknown")
          : undefined,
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
  const fuelFor = (feature: ParcelFeature) => mapFuels[feature.properties.footprint] ?? "unknown";
  const features = baseFeatures.filter(
    (feature) =>
      (category === "all" || feature.properties.category === category) &&
      (view !== "area" || !townId || feature.properties.townId === townId) &&
      (!activeFuels.length ||
        Boolean(
          mapFuelQuery.data &&
          !mapFuelQuery.data.unavailable &&
          activeFuels.includes(fuelFor(feature)),
        )) &&
      matchesCrm(feature.properties.key),
  );
  const unknownFuelCount = Object.values(mapFuels).filter((value) => value === "unknown").length;
  const fuelColors = useMemo(
    () =>
      colorByFuel
        ? Object.fromEntries(
            Object.entries(mapFuels).map(([key, value]) => [key, FUEL_STYLES[value].color]),
          )
        : undefined,
    [colorByFuel, mapFuels],
  );
  const selectionResult = !data.isFetching && data.isSuccess ? data.data : null;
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
  const selectionRetrievedAt = selectionResult?.retrievedAt ?? null;
  useEffect(() => {
    if (!autoSelect || (view !== "point" && view !== "search") || !selectionResult || crm.pending)
      return;
    setAutoSelect(false);
    if (!automaticMatch) return;
    if (view === "search" && searchForm.current?.contains(document.activeElement))
      focusAfterSelection.current = true;
    setSelected(automaticMatch);
    setSnapshotAt(selectionRetrievedAt);
    setIsSavedSnapshot(false);
    setConfirmRemove(false);
  }, [autoSelect, automaticMatch, selectionResult, selectionRetrievedAt, view, crm.pending]);
  const collection = useMemo(
    () =>
      parcelDisplayCollection({
        type: "FeatureCollection",
        features: rawMapFeatures.filter(
          ({ properties }) =>
            (category === "all" || properties.category === category) &&
            (!activeFuels.length ||
              Boolean(
                mapFuelQuery.data &&
                !mapFuelQuery.data.unavailable &&
                activeFuels.includes(mapFuels[properties.footprint] ?? "unknown"),
              )) &&
            (!crmActive || Boolean(properties.key && crm.matches.has(properties.key))),
        ),
      }),
    [rawMapFeatures, category, activeFuels, mapFuels, mapFuelQuery.data, crmActive, crm.matches],
  );
  const estimateFootprints = useMemo(
    () =>
      zoomedIn
        ? [...new Set(collection.features.map((f) => f.properties.footprint))].sort().slice(0, 5000)
        : [],
    [collection, zoomedIn],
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
      (spatialTown && view === "area")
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
    setSnapshotAt(
      fromSaved?.retrieved_at ??
        (view === "search"
          ? data.data?.retrievedAt
          : (lockedResult?.retrievedAt ?? data.data?.retrievedAt)) ??
        null,
    );
    setIsSavedSnapshot(Boolean(fromSaved));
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
    setSnapshotAt(fromSaved?.retrieved_at ?? data.data?.retrievedAt ?? null);
    setIsSavedSnapshot(Boolean(fromSaved));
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
    setHoverParcel(null);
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
    setShowWholeTown(nextTownId === null);
    setFocusRequest((n) => n + 1);
    setArea(null);
    setViewport(null);
    setFallbackArea(null);
    setPanelOpen(false);
  };
  const clearSearch = () => browseTown(null);
  const townName = town ? mapLabel(town.properties.name) : "";
  const startSearch = (suggestion?: AddressSuggestion) => {
    const input = suggestion?.text ?? term.trim();
    const townTerm = input.replace(/,\s*(?:MA|Massachusetts)$/i, "").trim();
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
    setAutoSelect(false);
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
  const submitSearch = (event: React.FormEvent) => {
    event.preventDefault();
    startSearch(pickedAddress ?? undefined);
  };
  const visibleSelected = selected && matchesCrm(selected.properties.key) ? selected : null;
  const matchedParcel =
    lockedResult?.scope?.kind === "address" ? lockedResult.collection.features[0] : undefined;
  const p = visibleSelected?.properties;
  const coordinates = visibleSelected ? mapBoundsCenter(parcelBounds(visibleSelected)) : null;
  const propertyLocation = coordinates
    ? `${coordinates[1].toFixed(6)},${coordinates[0].toFixed(6)}`
    : null;
  const selectedEstimate = p ? mapEstimateStatus[p.footprint] : undefined;
  const searching = view === "search" && Boolean(activeQuery) && results.isFetching;
  const showResultsCount =
    !listPending &&
    !listError &&
    !automaticMatch &&
    (view === "saved"
      ? Boolean(saved.data && !saved.data.unavailable)
      : Boolean(activeQuery || area));
  const filtersActive = category !== "all" || activeFuels.length > 0 || crmActive;
  const resultsCount =
    view === "saved" && !filtersActive ? (saved.data?.total ?? 0) : features.length;
  const closeResults = () => {
    setPendingSaved(null);
    setPanelOpen(false);
    (view === "saved" ? savedToggle : resultsToggle).current?.focus();
  };
  const fuelStatus = fuelMode && (
    <div className="space-y-2 rounded-lg border bg-card p-2.5 text-xs shadow-sm">
      <p role="status" className="font-medium">
        {mapFuelQuery.isFetching
          ? "Loading recorded fuels…"
          : mapFuelQuery.isError
            ? "Could not load recorded fuels."
            : `${Object.keys(mapFuels).length - unknownFuelCount} parcels with fuel · ${unknownFuelCount} unknown`}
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
          {fuel.mutation.error.message}
        </p>
      )}
      {activeFuels.length > 0 && (
        <p className="text-muted-foreground">
          {collection.features.length.toLocaleString()} matching parcels on the map. Street
          assignment covers the full street.
        </p>
      )}
      {fuel.progress.unavailable > 0 && (
        <p className="text-muted-foreground">{fuel.progress.unavailable} could not be checked.</p>
      )}
    </div>
  );
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <section
        className="relative isolate flex min-h-0 flex-1 flex-col overflow-hidden border-t bg-muted md:min-h-[480px]"
        aria-label="Massachusetts property explorer"
      >
        <div className="relative z-20 shrink-0 space-y-2 border-b border-border bg-card px-2 py-2 sm:px-4">
          <div className="flex flex-col gap-2 xl:flex-row xl:items-start xl:justify-between">
            <form
              ref={searchForm}
              role="search"
              aria-label="Find a property"
              onSubmit={submitSearch}
              className="relative z-10 min-w-0 flex-1 xl:max-w-[38rem]"
              aria-busy={searching}
            >
              <Label htmlFor="parcel-search" className="sr-only">
                Town, address, or street
              </Label>
              <div className="flex items-center gap-1.5">
                <div className="min-w-0 flex-1">
                  <ParcelAddressSearch
                    orgId={orgId}
                    includeTowns
                    town={term.includes(",") ? "" : townName}
                    value={term}
                    invalid={Boolean(searchError)}
                    descriptionId={searchError ? "parcel-search-error" : undefined}
                    onChange={(value) => {
                      setSearchError("");
                      if (!value.trim() && lockedResult?.scope) {
                        clearSearch();
                        return;
                      }
                      setTerm(value);
                      setPickedAddress(null);
                    }}
                    onPick={(suggestion) => {
                      setTerm(suggestion.text);
                      setPickedAddress(suggestion);
                      startSearch(suggestion);
                    }}
                  />
                </div>
                <Button type="submit" className="h-11 min-w-11 shrink-0 gap-2 px-3">
                  {searching ? (
                    <LoadingSpinner className="size-4" />
                  ) : (
                    <Search aria-hidden="true" />
                  )}
                  <span>{searching ? "Searching…" : "Search"}</span>
                </Button>
              </div>
              {searchError && (
                <p
                  id="parcel-search-error"
                  role="alert"
                  className="px-1 pt-2 text-xs text-destructive"
                >
                  {searchError}
                </p>
              )}
            </form>
            <div className="flex flex-wrap items-center gap-1.5">
              <ExplorerFuelFilters fuels={activeFuels} onFuels={setActiveFuels} />
              <ExplorerPropertyFilters
                category={category}
                onCategory={setCategory}
                owner={owner}
                onOwner={(next) => {
                  setOwnerFilter(next);
                  setSelected(null);
                  setFocus(null);
                  if (next !== "all" && next !== "unassigned") setPanelOpen(true);
                }}
                stage={stage}
                onStage={setStageFilter}
                management={management}
                canViewLeads={canViewLeads}
                owners={(members.data ?? []).map((member) => ({
                  id: member.user_id,
                  name: member.full_name ?? member.email,
                }))}
              />
              <div
                className="flex gap-0.5 rounded-lg bg-muted/55 px-0.5"
                role="group"
                aria-label="Property results view"
              >
                <Button
                  size="sm"
                  className="h-11 shadow-none"
                  variant={panelOpen && view !== "saved" ? "secondary" : "ghost"}
                  ref={resultsToggle}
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
                  Results
                </Button>
                <Button
                  size="sm"
                  className="h-11 shadow-none"
                  variant={panelOpen && view === "saved" ? "secondary" : "ghost"}
                  ref={savedToggle}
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
                  Saved{saved.data && !saved.data.unavailable ? ` (${saved.data.total})` : ""}
                </Button>
              </div>
            </div>
          </div>
          {view === "search" &&
            !searching &&
            (results.isError ||
              (results.isSuccess &&
                !results.data.townId &&
                !results.data.collection.features.length)) && (
              <p role="status" className="px-1 text-xs text-muted-foreground">
                {results.isError
                  ? results.error.message
                  : (results.data?.notice ?? "No matching properties found.")}
              </p>
            )}
          <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 border-t pt-1">
            <select
              aria-label="Select a city or town"
              className="h-11 max-w-full rounded-md border border-border bg-card px-2 text-sm focus-visible:outline-2 focus-visible:outline-ring"
              value={townId ?? ""}
              onChange={(event) =>
                browseTown(event.target.value ? Number(event.target.value) : null)
              }
              disabled={townId === null && !townOptions.length}
            >
              <option value="">All of Massachusetts</option>
              {townId !== null && !townOptions.some(({ id }) => id === townId) && (
                <option value={townId}>Selected town</option>
              )}
              {townOptions.map(({ id, name }) => (
                <option key={id} value={id}>
                  {name}
                </option>
              ))}
            </select>
            {townId !== null && (
              <div className="flex flex-wrap gap-1">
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
                    variant="ghost"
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
                {(activeScope || zoomedIn) && (
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => {
                      setShowWholeTown(!activeScope || !showWholeTown);
                      setFocusRequest((n) => n + 1);
                    }}
                  >
                    <LocateFixed className="size-3.5" />{" "}
                    {activeScope && showWholeTown ? "Zoom to match" : "Whole town"}
                  </Button>
                )}
                {term.trim() && (
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => {
                      browseTown(townId);
                      searchForm.current?.querySelector("input")?.focus();
                    }}
                  >
                    <X className="size-3.5" /> Clear search
                  </Button>
                )}
              </div>
            )}
          </div>
        </div>
        <div
          className={`relative grid min-h-0 flex-1 grid-rows-[minmax(0,1fr)] overflow-hidden [--property-sheet-height:52%] ${panelOpen || selected ? "lg:grid-cols-[minmax(0,1fr)_clamp(20rem,30vw,25rem)]" : "grid-cols-1"}`}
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
              <MapCanvas
                collection={zoomedIn ? collection : empty}
                municipalities={municipalities.data ?? individualTown.data ?? noMunicipalities}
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
                selected={visibleSelected ?? matchedParcel ?? null}
                focus={focus}
                scope={null}
                {...(activeScope?.kind === "street" ? { searchOutline: activeScope.geometry } : {})}
                focusRequest={focusRequest}
                panelOpen={panelOpen || Boolean(selected)}
                townLoading={zoomedIn && !areaQuery.data && !areaQuery.isError}
                townId={townId}
                onBrowse={browseTown}
                {...(fuelColors ? { parcelColors: fuelColors } : {})}
                {...(fuelMode ? { parcelFuels: mapFuels } : {})}
                restrictToVisible={filtersActive}
                {...(crmPreview ? { crmPreview } : {})}
                onHoverParcel={setHoverParcel}
                onViewport={onViewport}
                onPoint={onPoint}
              />
            </Suspense>
            {boundariesPending && (
              <p
                role="status"
                className="pointer-events-none absolute bottom-3 left-3 rounded-md border bg-card px-3 py-2 text-xs shadow-sm"
              >
                Loading town boundaries…
              </p>
            )}
            {boundariesError && (
              <p
                role="status"
                className="absolute bottom-3 left-3 right-3 w-fit rounded-md border bg-card px-3 py-2 text-xs shadow-sm"
              >
                Town boundaries could not load. Address search is available.{" "}
                <button className="underline" onClick={() => void boundaries.refetch()}>
                  Retry boundaries
                </button>
              </p>
            )}
            {!boundariesPending && !boundariesError && !town && !panelOpen && !selected && (
              <p className="pointer-events-none absolute bottom-3 left-3 max-w-[calc(100%-5rem)] rounded-md border bg-card px-3 py-2 text-xs shadow-sm">
                Choose a town on the map or use the search above.
              </p>
            )}
            {town && zoomedIn && (areaQuery.isError || pilotBlocks.failed) && (
              <p
                role="status"
                className="absolute bottom-3 left-3 max-w-[calc(100%-5rem)] rounded-md border bg-card px-3 py-2 text-xs shadow-sm"
              >
                {areaQuery.data ? "Some properties could not load." : "This area could not load."}{" "}
                <button
                  type="button"
                  className="underline"
                  onClick={() => {
                    if (pilotBlocks.active) void snapshot.refetch();
                    void areaQuery.refetch();
                  }}
                >
                  Retry parcels
                </button>
              </p>
            )}
            {pilotBlocks.active &&
              pilotBlocks.isFetching &&
              areaQuery.data &&
              !pilotBlocks.failed &&
              !panelOpen && (
                <p
                  role="status"
                  className="pointer-events-none absolute bottom-3 right-3 max-w-[calc(100%-5rem)] rounded-md border bg-card px-3 py-2 text-xs shadow-sm"
                >
                  Loading nearby properties…
                </p>
              )}
            {town &&
              zoomedIn &&
              areaQuery.data &&
              !areaQuery.isFetching &&
              !panelOpen &&
              !selected &&
              (areaQuery.data.truncated ||
                (!areaQuery.data.collection.features.length && !filtersActive)) && (
                <p
                  role="status"
                  className="pointer-events-none absolute bottom-3 right-3 max-w-[calc(100%-5rem)] rounded-md border bg-card px-3 py-2 text-xs shadow-sm"
                >
                  {areaQuery.data.truncated
                    ? "Zoom in to see more properties in this area."
                    : "No properties in view. Pan the map or search for an address."}
                </p>
              )}
            {filtersActive && (crm.error || crm.pending) && (
              <p
                role="status"
                className="pointer-events-none absolute bottom-3 right-3 z-10 max-w-[calc(100%-5rem)] rounded-md border bg-card px-3 py-2 text-xs shadow-sm"
              >
                {crm.error
                  ? "CRM filter results are unavailable."
                  : "Finding matching parcels\u2026"}
              </p>
            )}
            <details
              hidden={!town || !zoomedIn || areaQuery.isError || pilotBlocks.failed}
              className={`absolute left-3 z-10 max-w-[calc(100%-4rem)] rounded-lg border border-border bg-card shadow-sm ${
                panelOpen || selected
                  ? "bottom-[calc(var(--property-sheet-height)+0.5rem)] lg:bottom-3"
                  : "bottom-3"
              }`}
            >
              <summary className="flex min-h-11 cursor-pointer list-none items-center gap-1.5 px-3 text-xs font-medium focus-visible:outline-2 focus-visible:outline-ring [&::-webkit-details-marker]:hidden">
                <Layers className="size-3.5" aria-hidden="true" /> Map legend
                <span className="text-muted-foreground">
                  · {colorByFuel ? "Heating fuel" : "Property type"}
                </span>
              </summary>
              <label className="flex items-center justify-between gap-3 border-t p-2.5 text-xs font-medium">
                Map colors
                <select
                  className="rounded-md border bg-card px-2 py-1"
                  value={colorByFuel ? "fuel" : "property"}
                  onChange={(event) => setColorByFuel(event.target.value === "fuel")}
                >
                  <option value="property">Property type</option>
                  <option value="fuel">Heating fuel</option>
                </select>
              </label>
              <ul className="grid grid-cols-2 gap-x-3 gap-y-2 border-t border-border p-2.5 text-xs">
                {(colorByFuel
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
                <li className="flex items-center gap-1.5">
                  <span aria-hidden="true" className="size-2.5 shrink-0 rounded-sm bg-[#c6f279]" />
                  Selected
                </li>
              </ul>
            </details>
          </div>
          <aside
            id={resultsId}
            ref={resultsPanel}
            hidden={!panelOpen && !selected}
            className={`${panelOpen || selected ? "flex" : "hidden"} absolute inset-x-0 bottom-0 z-10 h-[var(--property-sheet-height)] min-h-0 flex-col overflow-hidden rounded-t-xl border-t border-border bg-card shadow-lg lg:static lg:h-auto lg:rounded-none lg:border-l lg:border-t-0 lg:shadow-none`}
            aria-label="Property details and results"
            onKeyDown={(event) => {
              if (
                event.key === "Escape" &&
                !selected &&
                !event.defaultPrevented &&
                event.currentTarget.contains(event.target as Node)
              )
                closeResults();
            }}
          >
            {p && selected && (
              <header className="shrink-0 space-y-2 border-b border-border px-4 py-2">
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
                    <ChevronLeft className="size-4" />
                    Back to results
                  </Button>
                  {currentSaved && (
                    <span className="rounded-full bg-muted px-2 py-1 text-[10px] font-medium">
                      Saved prospect
                    </span>
                  )}
                  {canSave && !currentSaved && (
                    <Button
                      size="sm"
                      variant="outline"
                      className="gap-1.5"
                      disabled={
                        !p.key ||
                        saveMutation.isPending ||
                        saved.data?.unavailable ||
                        saved.isError ||
                        saved.isPending ||
                        selectedProspect.isError ||
                        ((selectedProspect.isPending || selectedProspect.isFetching) &&
                          !saved.data?.unavailable)
                      }
                      onClick={() => saveMutation.mutate(selected)}
                    >
                      <PendingLabel
                        pending={
                          saveMutation.isPending || (Boolean(p.key) && selectedProspect.isFetching)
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
                <div>
                  <h2
                    ref={detailHeading}
                    tabIndex={-1}
                    className="font-display text-lg font-semibold leading-tight"
                  >
                    {p.address || "Address not recorded"}
                  </h2>
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    {p.town}, MA {p.zip} · {p.useDescription || p.useCode || "Unclassified"}
                  </p>
                </div>
                {propertyLocation && (
                  <div className="flex flex-wrap gap-2">
                    <Button asChild size="sm" variant="outline" className="min-h-11">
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
                        <MapIcon aria-hidden="true" /> Map view <ExternalLink aria-hidden="true" />
                      </a>
                    </Button>
                    <Button asChild size="sm" variant="outline" className="min-h-11">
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
                  </div>
                )}
                {p.residentialArea != null && p.residentialArea > 0 && (
                  <p className="text-xs text-muted-foreground">
                    {number(p.residentialArea)} sq ft residential area
                  </p>
                )}
                {fuelMode && (
                  <p className="text-xs">
                    Heating fuel:{" "}
                    <strong>
                      {FUEL_STYLES[(p.key && fuel.rows.get(p.key)?.fuel) || "unknown"].label}
                    </strong>
                    {p.key && fuel.rows.get(p.key)?.source_url ? " · Assessor record" : ""}
                  </p>
                )}
                {selectedEstimate && (
                  <p className="text-xs font-medium">
                    {PARCEL_ESTIMATE_STYLES[selectedEstimate].label}
                  </p>
                )}
              </header>
            )}
            {p && selected ? (
              <div
                key={p.key ?? p.objectId}
                className="flex-1 space-y-4 overflow-y-auto p-4 max-lg:pb-20"
              >
                <AssignExplorerHousehold
                  property={p}
                  basket={assignmentBasket}
                  setBasket={setAssignmentBasket}
                />
                <ParcelAssessor orgId={orgId} parcel={p} />
                <section className="space-y-3 rounded-xl border border-border p-3">
                  <h3 className="text-sm font-semibold">
                    Building &amp; lot{" "}
                    <span className="ml-1 text-xs font-normal text-muted-foreground">MassGIS</span>
                  </h3>
                  <dl className="grid grid-cols-2 gap-x-4 gap-y-4 text-xs">
                    <Detail
                      label="Year built"
                      value={p.yearBuilt == null ? "Not recorded" : String(p.yearBuilt)}
                    />
                    <Detail
                      label="Lot size"
                      value={
                        p.lotSize == null
                          ? "Not recorded"
                          : `${number(p.lotSize)} ${p.lotUnits === "A" ? "acres" : p.lotUnits === "S" ? "sq ft" : p.lotUnits || "(unit unknown)"}`
                      }
                    />
                    <Detail label="Recorded units" value={number(p.units)} />
                  </dl>
                </section>
                <details className="rounded-xl border border-border p-3">
                  <summary className="cursor-pointer text-sm font-semibold">
                    Ownership &amp; assessment{" "}
                    <span className="ml-1 text-xs font-normal text-muted-foreground">MassGIS</span>
                  </summary>
                  <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-4 text-xs">
                    <Detail
                      label={`Total assessed value · FY ${p.fiscalYear ?? "unknown"}`}
                      value={money(p.assessedValue)}
                      wide
                    />
                    <Detail label="Recorded owner" value={p.owner || "Not recorded"} wide />
                    <Detail
                      label="Owner mailing address"
                      value={p.mailingAddress || "Not recorded"}
                      wide
                    />
                    <Detail label="Map parcel ID" value={p.mapId || "Not recorded"} />
                    <Detail label="Assessment ID" value={p.propertyId || "Not recorded"} />
                    <Detail label="LOC_ID" value={p.locId || "Not recorded"} wide />
                  </dl>
                  {snapshotAt && (
                    <p className="mt-3 text-[10px] text-muted-foreground">
                      {isSavedSnapshot ? "Saved snapshot" : "Retrieved"}:{" "}
                      {new Date(snapshotAt).toLocaleDateString()}. Owner and assessment information
                      may have changed.
                    </p>
                  )}
                </details>
                {!p.key && (
                  <p className="text-xs text-muted-foreground">
                    This record cannot be saved because its assessment identifiers are incomplete.
                  </p>
                )}
                {saved.data?.unavailable && (
                  <p className="rounded-xl bg-muted p-3 text-xs text-muted-foreground">
                    Saving properties has not been enabled for this workspace yet.
                  </p>
                )}
                {selectedProspect.isError && (
                  <p className="text-xs text-destructive">
                    Could not check this property’s saved status. Return to results and try again.
                  </p>
                )}
                {currentSaved && (
                  <div className="space-y-3 rounded-xl border border-border p-3">
                    <p className="flex items-center gap-2 text-xs font-medium">
                      <Check className="size-4 text-emerald-600" />
                      Saved to this workspace
                    </p>
                    {currentSaved.lead_id ? (
                      <Button variant="outline" size="sm" asChild>
                        <Link to="/leads/$leadId" params={{ leadId: currentSaved.lead_id }}>
                          Open CRM lead
                          <ExternalLink className="ml-2 size-3" />
                        </Link>
                      </Button>
                    ) : (
                      <p className="text-xs text-muted-foreground">
                        No contact linked. Public parcel data does not include owner phone or email.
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
                <div className="shrink-0 border-b border-border px-3 py-2">
                  <Button
                    size="sm"
                    variant="ghost"
                    className="float-right ml-2 min-h-11 min-w-11"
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
                    {showResultsCount && (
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
                    {view === "point" && features.length > 1
                      ? "Select the assessment for the property or unit you want to open."
                      : view === "saved"
                        ? filtersActive
                          ? "Showing matches on this page."
                          : "Open a saved property to continue."
                        : "Choose a property below or select it on the map."}
                  </p>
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
                            startSearch({ text, magicKey: "monthly-parcels:saved" });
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
                          : data.error?.message}
                      </p>
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => {
                          void (view === "saved" ? saved.refetch() : data.refetch());
                        }}
                      >
                        Try again
                      </Button>
                    </div>
                  )}
                  {view !== "saved" && data.data?.truncated && (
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
                  {listPending || listError || crm.error || automaticMatch ? null : view ===
                      "area" && !zoomedIn ? (
                    <div className="p-6 text-center text-sm text-muted-foreground">
                      <MapPin className="mx-auto mb-3 size-8 opacity-50" />
                      {town
                        ? "Select a parcel on the map for its household record, or zoom in to list the neighborhood."
                        : "Choose a town, zoom into a neighborhood, or search by address."}
                    </div>
                  ) : features.length === 0 ? (
                    <p className="p-5 text-sm text-muted-foreground">
                      {crmActive
                        ? "No properties match the CRM filters in these results."
                        : activeFuels.length
                          ? "No recorded matches in these results. Try including Unknown or clear the fuel filter."
                          : view === "saved"
                            ? saved.data?.total && filtersActive
                              ? "No saved properties on this page match the filters."
                              : "No saved properties yet. Select a parcel to start your shortlist."
                            : lockedResult?.scope
                              ? lockedResult.collection.features.length
                                ? "No properties in the locked area match this filter or selected point."
                                : "No matching property records were returned for this street. The boundary follows its mapped road geometry."
                              : "No parcel records found. Check the full street address and town, or try a nearby location."}
                    </p>
                  ) : (
                    features.map((feature) => {
                      const estimate = mapEstimateStatus[feature.properties.footprint];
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
                                ? FUEL_STYLES[fuelFor(feature)].color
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
                                {FUEL_STYLES[fuelFor(feature)].label}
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
      </section>
      {estimateStatus.isError && (
        <p role="alert" className="text-xs text-muted-foreground">
          Estimate indicators could not load.{" "}
          <button className="underline" onClick={() => void estimateStatus.refetch()}>
            Retry indicators
          </button>
        </p>
      )}
      <p className="mt-2 flex flex-wrap gap-x-3 text-[11px] leading-relaxed text-muted-foreground">
        <span>MassGIS and municipal assessor data · Approximate parcel boundaries</span>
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
    </div>
  );
}

function Detail({ label, value, wide }: { label: string; value: string; wide?: boolean }) {
  return (
    <div className={wide ? "col-span-2" : ""}>
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="mt-1 break-words font-medium">{value}</dd>
    </div>
  );
}

function LeadLinker({
  orgId,
  prospect,
  onLinked,
}: {
  orgId: string;
  prospect: PropertyProspect;
  onLinked: () => void;
}) {
  const fetchLeads = useServerFn(listLeads);
  const link = useServerFn(linkPropertyLead);
  const [open, setOpen] = useState(false);
  const [term, setTerm] = useState("");
  const [search, setSearch] = useState("");
  const leads = useQuery({
    queryKey: ["property-link-leads", orgId, search],
    queryFn: () => fetchLeads({ data: { orgId, search, mode: "all" } }),
    enabled: open && search.length >= 2,
    retry: false,
  });
  const mutation = useMutation({
    mutationFn: (leadId: string | null) => link({ data: { orgId, id: prospect.id, leadId } }),
    onSuccess: () => {
      toast.success("Property link updated");
      setOpen(false);
      onLinked();
    },
    onError: (e) => toast.error(e.message),
  });
  if (!open)
    return (
      <Button size="sm" variant="outline" onClick={() => setOpen(true)}>
        {prospect.lead_id ? "Change lead link" : "Link existing CRM lead"}
      </Button>
    );
  return (
    <div className="space-y-2">
      <form
        className="flex gap-1"
        onSubmit={(e) => {
          e.preventDefault();
          setSearch(term.trim());
        }}
      >
        <Input
          aria-label="Find CRM lead by name, email or phone"
          value={term}
          onChange={(e) => setTerm(e.target.value)}
          minLength={2}
          maxLength={120}
          required
          placeholder="Name, email or phone"
        />
        <Button size="sm" type="submit" aria-label="Search CRM leads">
          <Search className="size-3" />
        </Button>
      </form>
      {leads.isFetching && (
        <p className="text-xs" role="status">
          Finding leads…
        </p>
      )}
      {leads.isError && (
        <p className="text-xs" role="alert">
          Could not search leads. Try again.
        </p>
      )}
      {leads.data?.leads.map((lead) => (
        <button
          key={lead.id}
          disabled={mutation.isPending}
          className="block w-full rounded-md border border-border p-2 text-left text-xs hover:bg-muted"
          onClick={() => mutation.mutate(lead.id)}
        >
          {lead.name}
          <span className="block text-muted-foreground">
            {lead.address || lead.email || lead.phone}
          </span>
        </button>
      ))}
      {leads.data?.leads.length === 0 && (
        <p className="text-xs text-muted-foreground">No matching leads.</p>
      )}
      {(leads.data?.total ?? 0) > (leads.data?.leads.length ?? 0) && (
        <p className="text-xs text-muted-foreground">More matches available. Narrow your search.</p>
      )}
      <div className="flex gap-2">
        {prospect.lead_id && (
          <Button
            size="sm"
            variant="ghost"
            disabled={mutation.isPending}
            onClick={() => mutation.mutate(null)}
          >
            Unlink
          </Button>
        )}
        <Button size="sm" variant="ghost" onClick={() => setOpen(false)}>
          Cancel
        </Button>
      </div>
    </div>
  );
}
