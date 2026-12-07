import { useId } from "react";
import { ChevronDown } from "lucide-react";
import type { Task } from "@/lib/tasks.functions";
import { countLabel } from "@/lib/count-label";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { TaskRows } from "./tasks-ui";

const openGroups = [
  { key: "overdue", title: "Overdue" },
  { key: "today", title: "Due today" },
  { key: "upcoming", title: "Upcoming" },
  { key: "unscheduled", title: "No deadline" },
] as const;

type TaskGroups = Record<(typeof openGroups)[number]["key"] | "completed", Task[]>;

export function TaskQueue({
  data,
  orgId,
  taskId,
  search,
  clearSearch,
}: {
  data: TaskGroups;
  orgId: string;
  taskId?: string | undefined;
  search: string;
  clearSearch: () => void;
}) {
  const id = useId();
  const term = search.trim().toLocaleLowerCase();
  const matches = (task: Task) =>
    !term ||
    task.title.toLocaleLowerCase().includes(term) ||
    (task.lead_id && task.lead_name.toLocaleLowerCase().includes(term));
  const hasOpen = openGroups.some(({ key }) => data[key].length > 0);
  const groups = openGroups
    .map((group) => ({ ...group, tasks: data[group.key].filter(matches) }))
    .filter(({ tasks }) => tasks.length > 0);
  const completed = data.completed.filter(matches);
  const revealCompleted = !hasOpen || Boolean(term) || completed.some((task) => task.id === taskId);

  return (
    <section aria-label="Task queue" className="min-w-0">
      {term && !groups.length && !completed.length ? (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg border bg-card px-4 py-2">
          <p role="status" className="text-sm text-muted-foreground">
            No matching tasks
          </p>
          <Button type="button" variant="ghost" className="min-h-11" onClick={clearSearch}>
            Clear search
          </Button>
        </div>
      ) : (
        <>
          {!hasOpen && !term && (
            <p role="status" className="pb-3 text-sm text-muted-foreground">
              No open tasks.
            </p>
          )}
          {groups.length > 0 && (
            <div className="overflow-hidden rounded-lg border border-border bg-card divide-y divide-border">
              {groups.map(({ key, title, tasks }) => (
                <section key={key} aria-labelledby={`${id}-${key}`}>
                  <h2
                    id={`${id}-${key}`}
                    className={cn(
                      "flex items-center gap-2 border-b bg-muted/35 px-4 py-2.5 text-sm font-semibold",
                      key === "overdue" && "text-destructive",
                    )}
                  >
                    {title}
                    <span className="text-xs font-medium tabular-nums text-muted-foreground">
                      {tasks.length}
                      <span className="sr-only"> {countLabel(tasks.length, "task")}</span>
                    </span>
                  </h2>
                  <ul className="divide-y divide-border">
                    <TaskRows
                      tasks={tasks}
                      orgId={orgId}
                      isOverdue={() => key === "overdue"}
                      layout="queue"
                    />
                  </ul>
                </section>
              ))}
            </div>
          )}
          {completed.length > 0 && (
            <details
              open={revealCompleted}
              className={cn(
                "group/completed rounded-lg border bg-card",
                groups.length > 0 && "mt-4",
              )}
            >
              <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 rounded-lg px-4 py-2 text-sm focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring [&::-webkit-details-marker]:hidden">
                <span className="font-semibold">Completed</span>
                <span className="text-xs tabular-nums text-muted-foreground">
                  {completed.length}
                  <span className="sr-only"> {countLabel(completed.length, "task")}</span>
                </span>
                <ChevronDown
                  aria-hidden="true"
                  className="ml-auto size-4 text-muted-foreground group-open/completed:rotate-180"
                />
              </summary>
              <ul className="divide-y divide-border border-t">
                <TaskRows tasks={completed} orgId={orgId} layout="queue" />
              </ul>
            </details>
          )}
        </>
      )}
    </section>
  );
}
