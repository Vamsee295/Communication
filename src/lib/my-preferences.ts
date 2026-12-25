/**
 * What I chose in Settings, for the whole app. Kept in Neon; a copy here makes the look right before the
 * server answers. Saves itself: a change shows at once, and goes back if it can't be saved.
 */
import { useSyncExternalStore } from "react";
import { setTheme } from "@/hooks/use-theme";
import { authService } from "@/lib/auth/session";
import { applyLook, LOOK_KEY } from "@/lib/look";
import { completed, DEFAULTS, type Preferences } from "@/lib/preferences";
import { getPreferences, savePreferences } from "@/lib/preferences.functions";

export type Saving = { is: "idle" | "saving" | "saved" } | { is: "failed"; why: string; retry: () => void };

let now: Preferences = DEFAULTS;
let saving: Saving = { is: "idle" };
let waiting = 0;
const listeners = new Set<() => void>();
const tell = () => listeners.forEach((l) => l());
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => void listeners.delete(l);
};

function use(next: Preferences) {
  now = next;
  localStorage.setItem(LOOK_KEY, JSON.stringify(next));
  applyLook(next);
  if (next.theme) setTheme(next.theme);
  tell();
}

if (typeof window !== "undefined") {
  try {
    now = completed(JSON.parse(localStorage.getItem(LOOK_KEY) ?? "null"));
  } catch {
    /* the defaults will do */
  }
  // The next person here starts with their own.
  authService.onAuthStateChange((event) => {
    if (event !== "SIGNED_OUT") return;
    localStorage.removeItem(LOOK_KEY);
    now = DEFAULTS;
    saving = { is: "idle" };
    applyLook(now);
    tell();
  });
}

export async function loadPreferences() {
  const theirs = completed(await getPreferences());
  if (waiting === 0) use(theirs);
}

export async function choose(patch: Partial<Preferences>): Promise<void> {
  const before = Object.fromEntries(Object.keys(patch).map((k) => [k, now[k as keyof Preferences]])) as Partial<Preferences>;
  waiting++;
  saving = { is: "saving" };
  use({ ...now, ...patch });
  try {
    const kept = completed(await savePreferences({ data: patch }));
    // With another change on its way, this answer is already out of date.
    if (--waiting > 0) return;
    saving = { is: "saved" };
    use({ ...kept });
  } catch (err) {
    waiting--;
    const why = err instanceof Error && err.message.length < 120 ? err.message : "Check your connection";
    saving = { is: "failed", why, retry: () => void choose(patch) };
    // Only what nobody has changed again since.
    const undo = Object.fromEntries(Object.entries(before).filter(([k]) => now[k as keyof Preferences] === patch[k as keyof Preferences]));
    use({ ...now, ...undo });
  }
}

export const myPreferences = () => now;
export const usePreferences = () => useSyncExternalStore(subscribe, () => now, () => DEFAULTS);
export const usePreference = <K extends keyof Preferences>(key: K): Preferences[K] => useSyncExternalStore(subscribe, () => now[key], () => DEFAULTS[key]);
export const useSaving = () => useSyncExternalStore(subscribe, () => saving, () => saving);
