import { useId, useRef, useState, useSyncExternalStore } from "react";
import type { Task } from "@/lib/tasks.functions";
import { countLabel } from "@/lib/count-label";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { TaskBoard } from "./task-board";
import { TaskRows } from "./tasks-ui";

const queueGroups = [
  { key: "overdue", title: "Overdue", empty: "No overdue tasks." },
  { key: "today", title: "Due today", empty: "No tasks due today." },
  { key: "upcoming", title: "Upcoming", empty: "No upcoming tasks." },
  { key: "unscheduled", title: "No deadline", empty: "No tasks without a deadline." },
  { key: "completed", title: "Completed", empty: "No completed tasks." },
] as const;
type TaskGroups = Record<(typeof queueGroups)[number]["key"], Task[]>;

const statusColors = {
  overdue: "[--task-color:var(--color-red-700)]",
  today: "[--task-color:var(--color-amber-800)]",
  upcoming: "[--task-color:var(--color-blue-700)]",
  unscheduled: "[--task-color:var(--color-slate-600)]",
  completed: "[--task-color:var(--color-emerald-700)]",
} satisfies Record<keyof TaskGroups, string>;

// Keep the existing tablet rail and desktop board; only replace the clipped phone rail.
const phoneQuery = "(max-width: 639px)";
const subscribePhone = (onChange: () => void) => {
  const query = window.matchMedia(phoneQuery);
  query.addEventListener("change", onChange);
  return () => query.removeEventListener("change", onChange);
};
const phoneSnapshot = () => window.matchMedia(phoneQuery).matches;
const serverSnapshot = () => false;

