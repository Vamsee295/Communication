/**
 * The one door between the screens and the server for anything with message text in it. Same names and
 * shapes as the server functions: messages are locked on the way out and opened on the way in, so the rest
 * of the app only ever sees text. Import these, not the ones in chat.functions.
 *
 * What the server says is not trusted: whether a chat is encrypted is remembered here, and a message that
 * can't be checked is shown as such, never as text.
 */
import * as server from "@/lib/chat.functions";
import { authService } from "@/lib/auth/session";
import { getDeviceKey } from "@/lib/device-key";
import type { ConversationSummary, GlobalSearchHit, Message } from "@/lib/domain/types";
import { loadDeviceKeys } from "@/lib/e2ee/key-store";
import { toBase64, verifyDeviceKeys, type DeviceKeys } from "@/lib/e2ee/keys";
import { decryptMessage, DecryptError, encryptMessage, type Envelope, type MessageContext } from "@/lib/e2ee/message-crypto";
import { DEVICES_CHANGED, type ChatKeys } from "@/lib/e2ee/chat-keys";

const WHY: Record<DecryptError["reason"] | "no_keys", string> = {
  not_for_this_device: "This message was sent before this device joined",
  unknown_sender: "This message couldn't be checked, so it's hidden",
  bad_signature: "This message was changed on the way, so it's hidden",
  corrupt: "This message couldn't be opened",
  malformed: "This message couldn't be opened",
  no_keys: "This browser can't open encrypted messages",
};

// ── This device ──────────────────────────────────────────────────────────────

type Mine = { userId: string; signingKey: string; keys: DeviceKeys };
let mine: { id: string; ready: Promise<Mine> } | null = null;

async function me(): Promise<Mine> {
  const userId = (await authService.getSession()).data.session?.user.id;
  if (!userId) throw new Error("Not signed in");
  const deviceKey = getDeviceKey(userId);
  const id = `${userId}:${deviceKey}`;
  if (mine?.id !== id) {
    // Someone else has signed in, or this browser became a new device: nothing opened before is theirs.
    chats.clear();
    opened.clear();
    const ready = loadDeviceKeys(userId, deviceKey).then(async (keys) => ({
      userId,
      keys,
      signingKey: toBase64(new Uint8Array(await crypto.subtle.exportKey("raw", keys.signing.publicKey))),
    }));
    mine = { id, ready };
    ready.catch(() => {
      if (mine?.ready === ready) mine = null; // try again next time
    });
  }
  return mine!.ready;
}

// ── The chats' devices ───────────────────────────────────────────────────────

const FRESH_MS = 60_000;
type Answer = { at: number; keys: Promise<ChatKeys | undefined> };
const chats = new Map<string, Answer>();

/** Asks for all of them in one go. `stale`: an answer that turned out too old. Whoever replaces it, everyone shares the new one. */
function keysOf(ids: string[], stale?: Answer): Promise<(ChatKeys | undefined)[]> {
  const missing = [...new Set(ids)].filter((id) => {
    const known = chats.get(id);
    return !known || known === stale || known.at < Date.now() - FRESH_MS;
  });
  if (missing.length > 0) {
    const answer = server.getChatKeys({ data: { conversation_ids: missing } });
    for (const id of missing) {
      const keys = answer.then((all: Record<string, ChatKeys | undefined>) => all[id]);
      chats.set(id, { at: Date.now(), keys });
      keys.catch(() => chats.delete(id));
    }
  }
  return Promise.all(ids.map((id) => chats.get(id)!.keys));
}

/** Kept on this device, so the server can't talk it into writing readable text in an encrypted chat. */
const mark = (chatId: string) => `ghostline.encrypted.${chatId}`;
const wasEncrypted = (chatId: string) => localStorage.getItem(mark(chatId)) !== null;
/** With the time of the earliest encrypted message seen here, once one has been opened. */
function remember(chatId: string, at = "") {
  const known = localStorage.getItem(mark(chatId));
  if (known === null || (at && (!known || Date.parse(at) < Date.parse(known)))) localStorage.setItem(mark(chatId), at);
}
/** When this chat became encrypted, as far as this device knows. Anything readable after that is suspect. */
export const encryptedSince = (chatId: string) => (typeof localStorage === "undefined" ? NaN : Date.parse(localStorage.getItem(mark(chatId)) ?? ""));
export const isEncrypted = async (chatId: string) => wasEncrypted(chatId) || !!(await keysOf([chatId]))[0]?.on;

// ── Opening ──────────────────────────────────────────────────────────────────

type Row = Pick<Message, "id" | "sender_id" | "body" | "created_at" | "e2ee_envelope"> & Partial<Pick<Message, "client_id" | "reply_to_id" | "sealed" | "locked">>;
const opened = new Map<string, Promise<{ text: string; replyTo: string | null }>>();

const contextOf = (row: Row, chatId: string): MessageContext => ({ conversationId: chatId, senderId: row.sender_id, clientId: row.client_id ?? row.id });

