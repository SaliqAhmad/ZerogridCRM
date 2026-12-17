import { useEffect, useRef, type HTMLAttributes } from "react";
import { createHoldSelection } from "@/lib/hold-selection";

const mobile = () => window.matchMedia("(max-width: 639px)").matches;
const isControl = (target: EventTarget | null) =>
  target instanceof Element &&
  Boolean(
    target.closest(
      'input,button:not([data-selection-target]),[role="button"],a[href^="tel:"],a[href^="mailto:"]',
    ),
  );

export function useHoldSelection(
  selected: string[],
  onChange: (ids: string[]) => void,
  enabled: boolean,
) {
  const latest = useRef({ selected, onChange, enabled });
  useEffect(() => {
    latest.current = { selected, onChange, enabled };
  }, [selected, onChange, enabled]);
  const gesture = useRef<ReturnType<typeof createHoldSelection> | null>(null);
  if (!gesture.current)
    gesture.current = createHoldSelection((id) => {
      const { selected, onChange, enabled } = latest.current;
      if (enabled)
        onChange(
          selected.includes(id) ? selected.filter((value) => value !== id) : [...selected, id],
        );
    });
  useEffect(() => () => gesture.current?.cancel(), []);
  return (id: string): HTMLAttributes<HTMLTableRowElement> => ({
    tabIndex: enabled ? 0 : undefined,
    "aria-selected": enabled ? selected.includes(id) : undefined,
    onKeyDown(event) {
      if (enabled && mobile() && event.key === " " && event.target === event.currentTarget) {
        event.preventDefault();
        onChange(
          selected.includes(id) ? selected.filter((value) => value !== id) : [...selected, id],
        );
      }
    },
    onPointerDown(event) {
      if (!enabled || !mobile() || event.pointerType === "mouse" || isControl(event.target)) return;
      gesture.current!.start(id, event.clientX, event.clientY);
    },
    onPointerMove(event) {
      gesture.current!.move(event.clientX, event.clientY);
    },
    onPointerUp() {
      gesture.current!.cancel();
    },
    onPointerCancel() {
      gesture.current!.cancel();
    },
    onContextMenu(event) {
      if (enabled && mobile() && !isControl(event.target)) event.preventDefault();
    },
    onClickCapture(event) {
      if (!enabled || !mobile()) return;
      if (gesture.current!.consumeClick(id)) {
        event.preventDefault();
        event.stopPropagation();
      } else if (selected.length && !isControl(event.target)) {
        event.preventDefault();
        event.stopPropagation();
        onChange(
          selected.includes(id) ? selected.filter((value) => value !== id) : [...selected, id],
        );
      }
    },
  });
}
