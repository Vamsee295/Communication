import { useSyncExternalStore } from "react";

const key = (conversationId: string) => `ghostline:draft:${conversationId}`;
const listeners = new Set<() => void>();

export function readDraft(conversationId: string): string {
  try {
    return localStorage.getItem(key(conversationId)) ?? "";
  } catch {
    return "";
  }
}

export function saveDraft(conversationId: string, text: string) {
  try {
    if (text.trim()) localStorage.setItem(key(conversationId), text);
    else localStorage.removeItem(key(conversationId));
  } catch {
    // Private browsing: the draft just isn't kept.
  }
  listeners.forEach((l) => l());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  window.addEventListener("storage", listener); // other tabs
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", listener);
  };
}

/** What's written but not sent in a chat, kept up to date. */
export function useDraft(conversationId: string): string {
  return useSyncExternalStore(subscribe, () => readDraft(conversationId), () => "");
}
