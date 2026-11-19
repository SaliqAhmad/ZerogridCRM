import { useState } from "react";
import { CircleHelp } from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";

export function ContextualHelp({
  label,
  description,
  triggerText,
  triggerClassName,
}: {
  label: string;
  description: string;
  triggerText?: string;
  triggerClassName?: string;
}) {
  const [open, setOpen] = useState(false);
  const [tooltipOpen, setTooltipOpen] = useState(false);

  return (
    <TooltipProvider>
      <Popover open={open} onOpenChange={setOpen}>
        <Tooltip open={!open && tooltipOpen} onOpenChange={setTooltipOpen}>
          <TooltipTrigger asChild>
            <PopoverTrigger asChild>
              <button
                type="button"
                aria-label={triggerText ? `${triggerText}. About ${label}` : `About ${label}`}
                className={cn(
                  "inline-flex cursor-pointer items-center bg-transparent focus-visible:outline-2 focus-visible:outline-ring",
                  triggerText
                    ? "min-h-6 max-w-full rounded-sm text-left text-xs font-semibold underline decoration-dotted underline-offset-3 hover:decoration-solid"
                    : "size-11 shrink-0 justify-center rounded-full text-muted-foreground transition-colors hover:text-foreground focus-visible:text-foreground [@media(pointer:fine)]:size-7",
                  triggerClassName,
                )}
              >
                {triggerText ?? <CircleHelp className="size-4" aria-hidden="true" />}
              </button>
            </PopoverTrigger>
          </TooltipTrigger>
          <TooltipContent
            side="bottom"
            sideOffset={6}
            className="max-w-60 border bg-popover text-left leading-relaxed text-popover-foreground shadow-md"
          >
            {description}
          </TooltipContent>
        </Tooltip>
        <PopoverContent aria-label={label} className="text-left text-sm leading-relaxed">
          {description}
        </PopoverContent>
      </Popover>
    </TooltipProvider>
  );
}
