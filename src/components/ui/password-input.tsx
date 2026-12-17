import { forwardRef, useState, type ComponentProps } from "react";
import { Eye, EyeOff } from "lucide-react";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

type PasswordProps = Omit<ComponentProps<"input">, "type"> & { confirmation?: boolean };

export const PasswordInput = forwardRef<HTMLInputElement, PasswordProps>(
  ({ className, confirmation, ...props }, ref) => {
    const [visible, setVisible] = useState(false);
    const action = visible ? "Hide" : "Show";
    const Icon = visible ? EyeOff : Eye;
    return (
      <div className="relative">
        <Input
          {...props}
          ref={ref}
          type={visible ? "text" : "password"}
          autoCapitalize="none"
          spellCheck={false}
          className={cn(className, "pr-12 [&::-ms-reveal]:hidden")}
        />
        <button
          type="button"
          aria-controls={props.id}
          aria-label={action + (confirmation ? " password confirmation" : " password")}
          disabled={props.disabled}
          onClick={() => setVisible((shown) => !shown)}
          className="absolute inset-y-0 right-0 flex w-11 items-center justify-center rounded-md text-muted-foreground hover:text-foreground focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring disabled:opacity-50"
        >
          <Icon aria-hidden="true" className="size-4" />
        </button>
      </div>
    );
  },
);
PasswordInput.displayName = "PasswordInput";
