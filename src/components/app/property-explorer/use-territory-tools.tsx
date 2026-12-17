import { useMemo, useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { MapPinned, Lasso, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  listTerritories,
  manageTerritory,
  type TerritoryChange,
} from "@/lib/territories.functions";
import { boundarySchema, overlaps, type TerritoryOverlay } from "@/lib/territories";
import type { Position } from "@/lib/canvassing";
import type { AssignableMember } from "@/lib/team.functions";
import { memberName } from "@/components/app/use-org-members";

type Heat = TerritoryOverlay["heat"];
type Review = NonNullable<Awaited<ReturnType<typeof manageTerritory>>>;
const selectClass = "h-9 min-w-0 max-w-full rounded-lg border bg-card px-2 text-sm";
export function useTerritoryTools(
  orgId: string,
  userId: string,
  townId: number | null,
  townName: string,
  enabled: boolean,
  admin: boolean,
  members: AssignableMember[] | undefined,
  closeDetails: () => void,
) {
  const client = useQueryClient(),
    load = useServerFn(listTerritories),
    write = useServerFn(manageTerritory);
  const [open, setOpen] = useState(false),
    [drawing, setDrawing] = useState(false);
  const [draft, setDraft] = useState<Position[] | null>(null),
    [review, setReview] = useState<Review | null>(null);
  const [name, setName] = useState(""),
    [owner, setOwner] = useState(""),
    [selected, setSelected] = useState("");
  const [handoff, setHandoff] = useState<string[] | null>(null);
  const [heat, setHeat] = useState<Heat>("visited");
  const [focus, setFocus] = useState<Position[] | null>(null);
  const scope = JSON.stringify([orgId, userId, townId, admin, enabled]);
  const [lastScope, setLastScope] = useState(scope);
  function reset() {
    setHandoff(null);
    setDrawing(false);
    setDraft(null);
    setReview(null);
    setName("");
    setOwner("");
    setFocus(null);
  }
  if (lastScope !== scope) {
    setLastScope(scope);
    setSelected("");
    setOpen(false);
    reset();
  }
  const query = useQuery({
    queryKey: ["territories", orgId, userId, townId, admin],
    enabled: enabled && !!townId && open,
    queryFn: ({ signal }) => load({ data: { orgId, townId: townId! }, signal }),
    retry: false,
    refetchInterval: open ? 60000 : false,
  });
  const rows = query.data?.territories;
  const active = rows?.find((t) => t.id === selected);
  const doors = useMemo(() => active?.doors ?? query.data?.doors ?? [], [active, query.data]);
  const visited = doors.filter((d) => d.visited).length;
  const remaining = doors.filter((d) => d.available);
  const conflicts = useMemo(
    () => (draft ? rows?.filter((t) => overlaps(t.boundary, draft)) : undefined),
    [draft, rows],
  );
  const overlay = useMemo<TerritoryOverlay | null>(() => {
    if (!open || !rows || !enabled) return null;
    const territories = active ? [active] : rows;
    return {
      paths: draft ? [...rows.map((t) => t.boundary), draft] : territories.map((t) => t.boundary),
      points:
        heat === "off" || draft || drawing
          ? []
          : doors.filter((d) => (heat === "visited" ? d.visited : d.available)).map((d) => d.point),
      heat,
      focus,
    };
  }, [draft, drawing, heat, open, rows, enabled, active, focus, doors]);
  const mutation = useMutation({
    mutationFn: async (input: TerritoryChange) => write({ data: input }),
    retry: false,
    onSuccess: async (result, input) => {
      if (input.action === "preview") {
        setReview(result);
        return;
      }
      toast.success(
        input.action === "create"
          ? "Territory saved and households assigned"
          : "Untouched households reassigned",
      );
      reset();
      setSelected(result?.id ?? selected);
      await Promise.all(
        [
          "territories",
          "property-assignments",
          "sales-households",
          "property-prospects",
          "parcel-list-summary",
          "sales-performance",
          "field-summary",
          "workspace-notifications",
          "tasks",
        ].map((key) => client.invalidateQueries({ queryKey: [key, input.orgId] })),
      );
    },
    onError: (error, input) => {
      setHandoff(null);
      toast.error(error.message);
      if (input.action === "create") setReview(null);
      void query.refetch();
    },
  });
  const common = { orgId, townId: townId! };
  function finish(path: Position[] | null) {
    setDrawing(false);
    if (!path) return;
    const result = boundarySchema.safeParse(path);
    if (!result.success) {
      toast.error("Draw one closed area without crossing your line.");
      return;
    }
    setDraft(result.data);
    mutation.mutate({ ...common, action: "preview", boundary: result.data });
  }
  const eligible = members?.filter(
    (m) =>
      m.base_role === "sales" &&
      m.permissions?.includes("leads.edit") &&
      m.permissions.includes("inbox.view") &&
      m.user_id !== active?.owner,
  );
  const picker = (
    <select
      aria-label="Assign territory to"
      className={selectClass}
      value={owner}
      onChange={(e) => {
        setHandoff(null);
        setOwner(e.target.value);
      }}
    >
      <option value="">Choose salesperson</option>
      {eligible?.map((m) => (
        <option key={m.user_id} value={m.user_id}>
          {m.full_name || m.email}
        </option>
      ))}
    </select>
  );
  const tools = enabled && townId && (
    <section
      aria-label="Sales territories"
      className="max-h-[40dvh] shrink-0 overflow-y-auto border-b bg-card px-3 py-1.5 text-xs"
    >
      <fieldset disabled={mutation.isPending} className="flex min-w-0 flex-wrap items-center gap-2">
        <Button
          size="sm"
          variant={open ? "secondary" : "ghost"}
          aria-expanded={open}
          onClick={() => {
            reset();
            setSelected("");
            if (!open) closeDetails();
            setOpen(!open);
          }}
        >
          <MapPinned />
          Territories {open && <X />}
        </Button>
        {open && (
          <>
            <span className="font-semibold">{townName}</span>
            {query.isError ? (
              <Button size="sm" variant="outline" onClick={() => void query.refetch()}>
                Retry coverage
              </Button>
            ) : query.data === null ? (
              <span>Territories require database update 0062.</span>
            ) : !rows ? (
              <span role="status">Checking territories…</span>
            ) : drawing ? (
              <>
                <span>
                  Draw around up to 100 residential assessments in this town. Map filters do not
                  apply.
                </span>
                <Button size="sm" variant="outline" onClick={reset}>
                  Cancel drawing
                </Button>
              </>
            ) : draft ? (
              <>
                <Button size="sm" variant="outline" onClick={reset}>
                  Discard
                </Button>
                {mutation.isPending ? (
                  <span role="status">Checking assignments…</span>
                ) : !review ? (
                  <Button
                    size="sm"
                    onClick={() =>
                      mutation.mutate({ ...common, action: "preview", boundary: draft })
                    }
                  >
                    Retry preview
                  </Button>
                ) : (
                  <>
                    <span>
                      {review.keys.length} eligible · {review.existing} existing · {review.blocked}{" "}
                      blocked · {review.manual} need review
                    </span>
                    {!!conflicts?.length && (
                      <strong className="text-amber-800">
                        Touches or overlaps {conflicts.map((t) => t.name).join(", ")}
                      </strong>
                    )}
                    {review.keys.length > 0 && (
                      <>
                        <details className="max-w-full">
                          <summary className="cursor-pointer underline">Review addresses</summary>
                          <ul className="max-h-28 overflow-y-auto">
                            {review.addresses.map((address, i) => (
                              <li key={review.keys[i]}>{address || "Address unavailable"}</li>
                            ))}
                          </ul>
                        </details>
                        <Input
                          className="h-9 w-44"
                          placeholder="Territory name"
                          aria-label="Territory name"
                          maxLength={80}
                          value={name}
                          onChange={(e) => setName(e.target.value)}
                        />
                        {picker}
                        <Button
                          size="sm"
                          disabled={!owner || !name.trim()}
                          onClick={() =>
                            mutation.mutate({
                              ...common,
                              action: "create",
                              name,
                              owner,
                              boundary: draft,
                              expected: review.keys,
                            })
                          }
                        >
                          Save and assign {review.keys.length}
                        </Button>
                      </>
                    )}
                  </>
                )}
              </>
            ) : (
              <>
                {rows.length ||
                query.data?.doors.length ||
                query.data?.missing ||
                !query.data?.complete ? (
                  <>
                    <select
                      className={selectClass}
                      aria-label="Saved territory"
                      value={selected}
                      onChange={(e) => {
                        reset();
                        setSelected(e.target.value);
                        setFocus(rows.find((t) => t.id === e.target.value)?.boundary ?? null);
                      }}
                    >
                      <option value="">Town coverage · {rows.length} saved</option>
                      {rows.map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.name}
                        </option>
                      ))}
                    </select>
                    {active && admin && <span>{memberName(members, active.owner)}</span>}
                    {!active && query.data && (!query.data.complete || query.data.missing > 0) && (
                      <span className="text-amber-800">
                        Partial catalog · {query.data.missing} unmapped
                      </span>
                    )}
                    <span className="font-medium tabular-nums">
                      {visited}/{doors.length} visited · {remaining.length} untouched
                    </span>
                    <select
                      className={selectClass}
                      aria-label="Coverage heatmap"
                      value={heat}
                      onChange={(e) => setHeat(e.target.value as Heat)}
                    >
                      <option value="visited">Visited density</option>
                      <option value="remaining">Untouched density</option>
                      <option value="off">Boundaries only</option>
                    </select>
                    {heat !== "off" && (
                      <span
                        aria-label="Density from low to high"
                        className="flex items-center gap-1"
                      >
                        Low{" "}
                        <i
                          className={
                            heat === "visited"
                              ? "h-2 w-14 rounded bg-gradient-to-r from-lime-200 to-emerald-900"
                              : "h-2 w-14 rounded bg-gradient-to-r from-amber-100 to-orange-700"
                          }
                        />{" "}
                        High
                      </span>
                    )}
                    {active && admin && remaining.length > 0 && (
                      <>
                        {picker}
                        {handoff ? (
                          <>
                            <span>
                              Move {handoff.length} untouched to {memberName(members, owner)}? All
                              other households keep their owners.
                            </span>
                            <Button size="sm" variant="outline" onClick={() => setHandoff(null)}>
                              Cancel
                            </Button>
                            <Button
                              size="sm"
                              onClick={() =>
                                mutation.mutate({
                                  ...common,
                                  action: "handoff",
                                  id: active.id,
                                  revision: active.revision,
                                  owner,
                                  expected: handoff,
                                })
                              }
                            >
                              Confirm reassignment
                            </Button>
                          </>
                        ) : (
                          <Button
                            size="sm"
                            disabled={!owner}
                            onClick={() =>
                              setHandoff(active.doors.filter((d) => d.available).map((d) => d.id))
                            }
                          >
                            Reassign {remaining.length} untouched
                          </Button>
                        )}
                      </>
                    )}
                  </>
                ) : (
                  <span>No saved territories here.</span>
                )}
                {admin && (
                  <Button
                    size="sm"
                    onClick={() => {
                      closeDetails();
                      reset();
                      setSelected("");
                      setDrawing(true);
                    }}
                  >
                    <Lasso />
                    Draw territory
                  </Button>
                )}
              </>
            )}
          </>
        )}
      </fieldset>
    </section>
  );
  return { tools, overlay, draw: drawing ? finish : undefined };
}
