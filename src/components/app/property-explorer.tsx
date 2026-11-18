import { ExplorerFuelFilters } from "./explorer-fuel-filters";
import { useExplorerFuel } from "./use-explorer-fuel";
import { AssignmentNavigator } from "./assignment-navigator";
import { useExplorerCrmFilter } from "./use-explorer-crm-filter";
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
  Check,
  ChevronLeft,
  ExternalLink,
  Layers,
  LocateFixed,
  List,
  MapPin,
  Search,
  X,
} from "lucide-react";
import { toast } from "sonner";
import {
  queryParcels,
  listPropertyProspects,
  savePropertyProspect,
  removePropertyProspect,
  linkPropertyLead,
  getPropertyProspect,
} from "@/lib/parcels.functions";
import { getEstimateMapStatus } from "@/lib/household-estimates.functions";
import { getPropertyAssignments, listAssignedMapProperties } from "@/lib/household-sales.functions";
import type { ParcelHoverTarget } from "./parcel-map";
import { listLeads } from "@/lib/leads.functions";
import {
  boundsSchema,
  searchLocation,
  PARCEL_COLORS,
  PARCEL_ESTIMATE_STYLES,
  PARCEL_MIN_ZOOM,
  parcelCollectionBounds,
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
import { scopeContains } from "@/lib/parcel-scope";
import { countLabel } from "@/lib/count-label";
import { booleanPointInPolygon } from "@turf/boolean-point-in-polygon";

const MapCanvas = lazy(() => import("./parcel-map"));
const empty: ParcelCollection = { type: "FeatureCollection", features: [] };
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
  const members = useOrgMembers(orgId, management && hasPermission("team.view"));
  const [ownerFilter, setOwnerFilter] = useState("all");
  const [stageFilter, setStageFilter] = useState<ParcelCrmStage>("all");
  const owner = management ? ownerFilter : "mine";
  const stage = !canViewLeads && stageFilter === "lead" ? "all" : stageFilter;
  const crmActive = owner !== "all" || stage !== "all";
  const specificOwner = owner !== "all" && owner !== "unassigned";
  const [followAssignments, setFollowAssignments] = useState(true);
  const showAssignments = specificOwner && followAssignments;
  const canSave = hasPermission("inbox.qualify");
  const fetchParcels = useServerFn(queryParcels);
  const fetchSaved = useServerFn(listPropertyProspects);
  const save = useServerFn(savePropertyProspect);
  const remove = useServerFn(removePropertyProspect);
  const fetchProspect = useServerFn(getPropertyProspect);
  const client = useQueryClient();
  const fetchEstimateStatus = useServerFn(getEstimateMapStatus);
  const fetchAssignments = useServerFn(getPropertyAssignments);
  const fetchAssignedMap = useServerFn(listAssignedMapProperties);
  const [requestedAssignment, setRequestedAssignment] = useState({ owner, stage });
  useEffect(() => {
    const timer = window.setTimeout(() => setRequestedAssignment({ owner, stage }), 160);
    return () => window.clearTimeout(timer);
  }, [owner, stage]);
  const assignedMap = useQuery({
    queryKey: ["property-assignments", orgId, "workspace-map", owner, stage],
    queryFn: ({ signal }) => fetchAssignedMap({ data: { orgId, owner, stage }, signal }),
    enabled:
      showAssignments && requestedAssignment.owner === owner && requestedAssignment.stage === stage,
    retry: false,
    staleTime: 30_000,
  });
  const [hoverParcel, setHoverParcel] = useState<ParcelHoverTarget | null>(null);
  const [category, setCategory] = useState<ParcelCategory>("all");
  const [panelOpen, setPanelOpen] = useState(false);
  const [colorByFuel, setColorByFuel] = useState(false);
  const [activeFuels, setActiveFuels] = useState<ParcelFuel[]>([]);
  const [fitPending, setFitPending] = useState(false);
  const [filterBounds, setFilterBounds] = useState<ReturnType<typeof parcelCollectionBounds>>(null);
  const [filterNotice, setFilterNotice] = useState("");
  useEffect(() => {
    const timer = window.setTimeout(() => {
      setFilterNotice("");
      setFitPending(true);
    }, 220);
    return () => window.clearTimeout(timer);
  }, [category, activeFuels, owner, stage, showAssignments]);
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
  const [area, setArea] = useState<ParcelQuery | null>(null);
  const [searchQuery, setSearchQuery] = useState<ParcelQuery | null>(null);
  const [point, setPoint] = useState<ParcelQuery | null>(null);
  const [term, setTerm] = useState("");
  const [pickedAddress, setPickedAddress] = useState<AddressSuggestion | null>(null);
  const [searchRevision, setSearchRevision] = useState(0);
  const [field, setField] = useState<"address" | "parcel">("address");
  const [view, setView] = useState<"area" | "search" | "saved" | "point">("area");
  const [selected, setSelected] = useState<ParcelFeature | null>(null);
  const [activeAssignmentId, setActiveAssignmentId] = useState<string | null>(null);
  const [autoSelect, setAutoSelect] = useState(false);
  const [focus, setFocus] = useState<ParcelFeature | null>(null);
  const [savedPage, setSavedPage] = useState(1);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const [snapshotAt, setSnapshotAt] = useState<string | null>(null);
  const [isSavedSnapshot, setIsSavedSnapshot] = useState(false);
  const [selectedSaved, setSelectedSaved] = useState<PropertyProspect | null>(null);
  const [lockedResult, setLockedResult] = useState<ParcelResult | null>(null);
  const activeScope = showAssignments ? null : (lockedResult?.scope ?? null);
  const [pendingSaved, setPendingSaved] = useState<PropertyProspect | null>(null);
  const [focusRequest, setFocusRequest] = useState(0);
  const onViewport = useCallback(
    (bounds: [number, number, number, number], zoom: number, filterFit = false) =>
      setViewport({ bounds, zoom, filterFit }),
    [],
  );
  const onPoint = useCallback(
    (longitude: number, latitude: number) => {
      if (lockedResult?.scope && !scopeContains(lockedResult.scope, longitude, latitude)) return;
      setPoint({ mode: "point", longitude, latitude });
      setView("point");
      setPanelOpen(true);
      setAutoSelect(true);
      setSelected(null);
      setSelectedSaved(null);
    },
    [lockedResult],
  );
  const zoomedIn =
    viewport && viewport.zoom >= PARCEL_MIN_ZOOM && boundsSchema.safeParse(viewport.bounds).success;
  useEffect(() => {
    if (!zoomedIn || !viewport) return;
    setArea((previous) =>
      previous?.mode === "viewport"
        ? previous.category === category
          ? previous
          : { ...previous, category }
        : { mode: "viewport", bounds: viewport.bounds, category },
    );
  }, [viewport, category, zoomedIn]);
  const areaMoved =
    !showAssignments &&
    zoomedIn &&
    viewport &&
    !viewport.filterFit &&
    area?.mode === "viewport" &&
    viewport.bounds.some((bound, index) => Math.abs(bound - area.bounds[index]!) > 0.0001);
  const areaQuery = useQuery({
    queryKey: ["parcels", orgId, area],
    queryFn: ({ signal }) => fetchParcels({ data: { orgId, query: area! }, signal }),
    enabled: Boolean(area) && !lockedResult?.scope && !showAssignments,
    staleTime: 5 * 60_000,
    gcTime: 10 * 60_000,
    retry: false,
  });
  const activeQuery =
    view === "search" ? searchQuery : view === "point" && !lockedResult?.scope ? point : null;
  const results = useQuery({
    queryKey: ["parcel-search", orgId, activeQuery],
    queryFn: ({ signal }) => fetchParcels({ data: { orgId, query: activeQuery! }, signal }),
    enabled: Boolean(activeQuery) && !showAssignments,
    staleTime: 5 * 60_000,
    retry: false,
  });
  useEffect(() => {
    if (
      !showAssignments &&
      view === "search" &&
      results.isSuccess &&
      !results.isFetching &&
      results.data?.scope
    ) {
      setLockedResult(results.data);
      setPendingSaved(null);
    }
  }, [results.data, results.isSuccess, results.isFetching, view, searchRevision, showAssignments]);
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
  const localScope = Boolean(lockedResult?.scope && view !== "search" && view !== "saved");
  const parcelListPending =
    view === "saved"
      ? saved.isPending
      : !localScope && Boolean(activeQuery || area) && data.isPending;
  const listError = showAssignments
    ? assignedMap.isError
    : view === "saved"
      ? saved.isError
      : !localScope && data.isError;
  const listNotice = showAssignments
    ? undefined
    : localScope
      ? lockedResult?.notice
      : data.data?.notice;
  const scopedCollection = lockedResult?.collection;
  const scopedFeatures = (scopedCollection?.features ?? []).filter(
    (f) => category === "all" || f.properties.category === category,
  );
  const baseFeatures =
    view === "saved"
      ? (saved.data?.prospects.map((p) => p.snapshot) ?? [])
      : lockedResult?.scope && view !== "search"
        ? view === "point" && point?.mode === "point"
          ? lockedResult.collection.features.filter((f) =>
              booleanPointInPolygon([point.longitude, point.latitude], f),
            )
          : scopedFeatures
        : (data.data?.collection.features ?? []).filter(
            (f) => !data.data?.scope || category === "all" || f.properties.category === category,
          );
  const fuelFeatures = useMemo(() => {
    const source = showAssignments
      ? (assignedMap.data?.parcels ?? empty.features)
      : view === "saved"
        ? (saved.data?.prospects.map((prospect) => prospect.snapshot) ?? [])
        : (lockedResult?.collection.features ??
          (view === "search"
            ? results.data?.collection.features
            : areaQuery.data?.collection.features) ??
          empty.features);
    return source.filter(
      ({ properties }) => category === "all" || properties.category === category,
    );
  }, [
    showAssignments,
    assignedMap.data,
    view,
    saved.data,
    lockedResult,
    results.data,
    areaQuery.data,
    category,
  ]);
  const fuel = useExplorerFuel(orgId, fuelFeatures, fuelMode);
  const fromSaved = !showAssignments && view === "saved" && (fuelMode || crmActive);
  const rawMapFeatures =
    showAssignments || fromSaved
      ? fuelFeatures
      : (lockedResult?.collection.features ??
        areaQuery.data?.collection.features ??
        empty.features);
  const crm = useExplorerCrmFilter(
    orgId,
    [rawMapFeatures, baseFeatures],
    showAssignments ? "all" : owner,
    showAssignments ? "all" : stage,
  );
  const listPending = showAssignments ? assignedMap.isPending : parcelListPending || crm.pending;
  const assignedParcelKeys = useMemo(
    () => new Set(assignedMap.data?.parcels.map(({ properties }) => properties.key)),
    [assignedMap.data],
  );
  const matchesCrm = (key: string | null) =>
    !crmActive ||
    Boolean(key && (showAssignments ? assignedParcelKeys.has(key) : crm.matches.has(key)));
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
  const crmPreview = useMemo(() => {
    if (!hoverParcel) return undefined;
    const rows = hoverAssignments.data;
    let lines: string[];
    if (hoverAssignments.isError) lines = ["CRM status unavailable"];
    else if (!rows) lines = ["Checking CRM status…"];
    else if (!rows.length) lines = ["No visible CRM record"];
    else {
      lines = rows.slice(0, 3).map((row) => {
        const unit = row.property_unit?.startsWith("unit:")
          ? `Unit ${row.property_unit.slice(5)} · `
          : "";
        const placement = !row.is_prelead
          ? "In Leads"
          : row.status === "lost"
            ? "Archived inquiry"
            : "In Pre-Leads";
        return `${unit}${row.assigned_to ? `Assigned to ${row.owner.name}` : "Unassigned"} · ${placement}`;
      });
      if (rows.length > 3) lines.push(`+${rows.length - 3} more linked records`);
    }
    return { ...hoverParcel, lines };
  }, [hoverParcel, hoverAssignments.data, hoverAssignments.isError]);
  const fuelFor = (feature: ParcelFeature) =>
    fuel.byFootprint[feature.properties.footprint] ?? "unknown";
  const features = (showAssignments ? rawMapFeatures : baseFeatures).filter(
    (feature) =>
      (category === "all" || feature.properties.category === category) &&
      (!activeFuels.length || activeFuels.includes(fuelFor(feature))) &&
      (showAssignments || matchesCrm(feature.properties.key)),
  );
  const unknownFuelCount = Object.values(fuel.byFootprint).filter(
    (value) => value === "unknown",
  ).length;
  const fuelColors = useMemo(
    () =>
      colorByFuel
        ? Object.fromEntries(
            Object.entries(fuel.byFootprint).map(([key, value]) => [key, FUEL_STYLES[value].color]),
          )
        : undefined,
    [colorByFuel, fuel.byFootprint],
  );
  const selectionResult = localScope
    ? lockedResult
    : !data.isFetching && data.isSuccess
      ? data.data
      : null;
  // Explicit address searches may open a parcel hidden by a visual filter.
  const automaticMatch =
    !showAssignments && autoSelect && selectionResult && (view === "point" || view === "search")
      ? singleParcelSelection(
          selectionResult,
          view === "search" && !crmActive ? selectionResult.collection.features : features,
          view,
          category,
        )
      : null;
  const selectionRetrievedAt = selectionResult?.retrievedAt ?? null;
  useEffect(() => {
    if (
      showAssignments ||
      !autoSelect ||
      (view !== "point" && view !== "search") ||
      !selectionResult ||
      crm.pending
    )
      return;
    setAutoSelect(false);
    if (!automaticMatch) return;
    if (view === "search" && searchForm.current?.contains(document.activeElement))
      focusAfterSelection.current = true;
    setSelected(automaticMatch);
    setSnapshotAt(selectionRetrievedAt);
    setIsSavedSnapshot(false);
    setConfirmRemove(false);
  }, [
    autoSelect,
    automaticMatch,
    selectionResult,
    selectionRetrievedAt,
    view,
    crm.pending,
    showAssignments,
  ]);
  const collection = useMemo(
    () =>
      parcelDisplayCollection({
        type: "FeatureCollection",
        features: rawMapFeatures.filter(
          ({ properties }) =>
            (category === "all" || properties.category === category) &&
            (!activeFuels.length ||
              activeFuels.includes(fuel.byFootprint[properties.footprint] ?? "unknown")) &&
            (showAssignments ||
              !crmActive ||
              Boolean(properties.key && crm.matches.has(properties.key))),
        ),
      }),
    [
      rawMapFeatures,
      category,
      activeFuels,
      fuel.byFootprint,
      showAssignments,
      crmActive,
      crm.matches,
    ],
  );
  useEffect(() => {
    if (!fitPending) return;
    if (category === "all" && !activeFuels.length && !crmActive) {
      setFitPending(false);
      return;
    }
    if (
      showAssignments
        ? assignedMap.isPending || assignedMap.isFetching
        : fromSaved
          ? saved.isFetching
          : !lockedResult?.scope && areaQuery.isFetching
    )
      return;
    if (
      !showAssignments &&
      !fromSaved &&
      !lockedResult?.scope &&
      zoomedIn &&
      area?.mode === "viewport" &&
      area.category !== category
    )
      return;
    if (crm.pending || crm.fetching || (activeFuels.length && fuel.query.isFetching)) return;
    setFitPending(false);
    if (
      (showAssignments
        ? assignedMap.isError
        : fromSaved
          ? saved.isError
          : !lockedResult?.scope && areaQuery.isError) ||
      (activeFuels.length && fuel.query.isError) ||
      crm.error
    ) {
      setFilterNotice("Could not load all filter matches.");
      return;
    }
    const bounds = parcelCollectionBounds(collection);
    setFilterNotice(
      bounds
        ? ""
        : showAssignments
          ? "No matching assignments with a confirmed map location."
          : !fromSaved && !area && !lockedResult?.scope
            ? "Zoom in or search an address to find matching parcels."
            : "No matching parcels in the loaded area.",
    );
    if (bounds) setFilterBounds(bounds);
  }, [
    fitPending,
    showAssignments,
    assignedMap.isFetching,
    assignedMap.isPending,
    assignedMap.isError,
    fromSaved,
    crmActive,
    crm.pending,
    crm.fetching,
    crm.error,
    lockedResult,
    area,
    zoomedIn,
    category,
    areaQuery.isFetching,
    areaQuery.isError,
    saved.isFetching,
    saved.isError,
    activeFuels.length,
    fuel.query.isFetching,
    fuel.query.isError,
    collection,
  ]);
  const estimateFootprints = useMemo(
    () => [...new Set(collection.features.map((f) => f.properties.footprint))].sort(),
    [collection],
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
    if (
      fromSaved &&
      activeScope &&
      !activeScope.footprints.includes(feature.properties.footprint)
    ) {
      setPendingSaved(fromSaved);
      return;
    }
    if (
      !showAssignments &&
      ((view === "search" && results.data?.requiresParcelChoice) || (fromSaved && !activeScope))
    ) {
      focusAfterSelection.current = true;
      openPropertyScope(feature, fromSaved);
      return;
    }
    if (activeScope && !activeScope.footprints.includes(feature.properties.footprint)) return;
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
  const clearSearch = () => {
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
  };
  const startSearch = (suggestion?: AddressSuggestion) => {
    const location = searchLocation(suggestion?.text ?? term);
    if (!location) {
      setSearchError(
        field === "parcel"
          ? "Include the town after the parcel ID, for example 61-165-79, Chelmsford."
          : "Choose a suggestion or include the town, for example Heritage Dr, Woburn.",
      );
      return;
    }
    setSearchError("");
    setFollowAssignments(false);
    setAutoSelect(true);
    setSelected(null);
    setSelectedSaved(null);
    setFocus(null);
    const query: ParcelQuery = {
      mode: "search",
      town: location.town,
      term: field === "parcel" ? location.query : (suggestion?.text ?? term.trim()),
      field,
      category: "all",
      ...(field === "address" && suggestion ? { magicKey: suggestion.magicKey } : {}),
    };
    setSearchQuery(query);
    setSearchRevision((n) => n + 1);
    setView("search");
    setPanelOpen(true);
    void client.invalidateQueries({ queryKey: ["parcel-search", orgId, query] });
  };
  const submitSearch = (event: React.FormEvent) => {
    event.preventDefault();
    startSearch(pickedAddress ?? undefined);
  };
  const visibleSelected = selected && matchesCrm(selected.properties.key) ? selected : null;
  const featuresByKey = new Map(features.map((feature) => [feature.properties.key, feature]));
  const visibleAssignments = (assignedMap.data?.records ?? []).filter(
    (record) =>
      !record.parcelKeys.length || record.parcelKeys.some((key) => featuresByKey.has(key)),
  );
  const showAssignmentControls = showAssignments && visibleAssignments.length > 0;
  const activeAssignment = showAssignments
    ? visibleAssignments.find(({ id }) => id === activeAssignmentId)
    : undefined;
  const openAssignment = (id: string, moveFocus = true) => {
    const record = visibleAssignments.find((row) => row.id === id);
    if (!record) return;
    setActiveAssignmentId(id);
    const parcel = record.parcelKeys.map((key) => featuresByKey.get(key)).find(Boolean);
    if (parcel) choose(parcel, undefined, moveFocus);
    else {
      setSelected(null);
      setSelectedSaved(null);
      setFocus(null);
      setPanelOpen(true);
    }
  };
  const p = visibleSelected?.properties;
  const selectedEstimate = p ? mapEstimateStatus[p.footprint] : undefined;
  const searching = view === "search" && Boolean(activeQuery) && results.isFetching;
  const showResultsCount = showAssignments
    ? !listPending && !assignedMap.isError
    : !listPending &&
      !listError &&
      !automaticMatch &&
      (view === "saved"
        ? Boolean(saved.data && !saved.data.unavailable)
        : Boolean(localScope || activeQuery || area));
  const filtersActive = category !== "all" || activeFuels.length > 0 || crmActive;
  const resultsCount = showAssignments
    ? visibleAssignments.length
    : view === "saved" && !filtersActive
      ? (saved.data?.total ?? 0)
      : features.length;
  const closeResults = () => {
    setPendingSaved(null);
    setActiveAssignmentId(null);
    setPanelOpen(false);
    (view === "saved" ? savedToggle : resultsToggle).current?.focus();
  };
  const fuelStatus = fuelMode && (
    <div className="space-y-2 rounded-lg border bg-card p-2.5 text-xs shadow-sm">
      <p role="status" className="font-medium">
        {fuel.query.isFetching
          ? "Loading recorded fuels…"
          : fuel.query.isError
            ? "Could not load recorded fuels."
            : `${Object.keys(fuel.byFootprint).length - unknownFuelCount} parcels with fuel · ${unknownFuelCount} unknown`}
      </p>
      {fuel.query.data?.unavailable && (
        <p className="text-muted-foreground">Apply migration 0031 to enable saved heating fuel.</p>
      )}
      {fuel.query.isError && (
        <Button size="sm" variant="outline" onClick={() => void fuel.query.refetch()}>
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
          {collection.features.length} matching parcels on the map. Street assignment covers the
          full street.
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
              className="relative z-10 min-w-0 xl:w-full xl:max-w-[38rem]"
              aria-busy={searching}
            >
              <Label htmlFor="parcel-search" className="sr-only">
                {field === "address" ? "Address or street" : "Parcel ID and town"}
              </Label>
              <div className="flex items-center gap-1.5">
                <div className="min-w-0 flex-1">
                  {field === "address" ? (
                    <ParcelAddressSearch
                      orgId={orgId}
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
                  ) : (
                    <Input
                      id="parcel-search"
                      value={term}
                      aria-invalid={Boolean(searchError)}
                      aria-describedby={searchError ? "parcel-search-error" : undefined}
                      onChange={(e) => {
                        setSearchError("");
                        if (!e.target.value.trim() && lockedResult?.scope) clearSearch();
                        else setTerm(e.target.value);
                      }}
                      required
                      minLength={2}
                      maxLength={160}
                      placeholder="Parcel ID and town"
                      className="h-11"
                    />
                  )}
                </div>
                <Button type="submit" className="h-11 min-w-11 shrink-0 gap-2 px-3">
                  {searching ? (
                    <LoadingSpinner className="size-4" />
                  ) : (
                    <Search aria-hidden="true" />
                  )}
                  <span className="sr-only sm:not-sr-only">
                    {searching ? "Searching…" : "Search"}
                  </span>
                </Button>
                <button
                  type="button"
                  aria-label={
                    field === "address" ? "Search by parcel ID" : "Search by address or street"
                  }
                  onClick={() => {
                    setField(field === "address" ? "parcel" : "address");
                    setSearchError("");
                    setTerm("");
                    setPickedAddress(null);
                    window.requestAnimationFrame(() =>
                      searchForm.current?.querySelector("input")?.focus(),
                    );
                  }}
                  className="min-h-11 shrink-0 rounded-md px-2 text-xs font-medium text-muted-foreground underline-offset-2 hover:bg-muted hover:text-foreground hover:underline focus-visible:outline-2 focus-visible:outline-ring"
                >
                  {field === "address" ? "Parcel ID" : "Address"}
                </button>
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
            <div className="flex shrink-0 flex-wrap items-center gap-1.5">
              <ExplorerFuelFilters
                category={category}
                onCategory={setCategory}
                fuels={activeFuels}
                onFuels={(next) => {
                  if (next.length > activeFuels.length) setColorByFuel(true);
                  setActiveFuels(next);
                }}
                owner={owner}
                onOwner={(next) => {
                  setOwnerFilter(next);
                  setFollowAssignments(true);
                  setSelected(null);
                  setFocus(null);
                  setActiveAssignmentId(null);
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
                    if (view === "saved" || view === "point")
                      setView(lockedResult?.scope ? "search" : "area");
                    setPanelOpen(true);
                    setSelected(null);
                    setActiveAssignmentId(null);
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
                    setFollowAssignments(false);
                    setActiveAssignmentId(null);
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
              {areaMoved && !lockedResult?.scope && (
                <Button
                  size="sm"
                  variant="outline"
                  className="min-h-11"
                  onClick={(event) => {
                    setArea({ mode: "viewport", bounds: viewport.bounds, category });
                    setView("area");
                    setSelected(null);
                    setSelectedSaved(null);
                    setPanelOpen(true);
                    if (event.detail === 0)
                      window.requestAnimationFrame(() => resultsHeading.current?.focus());
                  }}
                >
                  <LocateFixed className="size-4" aria-hidden="true" /> Search this area
                </Button>
              )}
            </div>
          </div>
          {activeScope && (
            <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 border-t pt-1">
              <p
                className="flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground"
                role="status"
              >
                <MapPin className="size-3.5 shrink-0" aria-hidden="true" />
                <span className="break-words">
                  <strong className="font-medium text-foreground">Search area</strong> ·{" "}
                  {activeScope.label}
                </span>
              </p>
              <div className="flex flex-wrap gap-1">
                {activeScope.kind === "street" &&
                  searchQuery?.mode === "search" &&
                  searchQuery.field === "address" && (
                    <AssignStreet
                      key={`${searchQuery.town}:${searchQuery.term}`}
                      town={searchQuery.town}
                      street={searchQuery.term}
                      magicKey={searchQuery.magicKey}
                    />
                  )}
                <Button size="sm" variant="ghost" onClick={() => setFocusRequest((n) => n + 1)}>
                  <LocateFixed className="size-3.5" /> Recenter
                </Button>
                <Button size="sm" variant="ghost" onClick={clearSearch}>
                  <X className="size-3.5" /> Clear search
                </Button>
              </div>
            </div>
          )}
          {showAssignments && lockedResult?.scope && (
            <Button
              size="sm"
              variant="ghost"
              onClick={() => {
                setFollowAssignments(false);
                if (management) setOwnerFilter("all");
                setSelected(null);
                setFocus(null);
                setView("search");
                setPanelOpen(true);
              }}
            >
              <ChevronLeft className="size-4" aria-hidden="true" /> Return to{" "}
              {lockedResult.scope.kind === "street" ? "street search" : "property search"}
            </Button>
          )}
          {specificOwner && !showAssignments && (
            <Button
              size="sm"
              variant="ghost"
              onClick={() => {
                setFollowAssignments(true);
                setSelected(null);
                setFocus(null);
                setPanelOpen(true);
              }}
            >
              Show all assignments
            </Button>
          )}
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
                collection={collection}
                estimateStatus={mapEstimateStatus}
                selected={visibleSelected}
                focus={focus}
                scope={activeScope}
                focusRequest={focusRequest}
                filterBounds={filterBounds}
                assignmentOverview={showAssignments}
                panelOpen={panelOpen || Boolean(selected)}
                showAllBoundaries={!filtersActive && !activeScope}
                {...(showAssignments
                  ? {
                      onVisibleParcel: (key: string) => {
                        const record = visibleAssignments.find(({ parcelKeys }) =>
                          parcelKeys.includes(key),
                        );
                        if (record) openAssignment(record.id);
                      },
                    }
                  : {})}
                {...(fuelColors ? { parcelColors: fuelColors } : {})}
                {...(fuelMode ? { parcelFuels: fuel.byFootprint } : {})}
                restrictToVisible={filtersActive}
                {...(crmPreview ? { crmPreview } : {})}
                onHoverParcel={setHoverParcel}
                onViewport={onViewport}
                onPoint={onPoint}
              />
            </Suspense>
            {filtersActive && (crm.error || crm.pending || fitPending || filterNotice) && (
              <p
                role="status"
                className="pointer-events-none absolute left-3 top-3 z-10 max-w-[calc(100%-5rem)] rounded-md border bg-card px-3 py-2 text-xs shadow-sm"
              >
                {crm.error
                  ? "CRM filter results are unavailable."
                  : crm.pending || fitPending
                    ? "Finding matching parcels…"
                    : filterNotice}
              </p>
            )}
            <details
              className={`absolute left-3 z-10 max-w-[calc(100%-4rem)] rounded-lg border border-border bg-card shadow-sm ${
                showAssignmentControls
                  ? panelOpen || selected
                    ? "max-md:hidden bottom-[calc(var(--property-sheet-height)+4.5rem)] lg:bottom-28"
                    : "bottom-28"
                  : panelOpen || selected
                    ? "bottom-[calc(var(--property-sheet-height)+0.5rem)] lg:bottom-10"
                    : "bottom-10"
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
            {showAssignmentControls && (
              <div
                className={`absolute inset-x-2 z-10 mx-auto max-w-sm ${panelOpen || selected ? "bottom-[calc(var(--property-sheet-height)+0.5rem)] lg:bottom-10" : "bottom-10"}`}
              >
                <AssignmentNavigator
                  records={visibleAssignments}
                  activeId={activeAssignment?.id ?? null}
                  onOpen={(id) => openAssignment(id, false)}
                  allowStart
                />
              </div>
            )}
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
                !activeAssignment &&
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
                      setActiveAssignmentId(null);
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
            ) : activeAssignment && !activeAssignment.parcelKeys.length ? (
              <div className="flex-1 space-y-3 overflow-auto p-4">
                <Button size="sm" variant="ghost" onClick={() => setActiveAssignmentId(null)}>
                  <ChevronLeft aria-hidden="true" /> Back to results
                </Button>
                <h2 className="break-words text-lg font-semibold">{activeAssignment.name}</h2>
                {activeAssignment.address && (
                  <p className="break-words text-sm">{activeAssignment.address}</p>
                )}
                <p className="text-sm text-muted-foreground">Map location unavailable</p>
                <Button asChild size="sm" variant="outline">
                  {activeAssignment.isPrelead ? (
                    <Link to="/inbox" search={{ view: "inquiries", record: activeAssignment.id }}>
                      Open inquiry
                    </Link>
                  ) : (
                    <Link to="/leads/$leadId" params={{ leadId: activeAssignment.id }}>
                      Open lead
                    </Link>
                  )}
                </Button>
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
                    {showAssignments
                      ? "Assigned properties"
                      : view === "saved"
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
                    {showAssignments
                      ? `${visibleAssignments.filter(({ parcelKeys }) => parcelKeys.length).length} mapped · ${visibleAssignments.filter(({ parcelKeys }) => !parcelKeys.length).length} without a confirmed map location`
                      : view === "point" && features.length > 1
                        ? "Select the assessment for the property or unit you want to open."
                        : view === "saved"
                          ? filtersActive
                            ? "Showing matches on this page."
                            : "Open a saved property to continue."
                          : "Choose a property below or select it on the map."}
                  </p>
                  {!showAssignments && view === "search" && !lockedResult?.scope && (
                    <Button variant="ghost" size="sm" className="mt-2" onClick={clearSearch}>
                      <X className="mr-1 size-3" />
                      Clear search
                    </Button>
                  )}
                </div>
                <div className="flex-1 overflow-y-auto max-lg:pb-20">
                  {view === "saved" && pendingSaved && (
                    <div className="space-y-2 border-b bg-muted/35 px-4 py-3 text-sm">
                      <p role="status">This saved property is outside the current search area.</p>
                      <div className="flex flex-wrap gap-2">
                        <Button
                          ref={confirmSavedButton}
                          size="sm"
                          onClick={() => {
                            focusAfterSelection.current = true;
                            openPropertyScope(pendingSaved.snapshot, pendingSaved);
                            setPendingSaved(null);
                          }}
                        >
                          Open property and replace search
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
                      {showAssignments
                        ? "Loading assignments…"
                        : automaticMatch
                          ? "Opening property…"
                          : view === "saved"
                            ? "Loading saved properties…"
                            : "Loading properties…"}
                    </p>
                  )}
                  {listError && (
                    <div role="alert" className="space-y-3 p-5 text-xs">
                      <p>
                        {showAssignments
                          ? "Assigned properties could not be loaded."
                          : view === "saved"
                            ? "Saved properties could not be loaded."
                            : data.error?.message}
                      </p>
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => {
                          void (showAssignments
                            ? assignedMap.refetch()
                            : view === "saved"
                              ? saved.refetch()
                              : data.refetch());
                        }}
                      >
                        Try again
                      </Button>
                    </div>
                  )}
                  {!showAssignments && view !== "saved" && !localScope && data.data?.truncated && (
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
                  automaticMatch ? null : showAssignments ? (
                    <>
                      {assignedMap.data?.geometryUnavailable && (
                        <p role="status" className="p-3 text-xs text-muted-foreground">
                          Some parcel locations could not be loaded. The CRM records are listed
                          below.
                        </p>
                      )}
                      {!visibleAssignments.length && (
                        <p className="p-4 text-sm text-muted-foreground">
                          No assignments match these filters.
                        </p>
                      )}
                      {visibleAssignments.map((record) => {
                        const parcel = record.parcelKeys
                          .map((key) => featuresByKey.get(key))
                          .find(Boolean);
                        return (
                          <div key={record.id} className="space-y-1 border-b p-3">
                            {record.isPrelead ? (
                              <Link
                                className="block break-words text-sm font-semibold hover:underline"
                                to="/inbox"
                                search={{ view: "inquiries", record: record.id }}
                              >
                                {record.name}
                              </Link>
                            ) : (
                              <Link
                                className="block break-words text-sm font-semibold hover:underline"
                                to="/leads/$leadId"
                                params={{ leadId: record.id }}
                              >
                                {record.name}
                              </Link>
                            )}
                            {record.address && (
                              <p className="break-words text-xs text-muted-foreground">
                                {record.address}
                              </p>
                            )}
                            <p className="text-xs text-muted-foreground">
                              {record.isPrelead ? "Pre-Leads" : "Leads"}
                              {parcel ? "" : " · Map location unavailable"}
                              {record.followupDue ? " · Follow-up due" : ""}
                            </p>
                            <Button
                              size="sm"
                              variant="ghost"
                              onClick={() => openAssignment(record.id)}
                            >
                              {parcel ? "Show property" : "Review household"}
                            </Button>
                          </div>
                        );
                      })}
                    </>
                  ) : view === "area" && !zoomedIn && !lockedResult?.scope ? (
                    <div className="p-6 text-center text-sm text-muted-foreground">
                      <MapPin className="mx-auto mb-3 size-8 opacity-50" />
                      Zoom into a neighborhood, or search an address or street with its town.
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
      <p className="mt-2 text-[11px] leading-relaxed text-muted-foreground">
        MassGIS and municipal assessor data · Approximate parcel boundaries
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
