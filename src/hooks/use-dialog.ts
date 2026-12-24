import { useEffect, useRef } from "react";

const FOCUSABLE =
  'a[href],button:not([disabled]),input:not([disabled]),textarea:not([disabled]),select:not([disabled]),[tabindex]:not([tabindex="-1"])';

/** Open dialogs, innermost last: only the top one reacts to the keyboard. */
const stack: symbol[] = [];

/**
 * Keyboard behaviour for a popup that is mounted only while open: Escape closes it,
 * Tab stays inside, and focus returns to where it was. Spread the result on the outer element.
 */
export function useDialog(onClose: () => void) {
  const ref = useRef<HTMLDivElement>(null);
  const close = useRef(onClose);
  close.current = onClose;

  useEffect(() => {
    const id = Symbol();
    const previous = document.activeElement as HTMLElement | null;
    stack.push(id);
    if (!ref.current?.contains(document.activeElement)) ref.current?.focus({ preventScroll: true });

    const onKey = (e: KeyboardEvent) => {
      if (stack[stack.length - 1] !== id) return;
      if (e.key === "Escape") {
        // Page-level Escape handlers would otherwise close what's underneath as well.
        e.stopPropagation();
        close.current();
      } else if (e.key === "Tab") {
        const items = [...(ref.current?.querySelectorAll<HTMLElement>(FOCUSABLE) ?? [])].filter(
          (el) => el.offsetParent !== null,
        );
        if (items.length === 0) return e.preventDefault();
        const active = document.activeElement;
        const edge = e.shiftKey ? items[0] : items[items.length - 1];
        if (active === edge || active === ref.current || !ref.current?.contains(active)) {
          e.preventDefault();
          (e.shiftKey ? items[items.length - 1] : items[0]).focus();
        }
      }
    };
    document.addEventListener("keydown", onKey, true);
    return () => {
      document.removeEventListener("keydown", onKey, true);
      stack.splice(stack.indexOf(id), 1);
      previous?.focus?.({ preventScroll: true });
    };
  }, []);

  return { ref, role: "dialog", "aria-modal": true, tabIndex: -1 } as const;
}
