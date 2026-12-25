import type { DbClient } from "@/lib/infra/postgres/client";
import type { PostCommitConsumer } from "@/lib/events/post-commit-publisher";
import type { RealtimeDomainEvent } from "@/lib/realtime/contracts";
import { messagePreview } from "@/lib/message-preview";
import { isQuiet, type Preferences } from "@/lib/preferences";
import { PostgresPreferenceRepository } from "@/lib/repositories/postgres/postgres-preference-repository";
import { sendWebPushNotification, type WebPushNotificationPayload } from "@/lib/push/vapid-sender";

export type StoredPushSubscription = {
  id: string;
  user_id: string;
  endpoint: string;
  p256dh: string;
  auth: string;
};

/** To everyone's devices, as each of them wants it. `make` returns null for someone who doesn't want it at all. */
async function push(sql: DbClient, userIds: string[], make: (prefs: Preferences) => WebPushNotificationPayload | null): Promise<void> {
  const publicKey = process.env.VAPID_PUBLIC_KEY;
  const privateKey = process.env.VAPID_PRIVATE_KEY;
  const subject = process.env.VAPID_SUBJECT || "mailto:admin@ghostline.app";
  const subscriptions = await sql<StoredPushSubscription[]>`
    SELECT id, user_id, endpoint, p256dh, auth
      FROM public.push_subscriptions
     WHERE user_id = ANY(${userIds})
  `;
  if (!subscriptions.length || !publicKey || !privateKey) return;

  const prefs = await new PostgresPreferenceRepository(sql).of([...new Set(subscriptions.map((s) => s.user_id))]);
  await Promise.allSettled(
    subscriptions.map(async (sub) => {
      const wants = prefs(sub.user_id);
      const payload = isQuiet(wants) ? null : make(wants);
      if (!payload) return;
      const res = await sendWebPushNotification(
        { endpoint: sub.endpoint, p256dh: sub.p256dh, auth: sub.auth },
        wants.notify_sound ? payload : { ...payload, silent: true },
        { publicKey, privateKey, subject },
      );
      // Gone for good (404 or 410): stop trying.
      if (res.removeSubscription) {
        await sql`DELETE FROM public.push_subscriptions WHERE endpoint = ${sub.endpoint}`.catch((err) => console.error("[PUSH_CLEANUP_ERROR]", err));
      }
    }),
  );
}

const nameOf = async (sql: DbClient, id: string) => {
  const [p] = await sql<{ display_name: string | null; username: string | null }[]>`SELECT display_name, username FROM public.profiles WHERE id = ${id}`;
  return p?.display_name || p?.username || "Someone";
};

/** These two never throw: what they're about has already happened. */
export async function notifyRequest(sql: DbClient, fromId: string, toId: string) {
  try {
    const name = await nameOf(sql, fromId);
    await push(sql, [toId], (prefs) =>
      prefs.notify_requests
        ? { title: "Ghostline", body: prefs.notify_preview === "none" ? "New friend request" : `${name} wants to be friends`, notificationId: `request-${fromId}`, path: "/contacts" }
        : null,
    );
  } catch (err) {
    console.error("[PUSH_REQUEST_ERROR]", err);
  }
}

export async function notifyReaction(sql: DbClient, fromId: string, messageId: string, emoji: string) {
  try {
    const [m] = await sql<{ sender_id: string; conversation_id: string; muted: boolean }[]>`
      SELECT m.sender_id, m.conversation_id, c.muted FROM public.messages m
        JOIN public.conversation_members c ON c.conversation_id = m.conversation_id AND c.user_id = m.sender_id
       WHERE m.id = ${messageId}`;
    if (!m || m.muted || m.sender_id === fromId) return;
    const name = await nameOf(sql, fromId);
    await push(sql, [m.sender_id], (prefs) =>
      prefs.notify_reactions
        ? { title: "Ghostline", body: prefs.notify_preview === "none" ? "New reaction" : `${name} reacted ${emoji} to your message`, notificationId: `reaction-${messageId}`, conversationId: m.conversation_id }
        : null,
    );
  } catch (err) {
    console.error("[PUSH_REACTION_ERROR]", err);
  }
}

export class PushDispatcher implements PostCommitConsumer {
  constructor(private readonly db: DbClient | ((...args: unknown[]) => unknown)) {}

  async consume(event: RealtimeDomainEvent): Promise<void> {
    if (event.type !== "message.created") return;

    const { conversation_id, message, event_id } = event;
    const senderId = message.sender_id;

    try {
      const sql = this.db as unknown as DbClient;
      // 1. Fetch conversation members excluding sender, respecting mute status
      const members = await sql<{ user_id: string; muted: boolean }[]>`
        SELECT user_id, muted
        FROM public.conversation_members
        WHERE conversation_id = ${conversation_id}
          AND user_id != ${senderId}
      `;

      if (!members.length) return;

      // Filter out muted members
      let activeMemberIds = members.filter((m) => !m.muted).map((m) => m.user_id);
      if (!activeMemberIds.length) return;

      // Filter out blocked users
      const blocked = await sql<{ id: string }[]>`
        SELECT requester_id AS id FROM public.friendships
        WHERE addressee_id = ${senderId} AND status = 'blocked'
          AND requester_id = ANY(${activeMemberIds})
        UNION
        SELECT addressee_id AS id FROM public.friendships
        WHERE requester_id = ${senderId} AND status = 'blocked'
          AND addressee_id = ANY(${activeMemberIds})
      `;
      const blockedIds = new Set(blocked.map((b) => b.id));
      activeMemberIds = activeMemberIds.filter((id) => !blockedIds.has(id));

      if (!activeMemberIds.length) return;

      // Fetch metadata
      const senderRows = await sql<{ display_name: string | null; username: string | null }[]>`SELECT display_name, username FROM public.profiles WHERE id = ${senderId}`;
      const senderName = senderRows?.[0]?.display_name || senderRows?.[0]?.username || "Someone";

      const convRows = await sql<{ kind: string; title: string | null }[]>`SELECT kind, title FROM public.conversations WHERE id = ${conversation_id}`;
      const groupName = convRows?.[0]?.kind === "group" ? convRows?.[0]?.title || undefined : undefined;

      await push(sql, activeMemberIds, (prefs) => {
        if (!(convRows?.[0]?.kind === "group" ? prefs.notify_groups : prefs.notify_messages)) return null;
        const about = { notificationId: event_id, conversationId: conversation_id };
        if (prefs.notify_preview === "none") return { ...about, title: "Ghostline", body: "New message" };
        // Never the text of an encrypted one: we don't have it.
        const text = prefs.notify_preview === "full" && !message.e2ee_envelope ? messagePreview(message.body).slice(0, 140) : null;
        return {
          ...about,
          title: "New message",
          body: text ? (groupName ? `${senderName}: ${text}` : text) : groupName ? `${senderName} sent a message` : "New message in Ghostline",
          senderName,
          groupName,
        };
      });
    } catch (error) {
      console.error("[PUSH_DISPATCHER_ERROR]", error);
    }
  }
}
