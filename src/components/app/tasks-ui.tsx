import { LoadingSpinner } from "@/components/ui/loading-spinner";
import { useWorkspace } from "@/components/app/workspace";
import { useEffect, useRef, useState } from "react";
import { Link, useLocation } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";

import { Pencil, Trash2 } from "lucide-react";
import {
  createTask,
  deleteTask,
  listLeadTasks,
  setTaskDone,
  updateTask,
  type Task,
} from "@/lib/tasks.functions";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { useOrgMembers, memberName } from "@/components/app/leads-ui";
import { ProfileAvatar } from "@/components/app/profile-avatar";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { cn } from "@/lib/utils";

/** Local calendar date (YYYY-MM-DD) for the viewer's time zone. */
export function todayLocal(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

export function formatDue(date: string): string {
  return new Date(`${date}T00:00:00`).toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
  });
}

export const TASKS_UNAVAILABLE =
  "Tasks will work once the tasks update has been applied to your database.";

export function useToggleTask(orgId: string) {
  const queryClient = useQueryClient();
  const toggle = useServerFn(setTaskDone);
  return useMutation({
    mutationFn: (input: { taskId: string; done: boolean }) => toggle({ data: { orgId, ...input } }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["tasks", orgId] });
      queryClient.invalidateQueries({ queryKey: ["lead-tasks", orgId] });
      queryClient.invalidateQueries({ queryKey: ["property-assignments", orgId] });
      queryClient.invalidateQueries({ queryKey: ["task-count", orgId] });
      queryClient.invalidateQueries({ queryKey: ["dashboard", orgId] });
      queryClient.invalidateQueries({ queryKey: ["lead", orgId] });
    },
    onError: () => toast.error("Could not update the task"),
  });
}

function TaskAssigneePicker({
  orgId,
  ids,
  onChange,
}: {
  orgId: string;
  ids: string[];
  onChange: (ids: string[]) => void;
}) {
  const { session } = useWorkspace();
  const [search, setSearch] = useState("");
  const { data: members, isPending, isError, refetch } = useOrgMembers(orgId);
  const active = (members ?? []).filter((member) => member.status === "active" && member.user_id);
  const selected = active.filter((member) => ids.includes(member.user_id));
  const matches = active.filter((member) =>
    `${member.full_name ?? ""} ${member.email}`.toLowerCase().includes(search.trim().toLowerCase()),
  );
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="outline"
          aria-label="Choose task assignees"
          className="w-full justify-start"
        >
          <span className="truncate">
            {ids.length === 1 && selected[0]
              ? (selected[0].full_name ?? selected[0].email)
              : ids.length
                ? `${ids.length} selected`
                : "Choose assignees"}
          </span>
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" className="z-[100] max-h-64 w-64 overflow-auto p-2">
        <p className="px-2 pb-1 text-sm font-semibold">Assignees</p>
        {isPending && (
          <p role="status" className="flex items-center gap-2 p-2 text-sm text-muted-foreground">
            <LoadingSpinner /> Loading team…
          </p>
        )}
        {isError && (
          <div className="space-y-1 p-2">
            <p className="text-sm text-destructive">Could not load the team.</p>
            <Button type="button" size="sm" variant="outline" onClick={() => void refetch()}>
              Retry
            </Button>
          </div>
        )}
        {!ids.includes(session.userId) && ids.length < 50 && (
          <Button
            type="button"
            size="sm"
            variant="secondary"
            className="mb-2 w-full justify-start"
            onClick={() => onChange([...ids, session.userId])}
          >
            Assign to me
          </Button>
        )}
        {active.length > 5 && (
          <Input
            aria-label="Find a team member"
            placeholder="Find a team member"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
        )}
        {active.length > 0 && matches.length === 0 && (
          <p className="p-2 text-sm text-muted-foreground">No matching team members.</p>
        )}
        {matches.map((member) => {
          const name = member.full_name ?? member.email;
          return (
            <label
              key={member.user_id}
              className="flex cursor-pointer items-center gap-2 rounded-md p-2 text-sm hover:bg-muted"
            >
              <Checkbox
                checked={ids.includes(member.user_id)}
                disabled={ids.length >= 50 && !ids.includes(member.user_id)}
                onCheckedChange={(checked) =>
                  onChange(
                    checked === true
                      ? [...ids, member.user_id]
                      : ids.filter((id) => id !== member.user_id),
                  )
                }
              />
              <ProfileAvatar name={name} path={member.avatar_path} className="size-6" />
              <span className="min-w-0 break-words">{name}</span>
            </label>
          );
        })}
        {ids
          .filter(
            (id) =>
              !isPending &&
              !isError &&
              id !== session.userId &&
              !active.some((member) => member.user_id === id),
          )
          .map((id) => (
            <Button
              key={id}
              type="button"
              size="sm"
              variant="ghost"
              onClick={() => onChange(ids.filter((value) => value !== id))}
            >
              Remove former assignee
            </Button>
          ))}
      </PopoverContent>
    </Popover>
  );
}

