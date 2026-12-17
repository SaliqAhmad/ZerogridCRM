import * as React from "react";
import { mobileFormHeight, snapMobileForm } from "@/lib/mobile-form-drag";

export const MobileFormDragContext = React.createContext(false);
const media = "(max-width: 639px)";
const subscribe = (notify: () => void) => {
  const query = window.matchMedia(media);
  query.addEventListener("change", notify);
  return () => query.removeEventListener("change", notify);
};
const snapshot = () => window.matchMedia(media).matches;

export function useMobileFormDrag(forwarded: React.ForwardedRef<HTMLDivElement>, allowed = true) {
  const scoped = React.useContext(MobileFormDragContext);
  const mobile = React.useSyncExternalStore(subscribe, snapshot, () => false);
  const enabled = scoped && mobile && allowed;
  const element = React.useRef<HTMLDivElement | null>(null);
  const collapsed = React.useRef(0);
  const gesture = React.useRef<{ y: number; height: number; moved: boolean } | null>(null);
  const skipClick = React.useRef(false);
  const [expanded, setExpanded] = React.useState(false);
  const ref = React.useCallback(
    (node: HTMLDivElement | null) => {
      element.current = node;
      collapsed.current = 0;
      if (node) setExpanded(false);
      if (typeof forwarded === "function") forwarded(node);
      else if (forwarded) forwarded.current = node;
    },
    [forwarded],
  );
  const viewport = () => window.innerHeight;
  const collapsedHeight = () => {
    if (!collapsed.current)
      collapsed.current = Math.min(
        element.current?.getBoundingClientRect().height ?? viewport() * 0.65,
        viewport() * 0.65,
      );
    return collapsed.current;
  };
  const resize = (height: number) => {
    if (element.current) element.current.style.height = `${height}px`;
  };
  React.useEffect(() => {
    if (!enabled && element.current) {
      element.current.style.height = "";
      element.current.style.transition = "";
      collapsed.current = 0;
    }
  }, [enabled]);
  const toggle = () => {
    if (!element.current) return;
    const full = element.current.getBoundingClientRect().height < viewport() - 2;
    const reduced = collapsedHeight();
    resize(full ? viewport() : reduced);
    setExpanded(full);
  };
  const handle = enabled ? (
    <div
      role="button"
      tabIndex={0}
      aria-label={expanded ? "Reduce popup height" : "Expand popup to full screen"}
      aria-expanded={expanded}
      className="mobile-form-drag-handle"
      onPointerDown={(event) => {
        if (!element.current) return;
        collapsedHeight();
        skipClick.current = false;
        gesture.current = {
          y: event.clientY,
          height: element.current.getBoundingClientRect().height,
          moved: false,
        };
        element.current.style.transition = "none";
        element.current.setAttribute("data-mobile-dragging", "");
        event.currentTarget.setPointerCapture(event.pointerId);
      }}
      onPointerMove={(event) => {
        const start = gesture.current;
        if (!start) return;
        const movement = event.clientY - start.y;
        if (Math.abs(movement) > 4) start.moved = true;
        resize(mobileFormHeight(start.height, movement, viewport(), collapsedHeight()));
      }}
      onPointerUp={(event) => {
        const start = gesture.current;
        if (!start || !element.current) return;
        gesture.current = null;
        element.current.style.transition = "";
        element.current.removeAttribute("data-mobile-dragging");
        skipClick.current = start.moved;
        if (start.moved) {
          const height = snapMobileForm(
            element.current.getBoundingClientRect().height,
            viewport(),
            collapsedHeight(),
          );
          resize(height);
          setExpanded(height === viewport());
        }
        event.currentTarget.releasePointerCapture(event.pointerId);
      }}
      onPointerCancel={() => {
        gesture.current = null;
        if (element.current) {
          element.current.style.transition = "";
          element.current.removeAttribute("data-mobile-dragging");
        }
      }}
      onClick={() => {
        if (skipClick.current) skipClick.current = false;
        else toggle();
      }}
      onKeyDown={(event) => {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          toggle();
        }
      }}
    >
      <span aria-hidden="true" />
    </div>
  ) : null;
  return { ref, handle, enabled, expanded };
}
