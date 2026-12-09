import { Blend, CircleHelp, Cylinder, Droplet, Flame, Fuel, Zap } from "lucide-react";
import type { CSSProperties } from "react";
import { FUEL_STYLES, type ParcelFuel } from "@/lib/parcel-fuel";
import { cn } from "@/lib/utils";

const fuelIcons = {
  gas: Flame,
  oil: Droplet,
  electricity: Zap,
  propane: Cylinder,
  other: Fuel,
  mixed: Blend,
  unknown: CircleHelp,
} satisfies Record<ParcelFuel, typeof Flame>;

export function FuelIcon({
  fuel,
  className,
  style,
}: {
  fuel: ParcelFuel;
  className?: string;
  style?: CSSProperties | undefined;
}) {
  const Icon = fuelIcons[fuel];
  return (
    <Icon
      aria-hidden="true"
      fill={fuel === "unknown" ? "none" : "currentColor"}
      strokeWidth={1.75}
      className={cn("size-3.5 shrink-0", className)}
      style={style ?? (fuel !== "unknown" ? { color: FUEL_STYLES[fuel].color } : undefined)}
    />
  );
}
