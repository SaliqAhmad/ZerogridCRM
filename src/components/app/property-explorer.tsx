import { AssignExplorerHousehold, type AssignmentSelection } from "./household-sales";
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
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
  Loader2,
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
import { listLeads } from "@/lib/leads.functions";
import {
  boundsSchema,
  searchLocation,
  PARCEL_CATEGORIES,
  PARCEL_COLORS,
  PARCEL_MIN_ZOOM,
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
const money = (v: number | null) =>
  v === null
    ? "Not recorded"
    : new Intl.NumberFormat("en-US", {
        style: "currency",
        currency: "USD",
        maximumFractionDigits: 0,
      }).format(v);
const number = (v: number | null) => (v === null ? "Not recorded" : v.toLocaleString("en-US"));

export default function PropertyExplorer() {
  const { activeOrg, hasPermission } = useWorkspace();
  const [assignmentBasket, setAssignmentBasket] = useState<AssignmentSelection[]>([]);
  const orgId = activeOrg.org_id;
  const canSave = hasPermission("inbox.qualify");
  const fetchParcels = useServerFn(queryParcels);
  const fetchSaved = useServerFn(listPropertyProspects);
  const save = useServerFn(savePropertyProspect);
  const remove = useServerFn(removePropertyProspect);
  const fetchProspect = useServerFn(getPropertyProspect);
  const client = useQueryClient();
  const fetchEstimateStatus = useServerFn(getEstimateMapStatus);
  const [category, setCategory] = useState<ParcelCategory>("all");
  const [viewport, setViewport] = useState<{
    bounds: [number, number, number, number];
    zoom: number;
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
  const [autoSelect, setAutoSelect] = useState(false);
  const [focus, setFocus] = useState<ParcelFeature | null>(null);
  const [savedPage, setSavedPage] = useState(1);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const [snapshotAt, setSnapshotAt] = useState<string | null>(null);
  const [isSavedSnapshot, setIsSavedSnapshot] = useState(false);
  const [selectedSaved, setSelectedSaved] = useState<PropertyProspect | null>(null);
  const [lockedResult, setLockedResult] = useState<ParcelResult | null>(null);
  const [pendingSaved, setPendingSaved] = useState<PropertyProspect | null>(null);
  const [focusRequest, setFocusRequest] = useState(0);
  const onViewport = useCallback(
    (bounds: [number, number, number, number], zoom: number) => setViewport({ bounds, zoom }),
    [],
  );
  const onPoint = useCallback(
    (longitude: number, latitude: number) => {
      if (lockedResult?.scope && !scopeContains(lockedResult.scope, longitude, latitude)) return;
      setPoint({ mode: "point", longitude, latitude });
      setView("point");
      setAutoSelect(true);
      setSelected(null);
      setSelectedSaved(null);
    },
    [lockedResult],
  );
  const zoomedIn =
    viewport && viewport.zoom >= PARCEL_MIN_ZOOM && boundsSchema.safeParse(viewport.bounds).success;
  useEffect(() => {
    const timer = setTimeout(
      () =>
        setArea(
          zoomedIn && viewport ? { mode: "viewport", bounds: viewport.bounds, category } : null,
        ),
      600,
    );
    return () => clearTimeout(timer);
  }, [viewport, category, zoomedIn]);
  const areaQuery = useQuery({
    queryKey: ["parcels", orgId, area],
    queryFn: ({ signal }) => fetchParcels({ data: { orgId, query: area! }, signal }),
    enabled: Boolean(area) && !lockedResult?.scope,
    staleTime: 5 * 60_000,
    gcTime: 10 * 60_000,
    retry: false,
  });
  const activeQuery =
    view === "search" ? searchQuery : view === "point" && !lockedResult?.scope ? point : null;
  const results = useQuery({
    queryKey: ["parcel-search", orgId, activeQuery],
    queryFn: ({ signal }) => fetchParcels({ data: { orgId, query: activeQuery! }, signal }),
    enabled: Boolean(activeQuery),
    staleTime: 5 * 60_000,
    retry: false,
  });
  useEffect(() => {
    if (view === "search" && results.isSuccess && !results.isFetching && results.data?.scope) {
      setLockedResult(results.data);
      setPendingSaved(null);
    }
  }, [results.data, results.isSuccess, results.isFetching, view, searchRevision]);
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
  const listPending =
    view === "saved"
      ? saved.isPending
      : !localScope && Boolean(activeQuery || area) && data.isPending;
  const listError = view === "saved" ? saved.isError : !localScope && data.isError;
  const listNotice = localScope ? lockedResult?.notice : data.data?.notice;
  const scopedCollection = lockedResult?.collection;
  const scopedFeatures = (scopedCollection?.features ?? []).filter(
    (f) => category === "all" || f.properties.category === category,
  );
  const features =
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
  const selectionResult = localScope
    ? lockedResult
    : !data.isFetching && data.isSuccess
      ? data.data
      : null;
  // Use all assessments, even when the current filter hides some from the map.
  const automaticMatch =
    autoSelect && selectionResult && (view === "point" || view === "search")
      ? singleParcelSelection(
          selectionResult,
          view === "search" ? selectionResult.collection.features : features,
          view,
          category,
        )
      : null;
  const selectionRetrievedAt = selectionResult?.retrievedAt ?? null;
  useEffect(() => {
    if (!autoSelect || (view !== "point" && view !== "search") || !selectionResult) return;
    setAutoSelect(false);
    if (!automaticMatch) return;
    setSelected(automaticMatch);
    setSnapshotAt(selectionRetrievedAt);
    setIsSavedSnapshot(false);
    setConfirmRemove(false);
  }, [autoSelect, automaticMatch, selectionResult, selectionRetrievedAt, view]);
  const collection = useMemo(
    () =>
      lockedResult?.scope
        ? parcelDisplayCollection({
            type: "FeatureCollection",
            features: lockedResult.collection.features.filter(
              (f) => category === "all" || f.properties.category === category,
            ),
          })
        : area && areaQuery.data
          ? parcelDisplayCollection(areaQuery.data.collection)
          : empty,
    [area, areaQuery.data, lockedResult, category],
  );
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
        (estimateStatus.data?.statuses ?? []).map((s) => [
          s.footprint,
          s.recalculated ? "updated" : "estimated",
        ]),
      ),
    [estimateStatus.data],
  );
  const currentSaved = selectedProspect.data
    ? selectedProspect.data.prospect
    : (saved.data?.prospects.find((p) => p.parcel_key === selected?.properties.key) ??
      selectedSaved);
  const choose = (feature: ParcelFeature, fromSaved?: PropertyProspect) => {
    if (
      fromSaved &&
      lockedResult?.scope &&
      !lockedResult.scope.footprints.includes(feature.properties.footprint)
    ) {
      setPendingSaved(fromSaved);
      return;
    }
    if (
      (view === "search" && results.data?.requiresParcelChoice) ||
      (fromSaved && !lockedResult?.scope)
    ) {
      focusAfterSelection.current = true;
      openPropertyScope(feature, fromSaved);
      return;
    }
    if (
      lockedResult?.scope &&
      !lockedResult.scope.footprints.includes(feature.properties.footprint)
    )
      return;
    focusAfterSelection.current = true;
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
    setSelected(feature);
    setSelectedSaved(fromSaved ?? null);
    setConfirmRemove(false);
    setSnapshotAt(fromSaved?.retrieved_at ?? data.data?.retrievedAt ?? null);
    setIsSavedSnapshot(Boolean(fromSaved));
    setFocus(null);
    setSearchQuery(query);
    setView("search");
    setSearchRevision((n) => n + 1);
    void client.invalidateQueries({ queryKey: ["parcel-search", orgId, query] });
  };
  const [searchError, setSearchError] = useState("");
  const detailHeading = useRef<HTMLHeadingElement>(null);
  const resultsHeading = useRef<HTMLHeadingElement>(null);
  const focusAfterSelection = useRef(false);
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
        "Choose a suggestion or include the city or town, for example Heritage Dr, Woburn.",
      );
      return;
    }
    setSearchError("");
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
    void client.invalidateQueries({ queryKey: ["parcel-search", orgId, query] });
  };
  const submitSearch = (event: React.FormEvent) => {
    event.preventDefault();
    startSearch(pickedAddress ?? undefined);
  };
  const p = selected?.properties;
  const searching = view === "search" && Boolean(activeQuery) && results.isFetching;
  const showResultsCount =
    !listPending &&
    !listError &&
    !automaticMatch &&
    (view === "saved"
      ? Boolean(saved.data && !saved.data.unavailable)
      : Boolean(localScope || activeQuery || area));
  const resultsCount = view === "saved" ? (saved.data?.total ?? 0) : features.length;
  return (
    <div className="flex min-h-0 flex-1 flex-col px-3 pb-3 pt-3 md:px-5">
      <section
        className="flex min-h-0 flex-1 flex-col rounded-xl border border-border bg-card"
        aria-label="Massachusetts property explorer"
      >
        <form
          onSubmit={submitSearch}
          className="relative z-20 space-y-2 rounded-t-xl border-b border-border bg-card p-3 sm:p-4"
          aria-busy={searching}
        >
          <Label htmlFor="parcel-search" className="block text-sm font-semibold">
            Find a property
          </Label>
          <div className="flex flex-wrap items-center gap-2 sm:flex-nowrap">
            <div className="min-w-0 basis-full sm:flex-1">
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
                  placeholder="Parcel ID, city or town"
                  className="h-10"
                />
              )}
            </div>
            <div className="min-w-0 flex-1 sm:flex-none">
              <Label htmlFor="parcel-search-type" className="sr-only">
                Search by
              </Label>
              <select
                id="parcel-search-type"
                value={field}
                onChange={(e) => {
                  setField(e.target.value as typeof field);
                  setSearchError("");
                  setTerm("");
                  setPickedAddress(null);
                }}
                className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm focus-visible:outline-2 focus-visible:outline-ring"
              >
                <option value="address">Address or street</option>
                <option value="parcel">Parcel ID</option>
              </select>
            </div>
            <Button type="submit" className="h-10 shrink-0 gap-2">
              {searching ? (
                <Loader2 className="size-4 motion-safe:animate-spin" />
              ) : (
                <Search className="size-4" />
              )}
              {searching ? "Searching…" : "Find property"}
            </Button>
          </div>
          {searchError && (
            <p id="parcel-search-error" role="alert" className="text-xs text-destructive">
              {searchError}
            </p>
          )}
        </form>
        <div className="flex shrink-0 flex-wrap items-center justify-between gap-x-3 gap-y-1 border-b border-border px-3 py-1.5 sm:px-4">
          <div className="flex items-center gap-1.5">
            <Layers className="size-4 text-muted-foreground" aria-hidden="true" />
            <label htmlFor="parcel-category" className="sr-only">
              Filter by property type
            </label>
            <select
              id="parcel-category"
              value={category}
              onChange={(e) => {
                setCategory(e.target.value as ParcelCategory);
                setArea(null);
                setView("area");
                setSelected(null);
                setSelectedSaved(null);
              }}
              className="min-h-9 max-w-full rounded-md bg-transparent px-2 text-xs capitalize focus-visible:outline-2 focus-visible:outline-ring"
            >
              {PARCEL_CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {c === "all" ? "All property types" : c}
                </option>
              ))}
            </select>
          </div>
          <div
            className="flex gap-0.5 rounded-lg bg-muted p-0.5"
            role="group"
            aria-label="Property results view"
          >
            <Button
              size="sm"
              className="h-8 shadow-none"
              variant={view !== "saved" ? "outline" : "ghost"}
              aria-pressed={view !== "saved"}
              onClick={() => {
                if (view === "area" && !selected) return;
                setView("area");
                setSelected(null);
                setSelectedSaved(null);
              }}
            >
              <MapPin className="size-3.5" />
              {lockedResult?.scope ? "Search area" : "Map results"}
            </Button>
            <Button
              size="sm"
              className="h-8 shadow-none"
              variant={view === "saved" ? "outline" : "ghost"}
              aria-pressed={view === "saved"}
              onClick={() => {
                setView("saved");
                setSelected(null);
                setSelectedSaved(null);
              }}
            >
              <Bookmark className="size-3.5" />
              Saved{saved.data && !saved.data.unavailable ? ` (${saved.data.total})` : ""}
            </Button>
          </div>
        </div>
        {lockedResult?.scope && (
          <div className="flex shrink-0 flex-wrap items-center justify-between gap-x-3 gap-y-1 border-b border-border bg-muted/35 px-3 py-1 sm:px-4">
            <p
              className="flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground"
              role="status"
            >
              <MapPin className="size-3.5 shrink-0" aria-hidden="true" />
              <span className="break-words">
                <strong className="font-medium text-foreground">Search area</strong> ·{" "}
                {lockedResult.scope.label}
              </span>
            </p>
            <div className="flex gap-1">
              <Button size="sm" variant="ghost" onClick={() => setFocusRequest((n) => n + 1)}>
                <LocateFixed className="size-3.5" /> Recenter
              </Button>
              <Button size="sm" variant="ghost" onClick={clearSearch}>
                <X className="size-3.5" /> Clear search
              </Button>
            </div>
          </div>
        )}
        {pendingSaved && (
          <div
            role="alert"
            className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-border bg-muted/35 px-3 py-2 text-xs sm:px-4"
          >
            <p>This saved property is outside the current search area.</p>
            <div className="flex flex-wrap gap-2">
              <Button
                size="sm"
                onClick={() => {
                  focusAfterSelection.current = true;
                  openPropertyScope(pendingSaved.snapshot, pendingSaved);
                  setPendingSaved(null);
                }}
              >
                Open property and replace search
              </Button>
              <Button size="sm" variant="ghost" onClick={() => setPendingSaved(null)}>
                Cancel
              </Button>
            </div>
          </div>
        )}
        <div
          className={`relative isolate grid min-h-[470px] flex-1 overflow-hidden rounded-b-xl md:min-h-0 md:grid-cols-[minmax(0,1fr)_clamp(15rem,30vw,24rem)] md:grid-rows-1 ${
            selected ? "grid-rows-1" : "grid-rows-[auto_minmax(210px,1fr)]"
          }`}
        >
          <div
            className={`relative min-h-0 overflow-hidden ${selected ? "" : "h-[clamp(15rem,34dvh,21rem)] md:h-auto"}`}
          >
            <Suspense
              fallback={
                <div
                  className="grid h-full place-items-center text-sm text-muted-foreground"
                  role="status"
                >
                  Loading map…
                </div>
              }
            >
              <MapCanvas
                collection={collection}
                estimateStatus={mapEstimateStatus}
                selected={selected}
                focus={focus}
                scope={lockedResult?.scope ?? null}
                focusRequest={focusRequest}
                showAllBoundaries={category === "all" && !lockedResult?.scope}
                onViewport={onViewport}
                onPoint={onPoint}
              />
            </Suspense>
            <details className="absolute left-3 top-3 z-10 max-w-[calc(100%-4rem)] rounded-lg border border-border bg-card shadow-sm">
              <summary className="flex min-h-9 cursor-pointer list-none items-center gap-1.5 px-2.5 text-xs font-medium focus-visible:outline-2 focus-visible:outline-ring [&::-webkit-details-marker]:hidden">
                <Layers className="size-3.5" aria-hidden="true" /> Map legend
              </summary>
              <ul className="grid grid-cols-2 gap-x-3 gap-y-2 border-t border-border p-2.5 text-xs">
                {Object.entries(PARCEL_COLORS).map(([label, color]) => (
                  <li key={label} className="flex items-center gap-1.5 capitalize">
                    <span
                      aria-hidden="true"
                      className="size-2.5 shrink-0 rounded-sm"
                      style={{ background: color }}
                    />
                    {label}
                  </li>
                ))}
                <li className="flex items-center gap-1.5">
                  <span
                    aria-hidden="true"
                    className="size-2.5 shrink-0 rounded-sm border-2 border-[#167dad]"
                  />
                  Has estimate
                </li>
                <li className="flex items-center gap-1.5">
                  <span
                    aria-hidden="true"
                    className="size-2.5 shrink-0 rounded-sm border-2 border-[#8850b4]"
                  />
                  Recalculated
                </li>
                <li className="flex items-center gap-1.5">
                  <span aria-hidden="true" className="size-2.5 shrink-0 rounded-sm bg-[#c6f279]" />
                  Selected
                </li>
              </ul>
            </details>
          </div>
          <aside
            className={`flex min-h-0 flex-col overflow-hidden border-t border-border bg-card md:border-l md:border-t-0 ${
              selected
                ? "absolute inset-x-0 bottom-0 z-10 h-[82%] rounded-t-xl shadow-lg md:static md:h-auto md:rounded-none md:shadow-none"
                : ""
            }`}
            aria-label="Property details and results"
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
                      window.requestAnimationFrame(() => resultsHeading.current?.focus());
                    }}
                  >
                    <ChevronLeft className="size-4" />
                    Results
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
                        (selectedProspect.isPending && !saved.data?.unavailable)
                      }
                      onClick={() => saveMutation.mutate(selected)}
                    >
                      <Bookmark className="size-3.5" />
                      {saveMutation.isPending ? "Saving…" : "Save prospect"}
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
                {p.key &&
                  p.category === "residential" &&
                  canSave &&
                  hasPermission("proposals.view") &&
                  hasPermission("proposals.create") && (
                    <Button size="sm" asChild>
                      <Link
                        to="/property-evaluation"
                        search={{ parcel: p.objectId, key: p.key, from: "properties" }}
                      >
                        Estimate property
                      </Link>
                    </Button>
                  )}
                {mapEstimateStatus[p.footprint] && (
                  <p className="text-[11px] text-muted-foreground">Saved estimate on this parcel</p>
                )}
              </header>
            )}
            {p && selected ? (
              <div key={p.key ?? p.objectId} className="flex-1 space-y-4 overflow-y-auto p-4">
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
                      value={p.yearBuilt === null ? "Not recorded" : String(p.yearBuilt)}
                    />
                    <Detail
                      label="Lot size"
                      value={
                        p.lotSize === null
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
                              Remove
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
                  <h2
                    ref={resultsHeading}
                    tabIndex={-1}
                    className="flex items-center gap-2 text-sm font-semibold"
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
                        className="ml-auto rounded-full bg-muted px-2 py-0.5 text-[11px] font-medium tabular-nums text-muted-foreground"
                        aria-label={`${resultsCount} ${countLabel(resultsCount, "property", "properties")}`}
                      >
                        {resultsCount.toLocaleString()}
                      </span>
                    )}
                  </h2>
                  <p className="mt-1 text-xs text-muted-foreground">
                    {view === "point" && features.length > 1
                      ? "Select the assessment for the property or unit you want to open."
                      : view === "saved"
                        ? "Your workspace’s property research shortlist."
                        : "Select a parcel or choose a record below."}
                  </p>
                  {view === "search" && !lockedResult?.scope && (
                    <Button variant="ghost" size="sm" className="mt-2" onClick={clearSearch}>
                      <X className="mr-1 size-3" />
                      Clear search
                    </Button>
                  )}
                </div>
                <div className="flex-1 overflow-y-auto" aria-live="polite">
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
                      <Loader2 className="size-4 motion-safe:animate-spin" aria-hidden="true" />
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
                  {view !== "saved" && !localScope && data.data?.truncated && (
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
                  {listPending || listError || automaticMatch ? null : view === "area" &&
                    !zoomedIn &&
                    !lockedResult?.scope ? (
                    <div className="p-6 text-center text-sm text-muted-foreground">
                      <MapPin className="mx-auto mb-3 size-8 opacity-50" />
                      Zoom into a neighborhood, or search an address or street with its town.
                    </div>
                  ) : features.length === 0 ? (
                    <p className="p-5 text-sm text-muted-foreground">
                      {view === "saved"
                        ? "No saved properties yet. Select a parcel to start your shortlist."
                        : lockedResult?.scope
                          ? lockedResult.collection.features.length
                            ? "No properties in the locked area match this filter or selected point."
                            : "No matching property records were returned for this street. The boundary follows its mapped road geometry."
                          : "No parcel records found. Check the full street address and town, or try a nearby location."}
                    </p>
                  ) : (
                    features.map((feature) => (
                      <button
                        key={feature.properties.objectId}
                        type="button"
                        className="group flex w-full gap-3 border-b border-border px-4 py-3 text-left transition-colors hover:bg-muted/60 focus-visible:bg-muted focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
                        onClick={() => {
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
                          style={{ background: PARCEL_COLORS[feature.properties.category] }}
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
                          {mapEstimateStatus[feature.properties.footprint] && (
                            <span className="mt-1.5 inline-flex rounded-full bg-muted px-2 py-0.5 text-[11px] font-medium">
                              {mapEstimateStatus[feature.properties.footprint] === "updated"
                                ? "Recalculated"
                                : "Estimate saved"}
                            </span>
                          )}
                        </span>
                      </button>
                    ))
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
