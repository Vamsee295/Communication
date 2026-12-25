import { getPostgresClient, type DbClient } from "@/lib/infra/postgres/client";
import { allows } from "@/lib/preferences";
import { sendSignals } from "@/lib/realtime/live-signal";
import { PostgresPreferenceRepository } from "@/lib/repositories/postgres/postgres-preference-repository";

/**
 * Tells the people I allow that I'm here (or leaving), and returns who's here of those who allow me.
 * Looked up every time, so changing a setting, ending a friendship or blocking someone takes effect at once.
 * ponytail: "here" means seen in the last minute, so someone who has just left can look online that long.
 */
export async function sharePresence(meId: string, online: boolean, chatId: string | null, db: DbClient = getPostgresClient()) {
  await db`UPDATE public.profiles SET last_seen = now() WHERE id = ${meId}`;
  const here = await db<{ id: string; friend: boolean; in_chat: boolean }[]>`
    WITH known AS (
      SELECT CASE WHEN requester_id = ${meId} THEN addressee_id ELSE requester_id END AS id, status::text
        FROM public.friendships WHERE ${meId} IN (requester_id, addressee_id)
    ), near AS (
      SELECT id FROM known WHERE status = 'accepted'
      UNION
      SELECT o.user_id FROM public.conversation_members m
        JOIN public.conversation_members o ON o.conversation_id = m.conversation_id AND o.user_id <> ${meId}
       WHERE m.user_id = ${meId}
    )
    SELECT p.id, EXISTS (SELECT 1 FROM known k WHERE k.id = p.id AND k.status = 'accepted') AS friend,
           EXISTS (SELECT 1 FROM public.conversation_members t WHERE t.conversation_id = ${chatId}::uuid AND t.user_id = p.id)
       AND EXISTS (SELECT 1 FROM public.conversation_members m WHERE m.conversation_id = ${chatId}::uuid AND m.user_id = ${meId}) AS in_chat
      FROM near JOIN public.profiles p ON p.id = near.id
     WHERE p.last_seen > now() - interval '1 minute'
       AND NOT EXISTS (SELECT 1 FROM known k WHERE k.id = p.id AND k.status = 'blocked')`;
  const prefs = await new PostgresPreferenceRepository(db).of([meId, ...here.map((p) => p.id)]);
  // Which chat I have open is only for people who are in it.
  await sendSignals(
    here
      .filter((p) => allows(prefs(meId).online_visibility, p.friend))
      .map((p) => ({
        to: p.id,
        change: { kind: "presence", user_id: meId, online, conversation_id: online && p.in_chat && chatId ? chatId : undefined },
      })),
  );
  return { online: here.filter((p) => allows(prefs(p.id).online_visibility, p.friend)).map((p) => p.id) };
}
