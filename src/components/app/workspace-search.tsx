import { useEffect, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Command,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { searchWorkspace, type WorkspaceSearchResult } from "@/lib/workspace-search.functions";

const groups = [
  ["lead", "Leads"],
  ["inquiry", "Households"],
  ["task", "Open tasks"],
  ["proposal", "Proposals"],
  ["evaluation", "Property estimates"],
] as const;

export function WorkspaceSearch({
  orgId,
  accessSignature,
}: {
  orgId: string;
  accessSignature: string;
}) {
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState("");
  const [term, setTerm] = useState("");
  const navigate = useNavigate();
  const search = useServerFn(searchWorkspace);
  const query = useQuery({
    queryKey: ["workspace-search", orgId, term, accessSignature],
    queryFn: ({ signal }) => search({ data: { orgId, term }, signal }),
    enabled: open && term.length >= 2 && term === value.trim(),
    retry: false,
    staleTime: 10_000,
  });
  useEffect(() => {
    if (!open) return;
    const timer = window.setTimeout(() => setTerm(value.trim()), 250);
    return () => window.clearTimeout(timer);
  }, [open, value]);
  useEffect(() => {
    function shortcut(event: KeyboardEvent) {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setOpen(true);
      }
    }
    window.addEventListener("keydown", shortcut);
    return () => window.removeEventListener("keydown", shortcut);
  }, []);
  const changeOpen = (next: boolean) => {
    setOpen(next);
    if (!next) {
      setValue("");
      setTerm("");
    }
  };
  function select(result: WorkspaceSearchResult) {
    changeOpen(false);
    if (result.kind === "lead")
      void navigate({ to: "/leads/$leadId", params: { leadId: result.id } });
    else if (result.kind === "task" && result.leadId)
      void navigate({
        to: "/leads/$leadId",
        params: { leadId: result.leadId },
        hash: `task-${result.id}`,
      });
    else if (result.kind === "task") void navigate({ to: "/tasks", hash: `task-${result.id}` });
    else if (result.kind === "inquiry")
      void navigate({ to: "/inbox", search: { view: "assigned", record: result.id } });
    else if (result.kind === "proposal")
      void navigate({ to: "/proposals/builder", search: { proposalId: result.id } });
    else if (result.kind === "evaluation")
      void navigate({
        to: "/property-evaluation",
        search:
          result.evaluationStatus === "pending" ? { intake: result.id } : { household: result.id },
      });
  }
  const ready = term === value.trim() && term.length >= 2;
  return (
    <Dialog open={open} onOpenChange={changeOpen}>
      <DialogTrigger asChild>
        <Button
          variant="outline"
          size="sm"
          className="text-muted-foreground shadow-none"
          aria-label="Search workspace"
        >
          <Search />
          <span className="hidden sm:inline">Search workspace</span>
          <kbd className="hidden rounded border px-1.5 text-[10px] lg:inline">Ctrl K</kbd>
        </Button>
      </DialogTrigger>
      <DialogContent
        data-workspace-search=""
        className="gap-0 p-0 max-sm:left-[50%] max-sm:top-[50%] max-sm:w-[calc(100%-1.5rem)] max-sm:max-w-lg max-sm:translate-x-[-50%] max-sm:translate-y-[-50%]"
      >
        <DialogTitle className="sr-only">Search workspace</DialogTitle>
        <DialogDescription className="sr-only">
          Find leads, inquiries, tasks, proposals, and property estimates.
        </DialogDescription>
        <Command shouldFilter={false} className="rounded-lg">
          <div className="pr-9">
            <CommandInput
              value={value}
              onValueChange={(text) => setValue(text.slice(0, 100))}
              placeholder="Search workspace…"
            />
          </div>
          <CommandList className="max-h-[min(60dvh,28rem)]">
            {value.trim().length < 2 ? (
              <p className="p-4 text-sm text-muted-foreground">Enter at least two characters.</p>
            ) : !ready || query.isPending ? (
              <p role="status" className="p-4 text-sm text-muted-foreground">
                Searching…
              </p>
            ) : query.isError ? (
              <div className="space-y-2 p-4">
                <p role="alert" className="text-sm">
                  Could not search this workspace.
                </p>
                <Button size="sm" variant="outline" onClick={() => void query.refetch()}>
                  Retry
                </Button>
              </div>
            ) : !query.data?.length ? (
              <p role="status" className="p-4 text-sm text-muted-foreground">
                No results found.
              </p>
            ) : (
              groups.map(([kind, title]) => {
                const rows = query.data.filter((row) => row.kind === kind);
                if (!rows.length) return null;
                return (
                  <CommandGroup key={kind} heading={title}>
                    {rows.map((row) => (
                      <CommandItem
                        key={row.id}
                        value={`${row.kind}:${row.id}`}
                        onSelect={() => select(row)}
                        className="flex flex-col items-start gap-0.5"
                      >
                        <span className="w-full truncate font-medium">{row.title}</span>
                        {row.detail && (
                          <span className="w-full truncate text-xs text-muted-foreground">
                            {row.detail}
                          </span>
                        )}
                      </CommandItem>
                    ))}
                  </CommandGroup>
                );
              })
            )}
          </CommandList>
        </Command>
      </DialogContent>
    </Dialog>
  );
}
