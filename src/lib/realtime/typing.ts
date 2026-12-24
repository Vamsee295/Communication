import { useSyncExternalStore } from "react";
import { supabase } from "@/integrations/supabase/client";

/**
 * Who is typing where, for the chat list. Each chat has a small channel just for this: the list can't
 * share the open chat's own channel, because joining a channel twice breaks the first one.
 */
const FADES_MS = 3_500;
const NOBODY: readonly string[] = [];

const channels = new Map<string, ReturnType<typeof supabase.channel>>();
const typing = new Map<string, readonly string[]>();
const timers = new Map<string, ReturnType<typeof setTimeout>>();
const listeners = new Set<() => void>();

function set(conversationId: string, userId: string, active: boolean) {
  const id = `${conversationId}:${userId}`;
  clearTimeout(timers.get(id));
  timers.delete(id);
  // Someone who goes quiet has stopped, even if their "stopped" never arrives.
  if (active) timers.set(id, setTimeout(() => set(conversationId, userId, false), FADES_MS));

  const now = typing.get(conversationId) ?? NOBODY;
  if (now.includes(userId) === active) return;
  typing.set(conversationId, active ? [...now, userId] : now.filter((u) => u !== userId));
  listeners.forEach((l) => l());
}

/** Starts listening to these chats. Those already joined stay joined. */
export function listenForTyping(conversationIds: string[]) {
  for (const id of conversationIds) {
    if (channels.has(id)) continue;
    const channel = supabase
      .channel(`chat:typing:${id}`, { config: { broadcast: { self: false } } })
      .on("broadcast", { event: "typing" }, ({ payload }) => {
        const { user_id, typing: active } = (payload ?? {}) as { user_id?: string; typing?: boolean };
        if (user_id) set(id, user_id, active !== false);
      });
    channels.set(id, channel);
    channel.subscribe();
  }
}

export function stopListeningForTyping() {
  channels.forEach((c) => void supabase.removeChannel(c));
  channels.clear();
  timers.forEach(clearTimeout);
  timers.clear();
  typing.clear();
}

/** Tells the other people's chat lists. */
export function announceTyping(conversationId: string, userId: string, active: boolean) {
  const channel = channels.get(conversationId);
  if (channel?.state !== "joined") return; // otherwise each keystroke would become a web request
  void channel.send({ type: "broadcast", event: "typing", payload: { user_id: userId, typing: active } });
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

/** Ids of the people typing in a chat. Sent by their devices, so check they're members. */
export function useTyping(conversationId: string): readonly string[] {
  return useSyncExternalStore(subscribe, () => typing.get(conversationId) ?? NOBODY, () => NOBODY);
}
