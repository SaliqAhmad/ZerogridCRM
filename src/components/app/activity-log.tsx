import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { CalendarIcon, MapPin, MessageSquare, Phone } from "lucide-react";
import { format } from "date-fns";
import { toast } from "sonner";
import { ACTIVITY_OUTCOMES, activityInputSchema, type ActivityInput } from "@/lib/lead-activity";
import { logLeadActivity } from "@/lib/leads.functions";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Input } from "@/components/ui/input";
import { Calendar } from "@/components/ui/calendar";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

const options = [
  { type: "call", label: "Call", Icon: Phone },
  { type: "text", label: "Text", Icon: MessageSquare },
  { type: "visit", label: "Visit", Icon: MapPin },
] as const;

export function ActivityLogForm({
  orgId,
  leadId,
  onLogged,
}: {
  orgId: string;
  leadId: string;
  onLogged: (suggestContacted: boolean) => void;
}) {
  const [open, setOpen] = useState(false);
  const [type, setType] = useState<ActivityInput["type"]>("call");
  const [outcome, setOutcome] = useState("none");
  const [whenMode, setWhenMode] = useState("now");
  const [date, setDate] = useState<Date>();
  const [time, setTime] = useState("");
  const [note, setNote] = useState("");
  const [error, setError] = useState("");
  const save = useServerFn(logLeadActivity);
  const queryClient = useQueryClient();
  const mutation = useMutation({
    mutationFn: (activity: ActivityInput) => save({ data: { orgId, leadId, activity } }),
    onSuccess: (result) => {
      if (!result?.ok) {
        setError("Could not save activity. Please try again.");
        return;
      }
      setNote("");
      setOutcome("none");
      setWhenMode("now");
      setOpen(false);
      setError("");
      toast.success("Activity logged");
      onLogged(result.suggestContacted);
      queryClient.invalidateQueries({ queryKey: ["lead", orgId, leadId] });
      queryClient.invalidateQueries({ queryKey: ["dashboard", orgId] });
    },
    onError: () => setError("Could not save activity. Please try again."),
  });

  return (
    <>
      <Button
        size="sm"
        variant="outline"
        onClick={() => {
          setError("");
          setOpen(true);
        }}
      >
        Log activity
      </Button>
      <Dialog
        open={open}
        onOpenChange={(value) => {
          if (!mutation.isPending) setOpen(value);
        }}
      >
        <DialogContent className="max-h-[calc(100dvh-1.5rem)] overflow-y-auto sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Log activity</DialogTitle>
            <DialogDescription>Record a call, text, or visit.</DialogDescription>
          </DialogHeader>
          <form
            className="space-y-3"
            onSubmit={(event) => {
              event.preventDefault();
              let occurredAt: string | undefined;
              if (whenMode === "past") {
                if (!date || !/^\d{2}:\d{2}$/.test(time)) {
                  setError("Choose a date and time");
                  return;
                }
                const happened = new Date(date);
                const [hours, minutes] = time.split(":").map(Number);
                happened.setHours(hours ?? 0, minutes ?? 0, 0, 0);
                occurredAt = happened.toISOString();
              }
              const parsed = activityInputSchema.safeParse({
                type,
                outcome: outcome === "none" ? undefined : outcome,
                note,
                occurredAt,
              });
              if (!parsed.success) {
                setError(parsed.error.issues[0]?.message ?? "Check the activity details");
                return;
              }
              setError("");
              mutation.mutate(parsed.data);
            }}
          >
            <div role="group" aria-label="Activity type" className="flex flex-wrap gap-2">
              {options.map(({ type: value, label, Icon }) => (
                <Button
                  key={value}
                  type="button"
                  size="sm"
                  variant={value === type ? "default" : "outline"}
                  aria-pressed={value === type}
                  disabled={mutation.isPending}
                  onClick={() => {
                    setType(value);
                    setOutcome("none");
                  }}
                >
                  <Icon className="mr-2 h-4 w-4" />
                  {label}
                </Button>
              ))}
            </div>
            <div className="space-y-2">
              <Label htmlFor="activity-outcome">Outcome (optional)</Label>
              <Select value={outcome} onValueChange={setOutcome} disabled={mutation.isPending}>
                <SelectTrigger id="activity-outcome">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">No outcome</SelectItem>
                  {ACTIVITY_OUTCOMES[type].map((value) => (
                    <SelectItem key={value} value={value}>
                      {value}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <Label htmlFor="activity-note">Note (optional)</Label>
            <Textarea
              id="activity-note"
              rows={3}
              maxLength={500}
              value={note}
              disabled={mutation.isPending}
              onChange={(event) => setNote(event.target.value)}
              placeholder="What happened?"
              aria-invalid={Boolean(error)}
              aria-describedby={error ? "activity-error" : undefined}
            />
            <div className="space-y-2">
              <Label htmlFor="activity-when">When</Label>
              <Select
                value={whenMode}
                disabled={mutation.isPending}
                onValueChange={(value) => {
                  setWhenMode(value);
                  if (value === "past" && !date) {
                    const now = new Date();
                    setDate(now);
                    setTime(format(now, "HH:mm"));
                  }
                }}
              >
                <SelectTrigger id="activity-when">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="now">Now</SelectItem>
                  <SelectItem value="past">Past date and time</SelectItem>
                </SelectContent>
              </Select>
              {whenMode === "past" ? (
                <div className="grid grid-cols-[minmax(0,1fr)_7rem] gap-2">
                  <Popover>
                    <PopoverTrigger asChild>
                      <Button
                        type="button"
                        variant="outline"
                        disabled={mutation.isPending}
                        aria-label="Activity date"
                        className="justify-start font-normal"
                      >
                        <CalendarIcon className="mr-2 h-4 w-4" />
                        {date ? format(date, "PP") : "Choose date"}
                      </Button>
                    </PopoverTrigger>
                    <PopoverContent className="w-auto p-0" align="start">
                      <Calendar
                        mode="single"
                        selected={date}
                        onSelect={setDate}
                        disabled={{ after: new Date() }}
                        className="pointer-events-auto"
                      />
                    </PopoverContent>
                  </Popover>
                  <Input
                    type="time"
                    aria-label="Activity time"
                    value={time}
                    disabled={mutation.isPending}
                    onChange={(event) => setTime(event.target.value)}
                  />
                </div>
              ) : null}
            </div>
            {error ? (
              <p id="activity-error" role="alert" className="text-sm text-destructive">
                {error}
              </p>
            ) : null}
            <div className="flex justify-end">
              <Button type="submit" size="sm" disabled={mutation.isPending}>
                {mutation.isPending ? "Saving…" : "Save activity"}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}
