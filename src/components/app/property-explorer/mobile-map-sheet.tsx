import { useMobileMapSheetSwipe } from "./mobile-map-sheet-motion";

export function MobileMapSheetHandle({
  label,
  onDismiss,
}: {
  label: string;
  onDismiss: () => void;
}) {
  const swipe = useMobileMapSheetSwipe(onDismiss);
  return (
    <button
      type="button"
      aria-label={label}
      className="map-sheet-handle flex h-7 shrink-0 touch-none items-center justify-center sm:hidden"
      {...swipe}
    >
      <span aria-hidden="true" className="h-1 w-9 rounded-full bg-muted-foreground/55" />
    </button>
  );
}
