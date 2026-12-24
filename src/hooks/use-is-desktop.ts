import { useSyncExternalStore } from "react";

/** Same width as Tailwind's `lg`: where the list and the detail sit side by side. */
const query = () => window.matchMedia("(min-width: 1024px)");

export const isDesktop = () => typeof window !== "undefined" && query().matches;

function subscribe(listener: () => void) {
  const q = query();
  q.addEventListener("change", listener);
  return () => q.removeEventListener("change", listener);
}

/** For behaviour only. For looks, use `lg:`. */
export function useIsDesktop() {
  return useSyncExternalStore(subscribe, isDesktop, () => false);
}
