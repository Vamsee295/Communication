/**
 * The one door between the screens and the server for anything with message text in it. Same names and
 * shapes as the server functions: messages are locked on the way out and opened on the way in, so the rest
 * of the app only ever sees text. Import these, not the ones in chat.functions.
 *
 * What the server says is not trusted: whether a chat is encrypted is remembered here, and a message that
 * can't be checked is shown as such, never as text.
 */
import * as server from "@/lib/chat.functions";
import { listMyMessages as listMine } from "@/lib/preferences.functions";
import { authService } from "@/lib/auth/session";
import { getDeviceKey } from "@/lib/device-key";
import type { Attachment, ConversationSummary, GlobalSearchHit, Message } from "@/lib/domain/types";
import { DEVICES_CHANGED, isRecovery, keysIn, type ChatKeys, type KeysAnswer } from "@/lib/e2ee/chat-keys";
import { fileKey, forgetFiles, lockFile, rememberFile, safeType, type SealedFile } from "@/lib/e2ee/file-crypto";
import { loadDeviceKeys } from "@/lib/e2ee/key-store";
import { toBase64, verifyDeviceKeys, type DeviceKeys } from "@/lib/e2ee/keys";
import { decryptMessage, DecryptError, encryptMessage, type Envelope, type MessageContext } from "@/lib/e2ee/message-crypto";
import { isHeld, judge, noteMembers, personOf } from "@/lib/e2ee/people";
import type { CallEvent, OutgoingSignal, SignalPayload } from "@/lib/ports/signaling";

const WHY: Record<DecryptError["reason"] | "no_keys" | "held", string> = {
  not_for_this_device: "This message was sent before this device joined",
  unknown_sender: "This message couldn't be checked, so it's hidden",
  bad_signature: "This message was changed on the way, so it's hidden",
  corrupt: "This message couldn't be opened",
  malformed: "This message couldn't be opened",
  no_keys: "This browser can't open encrypted messages",
  held: "This came from a new device. Compare safety codes to read it",
};
const why = (err: unknown) => (err instanceof DecryptError ? WHY[err.reason] : err instanceof Error && err.message in WHY ? WHY[err.message as "held"] : WHY.corrupt);

// ── This device ──────────────────────────────────────────────────────────────

type Mine = { userId: string; signingKey: string; keys: DeviceKeys };
let mine: { id: string; ready: Promise<Mine> } | null = null;

async function signedIn(): Promise<string> {
  const userId = (await authService.getSession()).data.session?.user.id;
  if (!userId) throw new Error("Not signed in");
  return userId;
}

export async function me(): Promise<Mine> {
  const userId = await signedIn();
  const deviceKey = getDeviceKey(userId);
  const id = `${userId}:${deviceKey}`;
  if (mine?.id !== id) {
    // Someone else has signed in, or this browser became a new device: nothing opened before is theirs.
    chats.clear();
    opened.clear();
    forgetFiles();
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
    const answer = server.getChatKeys({ data: { conversation_ids: missing } }).then((all: KeysAnswer) => weighUp(missing, all));
    for (const id of missing) {
      const keys = answer.then((all) => keysIn(all, id));
      chats.set(id, { at: Date.now(), keys });
      keys.catch(() => chats.delete(id));
    }
  }
  return Promise.all(ids.map((id) => chats.get(id)!.keys));
}

/** Before any of these keys are used: are they really theirs? Only once a chat is encrypted; until then nobody is told anything. */
async function weighUp(ids: string[], all: KeysAnswer): Promise<KeysAnswer> {
  const encrypted = ids.filter((id) => all.chats[id] && (all.chats[id].on || wasEncrypted(id)));
  if (encrypted.length > 0) {
    const myId = await signedIn();
    const people = new Set(encrypted.flatMap((id) => [...all.chats[id].members, ...all.chats[id].past]));
    await judge(myId, all.devices.filter((d) => people.has(d.user_id)), await me().then((m) => m.signingKey, () => undefined));
    for (const id of encrypted) noteMembers(myId, id, all.chats[id].members);
  }
  return all;
}
/** After codes were compared, a device was approved, or older keys arrived: look again. */
export function lookAgain() {
  chats.clear();
  opened.clear();
}
export const devicesIn = async (chatId: string) => (await keysOf([chatId]))[0]?.devices ?? [];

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
export const isEncrypted = async (chatId: string) => mustLock(chatId, await ask(chatId));

