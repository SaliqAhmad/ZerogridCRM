import { useState } from "react";
import { Link } from "@tanstack/react-router";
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
import { OwnerSelect, useOrgMembers, memberName } from "@/components/app/leads-ui";
import { Button } from "@/components/ui/button";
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
      queryClient.invalidateQueries({ queryKey: ["dashboard", orgId] });
      queryClient.invalidateQueries({ queryKey: ["lead", orgId] });
    },
    onError: () => toast.error("Could not update the task"),
  });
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
  const mutation = useToggleTask(orgId);
  const { data: members } = useOrgMembers(orgId);
  const [editing, setEditing] = useState(false);
  const done = task.status === "done";
  return (
    <li className="group flex items-start gap-3 py-2.5 text-sm">
      <Checkbox
        checked={done}
        disabled={mutation.isPending}
        onCheckedChange={(v) => mutation.mutate({ taskId: task.id, done: v === true })}
        aria-label={done ? "Mark as open" : "Mark as done"}
        className="mt-0.5"
      />
      <div className="min-w-0 flex-1">
        <p className={cn("font-medium", done && "text-muted-foreground line-through")}>
          {task.title}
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
              </Link>
              {" · "}
            </>
          ) : null}
          {memberName(members, task.assigned_to) ?? "Unassigned"}
        </p>
      </div>
      <span
        className={cn(
          "shrink-0 text-xs",
          overdue ? "font-medium text-destructive" : "text-muted-foreground",
        )}
      >
        {formatDue(task.due_date)}
      </span>
      <Button
        variant="ghost"
        size="icon"
        className="-my-1 h-7 w-7 shrink-0"
        aria-label="Edit task"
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
  const [assignee, setAssignee] = useState(task.assigned_to ?? "");
  const [confirmDelete, setConfirmDelete] = useState(false);

  const saveMutation = useMutation({
    mutationFn: () =>
      save({
        data: {
          orgId,
          taskId: task.id,
          task: { title: title.trim(), due_date: due, assigned_to: assignee },
        },
      }),
    onSuccess: () => {
      toast.success("Task saved");
      queryClient.invalidateQueries({ queryKey: ["tasks", orgId] });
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
            if (title.trim() && due) saveMutation.mutate();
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
              <Label>Owner</Label>
              <OwnerSelect orgId={orgId} value={assignee} onChange={setAssignee} />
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
            <Button type="submit" disabled={busy || !title.trim() || !due}>
              Save
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function LeadTasksCard({ orgId, leadId }: { orgId: string; leadId: string }) {
  const fetchTasks = useServerFn(listLeadTasks);
  const add = useServerFn(createTask);
  const queryClient = useQueryClient();
  const [title, setTitle] = useState("");
  const [due, setDue] = useState(todayLocal());
  const [assignee, setAssignee] = useState("");

  const { data } = useQuery({
    queryKey: ["lead-tasks", orgId, leadId],
    queryFn: () => fetchTasks({ data: { orgId, leadId } }),
  });

  const mutation = useMutation({
    mutationFn: () =>
      add({
        data: {
          orgId,
          leadId,
          task: { title: title.trim(), due_date: due, assigned_to: assignee },
        },
      }),
    onSuccess: () => {
      setTitle("");
      queryClient.invalidateQueries({ queryKey: ["tasks", orgId] });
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
        {data?.unavailable ? (
          <p className="text-sm text-muted-foreground">{TASKS_UNAVAILABLE}</p>
        ) : (
          <>
            <form
              className="grid gap-2 sm:grid-cols-[1fr_auto_12rem_auto]"
              onSubmit={(e) => {
                e.preventDefault();
                if (title.trim() && due) mutation.mutate();
              }}
            >
              <Input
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
              <OwnerSelect orgId={orgId} value={assignee} onChange={setAssignee} />
              <Button type="submit" disabled={!title.trim() || !due || mutation.isPending}>
                Add task
              </Button>
            </form>
            <p className="text-xs text-muted-foreground">Unassigned tasks are assigned to you.</p>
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
