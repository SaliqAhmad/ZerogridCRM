import { useOrgMembers } from "./use-org-members";
import {
  useRefreshTaskViews,
  useToggleTask,
  useTaskMembers,
  taskAssigneeIdentities,
  useTaskPermissions,
} from "@/components/app/task-hooks";
import { businessDay, daysBetween, formatBusinessDate } from "@/lib/crm-time";
import { userErrorMessage } from "@/lib/user-error";
import { LoadingSpinner } from "@/components/ui/loading-spinner";
import { ListSkeleton } from "@/components/ui/skeleton";
import { useWorkspace } from "@/components/app/workspace";
import { useEffect, useRef, useState } from "react";
import { Link, useLocation } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";

import {
  Link2,
  CalendarDays,
  Check,
  CircleCheck,
  Pencil,
  Plus,
  Trash2,
  UserPlus,
  UsersRound,
  ListChecks,
  X,
} from "lucide-react";
import {
  createTask,
  deleteTask,
  listLeadTasks,
  listTaskTargets,
  listTaskCoowners,
  setTaskCoowner,
  updateTask,
  type Task,
} from "@/lib/tasks.functions";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogTrigger,
  AlertDialogContent,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogCancel,
} from "@/components/ui/alert-dialog";

import { AssigneeAvatars, type AssigneeIdentity } from "@/components/app/assignee-avatars";

import { ProfileAvatar } from "@/components/app/profile-avatar";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import { Textarea } from "@/components/ui/textarea";
import { Input } from "@/components/ui/input";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import {
  getDeadlineBadgeClasses,
  getDeadlineRowClasses,
  type DeadlineRulesConfig,
} from "@/lib/workflow";

function formatDue(date: string | null, month: "long" | "short" = "long"): string {
  if (!date) return "No deadline";
  return new Date(`${date}T00:00:00`).toLocaleDateString(undefined, {
    month,
    day: "numeric",
    year: "numeric",
  });
}

export const TASKS_UNAVAILABLE =
  "Tasks will work once the tasks update has been applied to your database.";

