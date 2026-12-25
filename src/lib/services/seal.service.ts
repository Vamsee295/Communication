import { ConflictError, ValidationError } from "@/lib/domain/errors";
import { DEVICES_CHANGED, keysIn, type ChatDevice, type KeysAnswer } from "@/lib/e2ee/chat-keys";
import { LOCKED_NAME, LOCKED_TYPE } from "@/lib/e2ee/file-crypto";
import { isEnvelope, type Envelope } from "@/lib/e2ee/message-crypto";
import type { DbClient } from "@/lib/infra/postgres/client";

/** Room for the longest message and a key for each device in a group of about a thousand devices. */
const MAX_ENVELOPE = 256 * 1024;

/** The switch. Off unless the server is told otherwise. */
export const e2eeSwitchedOn = () => process.env.E2EE_MESSAGES === "true";

export const isSealed = (envelope: unknown): envelope is Envelope => isEnvelope(envelope) && JSON.stringify(envelope).length <= MAX_ENVELOPE;

/** The server's side of encrypted chats. It can't read them; it makes sure nothing readable gets in. */
export class SealService {
  constructor(
    private readonly db: DbClient,
    private readonly userId: string,
    private readonly switchedOn = e2eeSwitchedOn(),
  ) {}

  /** Only chats I'm in; others are left out. */
  async keysFor(chatIds: string[]): Promise<KeysAnswer> {
    const chats = await this.db<{ id: string; members: string[]; writers: string[] }[]>`
      SELECT c.id,
             ARRAY(SELECT m.user_id::text FROM public.conversation_members m WHERE m.conversation_id = c.id) AS members,
             ARRAY(SELECT DISTINCT x.sender_id::text FROM public.messages x WHERE x.conversation_id = c.id AND x.e2ee_envelope IS NOT NULL) AS writers
        FROM public.conversations c
        JOIN public.conversation_members me ON me.conversation_id = c.id AND me.user_id = ${this.userId}
       WHERE c.id = ANY(${chatIds})`;
    const devices = await this.devicesOf([...new Set(chats.flatMap((c) => [...c.members, ...c.writers]))]);
    const reachable = new Set(devices.filter((d) => d.active).map((d) => d.user_id));
    return {
      devices,
      chats: Object.fromEntries(
        chats.map(({ id, members, writers }) => [
          id,
          {
            // Once a chat has encrypted messages it never goes back, even if someone's devices are gone.
            on: this.switchedOn && (writers.length > 0 || members.every((who) => reachable.has(who))),
            members,
            past: writers.filter((who) => !members.includes(who)),
          },
        ]),
      ),
    };
  }

  async devicesOf(people: string[]): Promise<ChatDevice[]> {
    if (people.length === 0) return [];
    const rows = await this.db<ChatDevice[]>`
      SELECT k.id, k.user_id, k.device_id, k.signing_key, k.agreement_key, k.signature,
             -- Read this way, it also works on a database that hasn't had scripts/e2ee-stage-3-6.sql yet.
             to_jsonb(k)->>'endorsed_by' AS endorsed_by, to_jsonb(k)->>'endorsement' AS endorsement,
             -- A recovery key is always in use. A browser unused for two months has most likely lost its keys.
             COALESCE((k.device_id = k.user_id OR (d.id IS NOT NULL AND d.revoked_at IS NULL AND d.last_seen_at > now() - interval '60 days'))
               AND NOT EXISTS (SELECT 1 FROM public.device_keys n WHERE n.device_id = k.device_id AND n.created_at > k.created_at), false) AS active
        FROM public.device_keys k
        LEFT JOIN public.devices d ON d.id = k.device_id
       WHERE k.user_id = ANY(${people})
       ORDER BY k.created_at`;
    return [...rows];
  }

  /** Before anything is written to a chat. `files`: it comes with some. */
  async check(chatId: string, text: string, envelope: unknown, files = false): Promise<Envelope | null> {
    if (envelope == null && !this.switchedOn) return null;
    const chat = keysIn(await this.keysFor([chatId]), chatId);
    if (envelope == null) {
      // An app from before encryption, or something going round it.
      if (chat?.on && (text !== "" || files)) throw new ValidationError("This chat is encrypted. Update Ghostline to write in it.");
      return null;
    }
    if (!chat) throw new ValidationError("You're not in this chat");
    if (text !== "") throw new ValidationError("An encrypted message can't also have readable text");
    if (!isSealed(envelope)) throw new ValidationError("Malformed encrypted message");
    const active = chat.devices.filter((d) => d.active);
    if (!active.some((d) => d.id === envelope.from && d.user_id === this.userId)) throw new ConflictError(DEVICES_CHANGED);
    // Exactly these: nobody left out, and no key for someone who has left or a device that's signed out.
    if (Object.keys(envelope.to).length !== active.length || !active.every((d) => Object.hasOwn(envelope.to, d.id))) {
      throw new ConflictError(DEVICES_CHANGED);
    }
    return envelope;
  }

  /** Before a file is uploaded: afterwards would be too late, we'd have it. */
  async checkFile(chatId: string, name: string, type: string): Promise<void> {
    if (!this.switchedOn || (name === LOCKED_NAME && type === LOCKED_TYPE)) return;
    if ((await this.keysFor([chatId])).chats[chatId]?.on) throw new ValidationError("This chat is encrypted. Update Ghostline to send files in it.");
  }

  /** With only the reader's own copies of the keys. In a big group, everyone's would be most of the download. */
  async forReader<T extends { e2ee_envelope?: Envelope | null }>(rows: T[]): Promise<T[]> {
    if (!rows.some((r) => r.e2ee_envelope)) return rows;
    const mine = await this.db<{ id: string }[]>`SELECT id FROM public.device_keys WHERE user_id = ${this.userId}`;
    return rows.map((row) => {
      const e = row.e2ee_envelope;
      if (!e) return row;
      return { ...row, e2ee_envelope: { ...e, to: Object.fromEntries(mine.flatMap(({ id }) => (e.to[id] ? [[id, e.to[id]]] : []))) } };
    });
  }

  /** Copying text is the sender's device's job once either end is encrypted. */
  async refuseServerForward(messageIds: string[], chatIds: string[]): Promise<void> {
    const [{ sealed }] = await this.db<{ sealed: boolean }[]>`
      SELECT EXISTS (SELECT 1 FROM public.messages WHERE id = ANY(${messageIds}) AND e2ee_envelope IS NOT NULL) AS sealed`;
    if (sealed || Object.values((await this.keysFor(chatIds)).chats).some((c) => c.on)) {
      throw new ValidationError("Encrypted messages are forwarded from your device. Update Ghostline.");
    }
  }
}
