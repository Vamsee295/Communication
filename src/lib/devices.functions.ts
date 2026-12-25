import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { requireNotFrozen } from "@/lib/infra/write-gate";
import type { AppSupabase } from "@/lib/infra/supabase/app-client";
import { createApp } from "@/lib/infra/create-app";
import { getPostgresClient } from "@/lib/infra/postgres/client";
import { sendSignals } from "@/lib/realtime/live-signal";
import { DeviceKeyService } from "@/lib/services/device-key.service";
import { e2eeSwitchedOn } from "@/lib/services/seal.service";

function app(context: { supabase: AppSupabase; userId: string }) {
  return createApp(context);
}

export const registerDevice = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth, requireNotFrozen])
  .validator((data: unknown) =>
    z
      .object({
        device_key: z.string().min(1).max(100),
        device_name: z.string().min(1).max(60),
        platform: z.string().min(1).max(20).default("web"),
        user_agent: z.string().max(500).optional(),
      })
      .parse(data),
  )
  .handler(async ({ data, context }) => app(context).devices.register(data));

const base64 = (bytes: number) => z.string().length(4 * Math.ceil(bytes / 3)).base64();

/** The public half of this device's keys. See docs/e2ee-plan.md. */
export const registerDeviceKeys = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth, requireNotFrozen])
  .validator((data: unknown) =>
    z
      .object({ device_id: z.string().uuid(), signing_key: base64(32), agreement_key: base64(32), signature: base64(64) })
      .strict() // nothing else, least of all a private key, may come along
      .parse(data),
  )
  .handler(async ({ data, context }) => new DeviceKeyService(getPostgresClient(), context.userId).register(data));

/** Whether messages are encrypted here at all, and all of my keys. */
export const getMyEncryption = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) =>
    e2eeSwitchedOn() ? { on: true, keys: await new DeviceKeyService(getPostgresClient(), context.userId).mine() } : { on: false, keys: [] },
  );

export const endorseDeviceKeys = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth, requireNotFrozen])
  .validator((data: unknown) => z.object({ id: z.string().uuid(), endorsed_by: z.string().uuid(), endorsement: base64(64) }).parse(data))
  .handler(async ({ data, context }) => {
    await new DeviceKeyService(getPostgresClient(), context.userId).endorse(data.id, data.endorsed_by, data.endorsement);
    return { ok: true as const };
  });

export const listMissingKeys = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) => z.object({ mine: z.string().uuid(), target: z.string().uuid(), after: z.string().uuid().optional() }).parse(data))
  .handler(({ data, context }) => new DeviceKeyService(getPostgresClient(), context.userId).missing(data.mine, data.target, data.after));

const keyCopy = z.tuple([base64(12), base64(48), base64(32)]);
export const saveKeyCopies = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth, requireNotFrozen])
  .validator((data: unknown) =>
    z
      .object({ target: z.string().uuid(), copies: z.array(z.object({ message_id: z.string().uuid(), sig: base64(64), copy: keyCopy })).min(1).max(200) })
      .parse(data),
  )
  .handler(async ({ data, context }) => {
    const chats = await new DeviceKeyService(getPostgresClient(), context.userId).addCopies(data.target, data.copies);
    // The device they're for can open these now.
    await sendSignals(chats.map((conversation_id) => ({ to: context.userId, change: { kind: "message", conversation_id } })));
    return { ok: true as const };
  });

export const listDevices = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => app(context).devices.list());

export const revokeDevice = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth, requireNotFrozen])
  .validator((data: unknown) => z.object({ device_id: z.string().uuid() }).parse(data))
  .handler(async ({ data, context }) => app(context).devices.revoke(data.device_id));

export const validateDeviceSession = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) =>
    z.object({ device_key: z.string().min(1).max(100) }).parse(data)
  )
  .handler(async ({ data, context }) => app(context).devices.validate(data.device_key));

export const deleteDevice = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth, requireNotFrozen])
  .validator((data: unknown) => z.object({ device_id: z.string().uuid() }).parse(data))
  .handler(async ({ data, context }) => app(context).devices.delete(data.device_id));

export const deleteDevices = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth, requireNotFrozen])
  .validator((data: unknown) =>
    z.object({ device_ids: z.array(z.string().uuid()).min(1).max(500) }).parse(data)
  )
  .handler(async ({ data, context }) => app(context).devices.deleteMany(data.device_ids));

export const clearRevokedDevices = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth, requireNotFrozen])
  .handler(async ({ context }) => app(context).devices.clearRevoked());