/** Confirmation dialog before marking a task as done to prevent accidental clicks. */
export function ConfirmTaskDoneDialog({
  task,
  busy,
  onCancel,
  onConfirm,
}: {
  task: Pick<Task, "id" | "title"> | null;
  busy: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  return (
    <AlertDialog
      open={Boolean(task)}
      onOpenChange={(open) => {
        if (!open && !busy) onCancel();
      }}
    >
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Mark task as done?</AlertDialogTitle>
          <AlertDialogDescription className="break-words">
            {task ? `“${task.title}” will move to Completed.` : null}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={busy} onClick={onCancel}>
            Cancel
          </AlertDialogCancel>
          <AlertDialogAction
            disabled={busy}
            onClick={(event) => {
              event.preventDefault();
              onConfirm();
            }}
          >
            {busy ? "Saving…" : "Mark as done"}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

function TaskAssigneePicker({
  orgId,
  ids,
  onChange,
}: {
  orgId: string;
  ids: string[];
  onChange?: (ids: string[]) => void;
}) {
  const { session } = useWorkspace();
  const [search, setSearch] = useState("");
  const pickerButton = useRef<HTMLButtonElement>(null);
  const resultsList = useRef<HTMLDivElement>(null);
  const {
    query: { data: members, isPending, isError, refetch },
    directory,
  } = useTaskMembers(orgId);
  const selected = taskAssigneeIdentities(ids, directory, session);
  const term = search.trim().toLocaleLowerCase();
  const matches = members?.filter((member) =>
    `${member.full_name ?? ""} ${member.email}`.toLocaleLowerCase().includes(term),
  );
  const atLimit = ids.length >= 50;
  const assignedToMe = ids.includes(session.userId);

  return (
    <fieldset className="min-w-0 space-y-2">
      <legend className="mb-2 text-sm font-medium">
        <span className="flex items-center gap-2">
          <UsersRound className="size-4 text-muted-foreground" aria-hidden />
          Assignees
        </span>
      </legend>
      <div className="flex flex-wrap items-center gap-2">
        {selected.map((person) => (
          <span
            key={person.id}
            className="inline-flex min-w-0 max-w-full items-center gap-1.5 rounded-full border bg-muted/40 py-1 pl-1 pr-2 text-sm"
          >
            <ProfileAvatar
              name={person.name}
              path={person.avatarPath}
              className="size-6 shrink-0 text-xs"
            />
            <span className="min-w-0 [overflow-wrap:anywhere]">{person.name}</span>
            {person.id === session.userId && (
              <span className="shrink-0 text-xs text-muted-foreground">(you)</span>
            )}
            {onChange && (
              <button
                type="button"
                aria-label={`Remove ${person.name}`}
                className="grid size-7 shrink-0 place-items-center rounded-full text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                onClick={() => {
                  onChange(ids.filter((id) => id !== person.id));
                  pickerButton.current?.focus();
                }}
              >
                <X className="size-3.5" aria-hidden="true" />
              </button>
            )}
          </span>
        ))}
        {onChange && (
          <Dialog
            onOpenChange={(open) => {
              if (!open) setSearch("");
            }}
          >
            <DialogTrigger asChild>
              <Button
                ref={pickerButton}
                type="button"
                variant="outline"
                className="min-h-10 border-dashed bg-card shadow-none"
              >
                <Plus /> {ids.length ? "Add assignees" : "Choose assignees"}
              </Button>
            </DialogTrigger>
            <DialogContent className="flex max-w-sm flex-col gap-0 overflow-hidden p-0 sm:p-0">
              <DialogHeader className="shrink-0 px-4 pt-4 pb-2">
                <DialogTitle>Choose assignees</DialogTitle>
                <DialogDescription className="sr-only">
                  Select the team members to assign to this task.
                </DialogDescription>
              </DialogHeader>
              <div className="shrink-0 space-y-2 border-b px-4 pt-2 pb-3">
                <Input
                  type="search"
                  aria-label="Search team members"
                  placeholder="Search team members"
                  value={search}
                  onChange={(event) => {
                    setSearch(event.target.value);
                    if (resultsList.current) resultsList.current.scrollTop = 0;
                  }}
                  onKeyDown={(event) => {
                    if (event.key === "Enter") event.preventDefault();
                  }}
                />
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  className="px-2"
                  disabled={assignedToMe || atLimit}
                  onClick={() => onChange([...ids, session.userId])}
                >
                  {assignedToMe ? (
                    <>
                      <Check /> Assigned to me
                    </>
                  ) : (
                    <>
                      <UserPlus /> Assign to me
                    </>
                  )}
                </Button>
              </div>
              <div
                ref={resultsList}
                role="region"
                aria-label="Team member results"
                tabIndex={0}
                className="h-52 min-h-0 shrink overflow-y-auto overscroll-contain p-2 [scrollbar-gutter:stable] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
              >
                {isPending ? (
                  <p
                    role="status"
                    className="flex items-center gap-2 p-2 text-sm text-muted-foreground"
                  >
                    <LoadingSpinner /> Loading team…
                  </p>
                ) : isError && !members ? (
                  <div className="space-y-1 p-2">
                    <p role="status" className="text-sm text-destructive">
                      Could not load the team.
                    </p>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => void refetch()}
                    >
                      Retry
                    </Button>
                  </div>
                ) : matches?.length ? (
                  matches.map((member) => {
                    const name = member.full_name ?? member.email;
                    const checked = ids.includes(member.user_id);
                    return (
                      <label
                        key={member.user_id}
                        className={cn(
                          "flex min-h-11 cursor-pointer items-center gap-2.5 rounded-lg px-2 py-1.5 text-sm hover:bg-muted",
                          checked && "bg-brand-soft/50",
                        )}
                      >
                        <Checkbox
                          checked={checked}
                          disabled={atLimit && !checked}
                          onCheckedChange={(value) =>
                            onChange(
                              value === true
                                ? [...ids, member.user_id]
                                : ids.filter((id) => id !== member.user_id),
                            )
                          }
                        />
                        <ProfileAvatar
                          name={name}
                          path={member.avatar_path}
                          className="size-7 shrink-0"
                        />
                        <span className="min-w-0 break-words">{name}</span>
                        {member.user_id === session.userId && (
                          <span className="ml-auto shrink-0 text-xs text-muted-foreground">
                            You
                          </span>
                        )}
                      </label>
                    );
                  })
                ) : (
                  <p role="status" className="p-2 text-sm text-muted-foreground">
                    {term ? "No matching team members." : "No active team members."}
                  </p>
                )}
              </div>
              <div className="flex shrink-0 items-center justify-between gap-2 border-t px-4 py-3">
                <span role="status" className="text-xs text-muted-foreground">
                  {atLimit ? "50 assignees selected (maximum)" : `${ids.length} selected`}
                </span>
                <DialogClose asChild>
                  <Button type="button">Done</Button>
                </DialogClose>
              </div>
            </DialogContent>
          </Dialog>
        )}
        {!onChange && !selected.length && (
          <span className="text-sm text-muted-foreground">Unassigned</span>
        )}
      </div>
    </fieldset>
  );
}

export function TaskRows({
  tasks,
  orgId,
  showLead = true,
  isOverdue,
  showDueStatus = false,
  layout = "inline",
  dashboardSchedule = false,
  deadlineRules,
}: {
  tasks: Task[];
  orgId: string;
  showLead?: boolean;
  showDueStatus?: boolean;
  layout?: "inline" | "queue" | "mobile";
  dashboardSchedule?: boolean;
  isOverdue?: (task: Task) => boolean;
  deadlineRules?: DeadlineRulesConfig | undefined;
}) {
  const { session } = useWorkspace();
  const { directory } = useTaskMembers(
    orgId,
    tasks.some((task) => task.assignee_ids.length > 0),
  );
  return tasks.map((task) => (
    <TaskRow
      key={task.id}
      task={task}
      orgId={orgId}
      showLead={showLead}
      showDueStatus={showDueStatus}
      layout={layout}
      dashboardSchedule={dashboardSchedule}
      overdue={isOverdue?.(task) ?? false}
      assignees={taskAssigneeIdentities(task.assignee_ids, directory, session)}
      deadlineRules={deadlineRules}
    />
  ));
}

