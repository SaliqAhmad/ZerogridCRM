import { businessDay, businessTime, easternInstants, pickerDay } from "@/lib/crm-time";
import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { CalendarIcon, MapPin, MessageSquare, Phone } from "lucide-react";
import { format } from "date-fns";
import { LeadSaveFeedback } from "./lead-save-feedback";
import { PendingLabel } from "./prelead-feedback";
import { userErrorMessage } from "@/lib/user-error";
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
  DialogTrigger,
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

export function ActivityLogForm({ orgId, leadId }: { orgId: string; leadId: string }) {
  const [open, setOpen] = useState(false);
  const [type, setType] = useState<ActivityInput["type"]>("call");
  const [outcome, setOutcome] = useState("none");
  const [whenMode, setWhenMode] = useState("now");
  const [date, setDate] = useState<Date>();
  const [time, setTime] = useState("");
  const [fold, setFold] = useState(0);
  const instants = date ? easternInstants(pickerDay(date), time) : [];
  const today = new Date(businessDay() + "T12:00:00");
  const [note, setNote] = useState("");
  const [error, setError] = useState("");
  const save = useServerFn(logLeadActivity);
  const queryClient = useQueryClient();
  const mutation = useMutation({
    mutationFn: async (activity: ActivityInput) => {
      const result = await save({ data: { orgId, leadId, activity } });
      if (!result?.ok) throw new Error("Could not save activity");
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["lead", orgId, leadId] });
      setNote("");
      setOutcome("none");
      setWhenMode("now");
      setOpen(false);
      setError("");
      void queryClient.invalidateQueries({ queryKey: ["dashboard", orgId] });
    },
  });

  return (
    <>
      <Dialog
        open={open}
        onOpenChange={(value) => {
          if (mutation.isPending) return;
          if (value) {
            setError("");
            mutation.reset();
          }
          setOpen(value);
        }}
      >
        <DialogTrigger asChild>
          <Button size="sm" variant="outline" className="min-h-11">
            Log activity
          </Button>
        </DialogTrigger>
        <DialogContent className="max-h-[calc(100dvh-1.5rem)] overflow-y-auto motion-reduce:animate-none sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Log activity</DialogTitle>
            <DialogDescription>Record a call, text, or visit.</DialogDescription>
          </DialogHeader>
          <form
            className="space-y-3"
            aria-busy={mutation.isPending}
            onSubmit={(event) => {
              event.preventDefault();
              if (mutation.isPending) return;
              let occurredAt: string | undefined;
              if (whenMode === "past") {
                if (!date || !/^\d{2}:\d{2}$/.test(time)) {
                  setError("Choose a date and time");
                  return;
                }
                const happened = instants[fold] ?? instants[0];
                if (!happened) {
                  setError("That time does not exist in Massachusetts. Choose another time.");
                  return;
                }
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
                    setDate(new Date(businessDay(now) + "T12:00:00"));
                    setTime(businessTime(now));
                    setFold(
                      now.getTime() >=
                        (easternInstants(businessDay(now), businessTime(now))[1]?.getTime() ??
                          Infinity)
                        ? 1
                        : 0,
                    );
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
                        onSelect={(value) => {
                          setDate(value);
                          setFold(0);
                        }}
                        today={today}
                        defaultMonth={date ?? today}
                        disabled={{ after: today }}
                        className="pointer-events-auto"
                      />
                    </PopoverContent>
                  </Popover>
                  <Input
                    type="time"
                    aria-label="Activity time"
                    value={time}
                    disabled={mutation.isPending}
                    onChange={(event) => {
                      setTime(event.target.value);
                      setFold(0);
                    }}
                  />
                  {instants.length === 2 && (
                    <label className="col-span-2 text-sm">
                      This hour occurs twice in Massachusetts.
                      <select
                        className="field mt-1"
                        value={fold}
                        disabled={mutation.isPending}
                        onChange={(event) => setFold(Number(event.target.value))}
                      >
                        <option value={0}>First occurrence (before clocks turn back)</option>
                        <option value={1}>Second occurrence (after clocks turn back)</option>
                      </select>
                    </label>
                  )}
                </div>
              ) : null}
            </div>
            {error ? (
              <p id="activity-error" role="alert" className="text-sm text-destructive">
                {error}
              </p>
            ) : null}
            <LeadSaveFeedback
              error
              message={
                mutation.isError
                  ? userErrorMessage(mutation.error, "Couldn’t save activity. Try again.")
                  : undefined
              }
            />
            <div className="flex justify-end">
              <Button type="submit" size="sm" className="min-h-11" disabled={mutation.isPending}>
                <PendingLabel pending={mutation.isPending} label="Saving…">
                  {mutation.isError ? "Try again" : "Save activity"}
                </PendingLabel>
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
      <LeadSaveFeedback message={mutation.isSuccess ? "Activity logged" : undefined} />
    </>
  );
}
