import { businessDay, nextBusinessMidnight } from "@/lib/crm-time";
import { userErrorMessage } from "@/lib/user-error";
import { createFileRoute, useLocation } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useEffect, useId, useRef, useState } from "react";
import { Bell, Plus, Search, X } from "lucide-react";

import { listMyTasks, markTaskAssignmentsRead } from "@/lib/tasks.functions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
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
import { CreateTaskForm, TASKS_UNAVAILABLE } from "@/components/app/tasks-ui";
import { TaskQueue } from "@/components/app/task-queue";
import { useOrgMembers } from "@/components/app/use-org-members";
import { useIsMobile } from "@/hooks/use-mobile";
import { crmUuid } from "@/lib/validation";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_authenticated/tasks")({
  head: () => ({
    meta: [
      { title: "Tasks — ZeroGrid CRM" },
      { name: "description", content: "Follow-ups due today, overdue and coming up." },
      { property: "og:title", content: "Tasks — ZeroGrid CRM" },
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
  const [initialDue, setInitialDue] = useState("");
  const mobile = useIsMobile();
  const [member, setMember] = useState("all");
  const [selectedScope, setScope] = useState<"mine" | "team">("mine");
  const scope = teamAccess ? selectedScope : "mine";
  const showAssignees = scope === "team" && !mobile;
  const { data: members } = useOrgMembers(orgId, showAssignees);
  const assigneeId = showAssignees && member !== "all" ? member : undefined;
  const [search, setSearch] = useState("");
  const [searchOpen, setSearchOpen] = useState(false);
  const searchId = useId();
  const searchInput = useRef<HTMLInputElement>(null);
  const searchTrigger = useRef<HTMLButtonElement>(null);
  const fetchTasks = useServerFn(listMyTasks);
  const markRead = useServerFn(markTaskAssignmentsRead);
  const queryClient = useQueryClient();
  const [today, setToday] = useState(() => businessDay());
  useEffect(() => {
    let timer: number;
    function syncDate() {
      window.clearTimeout(timer);
      const now = new Date();
      setToday(businessDay(now));
      const midnight = nextBusinessMidnight(now);
      timer = window.setTimeout(syncDate, midnight.getTime() - now.getTime());
    }
    syncDate();
    document.addEventListener("visibilitychange", syncDate);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", syncDate);
    };
  }, []);
  const hash = useLocation({ select: (location) => location.hash });
  const taskId = hash.startsWith("task-") ? crmUuid().safeParse(hash.slice(5)).data : undefined;
  const [searchTarget, setSearchTarget] = useState(taskId);
  if (searchTarget !== taskId) {
    setSearchTarget(taskId);
    setSearch("");
    setMember("all");
  }
  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ["tasks", orgId, scope, today, taskId, userId, teamAccess, assigneeId],
    queryFn: () =>
      fetchTasks({
        data: {
          orgId,
          scope,
          today,
          taskId,
          assigneeId,
          includeCompleted: true,
          includeCreated: true,
        },
      }),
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
      toast.error(userErrorMessage(error, "Could not mark assignments as read. Try again.")),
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

  const filters = (
    <>
      {teamAccess && (
        <Select
          value={scope}
          onValueChange={(value) => {
            setScope(value === "team" ? "team" : "mine");
            setMember("all");
          }}
        >
          <SelectTrigger
            aria-label="Task scope"
            className="min-h-11 w-40 bg-card text-sm font-medium md:min-h-10 md:w-36 md:shadow-none"
          >
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="mine">My tasks</SelectItem>
            <SelectItem value="team">Whole team</SelectItem>
          </SelectContent>
        </Select>
      )}
      {showAssignees && (
        <Select value={member} onValueChange={setMember}>
          <SelectTrigger
            aria-label="Filter by assignee"
            className="min-h-10 w-44 bg-card shadow-none"
          >
            <SelectValue placeholder="All assignees" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All assignees</SelectItem>
            {members?.map((person) => (
              <SelectItem key={person.user_id} value={person.user_id}>
                {person.full_name || person.email}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      )}
    </>
  );
  return (
    <div className="md:flex md:h-full md:min-h-96 md:flex-col">
      <StickyPageHeader className="shrink-0 border-b border-border md:shadow-none">
        <div className="mx-auto max-w-[112rem] px-4 py-2 md:px-5 md:py-3 xl:px-6">
          <div className="flex flex-wrap items-center gap-2 sm:max-md:flex-nowrap">
            <h1 className="mr-auto shrink-0 font-display text-xl md:mr-3 md:text-2xl">Tasks</h1>
            {!mobile && filters}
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
                "relative order-last w-full sm:order-none sm:ml-auto sm:block sm:min-w-32 sm:flex-1 sm:max-w-56 lg:max-w-64",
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
                className="min-h-11 bg-background pl-9 shadow-none md:min-h-10"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
              />
            </div>
            {canCreate && (
              <Dialog open={creating} onOpenChange={setCreating}>
                <DialogTrigger asChild>
                  <Button
                    aria-label="New task"
                    onClick={() => setInitialDue("")}
                    className="fixed right-[max(1rem,env(safe-area-inset-right))] bottom-[calc(1rem+env(safe-area-inset-bottom))] z-30 size-14 shrink-0 rounded-full p-0 shadow-lg md:static md:z-auto md:h-11 md:w-auto md:rounded-md md:px-3 md:shadow"
                  >
                    <Plus aria-hidden="true" className="max-md:size-6" />
                    <span className="hidden md:inline">New task</span>
                  </Button>
                </DialogTrigger>
                <DialogContent className="max-h-[90dvh] overflow-y-auto">
                  <DialogHeader>
                    <DialogTitle>New task</DialogTitle>
                    <DialogDescription>
                      Add a standalone task or link it to a lead or installation project.
                    </DialogDescription>
                  </DialogHeader>
                  <CreateTaskForm
                    orgId={orgId}
                    initialDue={initialDue}
                    onCreated={() => setCreating(false)}
                  />
                </DialogContent>
              </Dialog>
            )}
          </div>
        </div>
      </StickyPageHeader>
      <div className="mx-auto w-full min-w-0 max-w-[112rem] px-4 pt-3 pb-[calc(5.5rem+env(safe-area-inset-bottom))] max-md:space-y-3 md:flex md:min-h-0 md:flex-1 md:flex-col md:gap-2 md:px-5 md:pb-4 xl:px-6">
        {((mobile && teamAccess) || unread.length > 0) && (
          <div className="flex shrink-0 flex-wrap items-center gap-2">
            {mobile && filters}
            {unread.length > 0 && (
              <div className="inline-flex max-w-full flex-wrap items-center gap-x-2 rounded-lg border border-primary/15 bg-primary/5 px-2.5 text-sm">
                <p role="status" className="flex min-w-0 items-center gap-2 py-2 font-medium">
                  <span className="grid size-7 shrink-0 place-items-center rounded-md bg-primary/10 text-primary">
                    <Bell className="size-4" aria-hidden="true" />
                  </span>
                  {unread.length} {countLabel(unread.length, "new assignment")}
                </p>
                <Button
                  size="sm"
                  variant="ghost"
                  className="min-h-11 shrink-0 px-2 font-semibold text-primary hover:bg-primary/10"
                  disabled={markReadMutation.isPending}
                  onClick={() => markReadMutation.mutate()}
                >
                  {markReadMutation.isPending ? "Marking as read…" : "Mark as read"}
                </Button>
              </div>
            )}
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
            key={`${scope}:${assigneeId ?? ""}:${taskId ?? ""}`}
            mobile={mobile}
            onCreate={
              canCreate
                ? (date) => {
                    setInitialDue(date);
                    setCreating(true);
                  }
                : undefined
            }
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
    </div>
  );
}