// ── Opening ──────────────────────────────────────────────────────────────────

type Row = Pick<Message, "id" | "sender_id" | "body" | "created_at" | "e2ee_envelope"> &
  Partial<Pick<Message, "client_id" | "reply_to_id" | "sealed" | "locked" | "attachments">>;
/** What's inside a stored message. Anything sent another way says so in `kind`, so it can't be passed off as one. */
type Sealed = { text: string; reply_to: string | null; files?: SealedFile[] };
type Passing = { kind: "vanish" | "call"; at: number };
const opened = new Map<string, Promise<Sealed>>();

const contextOf = (row: Row, chatId: string): MessageContext => ({ conversationId: chatId, senderId: row.sender_id, clientId: row.client_id ?? row.id });

/** Opens an envelope from someone in this chat, or throws an error that `why` can explain. */
async function unlock(envelope: unknown, context: MessageContext): Promise<unknown> {
  const chatId = context.conversationId;
  const self = await me().catch(() => {
    throw new Error("no_keys");
  });
  let iAmKnown = false;
  const attempt = async (stale?: Answer) => {
    const devices = (await keysOf([chatId], stale))[0]?.devices ?? [];
    const myKeys = devices.find((d) => d.signing_key === self.signingKey && d.user_id === self.userId);
    iAmKnown = !!myKeys;
    const text = await decryptMessage({
      envelope,
      context,
      me: { id: myKeys?.id ?? "", agreement_key: myKeys?.agreement_key ?? "", keys: self.keys },
      devices,
    });
    const from = devices.find((d) => d.id === (envelope as Envelope).from);
    if (from && isHeld(self.userId, from)) throw new Error("held");
    return text;
  };
  const first = attempt();
  const used = chats.get(chatId);
  const text = await first.catch((err) => {
    // Perhaps from a device we haven't heard of yet, or ours has only just registered.
    if (err instanceof DecryptError && (err.reason === "unknown_sender" || (err.reason === "not_for_this_device" && !iAmKnown))) return attempt(used);
    throw err;
  });
  return JSON.parse(text);
}

const isText = (v: unknown): v is string => typeof v === "string";
/** The sender is who they say, but could still have written anything. */
function sealedMessage(v: unknown): Sealed {
  const { text, reply_to, files = [], kind } = (v ?? {}) as Partial<Sealed & Passing>;
  const good = isText(text) && (reply_to === null || isText(reply_to)) && Array.isArray(files) &&
    files.every((f) => f && [f.id, f.key, f.name, f.type].every(isText) && Number.isFinite(f.size));
  if (!good || kind !== undefined) throw new DecryptError("corrupt");
  return { text, reply_to, files };
}

async function read(row: Row, chatId: string): Promise<Sealed> {
  const message = sealedMessage(await unlock(row.e2ee_envelope, contextOf(row, chatId)));
  remember(chatId, row.created_at);
  return message;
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
    const { text, reply_to, files = [] } = await reading;
    const shown = { ...row, body: text, sealed: true };
    // Which message it answers is sealed too: the server can't put a "yes" under another question.
    if ("reply_to_id" in row && row.reply_to_id !== reply_to) shown.reply_to_id = null;
    // So are its files. Any the sender didn't mention, the server made up.
    if (files.length > 0 || row.attachments) shown.attachments = files.map((f) => attachmentOf(f, row, chatId));
    return shown;
  } catch (err) {
    return { ...row, body: why(err), locked: true, ...(row.attachments ? { attachments: [] } : {}) };
  }
}

