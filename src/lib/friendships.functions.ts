import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { requireNotFrozen } from "@/lib/infra/write-gate";
import type { AppSupabase } from "@/lib/infra/supabase/app-client";
import { createApp } from "@/lib/infra/create-app";
import { getPostgresClient } from "@/lib/infra/postgres/client";
import { notifyRequest } from "@/lib/push/push-dispatcher";
import { live } from "@/lib/realtime/live-signal";
import type { Friendship, FriendProfile } from "@/lib/domain/types";

export type { FriendProfile };
export type FriendshipRow = Friendship;

function app(context: { supabase: AppSupabase; userId: string }) {
  return createApp(context);
}

export const listFriendships = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => app(context).friendships.list());

export const sendFriendRequest = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth, requireNotFrozen])
  .validator((data: unknown) =>
    z.object({ addressee_id: z.string().uuid() }).parse(data),
  )
  .handler(live("friendships", async ({ data, context }) => {
    const request = await app(context).friendships.sendRequest(data.addressee_id);
    const isNew = request.status === "pending" && Date.now() - Date.parse(request.created_at) < 10_000;
    if (isNew && process.env.DATA_REPOSITORY_DRIVER?.toLowerCase() === "neon") await notifyRequest(getPostgresClient(), context.userId, data.addressee_id);
    return request;
  }));

export const respondToFriendRequest = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth, requireNotFrozen])
  .validator((data: unknown) =>
    z
      .object({
        friendship_id: z.string().uuid(),
        action: z.enum(["accept", "decline", "block"]),
      })
      .parse(data),
  )
  .handler(live("friendships", async ({ data, context }) =>
    app(context).friendships.respond(data.friendship_id, data.action)));

export const removeFriendship = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth, requireNotFrozen])
  .validator((data: unknown) => z.object({ friendship_id: z.string().uuid() }).parse(data))
  .handler(live("friendships", async ({ data, context }) => app(context).friendships.remove(data.friendship_id), { before: true }));
