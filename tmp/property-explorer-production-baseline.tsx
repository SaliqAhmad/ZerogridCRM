import { lazy, Suspense, useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Bookmark,
  Check,
  ChevronLeft,
  ExternalLink,
  Layers,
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
import { getEstimateMapStatus, listEvaluatedHouseholds } from "@/lib/household-estimates.functions";
import { listLeads } from "@/lib/leads.functions";
import {
  boundsSchema,
  searchLocation,
  PARCEL_CATEGORIES,
  PARCEL_COLORS,
  PARCEL_MIN_ZOOM,
  parcelDisplayCollection,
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
import { scopeContains } from "@/lib/parcel-scope";
import { booleanPointInPolygon } from "@turf/boolean-point-in-polygon";

const HouseholdEstimates = lazy(() => import("./household-estimates"));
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
  const orgId = activeOrg.org_id;
  const canSave = hasPermission("inbox.qualify");
  const fetchParcels = useServerFn(queryParcels);
  const fetchSaved = useServerFn(listPropertyProspects);
  const save = useServerFn(savePropertyProspect);
  const remove = useServerFn(removePropertyProspect);
  const fetchProspect = useServerFn(getPropertyProspect);
  const client = useQueryClient();
  const [detailTab, setDetailTab] = useState<"property" | "estimate">("property");
  const [evaluatedOpen, setEvaluatedOpen] = useState(false);
  const [evaluatedPage, setEvaluatedPage] = useState(1);
  const fetchEstimateStatus = useServerFn(getEstimateMapStatus);
  const fetchEvaluated = useServerFn(listEvaluatedHouseholds);
  const evaluated = useQuery({
    queryKey: ["household-estimates", orgId, "evaluated", evaluatedPage],
    queryFn: () => fetchEvaluated({ data: { orgId, page: evaluatedPage } }),
    enabled: evaluatedOpen,
    retry: false,
  });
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
          ? scopedFeatures.filter((f) =>
              booleanPointInPolygon([point.longitude, point.latitude], f),
            )
          : scopedFeatures
        : (data.data?.collection.features ?? []).filter(
            (f) => !data.data?.scope || category === "all" || f.properties.category === category,
          );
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
      openPropertyScope(feature);
      return;
    }
    if (
      lockedResult?.scope &&
      !lockedResult.scope.footprints.includes(feature.properties.footprint)
    )
      return;
    setSelected(feature);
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
  const openPropertyScope = (feature: ParcelFeature) => {
    const query: ParcelQuery = {
      mode: "property",
      objectId: feature.properties.objectId,
      expectedFootprint: feature.properties.footprint,
    };
    setSelected(null);
    setSelectedSaved(null);
    setFocus(null);
    setSearchQuery(query);
    setView("search");
    setSearchRevision((n) => n + 1);
    void client.invalidateQueries({ queryKey: ["parcel-search", orgId, query] });
  };
  const clearSearch = () => {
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
      toast.error(
        "Choose a suggestion or include the city / town, for example: Heritage Dr, Woburn.",
      );
      return;
    }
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
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-2 px-3 pb-2 md:px-5">
      <form
        onSubmit={submitSearch}
        className="flex flex-wrap items-end gap-2 rounded-xl border border-border bg-card p-3 shadow-xs"
      >
        <div className="min-w-0 basis-full sm:basis-0 sm:flex-1">
          <Label htmlFor="parcel-search" className="mb-1.5 block text-xs">
            {field === "address" ? "Search Massachusetts properties" : "Parcel ID, city / town"}
          </Label>
          {field === "address" ? (
            <ParcelAddressSearch
              orgId={orgId}
              value={term}
              onChange={(value) => {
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
              onChange={(e) => {
                if (!e.target.value.trim() && lockedResult?.scope) clearSearch();
                else setTerm(e.target.value);
              }}
              required
              minLength={2}
              maxLength={160}
              placeholder="Map ID, PROP_ID or LOC_ID, town"
            />
          )}
        </div>
        <div>
          <Label htmlFor="parcel-search-type" className="mb-1.5 block text-xs">
            Search by
          </Label>
          <select
            id="parcel-search-type"
            value={field}
            onChange={(e) => {
              setField(e.target.value as typeof field);
              setTerm("");
              setPickedAddress(null);
            }}
            className="h-9 rounded-md border border-input bg-background px-3 text-sm"
          >
            <option value="address">Address</option>
            <option value="parcel">Parcel ID</option>
          </select>
        </div>
        <Button type="submit" className="gap-2">
          <Search className="size-4" />
          Find property
        </Button>
      </form>
      {lockedResult?.scope && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-card px-3 py-2 text-xs">
          <span className="flex items-center gap-2">
            <MapPin className="size-4 shrink-0" />
            <span>
              <strong>Focused search</strong> · {lockedResult.scope.label}
              <span className="mt-1 block text-muted-foreground">
                Drag the map freely. Only search properties can be selected.
              </span>
            </span>
          </span>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="ghost" onClick={() => setFocusRequest((n) => n + 1)}>
              Return to search
            </Button>
            <Button size="sm" variant="outline" onClick={clearSearch}>
              <X className="mr-1 size-3" />
              Clear search
            </Button>
          </div>
        </div>
      )}
      {pendingSaved && (
        <div role="alert" className="space-y-3 rounded-xl border border-border bg-card p-4 text-sm">
          <p>
            This saved property is outside the current search area. Open it and replace the current
            boundary?
          </p>
          <div className="flex gap-2">
            <Button
              size="sm"
              onClick={() => {
                openPropertyScope(pendingSaved.snapshot);
                setPendingSaved(null);
              }}
            >
              Replace search area
            </Button>
            <Button size="sm" variant="outline" onClick={() => setPendingSaved(null)}>
              Cancel
            </Button>
          </div>
        </div>
      )}
      <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-xl border border-border bg-card shadow-xs">
        <div className="flex shrink-0 flex-wrap items-center justify-between gap-1 border-b border-border px-3 py-2">
          <div className="flex items-center gap-2">
            <Layers className="hidden size-4 text-muted-foreground sm:block" />
            <label htmlFor="parcel-category" className="sr-only text-xs font-medium sm:not-sr-only">
              Land use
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
              className="h-8 rounded-md border border-input bg-background px-2 text-xs capitalize"
            >
              {PARCEL_CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {c === "all" ? "All property types" : c}
                </option>
              ))}
            </select>
          </div>
          <div className="relative">
            <Button
              size="sm"
              variant="outline"
              onClick={() => setEvaluatedOpen((v) => !v)}
              aria-expanded={evaluatedOpen}
            >
              Evaluated households
            </Button>
            {evaluatedOpen && (
              <section
                aria-label="Evaluated households"
                className="absolute right-0 top-full z-20 mt-1 max-h-80 w-72 space-y-2 overflow-y-auto rounded-xl border bg-card p-3 text-xs shadow-lg"
              >
                <p className="font-medium">Previously evaluated households</p>
                <p className="text-muted-foreground">
                  Opening a property replaces the current search. A building outline means at least
                  one household has an estimate.
                </p>
                {evaluated.isFetching && <p role="status">Loading…</p>}
                {evaluated.isError && (
                  <p role="alert">
                    {evaluated.error.message}
                    <Button size="sm" variant="ghost" onClick={() => void evaluated.refetch()}>
                      Retry
                    </Button>
                  </p>
                )}
                {evaluated.data?.unavailable && (
                  <p>Apply migration 0010 to enable household tracking.</p>
                )}
                {evaluated.data &&
                  !evaluated.data.unavailable &&
                  !evaluated.data.households.length && <p>No households evaluated yet.</p>}
                {evaluated.data?.households.map((h) => (
                  <Button
                    key={h.id}
                    size="sm"
                    variant="ghost"
                    className="h-auto w-full justify-start whitespace-normal text-left"
                    onClick={() => {
                      clearSearch();
                      openPropertyScope(h.parcel_snapshot);
                      setSelected(h.parcel_snapshot);
                      setDetailTab("estimate");
                      setEvaluatedOpen(false);
                    }}
                  >
                    {h.parcel_snapshot.properties.address} · {h.unit_label} · v{h.latest_version}
                  </Button>
                ))}
                {(evaluated.data?.total ?? 0) > 20 && (
                  <div className="flex justify-between">
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={evaluatedPage === 1}
                      onClick={() => setEvaluatedPage((n) => n - 1)}
                    >
                      Previous
                    </Button>
                    <span>Page {evaluatedPage}</span>
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={evaluatedPage * 20 >= (evaluated.data?.total ?? 0)}
                      onClick={() => setEvaluatedPage((n) => n + 1)}
                    >
                      Next
                    </Button>
                  </div>
                )}
              </section>
            )}
          </div>
          <div className="flex gap-1" aria-label="Property results view">
            <Button
              size="sm"
              variant={view === "area" ? "default" : "ghost"}
              onClick={() => {
                setView("area");
                setSelected(null);
                setSelectedSaved(null);
              }}
            >
              <MapPin className="mr-1.5 size-3.5" />
              {lockedResult?.scope ? "Search properties" : "In this area"}
            </Button>
            <Button
              size="sm"
              variant={view === "saved" ? "default" : "ghost"}
              onClick={() => {
                setView("saved");
                setSelected(null);
                setSelectedSaved(null);
              }}
            >
              <Bookmark className="mr-1.5 size-3.5" />
              Saved{saved.data ? ` (${saved.data.total})` : ""}
            </Button>
          </div>
        </div>
        <div className="grid min-h-0 flex-1 grid-rows-[minmax(0,1fr)_minmax(0,0.8fr)] lg:grid-cols-[minmax(0,1fr)_340px] lg:grid-rows-1">
          <div className="relative min-h-0 overflow-hidden">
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
            <div className="pointer-events-none absolute bottom-12 left-3 right-14 flex flex-wrap gap-x-3 gap-y-1 rounded-xl border border-border bg-card/95 px-3 py-2 text-[10px] shadow-sm">
              {Object.entries(PARCEL_COLORS).map(([label, color]) => (
                <span key={label} className="flex items-center gap-1 capitalize">
                  <span className="size-2 rounded-sm" style={{ background: color }} />
                  {label}
                </span>
              ))}
              <span className="flex items-center gap-1">
                <span className="size-2 rounded-sm border-2 border-[#167dad]" />
                Has estimate
              </span>
              <span className="flex items-center gap-1">
                <span className="size-2 rounded-sm border-2 border-[#8850b4]" />
                Recalculated
              </span>
              <span className="flex items-center gap-1">
                <span className="size-2 rounded-sm bg-[#c6f279]" />
                Selected
              </span>
            </div>
            {!lockedResult?.scope && (!zoomedIn || areaQuery.isFetching) && (
              <div
                role="status"
                className="pointer-events-none absolute left-3 top-3 rounded-xl border border-border bg-card/95 px-3 py-2 text-xs shadow-sm"
              >
                {!zoomedIn ? (
                  "Zoom in to explore individual properties"
                ) : (
                  <span className="flex items-center gap-2">
                    <Loader2 className="size-3 animate-spin" />
                    Loading parcels in this area…
                  </span>
                )}
              </div>
            )}
          </div>
          <aside
            className="flex min-h-0 flex-col overflow-hidden border-t border-border lg:border-l lg:border-t-0"
            aria-label="Property details and results"
          >
            {p && selected && (
              <div
                className="flex shrink-0 gap-1 border-b px-3 py-2"
                aria-label="Selected property section"
              >
                <Button
                  size="sm"
                  variant={detailTab === "property" ? "secondary" : "ghost"}
                  onClick={() => setDetailTab("property")}
                >
                  Property
                </Button>
                {hasPermission("proposals.view") && (
                  <Button
                    size="sm"
                    variant={detailTab === "estimate" ? "secondary" : "ghost"}
                    onClick={() => setDetailTab("estimate")}
                  >
                    Estimates
                  </Button>
                )}
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => {
                    setSelected(null);
                    setSelectedSaved(null);
                  }}
                >
                  Results
                </Button>
              </div>
            )}
            {p && selected && mapEstimateStatus[p.footprint] && (
              <p
                role="status"
                className="shrink-0 border-b px-3 py-2 text-[11px] text-muted-foreground"
              >
                This building contains saved household estimates. Open Estimates to check this
                assessment and its units.
              </p>
            )}
            {p && selected && detailTab === "estimate" && hasPermission("proposals.view") ? (
              <Suspense
                fallback={
                  <p role="status" className="p-3 text-xs">
                    Loading estimates…
                  </p>
                }
              >
                <HouseholdEstimates
                  key={`${orgId}:${p.key}`}
                  orgId={orgId}
                  parcel={selected}
                  canGenerate={canSave && hasPermission("proposals.create")}
                />
              </Suspense>
            ) : p && selected ? (
              <>
                <div className="flex items-center justify-between border-b border-border px-4 py-3">
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => {
                      setSelected(null);
                      setSelectedSaved(null);
                    }}
                  >
                    <ChevronLeft className="mr-1 size-4" />
                    Results
                  </Button>
                  <span className="rounded-full bg-muted px-2 py-1 text-[10px] uppercase tracking-wide">
                    {currentSaved ? "Saved prospect" : "Public record"}
                  </span>
                </div>
                <div className="flex-1 space-y-5 overflow-y-auto p-5">
                  <div>
                    <p className="mb-1 text-[10px] font-semibold uppercase tracking-[0.18em] text-muted-foreground">
                      Property overview
                    </p>
                    <h2 className="font-display text-xl font-semibold leading-tight">
                      {p.address || "Address not recorded"}
                    </h2>
                    <p className="mt-1 text-sm text-muted-foreground">
                      {p.town}, MA {p.zip}
                    </p>
                    <p className="mt-2 inline-block rounded-md bg-muted px-2 py-1 text-xs">
                      {p.useDescription || p.useCode || "Unclassified"}
                    </p>
                  </div>
                  <div className="rounded-xl border border-border bg-muted/40 p-4">
                    <p className="text-xs text-muted-foreground">
                      Total assessed value · FY {p.fiscalYear ?? "unknown"}
                    </p>
                    <p className="mt-1 font-display text-2xl font-semibold">
                      {money(p.assessedValue)}
                    </p>
                    <p className="mt-1 text-[10px] text-muted-foreground">
                      Tax assessment, not a market valuation or project value.
                    </p>
                  </div>
                  <dl className="grid grid-cols-2 gap-x-4 gap-y-4 text-xs">
                    <Detail label="Recorded owner" value={p.owner || "Not recorded"} wide />
                    <Detail
                      label="Owner mailing address"
                      value={p.mailingAddress || "Not recorded"}
                      wide
                    />
                    <Detail
                      label="Year built"
                      value={p.yearBuilt === null ? "Not recorded" : String(p.yearBuilt)}
                    />
                    <Detail
                      label="Building area"
                      value={
                        p.buildingArea === null ? "Not recorded" : `${number(p.buildingArea)} sq ft`
                      }
                    />
                    <Detail
                      label="Lot size"
                      value={
                        p.lotSize === null
                          ? "Not recorded"
                          : `${number(p.lotSize)} ${p.lotUnits === "A" ? "acres" : p.lotUnits === "S" ? "sq ft" : p.lotUnits || "(unit unknown)"}`
                      }
                    />
                    <Detail label="Units" value={number(p.units)} />
                    <Detail label="Map parcel ID" value={p.mapId || "Not recorded"} />
                    <Detail label="Assessment ID" value={p.propertyId || "Not recorded"} />
                    <Detail label="LOC_ID" value={p.locId || "Not recorded"} wide />
                  </dl>
                  {snapshotAt && (
                    <p className="text-[10px] text-muted-foreground">
                      {isSavedSnapshot ? "Saved snapshot" : "Retrieved"}:{" "}
                      {new Date(snapshotAt).toLocaleDateString()}. Owner and assessment information
                      may have changed.
                    </p>
                  )}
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
                  {canSave && !currentSaved && (
                    <Button
                      className="w-full gap-2"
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
                      <Bookmark className="size-4" />
                      {saveMutation.isPending ? "Saving…" : "Save property prospect"}
                    </Button>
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
              </>
            ) : (
              <>
                <div className="shrink-0 border-b border-border px-3 py-2">
                  <h2 className="flex items-center gap-2 text-sm font-semibold">
                    <List className="size-4" />
                    {view === "saved"
                      ? "Saved properties"
                      : view === "search"
                        ? "Search results"
                        : view === "point"
                          ? "Assessments at this location"
                          : lockedResult?.scope
                            ? "Search properties"
                            : "Properties in view"}
                  </h2>
                  <p className="mt-1 text-xs text-muted-foreground">
                    {view === "point"
                      ? "A shared boundary may contain several units. Select the correct assessment."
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
                  {saved.data?.unavailable && (
                    <p className="m-2 rounded-lg bg-muted p-2 text-[11px] text-muted-foreground">
                      Saving prospects is not enabled for this workspace yet.
                    </p>
                  )}
                  {listPending && (
                    <p role="status" className="p-5 text-sm text-muted-foreground">
                      Loading properties…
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
                  {view === "area" && !zoomedIn && !lockedResult?.scope ? (
                    <div className="p-6 text-center text-sm text-muted-foreground">
                      <MapPin className="mx-auto mb-3 size-8 opacity-50" />
                      Zoom into a neighborhood, or search an address or street with its town.
                    </div>
                  ) : features.length === 0 && !(listPending || listError) ? (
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
                        className="flex w-full gap-3 border-b border-border p-4 text-left transition-colors hover:bg-muted/60 focus-visible:bg-muted focus-visible:outline-none"
                        onClick={() =>
                          choose(
                            feature,
                            view === "saved"
                              ? saved.data?.prospects.find(
                                  (s) => s.parcel_key === feature.properties.key,
                                )
                              : undefined,
                          )
                        }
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
      </div>
      {estimateStatus.isError && (
        <p role="alert" className="text-xs text-muted-foreground">
          Estimate indicators could not load.{" "}
          <button className="underline" onClick={() => void estimateStatus.refetch()}>
            Retry indicators
          </button>
        </p>
      )}
      <p className="sr-only text-[11px] leading-relaxed text-muted-foreground md:not-sr-only">
        Source: MassGIS and municipal assessors. Parcel boundaries are approximate and are not a
        land survey. Assessment years vary by town. Colors show broad land-use groups; records with
        missing or other use codes appear under Other.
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
