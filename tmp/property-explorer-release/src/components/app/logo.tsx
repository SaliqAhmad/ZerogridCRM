import { cn } from "@/lib/utils";

/** ZeroGrid brand logo. Automatically adapts to light and dark surfaces and supports size scaling. */
export function ServnLogo({
  className,
  tone = "light",
  size = "md",
}: {
  className?: string;
  tone?: "light" | "dark";
  size?: "sm" | "md" | "lg" | "xl";
}) {
  const src = tone === "dark" ? "/icons/logo-cream.png" : "/icons/logo-dark.png";

  const imgSizeClass =
    size === "sm"
      ? "h-6 w-6"
      : size === "lg"
        ? "h-9 w-9"
        : size === "xl"
          ? "h-11 w-11"
          : "h-7 w-7";

  const textSizeClass =
    size === "sm"
      ? "text-base"
      : size === "lg"
        ? "text-2xl font-semibold"
        : size === "xl"
          ? "text-3xl font-semibold"
          : "text-lg font-medium";

  return (
    <span className={cn("inline-flex items-center gap-3", className)}>
      <img
        src={src}
        alt="ZeroGrid"
        className={cn("select-none object-contain", imgSizeClass)}
      />
      <span
        className={cn(
          "font-display tracking-tight",
          textSizeClass,
          tone === "dark" ? "text-sidebar-foreground" : "text-foreground",
        )}
      >
        ZeroGrid
      </span>
    </span>
  );
}