function attachmentOf(file: SealedFile, row: Row, chatId: string): Attachment {
  rememberFile(file);
  return {
    id: file.id,
    conversation_id: chatId,
    uploader_id: row.sender_id,
    message_id: row.id,
    original_filename: file.name,
    mime_type: safeType(file.type),
    file_size: file.size,
    status: "attached",
    created_at: row.created_at,
  };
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

/** Everything I wrote, for an export. */
export const listMyMessages = async (after?: string) => openAll((await listMine({ data: { after } })) as Message[]);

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

const ask = (chatId: string, stale?: Answer) =>
  keysOf([chatId], stale).then(
    ([chat]) => chat,
    (err) => {
      if (wasEncrypted(chatId)) throw err;
      return undefined; // no worse than the server saying it's off; it refuses readable text itself if it's on
    },
  );

/** Also when the server says it isn't, but it has been, or I've written to everyone here in an encrypted chat before. */
async function mustLock(chatId: string, chat: ChatKeys | undefined): Promise<boolean> {
  if (chat?.on || wasEncrypted(chatId)) return true;
  if (!chat || chat.members.length < 2) return false;
  const myId = await signedIn();
  return chat.members.every((who) => who === myId || personOf(myId, who));
}

type How = {
  stale?: Answer;
  /** Not kept on the server, so not for recovery keys either: nobody should be able to bring it back. */
  passing?: boolean;
};
/** Null when the chat isn't encrypted. Throws rather than ever falling back to readable text. */
async function lock(chatId: string, clientId: string, inside: Sealed | Passing, { stale, passing }: How = {}): Promise<Envelope | null> {
  const chat = await ask(chatId, stale);
  if (!(await mustLock(chatId, chat))) return null;
  const self = await me().catch(() => {
    throw new Error("This browser can't write in encrypted chats. Update it, or use another.");
  });
  const active = (chat?.devices ?? []).filter((d) => d.active && !(passing && isRecovery(d)));
  const from = active.find((d) => d.signing_key === self.signingKey && d.user_id === self.userId);
  if (!from) throw new Error(DEVICES_CHANGED); // not registered yet
  if (active.some((d) => isHeld(self.userId, d))) throw new Error("Someone here has a new device. Compare safety codes before you write.");
  const theirs = await Promise.all(active.filter((d) => d.user_id !== self.userId).map(verifyDeviceKeys));
  if (chat!.members.length > 1 && !theirs.includes(true)) throw new Error("They have no device that can read this yet");
  const envelope = await encryptMessage({
    text: JSON.stringify(inside),
    context: { conversationId: chatId, senderId: self.userId, clientId },
    sender: { keysId: from.id, keys: self.keys },
    devices: active,
  });
  remember(chatId);
  return envelope;
}

/** Runs `send` with the locked message; once more with fresh keys if someone's devices changed meanwhile. */
async function locked<T>(chatId: string, clientId: string, inside: Sealed, send: (e: Envelope | null) => Promise<T>): Promise<T> {
  const locking = lock(chatId, clientId, inside);
  const used = chats.get(chatId);
  try {
    return await send(await locking);
  } catch (err) {
    if (!(err instanceof Error) || !err.message.includes(DEVICES_CHANGED)) throw err;
    return send(await lock(chatId, clientId, inside, { stale: used }));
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
  const row = await locked(data.conversation_id, client_id, { text: data.body, reply_to: data.reply_to_id ?? null }, (envelope) =>
    server.sendMessage({ data: envelope ? { ...data, client_id, body: "", envelope } : data }),
  );
  return open(row, row.conversation_id);
}

/**
 * What to upload for a file: in an encrypted chat a locked copy, otherwise the file itself.
 * Then `keep` the id the server gave it, or the message can't say how to open it.
 */
export async function readyToUpload(chatId: string, file: File) {
  const kind = /^(image|video)\//.test(file.type) ? "send_media" : file.name.startsWith("voice_") ? "send_voice" : "send_files";
  if (!(await mustLock(chatId, await ask(chatId)))) return { file, keep: () => {} };
  const { locked: copy, key } = await lockFile(file);
  return { file: copy, kind, keep: (id: string) => rememberFile({ id, key, name: file.name, type: file.type, size: file.size }) } as const;
}

export async function sendAttachmentMessage({ data }: { data: { conversation_id: string; body: string; attachment_ids: string[] } }) {
  const client_id = crypto.randomUUID();
  const files = data.attachment_ids.flatMap((id) => fileKey(id) ?? []);
  const row = await locked(data.conversation_id, client_id, { text: data.body, reply_to: null, files }, (envelope) => {
    // The chat became encrypted between uploading and sending.
    if (files.length !== (envelope ? data.attachment_ids.length : 0)) throw new Error("Add the files again");
    return server.sendAttachmentMessage({ data: envelope ? { ...data, client_id, body: "", envelope } : data });
  });
  return open(row, row.conversation_id);
}

export async function editMessage({ data }: { data: { message_id: string; body: string } }) {
  const [message] = await getMessagesByIds({ data: { ids: [data.message_id] } });
  if (!message || message.locked) throw new Error("That message can't be edited");
  const files = (message.attachments ?? []).flatMap((a) => fileKey(a.id) ?? []);
  const row = await locked(message.conversation_id, message.client_id ?? message.id, { text: data.body, reply_to: message.reply_to_id, files }, (envelope) =>
    server.editMessage({ data: envelope ? { ...data, body: "", envelope } : data }),
  );
  return open(row, row.conversation_id);
}

// ── Vanish messages and calls: straight to the other devices, never stored ───

const HOUR_MS = 3_600_000;
const seen = new Set<string>();

/** As it should travel. Supabase carries it, and the channel can be listened to, so in an encrypted chat it's locked. */
export async function sealVanishing(m: Message): Promise<Message> {
  const inside = { kind: "vanish", at: Date.now(), text: m.body, reply_to: m.reply_to_id } as const;
  const envelope = await lock(m.conversation_id, m.id, inside, { passing: true });
  return envelope ? { ...m, body: "", reply_to_id: null, client_id: m.id, e2ee_envelope: envelope } : m;
}

/** Null for one that can't be believed: tampered with, or an old one played again. */
export async function openVanishing(m: Message, chatId: string): Promise<Message | null> {
  if (!m.e2ee_envelope) return m;
  try {
    const inside = (await unlock(m.e2ee_envelope, { conversationId: chatId, senderId: m.sender_id, clientId: m.id })) as Partial<Sealed & Passing>;
    // An hour, because devices' clocks differ.
    if (inside.kind !== "vanish" || !isText(inside.text) || Math.abs(Date.now() - (inside.at ?? 0)) > HOUR_MS || seen.has(m.id)) return null;
    seen.add(m.id);
    remember(chatId);
    return { ...m, conversation_id: chatId, body: inside.text, reply_to_id: inside.reply_to ?? null, sealed: true, e2ee_envelope: null };
  } catch (err) {
    console.warn("[Ghostline] A vanish message was dropped:", err);
    return null;
  }
}

/**
 * The offer and answer say which keys a call uses. Whoever could swap them could listen in, so in an
 * encrypted chat they travel locked and signed.
 */
export async function sealSignal(event: CallEvent, { conversation_id: chatId, ...signal }: OutgoingSignal): Promise<Omit<OutgoingSignal, "conversation_id"> & { envelope?: Envelope }> {
  if (!chatId || !(signal.sdp || signal.candidate)) return signal;
  const { sdp, candidate, ...rest } = signal;
  // Ringing a device they've just signed out of, or missing their new one, would be a lost call: ask again.
  const envelope = await lock(chatId, signal.call_id, { kind: "call", at: Date.now(), event, sdp, candidate } as Passing, {
    passing: true,
    stale: event === "call-offer" ? chats.get(chatId) : undefined,
  });
  return envelope ? { ...rest, envelope } : signal;
}

/** Throws, with a reason to show, unless it's really from them. */
export async function openSignal(event: CallEvent, p: SignalPayload): Promise<SignalPayload> {
  // Hanging up holds no secrets, and the server could cut a call off anyway.
  if (event === "call-end" || event === "call-decline") return p;
  const chatId = p.conversation_id ?? "";
  if (!p.envelope) {
    // By person as well as by chat: the server says which chat it is.
    if ((await mustLock(chatId, await ask(chatId))) || personOf(await signedIn(), p.from)) throw new Error("It wasn't encrypted");
    return p;
  }
  try {
    const inside = (await unlock(p.envelope, { conversationId: chatId, senderId: p.from, clientId: p.call_id })) as Partial<Passing & SignalPayload> & { event?: string };
    if (inside.kind !== "call" || inside.event !== event) throw new DecryptError("corrupt");
    remember(chatId);
    return { ...p, sdp: inside.sdp, candidate: inside.candidate };
  } catch (err) {
    throw new Error(why(err));
  }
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
