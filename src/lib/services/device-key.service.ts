import { NotFoundError, RateLimitError, ValidationError } from "@/lib/domain/errors";
import { verifyDeviceKeys } from "@/lib/e2ee/keys";
import type { DbClient } from "@/lib/infra/postgres/client";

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
    const [device] = await this.db<{ id: string }[]>`
      SELECT id FROM public.devices WHERE id = ${keys.device_id} AND user_id = ${this.userId} AND revoked_at IS NULL`;
    if (!device) throw new NotFoundError("Device not found for this account");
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
}
