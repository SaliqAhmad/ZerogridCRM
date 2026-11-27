import { cloneElement, isValidElement, useId, type ReactNode, type ReactElement } from "react";
import { Button } from "@/components/ui/button";
import { Minus, Plus } from "lucide-react";

export function Field({
  label,
  children,
  error,
}: {
  label: string;
  children: ReactNode;
  error?: string | undefined;
}) {
  const id = useId();
  const control = isValidElement(children)
    ? cloneElement(children as ReactElement<Record<string, unknown>>, {
        "aria-invalid": Boolean(error),
        "aria-describedby": error ? id : undefined,
      })
    : children;
  return (
    <label className="grid min-w-0 gap-2 text-sm font-medium">
      <span>{label}</span>
      {control}
      {error && (
        <span id={id} className="text-xs font-normal text-destructive">
          {error}
        </span>
      )}
    </label>
  );
}

export function Quantity({
  value,
  onChange,
  name,
}: {
  value: number;
  onChange: (v: number) => void;
  name: string;
}) {
  return (
    <div className="inline-flex h-9 shrink-0 items-center rounded-md border bg-card">
      <Button
        variant="ghost"
        size="icon"
        className="h-8 w-8"
        title={`Decrease ${name}`}
        aria-label={`Decrease ${name}`}
        disabled={value <= 1}
        onClick={() => onChange(Math.max(1, value - 1))}
      >
        <Minus className="size-3.5" />
      </Button>
      <input
        aria-label={`${name} quantity`}
        className="w-10 bg-transparent text-center text-sm outline-none"
        type="number"
        min={1}
        value={value}
        onChange={(e) => onChange(Math.max(1, Number(e.target.value) || 1))}
      />
      <Button
        variant="ghost"
        size="icon"
        className="h-8 w-8"
        title={`Increase ${name}`}
        aria-label={`Increase ${name}`}
        onClick={() => onChange(value + 1)}
      >
        <Plus className="size-3.5" />
      </Button>
    </div>
  );
}