export function TaskRow({
  task,
  orgId,
  showLead = true,
  overdue = false,
}: {
  task: Task;
  orgId: string;
  showLead?: boolean;
  overdue?: boolean;
}) {
  const { hasPermission } = useWorkspace();
  const canEdit = hasPermission("leads.edit");
  const mutation = useToggleTask(orgId);
  const { data: members } = useOrgMembers(orgId);
  const [editing, setEditing] = useState(false);
  const done = task.status === "done";
  const rowId = `task-${task.id}`;
  const target = useLocation({ select: (location) => location.hash === rowId });
  const row = useRef<HTMLLIElement>(null);
  useEffect(() => {
    if (target) row.current?.scrollIntoView({ block: "nearest" });
  }, [target]);
  return (
    <li
      ref={row}
      id={rowId}
      className={cn(
        "group grid grid-cols-[2.75rem_minmax(0,1fr)_2.75rem] items-start gap-x-2 gap-y-1 py-2.5 text-sm md:flex md:gap-3",
        target && "rounded-md bg-accent",
      )}
    >
      <Checkbox
        checked={done}
        disabled={!canEdit || mutation.isPending}
        onCheckedChange={(v) => mutation.mutate({ taskId: task.id, done: v === true })}
        aria-label={done ? "Mark as open" : "Mark as done"}
        className="mt-0.5 size-7 justify-self-center md:size-4"
      />
      <div className="min-w-0 flex-1">
        <p
          className={cn(
            "font-medium [overflow-wrap:anywhere]",
            done && "text-muted-foreground line-through",
          )}
        >
          {task.title}
          {task.unread_assigned_at && (
            <Badge className="ml-2" variant="secondary">
              New assignment
            </Badge>
          )}
        </p>
        <p className="text-xs text-muted-foreground">
          {showLead ? (
            <>
              <Link
                to="/leads/$leadId"
                params={{ leadId: task.lead_id }}
                className="hover:underline"
              >
                {task.lead_name}
              </Link>{" "}
            </>
          ) : null}
          {!task.assignee_ids.length && "Unassigned"}
        </p>
        {task.assignee_ids.length > 0 && (
          <div className="mt-1 flex flex-wrap gap-x-3 gap-y-1">
            {task.assignee_ids.map((id) => {
              const name = memberName(members, id) ?? "Team member";
              return (
                <span
                  key={id}
                  className="inline-flex items-center gap-1 text-xs text-muted-foreground"
                >
                  <ProfileAvatar
                    name={name}
                    path={members?.find((member) => member.user_id === id)?.avatar_path}
                    className="size-5"
                  />
                  {name}
                </span>
              );
            })}
          </div>
        )}
      </div>
      <span
        className={cn(
          "col-start-2 row-start-2 shrink-0 text-xs",
          overdue ? "font-medium text-destructive" : "text-muted-foreground",
        )}
      >
        {formatDue(task.due_date)}
      </span>
      <Button
        variant="ghost"
        size="icon"
        className="col-start-3 row-start-1 size-11 shrink-0 md:-my-1 md:size-7"
        aria-label="Edit task"
        disabled={!canEdit}
        onClick={() => setEditing(true)}
      >
        <Pencil className="h-3.5 w-3.5" />
      </Button>
      {editing ? (
        <EditTaskDialog task={task} orgId={orgId} onClose={() => setEditing(false)} />
      ) : null}
    </li>
  );
}

