import { createHmac } from "node:crypto";
import { getPostgresClient } from "@/lib/infra/postgres/client";
import type { CallEvent, SignalPayload } from "@/lib/ports/signaling";

/**
 * Tells people's devices that something changed, so they can load it. Data lives in Neon, which
 * browsers can't listen to, so the server posts a small signal through Supabase after each change.
 * Signals carry ids only, never content: the device still has to ask the server, which checks access.
 */
export type LiveChange = {
  kind: "message" | "removed" | "cleared" | "receipts" | "reactions" | "pins" | "conversation" | "friendships" | "presence";
  conversation_id?: string;
  message_id?: string;
  /** For presence: who, and whether they're here. */
  user_id?: string;
  online?: boolean;
};
type Signal = { to: string; change: LiveChange };

/** With the Supabase driver, browsers hear about changes from the database itself. */
const active = () => process.env.DATA_REPOSITORY_DRIVER?.toLowerCase() === "neon" && Boolean(process.env.DATABASE_URL);

/**
 * Where one person's devices listen. Anyone who knows the address can listen too, so it's derived
 * from a server secret and only ever given to that person.
 */
export const liveTopic = (userId: string) => privateTopic("live", userId);
/** The same, for calls. Its own address, because calls are listened to on every page. */
export const callTopic = (userId: string) => privateTopic("calls", userId);

function privateTopic(use: "live" | "calls", userId: string): string | null {
  if (!active()) return null;
  return `${use}:${createHmac("sha256", process.env.DATABASE_URL!).update(`${use}:${userId}`).digest("hex")}`;
}

async function broadcast(messages: { topic: string | null; event: string; payload: object }[]) {
  const res = await fetch(`${process.env.SUPABASE_URL}/realtime/v1/api/broadcast`, {
    method: "POST",
    headers: { apikey: process.env.SUPABASE_PUBLISHABLE_KEY!, "Content-Type": "application/json" },
    body: JSON.stringify({ messages }),
    signal: AbortSignal.timeout(3_000),
  });
  if (!res.ok) throw new Error(`refused: ${res.status}`);
}

/** Throws when it can't be sent: unlike other signals, nothing is saved to catch up on. */
export async function sendToCaller(userId: string, event: CallEvent, payload: SignalPayload) {
  const topic = callTopic(userId);
  if (!topic) throw new Error("Calls need the Neon database");
  await broadcast([{ topic, event, payload }]);
}

/** Never throws: the change is already saved, and devices catch up when they next load. */
export async function sendSignals(signals: Signal[]): Promise<void> {
  if (!active() || signals.length === 0) return;
  try {
    await broadcast(signals.map(({ to, change }) => ({ topic: liveTopic(to), event: "change", payload: change })));
  } catch (err) {
    console.error("[Ghostline] live signal failed:", err);
  }
}

/** Everyone in these chats, the person making the change included: they may have other devices. */
export async function signalChats(conversationIds: string[], change: Omit<LiveChange, "conversation_id">) {
  if (!active()) return;
  await sendSignals(await inChats(conversationIds, change));
}

async function inChats(conversationIds: string[], change: Omit<LiveChange, "conversation_id">): Promise<Signal[]> {
  const rows = await getPostgresClient()<{ conversation_id: string; user_id: string }[]>`
    SELECT conversation_id, user_id FROM public.conversation_members WHERE conversation_id = ANY(${conversationIds})`;
  return rows.map((r) => ({ to: r.user_id, change: { ...change, conversation_id: r.conversation_id } }));
}

/** What the wrapped actions are given; each has some of these. */
type Target = {
  conversation_id?: string;
  conversation_ids?: string[];
  message_id?: string;
  friendship_id?: string;
  addressee_id?: string;
};

async function audience(kind: LiveChange["kind"], target: Target, meId: string): Promise<Signal[]> {
  const db = getPostgresClient();
  if (target.addressee_id) return [target.addressee_id, meId].map((to) => ({ to, change: { kind } }));
  if (target.friendship_id) {
    const rows = await db<{ requester_id: string; addressee_id: string }[]>`
      SELECT requester_id, addressee_id FROM public.friendships WHERE id = ${target.friendship_id}`;
    return rows.flatMap((r) => [r.requester_id, r.addressee_id]).map((to) => ({ to, change: { kind } }));
  }
  let ids = target.conversation_ids ?? (target.conversation_id ? [target.conversation_id] : []);
  if (ids.length === 0 && target.message_id) {
    const rows = await db<{ conversation_id: string }[]>`
      SELECT conversation_id FROM public.messages WHERE id = ${target.message_id}`;
    ids = rows.map((r) => r.conversation_id);
  }
  return ids.length > 0 ? inChats(ids, { kind, message_id: target.message_id }) : [];
}

/**
 * Wraps a server action so the people it concerns are told once it succeeds.
 * `before`: look up who that is first, for actions that remove the link (deleting, leaving).
 */
export function live<C extends { data: object; context: { userId: string } }, R>(
  kind: LiveChange["kind"],
  run: (ctx: C) => Promise<R>,
  { before = false } = {},
): (ctx: C) => Promise<R> {
  return async (ctx) => {
    const find = (extra: object = {}) =>
      active()
        ? audience(kind, { ...ctx.data, ...extra }, ctx.context.userId).catch((err): Signal[] => {
            console.error("[Ghostline] live audience failed:", err);
            return [];
          })
        : [];
    const early = before ? await find() : null;
    const result = await run(ctx);
    // A new chat's id is only known now.
    const made = (result as { conversation_id?: string } | null)?.conversation_id;
    await sendSignals(early ?? (await find(made ? { conversation_id: made } : {})));
    return result;
  };
}
