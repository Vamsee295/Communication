import { useEffect } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { supabase } from "@/integrations/supabase/client";
import { getLiveTopic } from "@/lib/live.functions";
import { useEvent } from "@/hooks/use-event";
import { type MessageRow } from "@/lib/chat.functions";
import { listConversations } from "@/lib/sealed-messages";
import type { LiveChange } from "@/lib/realtime/live-signal";

/** What to load again for each kind of change. Per chat, except the lists. */
const PER_CHAT: Partial<Record<LiveChange["kind"], string[]>> = {
  message: ["messages"],
  removed: ["messages"],
  cleared: ["messages"],
  receipts: ["receipts"],
  reactions: ["reactions"],
  pins: ["pins"],
  conversation: ["conversation", "group-permissions", "member-restrictions"],
};
const CHANGES_LIST = new Set<LiveChange["kind"]>(["message", "removed", "cleared", "receipts", "conversation"]);
const AWAY_MS = 30_000;

const removedListeners = new Set<(conversationId: string, messageId: string) => void>();

/** Runs when a message is deleted, here or elsewhere. */
export function onMessageRemoved(listener: (conversationId: string, messageId: string) => void) {
  removedListeners.add(listener);
  return () => void removedListeners.delete(listener);
}

const presenceListeners = new Set<(change: LiveChange) => void>();

/** Runs when a friend comes, goes, or opens a chat. */
export function onPresence(listener: (change: LiveChange) => void) {
  presenceListeners.add(listener);
  return () => void presenceListeners.delete(listener);
}

/** Keeps the whole app up to date with what other people, and my other devices, do. */
export function useLiveInbox(meId: string) {
  const qc = useQueryClient();
  const fetchTopic = useServerFn(getLiveTopic);
  const fetchList = useEvent(useServerFn(listConversations));
  const topic = useQuery({
    queryKey: ["live-topic", meId],
    queryFn: () => fetchTopic(),
    staleTime: Infinity,
  }).data?.topic;

  useEffect(() => {
    if (!topic) return;
    const timers = new Map<string, ReturnType<typeof setTimeout>>();
    // Changes come in bursts, e.g. a receipt per message: load once for the lot.
    const reload = (queryKey: string[], ms: number) => {
      const id = queryKey.join();
      clearTimeout(timers.get(id));
      timers.set(
        id,
        setTimeout(() => {
          void qc.invalidateQueries({ queryKey });
          // The chat list loads even when it's off screen: that's what marks messages as delivered.
          if (id === "conversations" && !qc.getQueryCache().find({ queryKey })?.isActive()) {
            qc.fetchQuery({ queryKey, queryFn: () => fetchList() }).catch(() => {});
          }
        }, ms),
      );
    };
    const catchUp = () => {
      for (const key of new Set([...Object.values(PER_CHAT).flat(), "conversations", "friendships"])) reload([key], 0);
    };

    let joined = false;
    const channel = supabase
      .channel(topic, { config: { broadcast: { self: false } } })
      .on("broadcast", { event: "change" }, ({ payload }) => {
        const { kind, conversation_id: chat, message_id } = payload as LiveChange;
        if (kind === "presence") return presenceListeners.forEach((l) => l(payload as LiveChange));
        if (kind === "friendships") return reload(["friendships"], 50);
        if (CHANGES_LIST.has(kind)) reload(["conversations"], kind === "receipts" ? 400 : 50);
        if (!chat) return;
        if (kind === "cleared") qc.setQueryData<MessageRow[]>(["messages", chat], (old) => old && []);
        if (kind === "removed" && message_id) {
          qc.setQueryData<MessageRow[]>(["messages", chat], (old) => old?.filter((m) => m.id !== message_id));
          removedListeners.forEach((l) => l(chat, message_id));
        }
        for (const key of PER_CHAT[kind] ?? []) reload([key, chat], 50);
      })
      .subscribe((status) => {
        if (status !== "SUBSCRIBED") return;
        // Joining again means the connection dropped, and signals in between are lost.
        if (joined) catchUp();
        joined = true;
      });

    // Phones freeze a hidden page, connection and all, without telling it.
    let hiddenAt = 0;
    const onVisibility = () => {
      if (document.hidden) hiddenAt = Date.now();
      else if (hiddenAt && Date.now() - hiddenAt > AWAY_MS) catchUp();
    };
    document.addEventListener("visibilitychange", onVisibility);

    return () => {
      timers.forEach(clearTimeout);
      document.removeEventListener("visibilitychange", onVisibility);
      void supabase.removeChannel(channel);
    };
  }, [topic, qc, fetchList]);
}
