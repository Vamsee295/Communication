import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import {
  getConversation,
  listMyMessageReceipts,
  listMyStarIds,
  listReactions,
  markRead,
  type ConversationSummary,
  type MessageRow,
} from "@/lib/chat.functions";
import { getMessagesByIds, listMessages, listPins } from "@/lib/sealed-messages";
import { useEvent } from "@/hooks/use-event";
import { combineReceipts } from "@/lib/receipts";
import {
  compareMessagesChronologically,
  dedupeMessages,
  oldestMessage,
  sortMessagesChronologically,
} from "@/lib/domain/message-ordering";

const PAGE = 50;
type ConversationDetails = Awaited<ReturnType<typeof getConversation>>;

/** A message on screen. `pending` and `failed` only exist before the server has it. */
export type ShownMessage = MessageRow & { pending?: boolean; failed?: boolean };

/**
 * Everything about the messages in one chat: loading them page by page, the ones still being sent,
 * and what's attached to them (receipts, reactions, stars, pins). Knows nothing about the screen.
 */
export function useMessages({
  conversationId,
  meId,
  vanishing,
  readStateKnown,
}: {
  conversationId: string;
  meId: string | undefined;
  /** Vanish-mode messages, which only live in memory. */
  vanishing: MessageRow[];
  /** False until we know where I'd stopped reading; marking the chat read would erase it. */
  readStateKnown: boolean;
}) {
  const qc = useQueryClient();
  const fetchMessages = useServerFn(listMessages);
  const fetchByIds = useServerFn(getMessagesByIds);
  const fetchReceipts = useServerFn(listMyMessageReceipts);
  const fetchReactions = useServerFn(listReactions);
  const fetchPins = useServerFn(listPins);
  const fetchStarIds = useServerFn(listMyStarIds);
  const doMarkRead = useServerFn(markRead);
  const forChat = { data: { conversation_id: conversationId } };

  // ── Pages ──────────────────────────────────────────────────────────────────
  // The cache is newest first, as the server sends it.

  /** Oldest message of the unbroken run we hold. A jump can fetch older ones, leaving a gap between. */
  const olderCursor = useRef<string | null>(null);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [hasOlder, setHasOlder] = useState(true);

  const query = useQuery({
    queryKey: ["messages", conversationId],
    queryFn: async () => {
      const newest = await fetchMessages({ data: { conversation_id: conversationId, limit: PAGE } });
      const first = oldestMessage(newest);
      if (!first) return newest;
      olderCursor.current ??= first.created_at;
      // Keep older pages already loaded; a refresh only replaces the newest page.
      const older = (qc.getQueryData<MessageRow[]>(["messages", conversationId]) ?? []).filter(
        (m) => compareMessagesChronologically(m, first) < 0,
      );
      return dedupeMessages([...newest, ...older]);
    },
  });

  const merge = useCallback(
    (rows: MessageRow[]) =>
      qc.setQueryData<MessageRow[]>(["messages", conversationId], (existing) =>
        dedupeMessages([...(existing ?? []), ...rows]).sort((a, b) => compareMessagesChronologically(b, a)),
      ),
    [qc, conversationId],
  );

  const loadOlder = useEvent(async () => {
    if (loadingOlder || !hasOlder || !olderCursor.current) return;
    setLoadingOlder(true);
    try {
      const older = await fetchMessages({
        data: { conversation_id: conversationId, before: olderCursor.current, limit: PAGE },
      });
      if (older.length < PAGE) setHasOlder(false);
      if (older.length > 0) {
        olderCursor.current = oldestMessage(older)?.created_at ?? olderCursor.current;
        merge(older);
      }
    } catch (err) {
      console.error("[Ghostline] Failed to load older messages", err);
    } finally {
      setLoadingOlder(false);
    }
  });

  /** Brings in a message that isn't loaded yet. False if it no longer exists. */
  const fetchOne = useCallback(
    async (id: string) => {
      const rows = await fetchByIds({ data: { ids: [id] } });
      if (rows.length === 0) return false;
      merge(rows);
      return true;
    },
    [fetchByIds, merge],
  );

  // ── Being sent, being removed ──────────────────────────────────────────────
  const [outbox, setOutbox] = useState<ShownMessage[]>([]);
  const [leavingIds, setLeavingIds] = useState<Set<string>>(new Set());
  const [goneIds, setGoneIds] = useState<Set<string>>(new Set());

  /** Collapses a message, then drops it. */
  const forget = useCallback(
    (id: string) => {
      setLeavingIds((s) => new Set(s).add(id));
      setTimeout(() => {
        setGoneIds((s) => new Set(s).add(id));
        setLeavingIds((s) => {
          const next = new Set(s);
          next.delete(id);
          return next;
        });
        qc.invalidateQueries({ queryKey: ["messages", conversationId] });
        qc.invalidateQueries({ queryKey: ["conversations"] });
      }, 260);
    },
    [conversationId, qc],
  );

  /** What's on screen, oldest first. */
  const list = useMemo<ShownMessage[]>(() => {
    const server = (query.data ?? []).filter((m) => !goneIds.has(m.id));
    const arrived = new Set(server.map((m) => m.client_id).filter(Boolean));
    const sending = outbox.filter((m) => !arrived.has(m.client_id));
    return sortMessagesChronologically([...server, ...sending, ...vanishing]);
  }, [query.data, outbox, goneIds, vanishing]);

  // ── Replied-to messages that aren't loaded ─────────────────────────────────
  const [previews, setPreviews] = useState<Map<string, MessageRow>>(new Map());
  const byId = useMemo(() => {
    const map = new Map<string, MessageRow>(previews);
    for (const m of list) map.set(m.id, m);
    return map;
  }, [list, previews]);

  useEffect(() => {
    const missing = new Set<string>();
    for (const m of list) if (m.reply_to_id && !byId.has(m.reply_to_id)) missing.add(m.reply_to_id);
    if (missing.size === 0) return;
    fetchByIds({ data: { ids: [...missing] } })
      .then((rows) => setPreviews((prev) => new Map([...prev, ...rows.map((r) => [r.id, r] as const)])))
      .catch(() => {});
  }, [list, byId, fetchByIds]);

  // ── Attached to messages ───────────────────────────────────────────────────
  const receipts = useQuery({ queryKey: ["receipts", conversationId], queryFn: () => fetchReceipts(forChat) });
  const reactions = useQuery({
    queryKey: ["reactions", conversationId],
    queryFn: () => fetchReactions(forChat),
    staleTime: 15_000,
  });
  const stars = useQuery({
    queryKey: ["stars-in-conv", conversationId],
    queryFn: () => fetchStarIds(forChat),
    staleTime: 30_000,
  });
  const pins = useQuery({
    queryKey: ["pins", conversationId],
    queryFn: () => fetchPins(forChat),
    staleTime: 30_000,
  });

  const receiptOf = useMemo(() => combineReceipts(receipts.data ?? []), [receipts.data]);
  const reactionsOf = useMemo(() => {
    const map = new Map<string, { emoji: string; count: number; mine: boolean }[]>();
    for (const r of reactions.data ?? []) {
      const all = map.get(r.message_id) ?? [];
      const same = all.find((x) => x.emoji === r.emoji);
      if (same) {
        same.count += 1;
        same.mine ||= r.user_id === meId;
      } else {
        all.push({ emoji: r.emoji, count: 1, mine: r.user_id === meId });
      }
      map.set(r.message_id, all);
    }
    return map;
  }, [reactions.data, meId]);
  const starredIds = useMemo(() => new Set(stars.data ?? []), [stars.data]);
  const pinnedIds = useMemo(() => new Set((pins.data?.pins ?? []).map((p) => p.message_id)), [pins.data]);

  // ── Reading the chat marks it read ─────────────────────────────────────────
  const count = list.length;
  const newestAt = list[count - 1]?.created_at;
  useEffect(() => {
    if (!readStateKnown) return;
    qc.setQueryData<ConversationSummary[]>(["conversations"], (old) =>
      old?.map((c) => (c.id === conversationId ? { ...c, unread: 0 } : c)),
    );
    const at = newestAt && !isNaN(Date.parse(newestAt)) ? new Date(newestAt) : new Date();
    // Coming straight back shouldn't call these new again.
    qc.setQueryData<ConversationDetails>(["conversation", conversationId], (old) =>
      old?.my_flags ? { ...old, my_flags: { ...old.my_flags, last_read_at: at.toISOString() } } : old,
    );
    doMarkRead({ data: { conversation_id: conversationId, up_to_created_at: at.toISOString() } })
      .then(() => qc.invalidateQueries({ queryKey: ["conversations"] }))
      .catch((err) => console.error("[Ghostline] markRead error:", err));
    // Once per change in what's shown, not per edit to the newest message.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [count, readStateKnown, conversationId, doMarkRead, qc]);

  const { isPending: loading, isError: failed, isSuccess: ready, refetch: retry } = query;
  // One object per real change, so what's drawn from it can skip everything else.
  return useMemo(() => ({
    list,
    byId,
    status: { loading, failed, ready, retry },
    loadingOlder,
    loadOlder,
    fetchOne,
    leavingIds,
    forget,
    setOutbox,
    receiptOf,
    reactionsOf,
    reactionsLoaded: reactions.isSuccess,
    starredIds,
    pinnedIds,
    pins: pins.data?.pins ?? [],
    pinnedMessages: pins.data?.messages ?? [],
  }), [
    list, byId, loading, failed, ready, retry, loadingOlder, loadOlder, fetchOne, leavingIds, forget,
    receiptOf, reactionsOf, reactions.isSuccess, starredIds, pinnedIds, pins.data,
  ]);
}

export type Messages = ReturnType<typeof useMessages>;
