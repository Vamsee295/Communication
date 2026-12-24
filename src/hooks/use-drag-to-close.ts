import { useCallback } from "react";
import { useEvent } from "@/hooks/use-event";

const EASE = "cubic-bezier(0.32, 0.72, 0, 1)";
/** Finger speed, in px per ms, that counts as a flick. */
const FLICK = 0.25;

export const prefersReducedMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/** Whether something under the finger should scroll instead. */
function wouldScroll(target: EventTarget | null, stop: HTMLElement, axis: "x" | "y"): boolean {
  for (let el = target as HTMLElement | null; el; el = el.parentElement) {
    if ((axis === "y" ? el.scrollTop : el.scrollLeft) > 0) return true;
    if (el === stop) return false;
  }
  return false;
}

/**
 * Lets a finger drag a panel away: right for side panels, down for sheets. It follows the finger, and
 * closes on a flick or once dragged a third of the way; otherwise it settles back.
 * Give the returned ref to the panel. The dimmed page must be the element right before it.
 */
export function useDragToClose(towards: "right" | "down" | null, onClose: () => void) {
  const close = useEvent(onClose);
  return useCallback(
    (panel: HTMLElement | null) => {
      if (!panel || !towards) return;
      const axis = towards === "right" ? "x" : "y";
      let from: { x: number; y: number; target: EventTarget | null } | null = null;
      let dragging = false;
      let moved = 0;
      /** Where the finger was over the last tenth of a second: a single step is too jumpy to judge by. */
      let trail: { at: number; moved: number }[] = [];
      let leaving: ReturnType<typeof setTimeout> | undefined;

      const size = () => (axis === "x" ? panel.offsetWidth : panel.offsetHeight);
      const dim = () => panel.previousElementSibling as HTMLElement | null;
      const place = (px: number, ms: number) => {
        const transition = ms ? `${ms}ms ${EASE}` : "none";
        panel.style.transition = ms ? `transform ${transition}` : "none";
        panel.style.transform = px ? (axis === "x" ? `translateX(${px}px)` : `translateY(${px}px)`) : "";
        const page = dim();
        if (!page) return;
        page.style.transition = ms ? `opacity ${transition}` : "none";
        page.style.opacity = px ? String(Math.max(0, 1 - px / size())) : "";
      };

      const start = (e: TouchEvent) => {
        from = null;
        if (leaving || e.touches.length > 1) return;
        // From tablets up, sheets are dialogs in the middle of the screen.
        if (towards === "down" && window.innerWidth >= 640) return;
        if ((e.target as Element).closest(":is(input, textarea):focus")) return; // moving the cursor, not the panel
        from = { x: e.touches[0].clientX, y: e.touches[0].clientY, target: e.target };
        trail = [{ at: e.timeStamp, moved: 0 }];
      };
      const move = (e: TouchEvent) => {
        if (!from) return;
        const dx = e.touches[0].clientX - from.x;
        const dy = e.touches[0].clientY - from.y;
        const [along, across] = axis === "x" ? [dx, Math.abs(dy)] : [dy, Math.abs(dx)];
        if (!dragging) {
          if (Math.max(Math.abs(along), across) < 8) return;
          // Any other direction, or a list that can still scroll, isn't ours for the rest of this touch.
          if (along <= across || !e.cancelable || wouldScroll(from.target, panel, axis)) {
            from = null;
            return;
          }
          dragging = true;
          panel.style.animation = "none"; // the entrance may still be running
        }
        e.preventDefault();
        moved = Math.max(0, along);
        // At least the one before, for when a busy phone reports few movements.
        trail = [...trail.filter((t, i) => i === trail.length - 1 || e.timeStamp - t.at < 100), { at: e.timeStamp, moved }];
        place(moved, 0);
      };
      const end = (e: TouchEvent) => {
        from = null;
        if (!dragging) return;
        dragging = false;
        // Speed up to the last movement. Holding still before letting go isn't a flick.
        const [first, last] = [trail[0], trail[trail.length - 1]];
        const flicked =
          e.timeStamp - last.at < 120 && last.at > first.at && (last.moved - first.moved) / (last.at - first.at) > FLICK;
        const goes = e.type === "touchend" && (flicked || moved > size() / 3);
        const ms = prefersReducedMotion() ? 0 : 220;
        place(goes ? size() : 0, ms);
        if (goes) leaving = setTimeout(close, ms);
      };

      panel.addEventListener("touchstart", start, { passive: true });
      panel.addEventListener("touchmove", move, { passive: false });
      panel.addEventListener("touchend", end);
      panel.addEventListener("touchcancel", end);
      return () => {
        clearTimeout(leaving);
        panel.removeEventListener("touchstart", start);
        panel.removeEventListener("touchmove", move);
        panel.removeEventListener("touchend", end);
        panel.removeEventListener("touchcancel", end);
      };
    },
    [towards, close],
  );
}
