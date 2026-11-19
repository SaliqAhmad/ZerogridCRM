import { createFileRoute, useLocation } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useState } from "react";

import { listMyTasks, markTaskAssignmentsRead, type Task } from "@/lib/tasks.functions";
import { Button } from "@/components/ui/button";
import { toast } from "sonner";
import { countLabel } from "@/lib/count-label";
import { useWorkspace, PageHeader, EmptyState, ListSkeleton } from "@/components/app/workspace";
import { TaskRow, TASKS_UNAVAILABLE, todayLocal } from "@/components/app/tasks-ui";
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
  const { activeOrg } = useWorkspace();
  const [scope, setScope] = useState<"mine" | "team">("mine");
  const fetchTasks = useServerFn(listMyTasks);
  const markRead = useServerFn(markTaskAssignmentsRead);
  const queryClient = useQueryClient();
  const today = todayLocal();
  const hash = useLocation({ select: (location) => location.hash });
  const taskId = hash.startsWith("task-") ? crmUuid().safeParse(hash.slice(5)).data : undefined;
  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ["tasks", activeOrg.org_id, scope, today, taskId],
    queryFn: () => fetchTasks({ data: { orgId: activeOrg.org_id, scope, today, taskId } }),
    staleTime: 60_000,
    refetchInterval: 30_000,
  });
  const unread =
    scope === "mine" && data
      ? [...data.overdue, ...data.today, ...data.upcoming].filter((task) => task.unread_assigned_at)
      : [];
  const markReadMutation = useMutation({
    mutationFn: () =>
      markRead({
        data: {
          orgId: activeOrg.org_id,
          taskIds: unread.map((task) => task.id),
          seenThrough: unread
            .map((task) => task.unread_assigned_at!)
            .sort()
            .at(-1)!,
        },
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["tasks", activeOrg.org_id] });
      void queryClient.invalidateQueries({ queryKey: ["task-count", activeOrg.org_id] });
      void queryClient.invalidateQueries({
        queryKey: ["workspace-notifications", activeOrg.org_id],
      });
    },
    onError: (error) => toast.error(error.message),
  });

  return (
    <>
      <PageHeader
        title="Tasks"
        description="Open follow-ups on your leads."
        action={
          <Tabs value={scope} onValueChange={(v) => setScope(v as "mine" | "team")}>
            <TabsList>
              <TabsTrigger value="mine">My tasks</TabsTrigger>
              <TabsTrigger value="team">Whole team</TabsTrigger>
            </TabsList>
          </Tabs>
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
        ) : data && data.overdue.length + data.today.length + data.upcoming.length === 0 ? (
          <EmptyState
            title="Nothing to do"
            description="Add tasks from a lead's page to see them here."
          />
        ) : data ? (
          <div className="grid gap-3 md:gap-6 lg:grid-cols-3">
            <TaskGroup title="Overdue" tasks={data.overdue} orgId={activeOrg.org_id} overdue />
            <TaskGroup title="Today" tasks={data.today} orgId={activeOrg.org_id} />
            <TaskGroup title="Upcoming" tasks={data.upcoming} orgId={activeOrg.org_id} />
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
}: {
  title: string;
  tasks: Task[];
  orgId: string;
  overdue?: boolean;
}) {
  return (
    <Card className={tasks.length ? "" : "hidden md:block"}>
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
            {tasks.map((t) => (
              <TaskRow key={t.id} task={t} orgId={orgId} overdue={overdue ?? false} />
            ))}
          </ul>
        ) : (
          <p className="text-sm text-muted-foreground">None.</p>
        )}
      </CardContent>
    </Card>
  );
}