function EditTaskDialog({
  task,
  orgId,
  onClose,
}: {
  task: Task;
  orgId: string;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const save = useServerFn(updateTask);
  const remove = useServerFn(deleteTask);
  const [title, setTitle] = useState(task.title);
  const [due, setDue] = useState(task.due_date);
  const [assignee, setAssignee] = useState(task.assignee_ids);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const saveMutation = useMutation({
    mutationFn: () =>
      save({
        data: {
          orgId,
          taskId: task.id,
          task: { title: title.trim(), due_date: due, assignee_ids: assignee },
        },
      }),
    onSuccess: () => {
      toast.success("Task saved");
      queryClient.invalidateQueries({ queryKey: ["tasks", orgId] });
      queryClient.invalidateQueries({ queryKey: ["lead-tasks", orgId] });
      queryClient.invalidateQueries({ queryKey: ["property-assignments", orgId] });
      queryClient.invalidateQueries({ queryKey: ["task-count", orgId] });
      queryClient.invalidateQueries({ queryKey: ["dashboard", orgId] });
      queryClient.invalidateQueries({ queryKey: ["lead", orgId] });
      onClose();
    },
    onError: (e: Error) => toast.error(e.message || "Could not save the task"),
  });

  const deleteMutation = useMutation({
    mutationFn: () => remove({ data: { orgId, taskId: task.id } }),
    onSuccess: () => {
      toast.success("Task deleted");
      queryClient.invalidateQueries({ queryKey: ["tasks", orgId] });
      queryClient.invalidateQueries({ queryKey: ["lead-tasks", orgId] });
      queryClient.invalidateQueries({ queryKey: ["property-assignments", orgId] });
      queryClient.invalidateQueries({ queryKey: ["task-count", orgId] });
      queryClient.invalidateQueries({ queryKey: ["dashboard", orgId] });
      queryClient.invalidateQueries({ queryKey: ["lead", orgId] });
      onClose();
    },
    onError: (e: Error) => toast.error(e.message || "Could not delete the task"),
  });

  const busy = saveMutation.isPending || deleteMutation.isPending;

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Edit task</DialogTitle>
        </DialogHeader>
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (title.trim() && due && assignee.length) saveMutation.mutate();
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
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="task-due">Due date</Label>
              <Input
                id="task-due"
                type="date"
                value={due}
                onChange={(e) => setDue(e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label>Assignees</Label>
              <TaskAssigneePicker orgId={orgId} ids={assignee} onChange={setAssignee} />
            </div>
          </div>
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
            <Button type="submit" disabled={busy || !title.trim() || !due || !assignee.length}>
              Save
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function LeadTasksCard({ orgId, leadId }: { orgId: string; leadId: string }) {
  const { hasPermission } = useWorkspace();
  const canEdit = hasPermission("leads.edit");
  const fetchTasks = useServerFn(listLeadTasks);
  const add = useServerFn(createTask);
  const queryClient = useQueryClient();
  const [title, setTitle] = useState("");
  const [due, setDue] = useState(todayLocal());
  const [assignee, setAssignee] = useState<string[]>([]);

  const { data, isPending, isError, refetch } = useQuery({
    queryKey: ["lead-tasks", orgId, leadId],
    queryFn: () => fetchTasks({ data: { orgId, leadId } }),
  });

  const mutation = useMutation({
    mutationFn: () =>
      add({
        data: {
          orgId,
          leadId,
          task: { title: title.trim(), due_date: due, assignee_ids: assignee },
        },
      }),
    onSuccess: () => {
      setTitle("");
      setAssignee([]);
      queryClient.invalidateQueries({ queryKey: ["tasks", orgId] });
      queryClient.invalidateQueries({ queryKey: ["lead-tasks", orgId] });
      queryClient.invalidateQueries({ queryKey: ["property-assignments", orgId] });
      queryClient.invalidateQueries({ queryKey: ["task-count", orgId] });
      queryClient.invalidateQueries({ queryKey: ["dashboard", orgId] });
      queryClient.invalidateQueries({ queryKey: ["lead", orgId] });
    },
    onError: (e: Error) => toast.error(e.message || "Could not add the task"),
  });

  const today = todayLocal();

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Tasks</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        {isPending ? (
          <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground">
            <LoadingSpinner /> Loading tasks…
          </p>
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
            {canEdit && (
              <form
                className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_auto_12rem_auto]"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (title.trim() && due && assignee.length && !mutation.isPending)
                    mutation.mutate();
                }}
              >
                <Input
                  aria-label="Task title"
                  placeholder="e.g. Call back with quote"
                  value={title}
                  maxLength={200}
                  onChange={(e) => setTitle(e.target.value)}
                />
                <Input
                  type="date"
                  value={due}
                  onChange={(e) => setDue(e.target.value)}
                  aria-label="Due date"
                />
                <TaskAssigneePicker orgId={orgId} ids={assignee} onChange={setAssignee} />
                <Button
                  type="submit"
                  disabled={!title.trim() || !due || !assignee.length || mutation.isPending}
                >
                  {mutation.isPending ? "Adding…" : "Add task"}
                </Button>
              </form>
            )}
            {canEdit && (
              <p className="text-xs text-muted-foreground">
                Choose at least one assignee to add a task.
              </p>
            )}
            {data && data.tasks.length ? (
              <ul className="divide-y divide-border">
                {data.tasks.map((t) => (
                  <TaskRow
                    key={t.id}
                    task={t}
                    orgId={orgId}
                    showLead={false}
                    overdue={t.status === "open" && t.due_date < today}
                  />
                ))}
              </ul>
            ) : (
              <p className="text-sm text-muted-foreground">No tasks for this lead.</p>
            )}
          </>
        )}
      </CardContent>
    </Card>
  );
}
