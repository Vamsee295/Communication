import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { getPostgresClient } from "@/lib/infra/postgres/client";
import { requireNotFrozen } from "@/lib/infra/write-gate";
import { DEFAULTS, preferencesSchema } from "@/lib/preferences";
import { sharePresence } from "@/lib/realtime/presence";
import { PostgresPreferenceRepository } from "@/lib/repositories/postgres/postgres-preference-repository";
import { AccountService, requireFreshSignIn } from "@/lib/services/account.service";
import { SealService } from "@/lib/services/seal.service";
import type { Message } from "@/lib/domain/types";

const onNeon = () => process.env.DATA_REPOSITORY_DRIVER?.toLowerCase() === "neon";
const repo = () => new PostgresPreferenceRepository(getPostgresClient());

export const getPreferences = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => (onNeon() ? (await repo().of([context.userId]))(context.userId) : DEFAULTS));

export const savePreferences = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth, requireNotFrozen])
  .validator((data: unknown) => preferencesSchema.partial().strict().parse(data))
  .handler(async ({ data, context }) => {
    // While they're still allowed to know: those about to lose sight of me hear that I've gone.
    if (data.online_visibility) await sharePresence(context.userId, false, null).catch(() => {});
    return repo().save(context.userId, data);
  });

/** Everything but the messages, which come in pages below: encrypted ones are opened on the device. */
export const exportMyData = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => new AccountService(getPostgresClient(), context.userId).export());

export const listMyMessages = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) => z.object({ after: z.string().uuid().optional() }).parse(data))
  .handler(async ({ data, context }) => {
    const db = getPostgresClient();
    const rows = await db<Message[]>`
      SELECT id, conversation_id, sender_id, body, client_id, created_at::text, edited_at::text, deleted_at::text, reply_to_id, forwarded_from_id, is_vanish, e2ee_envelope
        FROM public.messages WHERE sender_id = ${context.userId} AND id > ${data.after ?? "00000000-0000-0000-0000-000000000000"}::uuid
       ORDER BY id LIMIT 500`;
    return new SealService(db, context.userId).forReader([...rows]);
  });

/** Whether the server is able to remove a sign-in. Without its key, an account would only half disappear. */
const canErase = () => Boolean(process.env.SUPABASE_SERVICE_ROLE_KEY);
export const canDeleteAccount = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(() => canErase());

export const deleteMyAccount = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth, requireNotFrozen])
  .handler(async ({ context }) => {
    if (!canErase()) throw new Error("Accounts can't be deleted here yet");
    requireFreshSignIn(context.claims as { amr?: unknown });
    await new AccountService(getPostgresClient(), context.userId).erase();
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { error } = await supabaseAdmin.auth.admin.deleteUser(context.userId);
    if (error) throw new Error("Your data is gone, but not your sign-in. Try once more.");
    return { ok: true as const };
  });