async function read(row: Row, chatId: string): Promise<{ text: string; replyTo: string | null }> {
  const self = await me().catch(() => {
    throw new Error("no_keys");
  });
  let iAmKnown = false;
  const attempt = async (stale?: Answer) => {
    const devices = (await keysOf([chatId], stale))[0]?.devices ?? [];
    const myKeys = devices.find((d) => d.signing_key === self.signingKey && d.user_id === self.userId);
    iAmKnown = !!myKeys;
    return decryptMessage({
      envelope: row.e2ee_envelope,
      context: contextOf(row, chatId),
      me: { id: myKeys?.id ?? "", agreement_key: myKeys?.agreement_key ?? "", keys: self.keys },
      devices,
    });
  };
  const first = attempt();
  const used = chats.get(chatId);
  const sealed = await first.catch((err) => {
    // Perhaps from a device we haven't heard of yet, or ours has only just registered.
    if (err instanceof DecryptError && (err.reason === "unknown_sender" || (err.reason === "not_for_this_device" && !iAmKnown))) return attempt(used);
    throw err;
  });
  const { text, reply_to } = JSON.parse(sealed) as { text: string; reply_to: string | null };
  remember(chatId, row.created_at);
  return { text, replyTo: reply_to };
}

async function open<T extends Row>(row: T, chatId: string): Promise<T> {
  const envelope = row.e2ee_envelope;
  if (!envelope) return row;
  const id = `${row.id}:${envelope.sig}`;
  let reading = opened.get(id);
  if (!reading) {
    reading = read(row, chatId);
    opened.set(id, reading);
    reading.catch(() => opened.delete(id));
  }
  try {
    const { text, replyTo } = await reading;
    const shown = { ...row, body: text, sealed: true };
    // Which message it answers is sealed too: the server can't put a "yes" under another question.
    if ("reply_to_id" in row && row.reply_to_id !== replyTo) shown.reply_to_id = null;
    return shown;
  } catch (err) {
    const why = err instanceof DecryptError ? WHY[err.reason] : err instanceof Error && err.message === "no_keys" ? WHY.no_keys : WHY.corrupt;
    return { ...row, body: why, locked: true };
  }
}

async function openAll(rows: Message[]): Promise<Message[]> {
  const encrypted = rows.filter((m) => m.e2ee_envelope);
  if (encrypted.length === 0) return rows;
  await keysOf(encrypted.map((m) => m.conversation_id)).catch(() => {}); // one request for the lot
  return Promise.all(rows.map((m) => open(m, m.conversation_id)));
}

export async function listMessages(args: { data: { conversation_id: string; before?: string; limit?: number } }) {
  keysOf([args.data.conversation_id]).catch(() => {}); // ready by the time something is sent
  return openAll(await server.listMessages(args));
}
export const getMessagesByIds = async (args: Parameters<typeof server.getMessagesByIds>[0]) => openAll(await server.getMessagesByIds(args));

export async function listPins(args: Parameters<typeof server.listPins>[0]) {
  const { pins, messages } = await server.listPins(args);
  return { pins, messages: await openAll(messages) };
}

export async function listMyStarred() {
  const starred = await server.listMyStarred();
  const messages = await openAll(starred.map((s) => s.message));
  return starred.map((s, i) => ({ ...s, message: messages[i] }));
}

let latestChats: ConversationSummary[] = [];
export async function listConversations(): Promise<ConversationSummary[]> {
  const list = await server.listConversations();
  const encrypted = list.filter((c) => c.last_message?.e2ee_envelope);
  if (encrypted.length > 0) await keysOf(encrypted.map((c) => c.id)).catch(() => {});
  latestChats = await Promise.all(
    list.map(async (c) => (c.last_message?.e2ee_envelope ? { ...c, last_message: await open(c.last_message, c.id) } : c)),
  );
  return latestChats;
}

// ── Locking ──────────────────────────────────────────────────────────────────

/** Null when the chat isn't encrypted. Throws rather than ever falling back to readable text. */
async function lock(chatId: string, clientId: string, text: string, replyTo: string | null, stale?: Answer): Promise<Envelope | null> {
  const [chat] = await keysOf([chatId], stale).catch((err) => {
    if (wasEncrypted(chatId)) throw err;
    return []; // no worse than the server saying it's off; it refuses readable text itself if it's on
  });
  if (!chat?.on && !wasEncrypted(chatId)) return null;
  const self = await me().catch(() => {
    throw new Error("This browser can't write in encrypted chats. Update it, or use another.");
  });
  const active = (chat?.devices ?? []).filter((d) => d.active);
  const from = active.find((d) => d.signing_key === self.signingKey && d.user_id === self.userId);
  if (!from) throw new Error(DEVICES_CHANGED); // not registered yet
  const theirs = await Promise.all(active.filter((d) => d.user_id !== self.userId).map(verifyDeviceKeys));
  if (!theirs.includes(true)) throw new Error("They have no device that can read this yet");
  const envelope = await encryptMessage({
    text: JSON.stringify({ text, reply_to: replyTo }),
    context: { conversationId: chatId, senderId: self.userId, clientId },
    sender: { keysId: from.id, keys: self.keys },
    devices: active,
  });
  remember(chatId);
  return envelope;
}