function TaskRow({
  task,
  orgId,
  showLead,
  overdue,
  showDueStatus,
  layout,
  dashboardSchedule,
  assignees,
  deadlineRules,
}: {
  task: Task;
  orgId: string;
  showLead: boolean;
  overdue: boolean;
  showDueStatus: boolean;
  layout: "inline" | "queue" | "mobile";
  dashboardSchedule: boolean;
  assignees: AssigneeIdentity[];
  deadlineRules?: DeadlineRulesConfig | undefined;
}) {
  const mobile = layout === "mobile";
  const queue = layout !== "inline";
  const { canEdit, canChangeStatus } = useTaskPermissions(task);
  const mutation = useToggleTask(orgId);
  const [editing, setEditing] = useState(false);
  const [confirmDone, setConfirmDone] = useState(false);
  const editButton = useRef<HTMLButtonElement>(null);
  const done = task.status === "done";
  const completedDate = task.completed_at ? formatBusinessDate(task.completed_at) : null;
  const rowId = `task-${task.id}`;
  const target = useLocation({ select: (location) => location.hash === rowId });
  const row = useRef<HTMLLIElement>(null);
  useEffect(() => {
    if (target) row.current?.scrollIntoView({ block: "nearest" });
  }, [target]);
  const dueSeverity = (() => {
    if (!overdue) return "warning" as const;
    if (!task.due_date) return "overdue" as const;
    const daysLate = daysBetween(task.due_date, businessDay());
    return daysLate >= (deadlineRules?.severeThresholdDays ?? 5)
      ? ("critical" as const)
      : ("overdue" as const);
  })();
  return (
    <li
      ref={row}
      id={rowId}
      className={cn(
        "task-row group grid grid-cols-[2.75rem_minmax(0,1fr)_2.75rem] items-start gap-x-2 gap-y-1 py-2.5 text-sm",
        mobile
          ? "gap-x-1 gap-y-0 rounded-xl border bg-card px-1.5 py-1.5"
          : queue
            ? "task-queue-row px-2 sm:px-4 lg:grid-cols-[2.75rem_minmax(0,1fr)_11rem_7rem_2.75rem_2.75rem] lg:items-center lg:gap-x-3"
            : "md:flex md:gap-3",
        target && "bg-accent",
        showDueStatus &&
          "border-l-4 px-3 py-3 sm:px-4 grid md:grid grid-cols-[2rem_minmax(0,1fr)_2.75rem] md:grid-cols-[2rem_minmax(0,1fr)_auto_2.75rem] items-center gap-x-3",
        showDueStatus && getDeadlineRowClasses(dueSeverity, deadlineRules),
      )}
    >
      <Checkbox
        checked={done}
        disabled={!canChangeStatus || mutation.isPending}
        onCheckedChange={(v) => {
          if (v === true) {
            setConfirmDone(true);
          } else {
            mutation.mutate({ taskId: task.id, done: false });
          }
        }}
        aria-label={
          queue
            ? `${done ? "Reopen" : "Complete"} task: ${task.title}`
            : done
              ? "Mark as open"
              : "Mark as done"
        }
        className={cn(
          "mt-0.5 size-7 justify-self-center md:size-4",
          showDueStatus && "mt-0 size-5 md:size-5",
          queue &&
            "relative mt-0 size-11 rounded-md border-0 bg-transparent shadow-none before:absolute before:inset-3 before:rounded-full before:border before:border-current hover:bg-muted focus-visible:ring-2 data-[state=checked]:bg-transparent data-[state=checked]:text-primary md:size-11 [&_svg]:size-3 [&_svg]:translate-y-px",
          mobile &&
            "text-(--task-color) data-[state=checked]:text-white data-[state=checked]:before:border-(--task-color) data-[state=checked]:before:bg-(--task-color) [&_svg]:relative [&_svg]:translate-y-0",
        )}
      />
      <div className={cn("min-w-0 flex-1", mobile && "pt-3")}>
        <div
          className={cn(
            "font-medium [overflow-wrap:anywhere]",
            mobile && "text-[0.9375rem] leading-5 font-semibold",
            showDueStatus && "font-semibold",
            done && "text-muted-foreground line-through",
          )}
        >
          {task.title}
          {task.unread_assigned_at && (
            <Badge className="ml-2" variant="secondary">
              New assignment
            </Badge>
          )}
        </div>
        <TaskDescription text={task.description} />
        <div
          className={cn(
            "text-xs text-muted-foreground",
            mobile && showLead && task.lead_id && "mt-1 text-[0.8125rem] [overflow-wrap:anywhere]",
            showDueStatus && "mt-0.5 flex flex-wrap items-center gap-x-2",
          )}
        >
          {(!queue || task.lead_id) && (
            <span>
              {showLead && task.lead_id && task.can_open_lead ? (
                <>
                  <Link
                    to="/leads/$leadId"
                    params={{ leadId: task.lead_id }}
                    className={cn(
                      "hover:underline",
                      queue && "break-words underline-offset-4 hover:text-foreground",
                    )}
                  >
                    {task.lead_name}
                  </Link>{" "}
                </>
              ) : null}
              {showLead && !task.can_open_lead && task.lead_name}
              {!queue && !task.assignee_ids.length && "Unassigned"}
            </span>
          )}
          {!queue && task.assignee_ids.length > 0 && (
            <div className={cn("mt-0.5", dashboardSchedule && "max-sm:hidden")}>
              <AssigneeAvatars people={assignees} />
            </div>
          )}
        </div>
        {dashboardSchedule && (
          <div className="hidden min-w-0 flex-wrap items-center gap-x-2 text-xs max-sm:flex">
            <span
              className={cn(
                "inline-flex min-w-0 items-center gap-1 rounded-full border px-2 py-0.5 font-semibold",
                getDeadlineBadgeClasses(dueSeverity, deadlineRules),
              )}
            >
              {overdue ? "Overdue" : "Due today"}
              {overdue && task.due_date && (
                <>
                  <span aria-hidden="true">&middot;</span>
                  <time
                    dateTime={task.due_date}
                    title={formatDue(task.due_date)}
                    className="font-medium"
                  >
                    {new Date(task.due_date).toLocaleDateString(undefined, {
                      timeZone: "UTC",
                      month: "short",
                      day: "numeric",
                    })}
                  </time>
                </>
              )}
            </span>
            {assignees.length > 0 && <AssigneeAvatars people={assignees} maxVisible={1} />}
          </div>
        )}
      </div>
      <div
        className={
          mobile
            ? "col-span-2 col-start-2 row-start-2 flex flex-wrap items-center justify-between gap-x-2 pr-2 min-h-10"
            : queue
              ? "col-start-2 row-start-2 flex flex-wrap items-center gap-x-2 lg:contents"
              : "contents"
        }
      >
        <span
          className={cn(
            "col-start-2 row-start-2 shrink-0 text-xs",
            dashboardSchedule && "max-sm:hidden",
            queue && "min-w-0 self-center lg:col-start-3 lg:row-start-1 lg:text-sm lg:tabular-nums",
            showDueStatus && "justify-self-start md:col-start-3 md:row-start-1 md:justify-self-end",
            showDueStatus
              ? cn(
                  "rounded-full border px-2 py-0.5 font-semibold",
                  getDeadlineBadgeClasses(dueSeverity, deadlineRules),
                )
              : overdue
                ? "font-medium text-destructive"
                : "text-muted-foreground",
            mobile &&
              "inline-flex items-center gap-1.5 rounded-md bg-(--task-color)/10 px-2 py-1 font-medium text-(--task-color)",
          )}
        >
          {mobile &&
            (done ? (
              <CircleCheck className="size-3.5" aria-hidden />
            ) : (
              <CalendarDays className="size-3.5" aria-hidden />
            ))}
          {mobile && done && <span className="sr-only">Completed </span>}
          {showDueStatus ? (
            overdue ? (
              `Overdue · ${formatDue(task.due_date)}`
            ) : (
              "Due today"
            )
          ) : queue && done ? (
            completedDate ? (
              <time dateTime={task.completed_at ?? undefined}>{completedDate}</time>
            ) : (
              "Date unavailable"
            )
          ) : queue && task.due_date ? (
            <time dateTime={task.due_date}>
              {formatDue(task.due_date, mobile ? "short" : "long")}
            </time>
          ) : (
            formatDue(task.due_date)
          )}
        </span>
        {queue && (
          <div className="min-w-0 self-center text-xs text-muted-foreground lg:col-start-4 lg:row-start-1">
            {assignees.length ? <AssigneeAvatars people={assignees} /> : "Unassigned"}
          </div>
        )}
      </div>
      {canEdit && (
        <Button
          ref={editButton}
          variant="ghost"
          size="icon"
          className={cn(
            "col-start-3 row-start-1 size-11 shrink-0 md:-my-1 md:size-7",
            showDueStatus && "md:col-start-4 md:my-0 md:size-11",
            queue && "md:my-0 md:size-11 lg:col-start-5",
            mobile && "text-muted-foreground",
          )}
          aria-label={queue ? `Edit task: ${task.title}` : "Edit task"}
          onClick={() => setEditing(true)}
        >
          <Pencil className="h-3.5 w-3.5" />
        </Button>
      )}
      {done && canEdit && !mobile && (
        <CompletedTaskDelete task={task} orgId={orgId} queue={queue} />
      )}
      {editing && canEdit ? (
        <EditTaskDialog
          task={task}
          orgId={orgId}
          onClose={() => setEditing(false)}
          onReturnFocus={() => editButton.current?.focus()}
        />
      ) : null}
      <ConfirmTaskDoneDialog
        task={confirmDone ? task : null}
        busy={mutation.isPending}
        onCancel={() => setConfirmDone(false)}
        onConfirm={() =>
          mutation.mutate(
            { taskId: task.id, done: true },
            { onSuccess: () => setConfirmDone(false) },
          )
        }
      />
    </li>
  );
}

