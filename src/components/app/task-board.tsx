import { addDays, businessDay } from "@/lib/crm-time";
import { useEffect, useRef, useState } from "react";
import { Link } from "@tanstack/react-router";
import { useMutation } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import {
  CalendarClock,
  CalendarDays,
  CalendarOff,
  CircleCheck,
  ClockAlert,
  Ellipsis,
  Link2,
  Plus,
} from "lucide-react";
import { toast } from "sonner";
import { rescheduleTask, type Task } from "@/lib/tasks.functions";
import { userErrorMessage } from "@/lib/user-error";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { AssigneeAvatars, type AssigneeIdentity } from "./assignee-avatars";
import { useWorkspace } from "./workspace";
import {
  taskAssigneeIdentities,
  useRefreshTaskViews,
  useTaskMembers,
  useTaskPermissions,
  useToggleTask,
} from "@/components/app/task-hooks";
import { ConfirmTaskDoneDialog, EditTaskDialog, TaskDescription } from "./tasks-ui";

type Column = "overdue" | "today" | "upcoming" | "unscheduled" | "completed";
type DeadlineChoice = "today" | "upcoming" | "unscheduled";

const columnIcons = {
  overdue: ClockAlert,
  today: CalendarDays,
  upcoming: CalendarClock,
  unscheduled: CalendarOff,
  completed: CircleCheck,
};

const shortDate = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric" });
const fullDate = new Intl.DateTimeFormat(undefined, {
  year: "numeric",
  month: "short",
  day: "numeric",
});

function BoardDate({ date, done }: { date: string; done: boolean }) {
  const value = new Date(`${date}T00:00:00`);
  if (Number.isNaN(value.getTime())) return <>Date unavailable</>;
  const label = fullDate.format(value);
  return (
    <time dateTime={date} title={label} aria-label={`${done ? "Completed" : "Due"} ${label}`}>
      {date.slice(0, 4) === businessDay().slice(0, 4) ? shortDate.format(value) : label}
    </time>
  );
}

function tomorrow() {
  return addDays(businessDay(), 1);
}

