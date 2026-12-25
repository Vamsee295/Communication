import { AuthorizationError } from "@/lib/domain/errors";
import { AttachmentService } from "@/lib/attachments";
import type { getPostgresClient } from "@/lib/infra/postgres/client";
import { PostgresPreferenceRepository } from "@/lib/repositories/postgres/postgres-preference-repository";

/** How long after typing a password it counts as proof for something that can't be undone. */
const FRESH_SECONDS = 5 * 60;

/** Being signed in isn't enough: someone could have picked up an unlocked phone. `amr` is Supabase's record of when they last proved who they are. */
export function requireFreshSignIn(claims: { amr?: unknown }, now = Date.now()) {
  const times = (Array.isArray(claims.amr) ? claims.amr : []).map((m: { timestamp?: number }) => Number(m?.timestamp) || 0);
  if (Math.max(0, ...times) < now / 1000 - FRESH_SECONDS) throw new AuthorizationError("Enter your password again");
}

export class AccountService {
  constructor(
    private readonly db: ReturnType<typeof getPostgresClient>,
    private readonly userId: string,
  ) {}

  /** Mine only. Other people appear by name, as I see them in the app; what they wrote is theirs. */
  async export() {
    const me = this.userId;
    const [[profile], friends, chats, devices, files, calls, prefs] = await Promise.all([
      this.db`SELECT username, display_name, bio, created_at::text FROM public.profiles WHERE id = ${me}`,
      this.db`SELECT p.username, p.display_name, f.status::text, (f.requester_id = ${me}) AS asked_by_me, f.created_at::text
                FROM public.friendships f JOIN public.profiles p ON p.id = CASE WHEN f.requester_id = ${me} THEN f.addressee_id ELSE f.requester_id END
               WHERE ${me} IN (f.requester_id, f.addressee_id) AND NOT (f.status = 'blocked' AND f.addressee_id = ${me})`,
      this.db`SELECT c.id, c.kind::text, c.title, m.role::text AS my_role, m.muted, m.archived,
                     ARRAY(SELECT coalesce(p.display_name, p.username, 'Unknown') FROM public.conversation_members x JOIN public.profiles p ON p.id = x.user_id WHERE x.conversation_id = c.id AND x.user_id <> ${me}) AS "with"
                FROM public.conversation_members m JOIN public.conversations c ON c.id = m.conversation_id WHERE m.user_id = ${me}`,
      this.db`SELECT device_name, platform, created_at::text, last_seen_at::text, revoked_at::text FROM public.devices WHERE user_id = ${me}`,
      this.db`SELECT conversation_id, original_filename, mime_type, file_size, created_at::text FROM public.attachments WHERE uploader_id = ${me} AND status = 'attached'`,
      this.db`SELECT conversation_id, call_type::text, status::text, (caller_id = ${me}) AS outgoing, created_at::text FROM public.calls WHERE ${me} IN (caller_id, callee_id)`,
      new PostgresPreferenceRepository(this.db).of([me]),
    ]);
    return { profile: { ...profile }, settings: prefs(me), friends: [...friends], chats: [...chats], devices: [...devices], files: [...files], calls: [...calls] };
  }

  /** For good. Everything of mine goes, and one-to-one chats with it; groups go on without me. */
  async erase(): Promise<void> {
    const me = this.userId;
    // Files kept outside the database first: afterwards nothing says where they are.
    const withFiles = await this.db<{ id: string }[]>`
      SELECT DISTINCT a.message_id AS id FROM public.attachments a
        JOIN public.conversations c ON c.id = a.conversation_id
       WHERE a.message_id IS NOT NULL
         AND (a.uploader_id = ${me} OR (c.kind = 'direct' AND EXISTS (SELECT 1 FROM public.conversation_members m WHERE m.conversation_id = c.id AND m.user_id = ${me})))`;
    const files = new AttachmentService(this.db, me);
    for (const { id } of withFiles) await files.cleanupForMessage(id);

    await this.db.begin(async (tx) => {
      const mine = await tx<{ id: string; kind: string; role: string }[]>`
        SELECT c.id, c.kind::text, m.role::text FROM public.conversation_members m JOIN public.conversations c ON c.id = m.conversation_id WHERE m.user_id = ${me}`;
      const over = mine.filter((c) => c.kind === "direct").map((c) => c.id);
      for (const { id } of mine.filter((c) => c.kind === "group")) {
        // Admins before members, longest there first.
        const [next] = await tx<{ user_id: string }[]>`
          SELECT user_id FROM public.conversation_members WHERE conversation_id = ${id} AND user_id <> ${me}
           ORDER BY (role::text = 'owner') DESC, (role::text = 'admin') DESC, joined_at LIMIT 1`;
        if (!next) over.push(id);
        else if (mine.find((c) => c.id === id)!.role === "owner")
          await tx`UPDATE public.conversation_members SET role = 'owner' WHERE conversation_id = ${id} AND user_id = ${next.user_id}`;
      }
      await tx`DELETE FROM public.calls WHERE ${me} IN (caller_id, callee_id)`;
      await tx`DELETE FROM public.attachments WHERE uploader_id = ${me} OR conversation_id = ANY(${over})`;
      await tx`DELETE FROM public.messages WHERE sender_id = ${me} OR conversation_id = ANY(${over})`;
      await tx`DELETE FROM public.conversations WHERE id = ANY(${over})`;
      await tx`DELETE FROM public.profiles WHERE id = ${me}`; // the rest hangs off this
    });
  }
}
