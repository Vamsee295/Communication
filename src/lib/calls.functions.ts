import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { requireNotFrozen } from "@/lib/infra/write-gate";
import type { AppSupabase } from "@/lib/infra/supabase/app-client";
import { createApp } from "@/lib/infra/create-app";
import { CALL_EVENTS } from "@/lib/ports/signaling";
import { isSealed } from "@/lib/services/seal.service";
import type { Envelope } from "@/lib/e2ee/message-crypto";
import { sendToCaller } from "@/lib/realtime/live-signal";
import type { Call, CallHistoryItem, CallPeer, CallStatus, CallType } from "@/lib/domain/types";

export type { CallType, CallStatus, CallPeer, CallHistoryItem };
export type CallRow = Call;

function app(context: { supabase: AppSupabase; userId: string }) {
  return createApp(context);
}

export const createCall = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth, requireNotFrozen])
  .validator((data: unknown) =>
    z
      .object({
        conversation_id: z.string().uuid(),
        callee_id: z.string().uuid(),
        call_type: z.enum(["voice", "video"]),
      })
      .parse(data),
  )
  .handler(async ({ data, context }): Promise<CallRow> => app(context).calls.create(data));

export const getCall = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) => z.object({ call_id: z.string().uuid() }).parse(data))
  .handler(async ({ data, context }) => app(context).calls.get(data.call_id));

/** Passes a call signal to the other person. Who it's from and who it's for come from the call, not the sender. */
export const sendCallSignal = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) =>
    z
      .object({
        call_id: z.string().uuid(),
        event: z.enum(CALL_EVENTS),
        sdp: z.object({ type: z.enum(["offer", "answer"]), sdp: z.string().max(100_000) }).optional(),
        candidate: z
          .object({
            candidate: z.string().max(2_000).optional(),
            sdpMid: z.string().max(100).nullish(),
            sdpMLineIndex: z.number().int().nullish(),
            usernameFragment: z.string().max(300).nullish(),
          })
          .optional(),
        reason: z.string().max(40).optional(),
        /** In an encrypted chat, instead of sdp and candidate. */
        envelope: z.custom<Envelope>(isSealed).optional(),
      })
      .parse(data),
  )
  .handler(async ({ data: { event, ...signal }, context }) => {
    const { to, ...about } = await app(context).calls.signal(signal.call_id, event);
    await sendToCaller(to, event, { ...signal, ...about, from: context.userId });
    return { ok: true };
  });

export const updateCallStatus = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth, requireNotFrozen])
  .validator((data: unknown) =>
    z
      .object({
        call_id: z.string().uuid(),
        status: z.enum(["ringing", "accepted", "declined", "missed", "ended", "failed"]),
        duration_seconds: z.number().int().min(0).optional(),
      })
      .parse(data),
  )
  .handler(async ({ data, context }) =>
    app(context).calls.updateStatus(data.call_id, data.status, data.duration_seconds),
  );

export const listCalls = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<CallHistoryItem[]> => app(context).calls.listHistory());

export const deleteCallFromHistory = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth, requireNotFrozen])
  .validator((data: unknown) => z.object({ call_id: z.string().uuid() }).parse(data))
  .handler(async ({ data, context }) => app(context).calls.deleteFromHistory(data.call_id));

export const deleteCallsFromHistory = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth, requireNotFrozen])
  .validator((data: unknown) =>
    z.object({ call_ids: z.array(z.string().uuid()).min(1).max(500) }).parse(data)
  )
  .handler(async ({ data, context }) => app(context).calls.deleteManyFromHistory(data.call_ids));

export const clearCallHistory = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth, requireNotFrozen])
  .handler(async ({ context }) => app(context).calls.clearHistory());
