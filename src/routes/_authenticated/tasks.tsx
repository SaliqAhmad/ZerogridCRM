import { userErrorMessage } from "@/lib/user-error";
import { createFileRoute, useLocation } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useState } from "react";

import { listMyTasks, markTaskAssignmentsRead, type Task } from "@/lib/tasks.functions";
import { Button } from "@/components/ui/button";
import { toast } from "sonner";
import { countLabel } from "@/lib/count-label";
import { useWorkspace, PageHeader, EmptyState, ListSkeleton } from "@/components/app/workspace";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { seesAllHouseholds } from "@/lib/household-sales";
import { CreateTaskForm, TaskRows, TASKS_UNAVAILABLE, todayLocal } from "@/components/app/tasks-ui";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { crmUuid } from "@/lib/validation";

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
  canCreate,
  teamAccess,
}: {
  orgId: string;
  canCreate: boolean;
  teamAccess: boolean;
}) {
  const [creating, setCreating] = useState(false);
  const [scope, setScope] = useState<"mine" | "team">("mine");
  const fetchTasks = useServerFn(listMyTasks);
  const markRead = useServerFn(markTaskAssignmentsRead);
  const queryClient = useQueryClient();
  const today = todayLocal();
  const hash = useLocation({ select: (location) => location.hash });
  const taskId = hash.startsWith("task-") ? crmUuid().safeParse(hash.slice(5)).data : undefined;
  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ["tasks", orgId, scope, today, taskId],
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

  return (
    <>
      <PageHeader
        title="Tasks"
        description="Manage standalone tasks and follow-ups on leads and installation projects."
        action={
          <div className="flex flex-wrap items-center gap-2">
            <Tabs value={scope} onValueChange={(v) => setScope(v as "mine" | "team")}>
              <TabsList mobileRail aria-label="Task scope">
                <TabsTrigger value="mine" className="motion-reduce:transition-none">
                  My tasks
                </TabsTrigger>
                <TabsTrigger value="team" className="motion-reduce:transition-none">
                  {teamAccess ? "Whole team" : "Accessible tasks"}
                </TabsTrigger>
              </TabsList>
            </Tabs>
            {canCreate && (
              <Dialog open={creating} onOpenChange={setCreating}>
                <DialogTrigger asChild>
                  <Button className="min-h-11 sm:min-h-9">New task</Button>
                </DialogTrigger>
                <DialogContent className="max-h-[90dvh] overflow-y-auto">
                  <DialogHeader>
                    <DialogTitle>New task</DialogTitle>
                  </DialogHeader>
                  <CreateTaskForm orgId={orgId} onCreated={() => setCreating(false)} />
                </DialogContent>
              </Dialog>
            )}
          </div>
        }
      />
      <div className="space-y-4 p-4 pb-20 md:space-y-6 md:p-8">
        {unread.length > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-card p-3">
            <p className="text-sm font-medium">
              {unread.length} {countLabel(unread.length, "new assignment")}
            </p>
            <Button
              size="sm"
              variant="outline"
              disabled={markReadMutation.isPending}
              onClick={() => markReadMutation.mutate()}
            >
              Mark assignments read
            </Button>
          </div>
        )}
        {isLoading && !data ? (
          <ListSkeleton message="Loading task queue..." />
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
        ) : data &&
          data.overdue.length +
            data.today.length +
            data.upcoming.length +
            data.unscheduled.length +
            data.completed.length ===
            0 ? (
          <EmptyState
            title={
              scope === "mine" ? "No open tasks assigned to you" : "No open tasks in this view"
            }
            description={
              canCreate
                ? "Create a standalone task or link one to a lead or installation project."
                : "Your open assignments will appear here."
            }
            action={
              canCreate ? (
                <Button className="min-h-11" variant="outline" onClick={() => setCreating(true)}>
                  Create a task
                </Button>
              ) : undefined
            }
          />
        ) : data ? (
          <div className="space-y-4 md:space-y-6">
            <div className="grid gap-3 md:gap-6 lg:grid-cols-3">
              <TaskGroup title="Overdue" tasks={data.overdue} orgId={orgId} overdue />
              <TaskGroup title="Today" tasks={data.today} orgId={orgId} />
              <TaskGroup title="Upcoming" tasks={data.upcoming} orgId={orgId} />
            </div>
            {data.unscheduled.length > 0 && (
              <TaskGroup title="No deadline" tasks={data.unscheduled} orgId={orgId} />
            )}
            <TaskGroup title="Completed" tasks={data.completed} orgId={orgId} alwaysVisible />
          </div>
        ) : null}
      </div>
    </>
  );
}

function TaskGroup({
  title,
  tasks,
  orgId,
  overdue,
  alwaysVisible,
}: {
  title: string;
  tasks: Task[];
  orgId: string;
  overdue?: boolean;
  alwaysVisible?: boolean;
}) {
  return (
    <Card className={tasks.length || alwaysVisible ? "" : "hidden md:block"}>
      <CardHeader className="p-4 md:p-6">
        <CardTitle className="text-base">
          {title}{" "}
          <span className="ml-1 text-sm font-normal text-muted-foreground">
            {tasks.length} {countLabel(tasks.length, "task")}
          </span>
        </CardTitle>
      </CardHeader>
      <CardContent className="px-4 pb-4 md:px-6 md:pb-6">
        {tasks.length ? (
          <ul className="divide-y divide-border">
            <TaskRows tasks={tasks} orgId={orgId} isOverdue={() => overdue ?? false} />
          </ul>
        ) : (
          <p className="text-sm text-muted-foreground">None.</p>
        )}
      </CardContent>
    </Card>
  );
}
