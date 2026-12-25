import { getPostgresClient, type DbClient } from "@/lib/infra/postgres/client";
import { sendSignals } from "@/lib/realtime/live-signal";

/**
 * Tells my friends I'm here (or leaving), and returns which of them are. Only accepted friends, looked
 * up every time, so ending a friendship or blocking someone takes effect at once.
 * ponytail: "here" means seen in the last minute, so someone who has just left can look online that long.
 */
export async function sharePresence(meId: string, online: boolean, chatId: string | null, db: DbClient = getPostgresClient()) {
  await db`UPDATE public.profiles SET last_seen = now() WHERE id = ${meId}`;
  const here = await db<{ id: string; in_chat: boolean }[]>`
    SELECT p.id,
           EXISTS (SELECT 1 FROM public.conversation_members t WHERE t.conversation_id = ${chatId}::uuid AND t.user_id = p.id)
       AND EXISTS (SELECT 1 FROM public.conversation_members m WHERE m.conversation_id = ${chatId}::uuid AND m.user_id = ${meId}) AS in_chat
      FROM public.friendships f
      JOIN public.profiles p ON p.id = CASE WHEN f.requester_id = ${meId} THEN f.addressee_id ELSE f.requester_id END
     WHERE f.status = 'accepted' AND ${meId} IN (f.requester_id, f.addressee_id)
       AND p.last_seen > now() - interval '1 minute'`;
  // Which chat I have open is only for people who are in it.
  await sendSignals(
    here.map((f) => ({
      to: f.id,
      change: { kind: "presence", user_id: meId, online, conversation_id: online && f.in_chat && chatId ? chatId : undefined },
    })),
  );
  return { online: here.map((f) => f.id) };
}