/** Runs `send` with the locked message; once more with fresh keys if someone's devices changed meanwhile. */
async function locked<T>(chatId: string, clientId: string, text: string, replyTo: string | null, send: (e: Envelope | null) => Promise<T>): Promise<T> {
  const locking = lock(chatId, clientId, text, replyTo);
  const used = chats.get(chatId);
  try {
    return await send(await locking);
  } catch (err) {
    if (!(err instanceof Error) || !err.message.includes(DEVICES_CHANGED)) throw err;
    return send(await lock(chatId, clientId, text, replyTo, used));
  }
}

type NewMessage = {
  conversation_id: string;
  body: string;
  client_id?: string;
  reply_to_id?: string | null;
  forwarded_from_id?: string | null;
  is_vanish?: boolean;
};
export async function sendMessage({ data }: { data: NewMessage }) {
  const client_id = data.client_id ?? crypto.randomUUID();
  const row = await locked(data.conversation_id, client_id, data.body, data.reply_to_id ?? null, (envelope) =>
    server.sendMessage({ data: envelope ? { ...data, client_id, body: "", envelope } : data }),
  );
  return open(row, row.conversation_id);
}

/** Files themselves come in stage 3; their caption is locked now. */
export async function sendAttachmentMessage({ data }: { data: { conversation_id: string; body: string; attachment_ids: string[] } }) {
  const client_id = crypto.randomUUID();
  const row = await locked(data.conversation_id, client_id, data.body, null, (envelope) =>
    server.sendAttachmentMessage({ data: envelope && data.body ? { ...data, client_id, body: "", envelope } : data }),
  );
  return open(row, row.conversation_id);
}

export async function editMessage({ data }: { data: { message_id: string; body: string } }) {
  const [message] = await getMessagesByIds({ data: { ids: [data.message_id] } });
  if (!message || message.locked) throw new Error("That message can't be edited");
  const row = await locked(message.conversation_id, message.client_id ?? message.id, data.body, message.reply_to_id, (envelope) =>
    server.editMessage({ data: envelope ? { ...data, body: "", envelope } : data }),
  );
  return open(row, row.conversation_id);
}

/** When either end is encrypted, this device opens each message and locks a new copy for every chat. */
export async function forwardMessages({ data }: { data: { message_ids: string[]; conversation_ids: string[] } }) {
  const messages = await getMessagesByIds({ data: { ids: data.message_ids } });
  const encrypted = messages.some((m) => m.sealed || m.locked) || (await Promise.all(data.conversation_ids.map(isEncrypted))).includes(true);
  if (!encrypted) return server.forwardMessages({ data });
  const inOrder = data.message_ids.flatMap((id) => messages.filter((m) => m.id === id && !m.locked && m.body.trim() !== ""));
  if (inOrder.length === 0) throw new Error("Nothing here can be forwarded");
  for (const conversation_id of data.conversation_ids)
    for (const m of inOrder) await sendMessage({ data: { conversation_id, body: m.body, forwarded_from_id: m.id } });
  return { count: inOrder.length * data.conversation_ids.length };
}

// ── Searching ────────────────────────────────────────────────────────────────

const MAX_HITS = 50;
/** ponytail: reads back through 2,000 messages, 100 at a time. An index on the device if chats outgrow that. */
const SEARCH_PAGES = 20;

/** The server can't search what it can't read, so this device goes through the chat itself. */
export async function searchMessagesInConversation({ data }: { data: { conversation_id: string; q: string } }) {
  const plain = await server.searchMessagesInConversation({ data });
  if (!(await isEncrypted(data.conversation_id))) return plain;
  const needle = data.q.trim().toLowerCase();
  const hits = new Map(plain.map((m) => [m.id, m]));
  let before: string | undefined;
  for (let i = 0; i < SEARCH_PAGES && hits.size < MAX_HITS; i++) {
    const page = await listMessages({ data: { conversation_id: data.conversation_id, before, limit: 100 } });
    for (const m of page) if (m.sealed && m.body.toLowerCase().includes(needle)) hits.set(m.id, m);
    const last = page.at(-1);
    if (page.length < 100 || !last) break;
    before = last.created_at;
  }
  return [...hits.values()].sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at)).slice(0, MAX_HITS);
}

/** Across all chats: the server's results, plus the last 100 messages of up to 20 encrypted chats. */
export async function searchMessagesGlobal(args: { data: { q: string } }): Promise<GlobalSearchHit[]> {
  const found = await server.searchMessagesGlobal(args);
  const needle = args.data.q.trim().toLowerCase();
  const chatsToSearch = latestChats.filter((c) => c.last_message?.sealed || wasEncrypted(c.id)).slice(0, 20);
  const pages = await Promise.all(
    chatsToSearch.map((c) => listMessages({ data: { conversation_id: c.id, limit: 100 } }).then((rows) => rows.map((message) => ({ message, conversation_id: c.id, other: c.other })), () => [])),
  );
  const mineToo = pages.flat().filter(({ message: m }) => m.sealed && m.body.toLowerCase().includes(needle));
  return [...found, ...mineToo].sort((a, b) => Date.parse(b.message.created_at) - Date.parse(a.message.created_at)).slice(0, MAX_HITS);
}
