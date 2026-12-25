import { NotFoundError, RateLimitError, ValidationError } from "@/lib/domain/errors";
import type { ChatDevice } from "@/lib/e2ee/chat-keys";
import { verifyDeviceKeys, verifyEndorsement } from "@/lib/e2ee/keys";
import type { KeyCopy } from "@/lib/e2ee/message-crypto";
import { SealService } from "@/lib/services/seal.service";
import type { DbClient } from "@/lib/infra/postgres/client";

export type MyKey = ChatDevice & { name: string | null; created_at: string };

/** Far more than anyone needs; stops the table being filled up. */
const NEW_KEYS_PER_DAY = 30;

/**
 * Keeps the public keys of people's devices. Rows are never changed or removed with a device: old messages
 * are checked against them. A browser that loses its keys makes new ones, and gets another row.
 */
export class DeviceKeyService {
  constructor(private readonly db: DbClient, private readonly userId: string) {}

  /** Returns the id that messages will know these keys by. The same keys always get the same id. */
  async register(keys: { device_id: string; signing_key: string; agreement_key: string; signature: string }): Promise<{ id: string }> {
    // A recovery key goes under my own id. Anything else must be a device I'm signed in on.
    if (keys.device_id !== this.userId) {
      const [device] = await this.db<{ id: string }[]>`
        SELECT id FROM public.devices WHERE id = ${keys.device_id} AND user_id = ${this.userId} AND revoked_at IS NULL`;
      if (!device) throw new NotFoundError("Device not found for this account");
    }
    if (!(await verifyDeviceKeys({ ...keys, user_id: this.userId }))) throw new ValidationError("These keys don't check out");

    const known = () => this.db<{ id: string }[]>`
      SELECT id FROM public.device_keys
       WHERE signing_key = ${keys.signing_key} AND agreement_key = ${keys.agreement_key}
         AND device_id = ${keys.device_id} AND user_id = ${this.userId}`;
    const [already] = await known();
    if (already) return already;

    const [{ n }] = await this.db<{ n: number }[]>`
      SELECT count(*)::int AS n FROM public.device_keys WHERE user_id = ${this.userId} AND created_at > now() - interval '1 day'`;
    if (n >= NEW_KEYS_PER_DAY) throw new RateLimitError("Too many new devices today");

    await this.db`
      INSERT INTO public.device_keys (user_id, device_id, signing_key, agreement_key, signature)
      VALUES (${this.userId}, ${keys.device_id}, ${keys.signing_key}, ${keys.agreement_key}, ${keys.signature})
      ON CONFLICT (signing_key) DO NOTHING`;
    const [saved] = await known();
    if (!saved) throw new ValidationError("These keys belong to another device");
    return saved;
  }

  /** All my keys, old ones too, with the names I know the devices by. */
  async mine(): Promise<MyKey[]> {
    const keys = await new SealService(this.db, this.userId).devicesOf([this.userId]);
    const about = await this.db<{ id: string; name: string | null; created_at: string }[]>`
      SELECT k.id, d.device_name AS name, k.created_at::text FROM public.device_keys k LEFT JOIN public.devices d ON d.id = k.device_id
       WHERE k.user_id = ${this.userId}`;
    const byId = new Map(about.map((a) => [a.id, a]));
    return keys.map((k) => ({ ...k, name: byId.get(k.id)?.name ?? null, created_at: byId.get(k.id)?.created_at ?? "" }));
  }

  /** Keeps what one of my keys said about another. Other people's devices check it for themselves. */
  async endorse(id: string, by: string, endorsement: string): Promise<void> {
    const keys = await this.mine();
    const [device, endorser] = [keys.find((k) => k.id === id), keys.find((k) => k.id === by)];
    if (!device || !endorser) throw new NotFoundError("Not one of your devices");
    if (!(await verifyEndorsement(endorser, device, endorsement))) throw new ValidationError("That doesn't check out");
    await this.db`UPDATE public.device_keys SET endorsed_by = ${by}, endorsement = ${endorsement} WHERE id = ${id} AND user_id = ${this.userId}`;
  }

  /** Messages in my chats that `mine` can open and `target` can't: only what it takes to copy the key. */
  async missing(mine: string, target: string, after?: string) {
    const rows = await this.db<{ id: string; sig: string; eph: string; kc: string; copy: KeyCopy }[]>`
      SELECT m.id, e2ee_envelope->>'sig' AS sig, e2ee_envelope->>'eph' AS eph, e2ee_envelope->>'kc' AS kc, e2ee_envelope->'to'->${mine}::text AS copy
        FROM public.messages m
        JOIN public.conversation_members c ON c.conversation_id = m.conversation_id AND c.user_id = ${this.userId}
       WHERE e2ee_envelope IS NOT NULL
         AND jsonb_exists(e2ee_envelope->'to', ${mine}) AND NOT jsonb_exists(e2ee_envelope->'to', ${target})
         AND (SELECT count(*) FROM public.device_keys k WHERE k.id::text IN (${mine}, ${target}) AND k.user_id = ${this.userId}) = 2
         AND m.id > ${after ?? "00000000-0000-0000-0000-000000000000"}::uuid
       ORDER BY m.id LIMIT 200`;
    return [...rows];
  }

  /** Only adds, only for my own keys, and only to the message as it was read: it may have been edited since. */
  async addCopies(target: string, copies: { message_id: string; sig: string; copy: KeyCopy }[]): Promise<string[]> {
    const rows = await this.db<{ conversation_id: string }[]>`
      UPDATE public.messages m
         SET e2ee_envelope = jsonb_set(m.e2ee_envelope, ARRAY['to', ${target}::text], x.copy)
        FROM jsonb_to_recordset(${JSON.stringify(copies)}::text::jsonb) AS x(message_id uuid, sig text, copy jsonb),
             public.conversation_members c, public.device_keys k
       WHERE m.id = x.message_id AND m.e2ee_envelope->>'sig' = x.sig AND NOT jsonb_exists(m.e2ee_envelope->'to', ${target}::text)
         AND c.conversation_id = m.conversation_id AND c.user_id = ${this.userId}
         AND k.id::text = ${target}::text AND k.user_id = ${this.userId}
      RETURNING m.conversation_id`;
    return [...new Set(rows.map((r) => r.conversation_id))];
  }
}
