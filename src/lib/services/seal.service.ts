import { ConflictError, ValidationError } from "@/lib/domain/errors";
import { DEVICES_CHANGED, type ChatDevice, type ChatKeys } from "@/lib/e2ee/chat-keys";
import { isEnvelope, type Envelope } from "@/lib/e2ee/message-crypto";
import type { DbClient } from "@/lib/infra/postgres/client";

const MAX_ENVELOPE = 64 * 1024;

/** The switch. Off unless the server is told otherwise. */
export const e2eeSwitchedOn = () => process.env.E2EE_MESSAGES === "true";

/** The server's side of encrypted chats. It can't read them; it makes sure nothing readable gets in. */
export class SealService {
  constructor(
    private readonly db: DbClient,
    private readonly userId: string,
    private readonly switchedOn = e2eeSwitchedOn(),
  ) {}

  /** Only one-to-one chats I'm in; others are left out. */
  async keysFor(chatIds: string[]): Promise<Record<string, ChatKeys>> {
    const rows = await this.db<(Partial<ChatDevice> & { chat: string; member: string; sealed: boolean })[]>`
      SELECT m.conversation_id AS chat, m.user_id AS member, k.id, k.user_id, k.device_id, k.signing_key, k.agreement_key, k.signature,
             EXISTS (SELECT 1 FROM public.messages x WHERE x.conversation_id = c.id AND x.e2ee_envelope IS NOT NULL) AS sealed,
             -- A browser unused for two months has most likely lost its keys.
             COALESCE(d.revoked_at IS NULL AND d.last_seen_at > now() - interval '60 days'
               AND NOT EXISTS (SELECT 1 FROM public.device_keys n WHERE n.device_id = k.device_id AND n.created_at > k.created_at), false) AS active
        FROM public.conversations c
        JOIN public.conversation_members me ON me.conversation_id = c.id AND me.user_id = ${this.userId}
        JOIN public.conversation_members m ON m.conversation_id = c.id
        LEFT JOIN public.device_keys k ON k.user_id = m.user_id
        LEFT JOIN public.devices d ON d.id = k.device_id
       WHERE c.id = ANY(${chatIds}) AND c.kind = 'direct'`;
    const chats: Record<string, ChatKeys> = {};
    for (const id of new Set(rows.map((r) => r.chat))) {
      const here = rows.filter((r) => r.chat === id);
      const ready = [...new Set(here.map((r) => r.member))].every((who) => here.some((r) => r.member === who && r.active));
      chats[id] = {
        // Once a chat has encrypted messages it never goes back, even if someone's devices are gone.
        on: this.switchedOn && (ready || here[0].sealed),
        devices: here.flatMap(({ chat: _chat, member: _member, sealed: _sealed, ...device }) => (device.id ? [device as ChatDevice] : [])),
      };
    }
    return chats;
  }

  /** Before anything is written to a chat. */
  async check(chatId: string, text: string, envelope: unknown): Promise<Envelope | null> {
    const chat = (await this.keysFor([chatId]))[chatId];
    if (envelope == null) {
      // An app from before encryption, or something going round it.
      if (chat?.on && text !== "") throw new ValidationError("This chat is encrypted. Update Ghostline to write in it.");
      return null;
    }
    if (!chat) throw new ValidationError("Only one-to-one chats can be encrypted");
    if (text !== "") throw new ValidationError("An encrypted message can't also have readable text");
    if (!isEnvelope(envelope) || JSON.stringify(envelope).length > MAX_ENVELOPE) throw new ValidationError("Malformed encrypted message");
    const active = chat.devices.filter((d) => d.active);
    const known = new Set(chat.devices.map((d) => d.id));
    if (!active.some((d) => d.id === envelope.from && d.user_id === this.userId)) throw new ConflictError(DEVICES_CHANGED);
    if (!active.every((d) => Object.hasOwn(envelope.to, d.id)) || !Object.keys(envelope.to).every((id) => known.has(id))) {
      throw new ConflictError(DEVICES_CHANGED);
    }
    return envelope;
  }

  /** Copying text is the sender's device's job once either end is encrypted. */
  async refuseServerForward(messageIds: string[], chatIds: string[]): Promise<void> {
    const [{ sealed }] = await this.db<{ sealed: boolean }[]>`
      SELECT EXISTS (SELECT 1 FROM public.messages WHERE id = ANY(${messageIds}) AND e2ee_envelope IS NOT NULL) AS sealed`;
    if (sealed || Object.values(await this.keysFor(chatIds)).some((c) => c.on)) {
      throw new ValidationError("Encrypted messages are forwarded from your device. Update Ghostline.");
    }
  }
}
