import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { supabase } from "@/integrations/supabase/client";
import { myPreferences } from "@/lib/my-preferences";
import { announceTyping } from "@/lib/realtime/typing";
import { onMessageRemoved } from "@/hooks/use-live-inbox";
import { useVanishMode } from "@/hooks/use-vanish-mode";
import { finalizeVanishSession, type MessageRow } from "@/lib/chat.functions";
import { openVanishing, sealVanishing } from "@/lib/sealed-messages";

const VANISH_AFTER_MS = 30_000;
const TYPING_FADES_MS = 3_500;

/**
 * The live connection for one chat: shows who is typing, and carries vanish-mode messages, which go
 * straight between devices and are never saved.
 * What others change arrives through `useLiveInbox`. The database listeners here only ever fire when
 * the data is in Supabase (DATA_REPOSITORY_DRIVER=supabase), not in Neon.
 */
export function useLiveUpdates({
  conversationId,
  meId,
  myName,
  onRemoved,
}: {
  conversationId: string;
  meId: string | undefined;
  myName: string;
  /** A message was deleted, here or on another device. */
  onRemoved: (id: string) => void;
}) {
  const qc = useQueryClient();
  const endVanish = useServerFn(finalizeVanishSession);
  const channel = useRef<ReturnType<typeof supabase.channel> | null>(null);
  const [ready, setReady] = useState(false);
  const [typing, setTyping] = useState<Map<string, { name: string; at: number }>>(new Map());
  const [vanishing, setVanishing] = useState<MessageRow[]>([]);

  const vanish = useVanishMode(
    conversationId,
    () => setVanishing([]),
    () => channel.current,
  );

  // Read through refs, so a new callback doesn't drop and reopen the connection.
  const removed = useRef(onRemoved);
  removed.current = onRemoved;
  const remoteVanish = useRef(vanish.handleRemoteVanishEvent);
  remoteVanish.current = vanish.handleRemoteVanishEvent;

  useEffect(() => {
    if (!meId) return;
    const refresh = (...keys: string[]) => {
      for (const key of keys) {
        qc.invalidateQueries({ queryKey: key === "conversations" ? [key] : [key, conversationId] });
      }
    };
    // Receipts and reactions arrive in bursts, for every chat: refresh once per burst.
    const timers = new Map<string, ReturnType<typeof setTimeout>>();
    const refreshSoon = (key: string) => {
      clearTimeout(timers.get(key));
      timers.set(key, setTimeout(() => refresh(key), 150));
    };
    const here = `conversation_id=eq.${conversationId}`;
    const on = (event: "*" | "INSERT" | "UPDATE" | "DELETE", table: string, filter?: string) =>
      ({ event, schema: "public", table, ...(filter ? { filter } : {}) }) as { event: "*"; schema: string; table: string };

    const live = supabase
      .channel(`chat:conv:${conversationId}`, { config: { presence: { key: meId }, broadcast: { self: false } } })
      .on("postgres_changes", on("INSERT", "messages", here), () => refresh("messages", "conversations"))
      .on("postgres_changes", on("UPDATE", "messages", here), () => refresh("messages"))
      .on("postgres_changes", on("DELETE", "messages", here), (p) => {
        const id = (p.old as { id?: string }).id;
        if (id) removed.current(id);
      })
      .on("postgres_changes", on("INSERT", "message_hidden", `user_id=eq.${meId}`), (p) => {
        const id = (p.new as { message_id?: string }).message_id;
        if (id) removed.current(id);
      })
      .on("postgres_changes", on("*", "message_receipts"), () => refreshSoon("receipts"))
      .on("postgres_changes", on("*", "message_reactions"), () => refreshSoon("reactions"))
      .on("postgres_changes", on("*", "pinned_messages", here), () => refresh("pins"))
      .on("postgres_changes", on("UPDATE", "conversations", `id=eq.${conversationId}`), (p) => {
        if ((p.new as { disappearing_messages_enabled?: boolean }).disappearing_messages_enabled === false) {
          qc.setQueryData<MessageRow[]>(["messages", conversationId], (old) => old?.filter((m) => !m.is_vanish));
          refresh("messages");
        }
        refresh("conversation");
      })
      .on("postgres_changes", on("*", "conversation_members", here), () => refresh("conversation", "conversations"))
      .on("postgres_changes", on("*", "group_permissions", here), () => refresh("group-permissions", "conversation"))
      .on("postgres_changes", on("*", "member_restrictions", here), () => refresh("member-restrictions", "conversation"))
      .on("broadcast", { event: "typing" }, ({ payload }) => {
        const { user_id, name, typing: active } = payload as { user_id?: string; name?: string; typing?: boolean };
        if (!user_id || user_id === meId) return;
        setTyping((prev) => {
          const next = new Map(prev);
          if (active === false) next.delete(user_id);
          else next.set(user_id, { name: name || "Someone", at: Date.now() });
          return next;
        });
      })
      .on("broadcast", { event: "ephemeral_message" }, ({ payload }) => {
        if (!payload || (payload as MessageRow).sender_id === meId) return;
        void openVanishing(payload as MessageRow, conversationId).then((m) => {
          if (!m || channel.current !== live) return;
          setVanishing((prev) =>
            prev.some((x) => x.id === m.id) ? prev : [...prev, { ...m, expires_at: m.expires_at || Date.now() + VANISH_AFTER_MS }],
          );
        });
      })
      .on("broadcast", { event: "vanish_mode_started" }, () => remoteVanish.current(true))
      .on("broadcast", { event: "vanish_mode_ended" }, () => remoteVanish.current(false))
      .subscribe(async (status) => {
        if (status !== "SUBSCRIBED") return;
        await live.track({ user_id: meId, at: Date.now() });
        setReady(true);
      });

    channel.current = live;
    return () => {
      timers.forEach(clearTimeout);
      channel.current = null;
      setReady(false);
      void supabase.removeChannel(live);
    };
  }, [conversationId, meId, qc]);

  useEffect(
    () => onMessageRemoved((chat, id) => chat === conversationId && removed.current(id)),
    [conversationId],
  );

  // Leaving the chat ends its vanish session.
  useEffect(
    () => () => {
      endVanish({ data: { conversation_id: conversationId } }).catch(console.error);
    },
    [conversationId, endVanish],
  );

  // Vanish messages go when their time is up.
  const anyVanishing = vanishing.length > 0;
  useEffect(() => {
    if (!anyVanishing) return;
    const timer = setInterval(() => {
      const now = Date.now();
      setVanishing((prev) => {
        const left = prev.filter((m) => now <= (m.expires_at ?? 0));
        return left.length === prev.length ? prev : left;
      });
    }, 1000);
    return () => clearInterval(timer);
  }, [anyVanishing]);

  // Someone who goes quiet has stopped typing, even if their "stopped" never arrives.
  const anyTyping = typing.size > 0;
  useEffect(() => {
    if (!anyTyping) return;
    const timer = setInterval(() => {
      const now = Date.now();
      setTyping((prev) => {
        const left = [...prev].filter(([, t]) => now - t.at <= TYPING_FADES_MS);
        return left.length === prev.size ? prev : new Map(left);
      });
    }, 1000);
    return () => clearInterval(timer);
  }, [anyTyping]);

  const lastTypingAt = useRef(0);
  const tellTyping = useCallback(
    (active = true) => {
      // Never leaves this device when switched off, so there's nothing to hide.
      if (!channel.current || !ready || !meId || !myPreferences().typing_indicator) return;
      const now = Date.now();
      if (active && now - lastTypingAt.current < 1500) return;
      lastTypingAt.current = now;
      void channel.current.send({
        type: "broadcast",
        event: "typing",
        payload: { user_id: meId, name: myName, typing: active },
      });
      announceTyping(conversationId, meId, active);
    },
    [ready, conversationId, meId, myName],
  );

  /** Sends straight to the other devices in the chat. Never touches the server. Throws if it can't be locked. */
  const sendVanishing = useCallback(async (m: MessageRow) => {
    const message = { ...m, ephemeral: true, expires_at: Date.now() + VANISH_AFTER_MS };
    const payload = await sealVanishing(message);
    void channel.current?.send({ type: "broadcast", event: "ephemeral_message", payload });
    setVanishing((prev) => [...prev, message]);
  }, []);

  const typingNames = useMemo(() => [...typing.values()].map((t) => t.name), [typing]);

  return {
    typingNames,
    tellTyping,
    vanishing,
    sendVanishing,
    vanishActive: vanish.vanishActive,
    toggleVanish: () => (vanish.vanishActive ? vanish.exitVanishMode() : vanish.enterVanishMode()),
    vanishGesture: vanish.touchHandlers,
  };
}
