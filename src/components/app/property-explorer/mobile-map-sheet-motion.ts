import {
  useEffect,
  useRef,
  type ButtonHTMLAttributes,
  useState,
  useSyncExternalStore,
  type AnimationEvent,
} from "react";

const phoneQuery = "(max-width: 639px)";
const isMobile = () => window.matchMedia(phoneQuery).matches;
const subscribe = (notify: () => void) => {
  const media = window.matchMedia(phoneQuery);
  media.addEventListener("change", notify);
  return () => media.removeEventListener("change", notify);
};

// Keep non-modal sheets mounted while their mobile exit animation finishes.
export function useMobileMapSheetPresence(open: boolean) {
  const mobile = useSyncExternalStore(subscribe, isMobile, () => false);
  const [retain, setRetain] = useState(open);

  useEffect(() => {
    if (open) {
      setRetain(true);
      return;
    }
    if (!retain) return;
    const duration =
      mobile && !window.matchMedia("(prefers-reduced-motion: reduce)").matches ? 220 : 0;
    const timeout = window.setTimeout(() => setRetain(false), duration);
    return () => window.clearTimeout(timeout);
  }, [open, mobile, retain]);

  return open || (mobile && retain);
}

export function finishMobileMapSheetMotion(event: AnimationEvent<HTMLElement>) {
  if (event.target !== event.currentTarget) return;
  const sheet = event.currentTarget;
  if (
    event.animationName === "mobile-map-sheet-in" ||
    event.animationName === "mobile-map-layer-in"
  )
    sheet.setAttribute("data-map-sheet-entered", "");
  if (event.animationName === "mobile-map-sheet-out") {
    sheet.removeAttribute("data-map-sheet-entered");
    sheet.style.removeProperty("--map-sheet-drag-y");
  }
}

type SheetSwipeHandlers = Pick<
  ButtonHTMLAttributes<HTMLButtonElement>,
  | "onPointerDown"
  | "onPointerMove"
  | "onPointerUp"
  | "onPointerCancel"
  | "onLostPointerCapture"
  | "onClick"
>;

// Attach to a handle or a dedicated sheet header, not to the scrollable content.
export function useMobileMapSheetSwipe(onDismiss: () => void): SheetSwipeHandlers {
  const gesture = useRef<{ pointerId: number; y: number; x: number; sheet: HTMLElement } | null>(
    null,
  );
  const preventClick = useRef(false);

  const finish = (pointerId: number, dismiss: boolean) => {
    const start = gesture.current;
    if (!start || start.pointerId !== pointerId) return;
    gesture.current = null;
    start.sheet.removeAttribute("data-map-sheet-dragging");
    if (dismiss) {
      const sheet = start.sheet;
      window.setTimeout(() => sheet.style.removeProperty("--map-sheet-drag-y"), 220);
      onDismiss();
    } else if (start.sheet.style.getPropertyValue("--map-sheet-drag-y")) {
      const sheet = start.sheet;
      sheet.setAttribute("data-map-sheet-settling", "");
      window.setTimeout(() => {
        if (sheet.hasAttribute("data-map-sheet-dragging")) return;
        sheet.removeAttribute("data-map-sheet-settling");
        sheet.style.removeProperty("--map-sheet-drag-y");
      }, 180);
    }
  };

  return {
    onPointerDown: (event) => {
      if (!event.isPrimary || event.button !== 0) return;
      const sheet = event.currentTarget.closest<HTMLElement>("[data-map-sheet]");
      if (!sheet) return;
      preventClick.current = false;
      gesture.current = { pointerId: event.pointerId, y: event.clientY, x: event.clientX, sheet };
      sheet.removeAttribute("data-map-sheet-settling");
      sheet.style.removeProperty("--map-sheet-drag-y");
      event.currentTarget.setPointerCapture(event.pointerId);
    },
    onPointerMove: (event) => {
      const start = gesture.current;
      if (!start || start.pointerId !== event.pointerId) return;
      const distance = event.clientY - start.y;
      if (Math.abs(distance) > 5 || Math.abs(event.clientX - start.x) > 5)
        preventClick.current = true;
      if (distance > 5 && distance > Math.abs(event.clientX - start.x)) {
        start.sheet.setAttribute("data-map-sheet-dragging", "");
        start.sheet.style.setProperty("--map-sheet-drag-y", `${distance}px`);
      } else {
        start.sheet.style.setProperty("--map-sheet-drag-y", "0px");
      }
    },
    onPointerUp: (event) => {
      const start = gesture.current;
      if (!start || start.pointerId !== event.pointerId) return;
      const distance = event.clientY - start.y;
      const threshold = Math.min(96, Math.max(56, start.sheet.offsetHeight * 0.2));
      const dismiss = distance >= threshold && distance > Math.abs(event.clientX - start.x) * 1.2;
      if (dismiss) preventClick.current = true;
      finish(event.pointerId, dismiss);
    },
    onPointerCancel: (event) => finish(event.pointerId, false),
    onLostPointerCapture: (event) => finish(event.pointerId, false),
    onClick: (event) => {
      if (event.detail === 0 || !preventClick.current) onDismiss();
      preventClick.current = false;
    },
  };
}