function CompletedTaskDelete({
  task,
  orgId,
  queue,
}: {
  task: Task;
  orgId: string;
  queue: boolean;
}) {
  const [open, setOpen] = useState(false);
  const remove = useServerFn(deleteTask);
  const refresh = useRefreshTaskViews(orgId);
  const mutation = useMutation({
    mutationFn: () => remove({ data: { orgId, taskId: task.id } }),
    onSuccess: () => {
      setOpen(false);
      refresh();
      toast.success("Completed task deleted");
    },
    onError: (error) =>
      toast.error(userErrorMessage(error, "Could not delete the task. Try again.")),
  });
  return (
    <AlertDialog
      open={open}
      onOpenChange={(value) => {
        if (!mutation.isPending) setOpen(value);
      }}
    >
      <AlertDialogTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className={cn(
            "col-start-3 row-start-2 size-11 shrink-0 text-muted-foreground hover:text-destructive",
            queue ? "lg:col-start-6 lg:row-start-1" : "md:-my-1 md:size-7",
          )}
          aria-label={`Delete completed task: ${task.title}`}
          title="Delete completed task"
        >
          <Trash2 className="size-3.5" aria-hidden="true" />
        </Button>
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Delete completed task?</AlertDialogTitle>
          <AlertDialogDescription>
            “{task.title}” will be permanently removed.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={mutation.isPending}>Cancel</AlertDialogCancel>
          <Button
            type="button"
            variant="destructive"
            disabled={mutation.isPending}
            onClick={() => mutation.mutate()}
          >
            {mutation.isPending ? "Deleting…" : "Delete task"}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

export function TaskDescription({ text }: { text: string | null | undefined }) {
  const [expanded, setExpanded] = useState(false);
  if (!text) return null;
  const long = text.length > 110 || text.includes("\n");
  return (
    <div className="mt-1 text-sm leading-5 text-muted-foreground [overflow-wrap:anywhere]">
      <p className="whitespace-pre-wrap">
        {long && !expanded ? Array.from(text).slice(0, 110).join("").split("\n")[0] + "…" : text}
      </p>
      {long && (
        <button
          type="button"
          className="py-1 text-xs font-semibold text-foreground hover:underline"
          aria-expanded={expanded}
          onClick={() => setExpanded(!expanded)}
        >
          {expanded ? "Show less" : "Read more"}
        </button>
      )}
    </div>
  );
}

function DescriptionField({
  value,
  onChange,
}: {
  value: string;
  onChange: (text: string) => void;
}) {
  return (
    <label className="grid min-w-0 gap-1.5 text-sm font-medium">
      <span className="flex items-center gap-2">
        Description <span className="text-xs font-normal text-muted-foreground">Optional</span>
        {value.length >= 3500 && (
          <span className="ml-auto text-xs tabular-nums">{value.length}/4000</span>
        )}
      </span>
      <Textarea
        aria-label="Description"
        rows={2}
        maxLength={4000}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder="Example: Confirm the date and note any access instructions."
        className="min-h-20 resize-y sm:min-h-24 rounded-md bg-card font-normal leading-6 shadow-none placeholder:text-muted-foreground"
      />
    </label>
  );
}

export function EditTaskDialog({
  task,
  orgId,
  onClose,
  onReturnFocus,
}: {
  task: Task;
  orgId: string;
  onClose: () => void;
  onReturnFocus: () => void;
}) {
  const refreshTaskViews = useRefreshTaskViews(orgId);
  const save = useServerFn(updateTask);
  const remove = useServerFn(deleteTask);
  const [title, setTitle] = useState(task.title);
  const [description, setDescription] = useState(task.description ?? "");
  const [due, setDue] = useState(task.due_date ?? "");
  const [status, setStatus] = useState(task.status);
  const [assignee, setAssignee] = useState(task.assignee_ids);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const saveMutation = useMutation({
    mutationFn: () =>
      save({
        data: {
          orgId,
          taskId: task.id,
          status,
          task: {
            title: title.trim(),
            ...(description !== (task.description ?? "")
              ? { description: description.trim() || null }
              : {}),
            due_date: due || null,
            assignee_ids: assignee,
          },
        },
      }),
    onSuccess: () => {
      toast.success("Task saved");
      refreshTaskViews();
      onClose();
    },
    onError: (e: Error) =>
      toast.error(userErrorMessage(e, "We couldn’t save the task. Try again.")),
  });

  const deleteMutation = useMutation({
    mutationFn: () => remove({ data: { orgId, taskId: task.id } }),
    onSuccess: () => {
      toast.success("Task deleted");
      refreshTaskViews();
      onClose();
    },
    onError: (e: Error) =>
      toast.error(userErrorMessage(e, "We couldn’t delete the task. Try again.")),
  });

  const busy = saveMutation.isPending || deleteMutation.isPending;

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          onReturnFocus();
        }}
      >
        <DialogHeader>
          <DialogTitle>Edit task</DialogTitle>
          <DialogDescription>Update the task, its deadline, or its assignees.</DialogDescription>
        </DialogHeader>
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (title.trim() && assignee.length) saveMutation.mutate();
          }}
        >
          <div className="space-y-1.5">
            <Label htmlFor="task-title">Title</Label>
            <Input
              id="task-title"
              value={title}
              maxLength={200}
              onChange={(e) => setTitle(e.target.value)}
            />
          </div>
          <DescriptionField value={description} onChange={setDescription} />
          <div className="space-y-1.5">
            <Label htmlFor="task-due">Deadline (optional)</Label>
            <Input id="task-due" type="date" value={due} onChange={(e) => setDue(e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="task-status">Status</Label>
            <select
              id="task-status"
              className="field min-h-11"
              value={status}
              onChange={(event) => setStatus(event.target.value as Task["status"])}
            >
              <option value="open">Open</option>
              <option value="done">Completed</option>
            </select>
          </div>
          <TaskAssigneePicker orgId={orgId} ids={assignee} onChange={setAssignee} />
          <DialogFooter className="gap-2 sm:justify-between">
            {confirmDelete ? (
              <div className="flex items-center gap-2">
                <span className="text-sm text-muted-foreground">Delete this task?</span>
                <Button
                  type="button"
                  variant="destructive"
                  size="sm"
                  disabled={busy}
                  onClick={() => deleteMutation.mutate()}
                >
                  Yes, delete
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => setConfirmDelete(false)}
                >
                  No
                </Button>
              </div>
            ) : (
              <Button
                type="button"
                variant="ghost"
                className="text-destructive"
                disabled={busy}
                onClick={() => setConfirmDelete(true)}
              >
                <Trash2 className="mr-1.5 h-4 w-4" /> Delete
              </Button>
            )}
            <Button type="submit" disabled={busy || !title.trim() || !assignee.length}>
              Save
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function CreateTaskDialogContent({
  orgId,
  initialDue = "",
  fixedLeadId,
  onCreated,
}: {
  orgId: string;
  initialDue?: string;
  fixedLeadId?: string;
  onCreated?: () => void;
}) {
  const { activeOrg, session } = useWorkspace();
  const [linked, setLinked] = useState(false);
  const [search, setSearch] = useState("");
  const [target, setTarget] = useState<{ id: string; name: string } | null>(null);
  const [recordTerm, setRecordTerm] = useState("");
  useEffect(() => {
    const timer = window.setTimeout(() => setRecordTerm(search.trim()), 250);
    return () => window.clearTimeout(timer);
  }, [search]);
  const typing = search.trim() !== recordTerm;
  const fetchTargets = useServerFn(listTaskTargets);
  const targets = useQuery({
    queryKey: ["task-targets", orgId, session.userId, activeOrg.custom_role, recordTerm],
    queryFn: () => fetchTargets({ data: { orgId, search: recordTerm } }),
    enabled: !fixedLeadId && linked && !target && !typing,
    staleTime: 30_000,
  });
  const add = useServerFn(createTask);
  const refreshTaskViews = useRefreshTaskViews(orgId);
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [due, setDue] = useState(initialDue);
  const [assignee, setAssignee] = useState<string[]>([session.userId]);

  const mutation = useMutation({
    mutationFn: () =>
      add({
        data: {
          orgId,
          leadId: fixedLeadId ?? (linked ? (target?.id ?? null) : null),
          task: {
            title: title.trim(),
            description: description.trim() || null,
            due_date: due || null,
            assignee_ids: assignee,
          },
        },
      }),
    onSuccess: () => {
      setTitle("");
      setDescription("");
      setAssignee([session.userId]);
      toast.success("Task created");
      onCreated?.();
      refreshTaskViews();
    },
    onError: (e: Error) => toast.error(userErrorMessage(e, "We couldn’t add the task. Try again.")),
  });

  const missing = !title.trim()
    ? "Enter a task title"
    : linked && !target
      ? "Choose a record"
      : !assignee.length
        ? "Choose an assignee"
        : null;
  const ready = !missing && !mutation.isPending;
  return (
    <DialogContent className="flex max-h-[92dvh] max-w-[34rem] flex-col gap-0 overflow-hidden rounded-2xl bg-card p-0 sm:p-0 max-sm:inset-x-0 max-sm:top-auto max-sm:bottom-0 max-sm:w-full max-sm:translate-x-0 max-sm:translate-y-0 max-sm:rounded-b-none">
      <DialogHeader className="shrink-0 border-b px-5 py-3 text-left sm:px-6 sm:py-4">
        <DialogTitle className="flex items-center gap-3 text-xl tracking-tight">
          <span className="grid size-9 place-items-center rounded-xl bg-brand-soft text-foreground">
            <ListChecks className="size-5" aria-hidden />
          </span>
          {fixedLeadId ? "Add a task" : "New task"}
        </DialogTitle>
        <DialogDescription className="sr-only">
          {fixedLeadId
            ? "This task is linked to the current record."
            : "Create a standalone task or link it to a lead or installation project."}
        </DialogDescription>
      </DialogHeader>
      <form
        className="flex min-h-0 flex-col"
        onSubmit={(e) => {
          e.preventDefault();
          if (ready) mutation.mutate();
        }}
      >
        <div className="min-h-0 space-y-4 overflow-y-auto overscroll-contain px-5 py-4 sm:space-y-5 sm:px-6 sm:py-5">
          <label className="grid gap-1.5 text-sm font-medium">
            Task title
            <Input
              required
              maxLength={200}
              placeholder="e.g. Confirm installation date"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className="h-11 rounded-md bg-card font-normal shadow-none"
            />
          </label>
          <DescriptionField value={description} onChange={setDescription} />
          <div className="space-y-3 border-t pt-3 sm:space-y-4 sm:pt-4">
            {!fixedLeadId && (
              <div className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="flex items-center gap-2 text-sm font-medium">
                    <Link2 className="size-4 text-muted-foreground" aria-hidden />
                    Link to a record
                  </span>
                  <div
                    role="group"
                    aria-label="Link to a record"
                    className="grid w-full grid-cols-2 rounded-lg bg-muted/70 p-1 sm:w-64"
                  >
                    {["Standalone", "Lead or project"].map((name, index) => (
                      <Button
                        variant="ghost"
                        key={name}
                        type="button"
                        aria-pressed={linked === Boolean(index)}
                        onClick={() => setLinked(Boolean(index))}
                        className="min-h-10 px-1 text-sm text-muted-foreground aria-pressed:bg-card aria-pressed:text-foreground aria-pressed:shadow-sm sm:min-h-9"
                      >
                        {name}
                      </Button>
                    ))}
                  </div>
                </div>
                {linked &&
                  (target ? (
                    <div className="flex items-center justify-between rounded-md border p-2">
                      <span className="min-w-0 text-sm font-medium [overflow-wrap:anywhere]">
                        {target.name}
                      </span>
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        onClick={() => setTarget(null)}
                      >
                        Change record
                      </Button>
                    </div>
                  ) : (
                    <div className="space-y-2">
                      <Input
                        aria-label="Find a lead or project"
                        placeholder="Find a lead or project by name"
                        maxLength={100}
                        value={search}
                        onChange={(e) => setSearch(e.target.value)}
                      />
                      {typing ? (
                        <p role="status" className="text-sm text-muted-foreground">
                          Searching…
                        </p>
                      ) : targets.isError ? (
                        <Button
                          type="button"
                          variant="outline"
                          onClick={() => void targets.refetch()}
                        >
                          Retry loading records
                        </Button>
                      ) : targets.isPending ? (
                        <p role="status">Loading records…</p>
                      ) : !targets.data.length ? (
                        <p className="text-sm text-muted-foreground">No matching records.</p>
                      ) : (
                        <ul
                          aria-label="Matching records"
                          className="max-h-36 overflow-y-auto divide-y rounded-md border"
                        >
                          {targets.data.map((t) => (
                            <li key={t.id}>
                              <button
                                type="button"
                                className="block w-full px-3 py-2 text-left text-sm hover:bg-muted"
                                onClick={() => setTarget(t)}
                              >
                                {t.name}
                                {t.address && (
                                  <small className="block text-muted-foreground">{t.address}</small>
                                )}
                              </button>
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                  ))}
              </div>
            )}
            <label className="flex flex-wrap items-center justify-between gap-2 text-sm font-medium">
              <span className="flex items-center gap-2">
                <CalendarDays className="size-4 text-muted-foreground" aria-hidden />
                Deadline <span className="text-xs font-normal text-muted-foreground">Optional</span>
              </span>
              <Input
                type="date"
                aria-label="Deadline"
                className="h-11 w-full min-w-0 max-w-full min-[370px]:w-auto sm:w-64 rounded-md bg-card font-normal shadow-none"
                value={due}
                onChange={(e) => setDue(e.target.value)}
              />
            </label>
            <TaskAssigneePicker orgId={orgId} ids={assignee} onChange={setAssignee} />
          </div>
        </div>
        <div className="flex shrink-0 items-center justify-end gap-2 border-t bg-muted/20 px-5 py-3 sm:px-6 max-sm:pb-[max(0.75rem,env(safe-area-inset-bottom))]">
          <span role="status" className="mr-auto hidden text-xs text-muted-foreground sm:block">
            {missing}
          </span>
          <DialogClose asChild>
            <Button
              type="button"
              variant="ghost"
              disabled={mutation.isPending}
              className="min-h-11"
            >
              Cancel
            </Button>
          </DialogClose>
          <Button type="submit" className="min-h-11 max-sm:flex-1" disabled={!ready}>
            {mutation.isPending ? "Creating…" : "Create task"}
          </Button>
        </div>
      </form>
    </DialogContent>
  );
}

function TaskCoowners({ orgId, leadId }: { orgId: string; leadId: string }) {
  const [open, setOpen] = useState(false);
  const fetch = useServerFn(listTaskCoowners);
  const update = useServerFn(setTaskCoowner);
  const client = useQueryClient();
  const key = ["task-coowners", orgId, leadId];
  const coowners = useQuery({
    queryKey: key,
    queryFn: () => fetch({ data: { orgId, leadId } }),
    enabled: open,
  });
  const members = useOrgMembers(orgId, open);
  const mutation = useMutation({
    mutationFn: ({ memberId, enabled }: { memberId: string; enabled: boolean }) =>
      update({ data: { orgId, leadId, memberId, enabled } }),
    onSuccess: async () => {
      await Promise.all([
        client.invalidateQueries({ queryKey: key }),
        client.invalidateQueries({ queryKey: ["task-targets", orgId] }),
      ]);
    },
    onError: (e: Error) =>
      toast.error(userErrorMessage(e, "We couldn’t update the task. Try again.")),
  });
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          className="size-11 text-muted-foreground"
          aria-label="Manage task access"
          title="Manage task access"
        >
          <UsersRound className="size-4" aria-hidden="true" />
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Task access</DialogTitle>
          <DialogDescription>
            Choose who can create tasks for this lead. Changes save automatically.
          </DialogDescription>
        </DialogHeader>
        {coowners.isError || members.isError ? (
          <Button
            variant="outline"
            onClick={() => {
              void coowners.refetch();
              void members.refetch();
            }}
          >
            Retry loading members
          </Button>
        ) : coowners.data?.unavailable ? (
          <p className="text-sm text-muted-foreground">
            Task access settings are unavailable until the workspace update is installed.
          </p>
        ) : !coowners.data || !members.data ? (
          <p role="status">Loading members…</p>
        ) : (
          <div className="max-h-72 overflow-y-auto divide-y">
            {members.data
              .filter((m) => m.status === "active")
              .map((m) => (
                <label key={m.user_id} className="flex min-h-11 items-center gap-2">
                  <Checkbox
                    checked={coowners.data.ids.includes(m.user_id)}
                    disabled={mutation.isPending}
                    onCheckedChange={(value) =>
                      mutation.mutate({ memberId: m.user_id, enabled: value === true })
                    }
                  />
                  {m.full_name || m.email}
                </label>
              ))}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

export function LeadTasksCard({ orgId, leadId }: { orgId: string; leadId: string }) {
  const { hasPermission, isAdmin, session } = useWorkspace();
  const canEdit = hasPermission("leads.edit");
  const [createOpen, setCreateOpen] = useState(false);
  const fetchTasks = useServerFn(listLeadTasks);
  const { data, isPending, isError, refetch } = useQuery({
    queryKey: ["lead-tasks", orgId, leadId, session.userId, isAdmin],
    queryFn: () => fetchTasks({ data: { orgId, leadId } }),
  });

  const today = businessDay();

  return (
    <Card className="min-w-0 shadow-none">
      <CardHeader className="flex-row flex-wrap items-center justify-between gap-2 space-y-0 border-b px-4 py-3 sm:px-5">
        <h2 className="flex items-center gap-2 text-sm font-semibold">
          <ListChecks className="size-4 text-muted-foreground" aria-hidden="true" />
          Tasks
          {data?.tasks.length ? (
            <span className="rounded-md bg-muted px-1.5 py-0.5 text-xs font-normal tabular-nums text-muted-foreground">
              {data.tasks.length}
            </span>
          ) : null}
        </h2>
        <div className="flex items-center gap-1">
          {isAdmin && <TaskCoowners orgId={orgId} leadId={leadId} />}
          {canEdit && !isPending && !isError && !data?.unavailable && (
            <Dialog open={createOpen} onOpenChange={setCreateOpen}>
              <DialogTrigger asChild>
                <Button size="sm" className="min-h-11 gap-1.5">
                  <Plus className="size-4" aria-hidden="true" />
                  Add task
                </Button>
              </DialogTrigger>
              <CreateTaskDialogContent
                key={leadId}
                orgId={orgId}
                fixedLeadId={leadId}
                onCreated={() => setCreateOpen(false)}
              />
            </Dialog>
          )}
        </div>
      </CardHeader>
      <CardContent className="space-y-2 px-3 py-2 sm:px-4">
        {isPending ? (
          <ListSkeleton rows={3} layout="tasks" message="Loading tasks…" />
        ) : isError && !data ? (
          <div className="flex flex-wrap items-center gap-2 text-sm" role="status">
            Could not load tasks.
            <Button type="button" size="sm" variant="outline" onClick={() => void refetch()}>
              Retry
            </Button>
          </div>
        ) : data?.unavailable ? (
          <p className="text-sm text-muted-foreground">{TASKS_UNAVAILABLE}</p>
        ) : (
          <>
            {data && data.tasks.length ? (
              <ul className="lead-task-list divide-y divide-border">
                <TaskRows
                  tasks={data.tasks}
                  orgId={orgId}
                  showLead={false}
                  layout="queue"
                  isOverdue={(task) =>
                    task.status === "open" && Boolean(task.due_date && task.due_date < today)
                  }
                />
              </ul>
            ) : (
              <div className="flex flex-col items-center px-3 py-7 text-center">
                <span className="mb-3 flex size-10 items-center justify-center rounded-full bg-brand-soft text-primary">
                  <ListChecks className="size-5" aria-hidden="true" />
                </span>
                <p className="text-sm font-medium">No tasks yet</p>
                <p className="mt-1 max-w-60 text-xs leading-relaxed text-muted-foreground">
                  {canEdit
                    ? "Add a follow-up or reminder to keep this lead moving."
                    : "Tasks for this lead will appear here."}
                </p>
              </div>
            )}
          </>
        )}
      </CardContent>
    </Card>
  );
}