export function TaskBoard({
  orgId,
  groups,
  colors,
  taskId,
  term,
  onCreate,
}: {
  orgId: string;
  groups: { key: Column; title: string; empty: string; tasks: Task[] }[];
  colors: Record<Column, string>;
  taskId: string | undefined;
  term: string;
  onCreate: ((date: string) => void) | undefined;
}) {
  const { session } = useWorkspace();
  const { directory } = useTaskMembers(
    orgId,
    groups.some((group) => group.tasks.some((task) => task.assignee_ids.length)),
  );
  const [picker, setPicker] = useState<Task | null>(null);
  const [page, setPage] = useState({ term, limit: 10 });
  const limit = page.term === term ? page.limit : 10;
  const toggle = useToggleTask(orgId);
  const [confirmTask, setConfirmTask] = useState<Task | null>(null);
  const refresh = useRefreshTaskViews(orgId);
  const save = useServerFn(rescheduleTask);
  const schedule = useMutation({
    mutationFn: ({ task, dueDate }: { task: Task; dueDate: string | null }) =>
      save({
        data: {
          orgId,
          taskId: task.id,
          previousStatus: task.status,
          previousDate: task.due_date,
          dueDate,
        },
      }),
    onSuccess: () => {
      setPicker(null);
      refresh();
    },
    onError: (error) => {
      refresh();
      toast.error(userErrorMessage(error, "Could not move the task. Try again."));
    },
  });
  const busy = toggle.isPending || schedule.isPending;
  function changeDeadline(task: Task, target: DeadlineChoice) {
    if (busy) return;
    if (target === "upcoming") {
      setPicker(task);
    } else {
      schedule.mutate({ task, dueDate: target === "today" ? businessDay() : null });
    }
  }
  return (
    <section
      aria-label="Task board"
      className="grid min-h-0 min-w-0 flex-1 grid-cols-[repeat(5,minmax(11rem,1fr))] grid-rows-[minmax(0,1fr)] gap-2 overflow-x-auto [scrollbar-width:thin] xl:gap-3 2xl:gap-4"
    >
      {groups.map(({ key, title, empty, tasks }) => {
        const StatusIcon = columnIcons[key];
        const visible = key === "completed" ? tasks.slice(0, limit) : tasks;
        const linked =
          key === "completed" && taskId
            ? tasks.slice(limit).find((task) => task.id === taskId)
            : undefined;
        if (linked) visible.push(linked);
        return (
          <section
            key={key}
            aria-label={title}
            className={cn(colors[key], "flex min-h-0 min-w-0 flex-col")}
          >
            <header className="mx-1 mb-2 flex min-h-11 shrink-0 items-center gap-1.5 border-b border-border pb-2 xl:gap-2">
              <StatusIcon aria-hidden className="size-4 shrink-0 text-(--task-color)" />
              <h2 className="text-sm font-semibold">{title}</h2>
              <span className="min-w-5 rounded-md bg-(--task-color)/10 px-1.5 text-center text-xs leading-5 font-semibold text-(--task-color) tabular-nums">
                {tasks.length}
              </span>
              {onCreate && key !== "overdue" && key !== "completed" && (
                <Button
                  size="icon"
                  variant="ghost"
                  className="ml-auto md:size-8 text-muted-foreground"
                  aria-label={`Add task: ${title}`}
                  onClick={() =>
                    onCreate(key === "today" ? businessDay() : key === "upcoming" ? tomorrow() : "")
                  }
                >
                  <Plus />
                </Button>
              )}
            </header>
            <div className="min-h-0 overflow-y-auto px-0.5 pb-1 [scrollbar-width:thin] [scrollbar-color:var(--border)_transparent]">
              {!visible.length && (
                <p className="rounded-lg border border-dashed border-foreground/15 px-2 py-5 text-center text-xs text-muted-foreground">
                  {term ? "No matching tasks" : key === "unscheduled" ? "No tasks here" : empty}
                </p>
              )}
              <TooltipProvider delayDuration={350}>
                <ul className="space-y-2">
                  {visible.map((task) => (
                    <BoardCard
                      key={task.id}
                      task={task}
                      orgId={orgId}
                      source={key}
                      linked={task.id === taskId}
                      people={taskAssigneeIdentities(task.assignee_ids, directory, session)}
                      busy={busy}
                      changeDeadline={changeDeadline}
                      toggle={() => {
                        if (task.status !== "done") {
                          setConfirmTask(task);
                        } else {
                          toggle.mutate({ taskId: task.id, done: false });
                        }
                      }}
                    />
                  ))}
                </ul>
              </TooltipProvider>
              {visible.length < tasks.length && (
                <Button
                  className="mt-2 w-full"
                  variant="ghost"
                  onClick={() => setPage({ term, limit: limit + 10 })}
                >
                  Show more ({tasks.length - visible.length})
                </Button>
              )}
            </div>
          </section>
        );
      })}
      <Dialog
        open={Boolean(picker)}
        onOpenChange={(open) => {
          if (!open && !busy) setPicker(null);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {picker?.status === "done" ? "Reopen with a deadline" : "Set a deadline"}
            </DialogTitle>
            <DialogDescription className="break-words">{picker?.title}</DialogDescription>
          </DialogHeader>
          <form
            className="space-y-4"
            onSubmit={(event) => {
              event.preventDefault();
              const dueDate = String(new FormData(event.currentTarget).get("deadline"));
              if (picker && dueDate > businessDay() && !busy)
                schedule.mutate({ task: picker, dueDate });
            }}
          >
            <label className="block text-sm font-medium">
              Deadline
              <Input
                className="mt-2"
                type="date"
                name="deadline"
                min={tomorrow()}
                defaultValue={tomorrow()}
                required
              />
            </label>
            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                disabled={busy}
                onClick={() => setPicker(null)}
              >
                Cancel
              </Button>
              <Button disabled={busy}>
                {busy ? "Saving…" : picker?.status === "done" ? "Reopen task" : "Save deadline"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
      <ConfirmTaskDoneDialog
        task={confirmTask}
        busy={toggle.isPending}
        onCancel={() => setConfirmTask(null)}
        onConfirm={() => {
          if (confirmTask) {
            toggle.mutate(
              { taskId: confirmTask.id, done: true },
              { onSuccess: () => setConfirmTask(null) },
            );
          }
        }}
      />
    </section>
  );
}

function BoardCard({
  task,
  orgId,
  source,
  people,
  linked,
  busy,
  changeDeadline,
  toggle,
}: {
  task: Task;
  orgId: string;
  source: Column;
  people: AssigneeIdentity[];
  linked: boolean;
  busy: boolean;
  changeDeadline: (task: Task, target: DeadlineChoice) => void;
  toggle: () => void;
}) {
  const { canEdit, canChangeStatus } = useTaskPermissions(task);
  const [editing, setEditing] = useState(false);
  const menu = useRef<HTMLButtonElement>(null);
  const card = useRef<HTMLLIElement>(null);
  useEffect(() => {
    if (linked) card.current?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [linked]);
  const done = task.status === "done";
  const date = done ? task.completed_at && businessDay(new Date(task.completed_at)) : task.due_date;
  return (
    <li
      ref={card}
      id={`task-${task.id}`}
      className={cn(
        "@container flex min-h-31 flex-col rounded-xl border bg-card px-3 pt-3 pb-2 transition-colors hover:border-foreground/25 focus-within:border-foreground/30",
        linked && "ring-2 ring-inset ring-primary",
        task.unread_assigned_at && "border-primary/40",
      )}
    >
      <div className="flex items-start gap-1.5">
        <Checkbox
          checked={done}
          disabled={!canChangeStatus || busy}
          onCheckedChange={toggle}
          aria-label={`${done ? "Reopen" : "Complete"} task: ${task.title}`}
          className="relative mt-px size-4.5 rounded-full border-muted-foreground/60 shadow-none after:absolute after:-inset-1 hover:border-primary data-[state=checked]:border-(--task-color) data-[state=checked]:bg-(--task-color) data-[state=checked]:text-white [&_svg]:size-3 [&_svg]:stroke-[3]"
        />
        <Tooltip>
          <TooltipTrigger asChild>
            <h3
              tabIndex={0}
              className={cn(
                "line-clamp-2 min-w-0 flex-1 cursor-help rounded-sm text-sm leading-5 font-semibold [overflow-wrap:anywhere] focus-visible:outline-2 focus-visible:outline-ring",
                done && "font-medium text-muted-foreground",
              )}
            >
              {task.title}
            </h3>
          </TooltipTrigger>
          <TooltipContent
            side="top"
            align="start"
            collisionPadding={12}
            className="max-w-xs space-y-1 px-3 py-2 text-sm leading-5 [overflow-wrap:anywhere]"
          >
            <p className="whitespace-pre-wrap font-medium">{task.title}</p>
            {task.lead_id && <p className="text-xs opacity-85">{task.lead_name}</p>}
          </TooltipContent>
        </Tooltip>
        {canEdit && (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                ref={menu}
                variant="ghost"
                size="icon"
                disabled={busy}
                aria-label={`Actions for ${task.title}`}
                className="-mt-1 -mr-1.5 md:size-7 text-muted-foreground"
              >
                <Ellipsis />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent
              align="end"
              onCloseAutoFocus={(event) => {
                if (editing) event.preventDefault();
              }}
            >
              <DropdownMenuItem onSelect={() => setEditing(true)}>Edit task</DropdownMenuItem>
              {source !== "today" && (
                <DropdownMenuItem onSelect={() => changeDeadline(task, "today")}>
                  {done ? "Reopen for today" : "Due today"}
                </DropdownMenuItem>
              )}
              <DropdownMenuItem onSelect={() => changeDeadline(task, "upcoming")}>
                {done ? "Reopen for a future date…" : "Schedule for later…"}
              </DropdownMenuItem>
              {source !== "unscheduled" && (
                <DropdownMenuItem onSelect={() => changeDeadline(task, "unscheduled")}>
                  {done ? "Reopen without deadline" : "Remove deadline"}
                </DropdownMenuItem>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
        )}
      </div>
      {task.description && (
        <div className="pl-6">
          <TaskDescription text={task.description} />
        </div>
      )}
      {(task.lead_id || task.unread_assigned_at) && (
        <div className="mt-0.5 flex items-center gap-1.5 pl-6 text-xs leading-5 text-muted-foreground">
          {task.unread_assigned_at && (
            <span className="shrink-0 rounded bg-accent px-1.5 text-[0.6875rem] font-medium text-accent-foreground">
              New<span className="sr-only"> assignment</span>
            </span>
          )}
          {task.lead_id &&
            (task.can_open_lead ? (
              <Link
                draggable={false}
                title={task.lead_name}
                className="truncate underline-offset-2 hover:text-primary hover:underline"
                to="/leads/$leadId"
                params={{ leadId: task.lead_id }}
              >
                {task.lead_name}
              </Link>
            ) : (
              <span
                title="Linked to a lead or project you don't have access to open"
                className="inline-flex min-w-0 items-center gap-1"
              >
                <Link2 aria-hidden className="size-3 shrink-0" />
                <span className="truncate">{task.lead_name}</span>
              </span>
            ))}
        </div>
      )}
      <div className="mt-auto flex items-center gap-1 pt-2 text-xs text-muted-foreground">
        <span
          className={cn(
            "inline-flex min-w-0 items-center gap-1.5 whitespace-nowrap font-medium [&_time]:truncate @max-[11rem]:[&_svg]:hidden",
            source === "overdue" &&
              "rounded-md bg-(--task-color)/7 px-1.5 py-1 text-(--task-color)",
            source === "today" && "text-(--task-color)",
          )}
        >
          {done ? (
            <CircleCheck aria-hidden className="size-3.5" />
          ) : (
            <CalendarDays aria-hidden className="size-3.5" />
          )}
          {date ? <BoardDate date={date} done={done} /> : done ? "Date unavailable" : "No deadline"}
        </span>
        <div className="ml-auto flex min-h-8 shrink-0 items-center [@media(pointer:coarse)]:min-h-11">
          {people.length ? (
            <AssigneeAvatars people={people} maxVisible={people.length === 3 ? 3 : 2} />
          ) : (
            "Unassigned"
          )}
        </div>
      </div>
      {editing && canEdit && (
        <EditTaskDialog
          task={task}
          orgId={orgId}
          onClose={() => setEditing(false)}
          onReturnFocus={() => menu.current?.focus()}
        />
      )}
    </li>
  );
}
