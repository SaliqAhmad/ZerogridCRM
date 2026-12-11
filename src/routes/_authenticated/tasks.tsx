import { userErrorMessage } from "@/lib/user-error";
import { createFileRoute, useLocation } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useId, useRef, useState } from "react";
import { Bell, Plus, Search, X } from "lucide-react";

import { listMyTasks, markTaskAssignmentsRead } from "@/lib/tasks.functions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { toast } from "sonner";
import { countLabel } from "@/lib/count-label";
import {
  useWorkspace,
  StickyPageHeader,
  EmptyState,
  ListSkeleton,
} from "@/components/app/workspace";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { seesAllHouseholds } from "@/lib/household-sales";
import { CreateTaskForm, TASKS_UNAVAILABLE, todayLocal } from "@/components/app/tasks-ui";
import { TaskQueue } from "@/components/app/task-queue";
import { crmUuid } from "@/lib/validation";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_authenticated/tasks")({
  head: () => ({
    meta: [
      { title: "Tasks — Servn CRM" },
      { name: "description", content: "Follow-ups due today, overdue and coming up." },
      { property: "og:title", content: "Tasks — Servn CRM" },
      { property: "og:description", content: "Follow-ups due today, overdue and coming up." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: TasksPage,
});

function TasksPage() {
  const { activeOrg, session, hasPermission } = useWorkspace();
  return (
    <WorkspaceTasks
      key={activeOrg.org_id + session.userId + (activeOrg.custom_role ?? activeOrg.role)}
      orgId={activeOrg.org_id}
      userId={session.userId}
      canCreate={hasPermission("leads.edit")}
      teamAccess={seesAllHouseholds({
        role: activeOrg.role,
        customRoleId: activeOrg.custom_role ?? activeOrg.role,
      })}
    />
  );
}
function WorkspaceTasks({
  orgId,
  userId,
  canCreate,
  teamAccess,
}: {
  orgId: string;
  userId: string;
  canCreate: boolean;
  teamAccess: boolean;
}) {
  const [creating, setCreating] = useState(false);
  const [selectedScope, setScope] = useState<"mine" | "team">("mine");
  const scope = teamAccess ? selectedScope : "mine";
  const [search, setSearch] = useState("");
  const [searchOpen, setSearchOpen] = useState(false);
  const searchId = useId();
  const searchInput = useRef<HTMLInputElement>(null);
  const searchTrigger = useRef<HTMLButtonElement>(null);
  const fetchTasks = useServerFn(listMyTasks);
  const markRead = useServerFn(markTaskAssignmentsRead);
  const queryClient = useQueryClient();
  const today = todayLocal();
  const hash = useLocation({ select: (location) => location.hash });
  const taskId = hash.startsWith("task-") ? crmUuid().safeParse(hash.slice(5)).data : undefined;
  const [searchTarget, setSearchTarget] = useState(taskId);
  if (searchTarget !== taskId) {
    setSearchTarget(taskId);
    setSearch("");
  }
  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ["tasks", orgId, scope, today, taskId, userId, teamAccess],
    queryFn: () => fetchTasks({ data: { orgId, scope, today, taskId, includeCompleted: true } }),
    staleTime: 60_000,
    refetchInterval: 30_000,
  });
  const unread =
    scope === "mine" && data
      ? [...data.overdue, ...data.today, ...data.upcoming, ...data.unscheduled].filter(
          (task) => task.unread_assigned_at,
        )
      : [];
  const markReadMutation = useMutation({
    mutationFn: () =>
      markRead({
        data: {
          orgId,
          taskIds: unread.map((task) => task.id),
          seenThrough: unread
            .map((task) => task.unread_assigned_at!)
            .sort()
            .at(-1)!,
        },
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["tasks", orgId] });
      void queryClient.invalidateQueries({ queryKey: ["task-count", orgId] });
      void queryClient.invalidateQueries({
        queryKey: ["workspace-notifications", orgId],
      });
    },
    onError: (error) =>
      toast.error(userErrorMessage(error, "We couldn’t save the task change. Try again.")),
  });
  const showSearch = searchOpen || Boolean(search);
  const toggleSearch = () => {
    if (showSearch) {
      setSearch("");
      setSearchOpen(false);
      searchTrigger.current?.focus();
      return;
    }
    setSearchOpen(true);
    window.requestAnimationFrame(() => searchInput.current?.focus());
  };

  return (
    <>
      <StickyPageHeader className="border-b border-border">
        <div className="mx-auto max-w-7xl px-4 py-2 md:px-6 md:py-3 lg:px-8">
          <div className="flex flex-wrap items-center gap-2 sm:flex-nowrap lg:gap-3">
            <h1
              className={cn(
                "shrink-0 font-display text-xl lg:text-3xl",
                teamAccess ? "sr-only md:not-sr-only" : "mr-auto",
              )}
            >
              {teamAccess ? "Tasks" : "My tasks"}
            </h1>
            {teamAccess && (
              <Select value={scope} onValueChange={(value) => setScope(value === "team" ? "team" : "mine")}>
                <SelectTrigger aria-label="Task scope" className="mr-auto min-h-11 min-w-0 flex-1 bg-card text-sm font-medium sm:w-40 sm:flex-none">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="mine">My tasks</SelectItem>
                  <SelectItem value="team">Whole team</SelectItem>
                </SelectContent>
              </Select>
            )}
            <Button
              ref={searchTrigger}
              type="button"
              variant="ghost"
              size="icon"
              className="size-11 sm:hidden"
              aria-label={showSearch ? "Close task search" : "Search tasks"}
              aria-expanded={showSearch}
              aria-controls={searchId}
              onClick={toggleSearch}
            >
              {showSearch ? <X aria-hidden="true" /> : <Search aria-hidden="true" />}
            </Button>
            <div
              id={searchId}
              className={cn(
                "relative order-last w-full sm:order-none sm:block sm:min-w-32 sm:flex-1 sm:max-w-56 lg:max-w-64",
                !showSearch && "hidden",
              )}
            >
              <Search
                aria-hidden="true"
                className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
              />
              <Input
                ref={searchInput}
                type="search"
                aria-label="Find a task"
                placeholder="Find a task"
                className="min-h-11 bg-background pl-9 shadow-none"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
              />
            </div>
            {canCreate && (
              <Dialog open={creating} onOpenChange={setCreating}>
                <DialogTrigger asChild>
                  <Button className="min-h-11 shrink-0 px-3">
                    <Plus aria-hidden="true" /> New task
                  </Button>
                </DialogTrigger>
                <DialogContent className="max-h-[90dvh] overflow-y-auto">
                  <DialogHeader>
                    <DialogTitle>New task</DialogTitle>
                    <DialogDescription>
                      Add a standalone task or link it to a lead or installation project.
                    </DialogDescription>
                  </DialogHeader>
                  <CreateTaskForm orgId={orgId} onCreated={() => setCreating(false)} />
                </DialogContent>
              </Dialog>
            )}
          </div>
        </div>
      </StickyPageHeader>
      <div className="mx-auto max-w-7xl space-y-3 px-4 pt-3 pb-20 md:px-8 md:pt-5">
        {unread.length > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-x-2 rounded-lg border border-l-2 border-l-primary/50 bg-card px-3 py-1 sm:px-4">
            <p role="status" className="flex items-center gap-2 text-sm font-medium">
              <Bell className="size-4 shrink-0" aria-hidden="true" />
              {unread.length} {countLabel(unread.length, "new assignment")}
            </p>
            <Button
              size="sm"
              variant="ghost"
              className="min-h-11"
              disabled={markReadMutation.isPending}
              onClick={() => markReadMutation.mutate()}
            >
              {markReadMutation.isPending ? "Marking as read…" : "Mark as read"}
            </Button>
          </div>
        )}
        {isLoading && !data ? (
          <ListSkeleton layout="tasks" message="Loading task queue…" />
        ) : error && !data ? (
          <EmptyState
            title="Could not load tasks"
            description="Try loading the task queue again."
            action={
              <Button variant="outline" onClick={() => void refetch()}>
                Retry
              </Button>
            }
          />
        ) : data?.unavailable ? (
          <EmptyState title="Tasks aren't set up yet" description={TASKS_UNAVAILABLE} />
        ) : data ? (
          <TaskQueue
            key={taskId}
            data={data}
            orgId={orgId}
            taskId={taskId}
            search={search}
            clearSearch={() => {
              setSearchOpen(true);
              setSearch("");
              searchInput.current?.focus();
            }}
          />
        ) : null}
      </div>
    </>
  );
}