export function TaskQueue({
  data,
  orgId,
  taskId,
  search,
  clearSearch,
  mobile,
  onCreate,
}: {
  data: TaskGroups;
  orgId: string;
  taskId?: string | undefined;
  search: string;
  clearSearch: () => void;
  mobile: boolean;
  onCreate: ((date: string) => void) | undefined;
}) {
  const [selection, setSelection] = useState<{ group: string; term: string }>();
  const queue = useRef<HTMLElement>(null);
  const tabBar = useRef<HTMLDivElement>(null);
  const statusId = useId();
  const phone = useSyncExternalStore(subscribePhone, phoneSnapshot, serverSnapshot);
  const term = search.trim().toLocaleLowerCase();
  const matches = (task: Task) =>
    !term ||
    task.title.toLocaleLowerCase().includes(term) ||
    task.description?.toLocaleLowerCase().includes(term) ||
    (task.lead_id && task.lead_name.toLocaleLowerCase().includes(term));
  const filtered = queueGroups.map((group) => ({
    ...group,
    tasks: data[group.key].filter(matches),
  }));
  const firstMatch = filtered.find(({ tasks }) => tasks.length > 0);
  const noMatches = Boolean(term) && !firstMatch;
  const emptySearch = (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg border bg-card px-4 py-2">
      <p role="status" className="text-sm text-muted-foreground">
        No matching tasks
      </p>
      <Button type="button" variant="ghost" className="min-h-11" onClick={clearSearch}>
        Clear search
      </Button>
    </div>
  );

  if (!mobile) {
    if (noMatches) return emptySearch;
    return (
      <TaskBoard
        orgId={orgId}
        groups={filtered}
        colors={statusColors}
        taskId={taskId}
        term={term}
        onCreate={onCreate}
      />
    );
  }

  const linkedGroup = taskId && filtered.find(({ tasks }) => tasks.some(({ id }) => id === taskId));
  const initialGroup = linkedGroup || firstMatch;
  const activeGroup = selection?.term === term ? selection.group : (initialGroup?.key ?? "overdue");
  const selectedGroup = filtered.find(({ key }) => key === activeGroup) ?? filtered[0]!;
  const groupLabel = (group: (typeof filtered)[number]) =>
    `${group.title} · ${group.tasks.length} ${countLabel(group.tasks.length, "task")}`;

  if (phone) {
    return (
      <section ref={queue} aria-label="Task queue" className="min-w-0">
        <div ref={tabBar} className="sticky top-0 z-10 flex items-center gap-3 bg-background pb-2">
          <label htmlFor={statusId} className="shrink-0 text-sm font-medium text-muted-foreground">
            Status
          </label>
          <Select
            value={selectedGroup.key}
            onValueChange={(group) => {
              setSelection({ group, term });
              const section = queue.current;
              const content = section?.closest<HTMLElement>("#workspace-content");
              if (
                section &&
                content &&
                tabBar.current &&
                section.getBoundingClientRect().top < tabBar.current.getBoundingClientRect().top
              ) {
                // Do not scroll the fixed workspace shell when changing a long list.
                content.scrollTop = Math.max(
                  0,
                  content.scrollTop +
                    section.getBoundingClientRect().top -
                    content.getBoundingClientRect().top,
                );
              }
            }}
          >
            <SelectTrigger
              id={statusId}
              aria-label="Task status"
              className={cn(
                statusColors[selectedGroup.key],
                "min-h-11 min-w-0 flex-1 bg-card font-medium text-(--task-color) shadow-none",
              )}
            >
              <SelectValue>{groupLabel(selectedGroup)}</SelectValue>
            </SelectTrigger>
            <SelectContent className="rounded-lg">
              {filtered.map((group) => (
                <SelectItem
                  key={group.key}
                  value={group.key}
                  textValue={group.title}
                  className={cn(statusColors[group.key], "min-h-11 text-(--task-color)")}
                >
                  {groupLabel(group)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className={cn("mt-1", statusColors[selectedGroup.key])} aria-label={selectedGroup.title}>
          {noMatches ? (
            emptySearch
          ) : selectedGroup.tasks.length ? (
            <ul className="space-y-2 [&_.task-row]:scroll-mt-16">
              <TaskRows
                tasks={selectedGroup.tasks}
                orgId={orgId}
                isOverdue={() => selectedGroup.key === "overdue"}
                layout="mobile"
              />
            </ul>
          ) : (
            <p role="status" className="rounded-lg border bg-card px-4 py-5 text-sm text-muted-foreground">
              {term ? "No matching tasks in this group." : selectedGroup.empty}
            </p>
          )}
        </div>
      </section>
    );
  }

  return (
    <section ref={queue} aria-label="Task queue" className="min-w-0">
      <Tabs
        value={activeGroup}
        onValueChange={(group) => {
          setSelection({ group, term });
          if (
            queue.current &&
            tabBar.current &&
            queue.current.getBoundingClientRect().top < tabBar.current.getBoundingClientRect().top
          ) {
            queue.current.scrollIntoView({ block: "start" });
          }
        }}
      >
        <div ref={tabBar} className="sticky top-0 z-10 bg-background pb-2">
          <TabsList
            mobileRail
            aria-label="Task groups"
            className="flex w-full! gap-3 rounded-none border-b bg-transparent p-0 [scrollbar-width:none]! md:h-auto md:justify-start md:overflow-x-auto lg:gap-6 [&::-webkit-scrollbar]:hidden"
          >
            {filtered.map(({ key, title, tasks }) => (
              <TabsTrigger
                key={key}
                value={key}
                aria-label={`${title}, ${tasks.length} ${countLabel(tasks.length, "task")}`}
                className={cn(
                  statusColors[key],
                  "md:flex-none md:px-2 md:text-sm md:focus-visible:-outline-offset-2 md:focus-visible:outline-2 md:focus-visible:ring-0",
                  "min-h-11 grow gap-1.5 rounded-none border-b-2 border-transparent px-1 text-[0.8125rem] text-(--task-color) data-[state=active]:border-current data-[state=active]:bg-transparent data-[state=active]:font-semibold data-[state=active]:text-(--task-color) data-[state=active]:shadow-none",
                )}
              >
                {title}
                <span
                  className={cn(
                    "min-w-5 rounded-full px-1 text-[0.6875rem] leading-5 font-semibold tabular-nums",
                    activeGroup === key ? "bg-(--task-color) text-white" : "bg-(--task-color)/10",
                  )}
                >
                  {tasks.length}
                </span>
              </TabsTrigger>
            ))}
          </TabsList>
        </div>
        {filtered.map(({ key, empty, tasks }) => (
          <TabsContent key={key} value={key} className={cn("mt-1", statusColors[key])}>
            {noMatches ? (
              emptySearch
            ) : tasks.length ? (
              <ul className="space-y-2 [&_.task-row]:scroll-mt-16">
                <TaskRows
                  tasks={tasks}
                  orgId={orgId}
                  isOverdue={() => key === "overdue"}
                  layout="mobile"
                />
              </ul>
            ) : (
              <p
                role="status"
                className="rounded-lg border bg-card px-4 py-5 text-sm text-muted-foreground"
              >
                {term ? "No matching tasks in this group." : empty}
              </p>
            )}
          </TabsContent>
        ))}
      </Tabs>
    </section>
  );
}
