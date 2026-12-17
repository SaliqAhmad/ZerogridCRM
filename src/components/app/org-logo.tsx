import { useState } from "react";
import { Building2 } from "lucide-react";
import { cn } from "@/lib/utils";
/** Organization logo from storage, falling back to the default ZeroGrid logo or building icon. */
export function OrgLogo({
  url,
  name,
  className,
}: {
  url: string | null;
  name: string;
  className?: string;
}) {
  const [failed, setFailed] = useState(false);
  const [fallbackFailed, setFallbackFailed] = useState(false);

  if (url && !failed) {
    return (
      <img
        src={url}
        alt={`${name} logo`}
        onError={() => setFailed(true)}
        className={cn("shrink-0 rounded bg-transparent object-contain p-0.5", className)}
      />
    );
  }

  if (!fallbackFailed) {
    return (
      <img
        src="/icons/logo-dark.png"
        alt="ZeroGrid logo"
        onError={() => setFallbackFailed(true)}
        className={cn("shrink-0 rounded bg-transparent object-contain p-0.5", className)}
      />
    );
  }

  return (
    <span
      className={cn(
        "grid shrink-0 place-items-center rounded bg-sidebar-accent/50 text-sidebar-foreground",
        className,
      )}
    >
      <Building2 className="h-4 w-4 text-sidebar-foreground" />
    </span>
  );
}
