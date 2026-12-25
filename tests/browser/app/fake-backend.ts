import { test as base, expect, type Page, type Route, type WebSocketRoute } from "@playwright/test";
import { fromJSON, type SerovalJSON } from "seroval";

import type { LiveChange } from "../../../src/lib/realtime/live-signal";
/**
 * Stands in for the server functions and Supabase, inside the browser's network layer.
 * The app itself runs unmodified. Anything not answered here goes to an address that doesn't exist.
 */
type Row = Record<string, unknown>;
type Message = Row & { id: string; conversation_id: string; sender_id: string; body: string; created_at: string };
type Handler = (data: any) => unknown;

const pad = (n: number, w: number) => String(n).padStart(w, "0");
export const user = (n: number) => `00000000-0000-4000-8000-${pad(n, 12)}`;
export const chat = (n: number) => `10000000-0000-4000-8000-${pad(n, 12)}`;
export const DEVICE = "40000000-0000-4000-8000-000000000001";
const minutesAgo = (m: number) => new Date(Date.now() - m * 60_000).toISOString();
const person = (n: number, name: string) => ({
  id: user(n),
  username: name.toLowerCase().replace(" ", ""),
  display_name: name,
  avatar_url: null as string | null,
  last_seen: minutesAgo(90),
});

export const EMAIL = "vik@example.test";
export const PASSWORD = "correct-horse";
const CORS = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*" };

export class FakeBackend {
  me = { ...person(1, "Vik Shah"), bio: "" };
  asha = person(2, "Asha Rao");
  leo = person(3, "Leo Martin");
  messages: Record<string, Message[]> = {};
  receipts: Row[] = [];
  /** Every server function call, oldest first. */
  calls: { name: string; data: any }[] = [];
  /** Server functions that should fail as if the connection dropped. */
  offline = new Set<string>();
  /** Server functions that never answer. */
  stuck = new Set<string>();
  /** When I last read each chat, by number. Unset means it isn't known. */
  lastRead: Record<number, string> = {};
  /** Muted chats, by number. */
  muted = new Set<number>();
  /** What was chosen in Settings. The app fills in the rest. */
  preferences: Row = {};
  /** Leo has left the group. */
  leftGroup = false;
  private count = 0;

  constructor() {
    // Asha: a long chat, 120 messages. Leo: a short one. Group: several people.
    this.messages[chat(1)] = Array.from({ length: 120 }, (_, i) =>
      this.message(chat(1), i % 3 ? 2 : 1, `Message ${i + 1}`, (120 - i) * 10),
    );
    this.messages[chat(2)] = [this.message(chat(2), 3, "Sent you the files", 60)];
    this.messages[chat(3)] = [
      this.message(chat(3), 2, "Who has a tent?", 30),
      this.message(chat(3), 3, "Me", 29),
    ];
  }

  message(conversation_id: string, from: number, body: string, ago = 0, extra: Row = {}): Message {
    return {
      id: `20000000-0000-4000-8000-${pad(++this.count, 12)}`,
      conversation_id,
      sender_id: user(from),
      body,
      client_id: null,
      created_at: minutesAgo(ago),
      edited_at: null,
      deleted_at: null,
      reply_to_id: null,
      forwarded_from_id: null,
      is_vanish: false,
      ...extra,
    };
  }

  private conversation(n: number) {
    const id = chat(n);
    const group = n === 3;
    const other = n === 1 ? this.asha : this.leo;
    const members = group ? [this.me, this.asha, ...(this.leftGroup ? [] : [this.leo])] : [this.me, other];
    const last = this.messages[id].at(-1) ?? null;
    return {
      id,
      kind: group ? "group" : "direct",
      title: group ? "Weekend trip" : null,
      description: null,
      avatar_url: null,
      created_by: group ? user(1) : null,
      member_count: members.length,
      members: members.map((m) => ({ ...m, role: group && m.id === user(1) ? "owner" : "member" })),
      other: group ? null : other,
      unread: 0,
      pinned: false,
      muted: this.muted.has(n),
      archived: false,
      my_role: group ? "owner" : "member",
      disappearing_messages_enabled: false,
      last_message_at: last?.created_at ?? minutesAgo(0),
      last_message: last && { ...last, receipt: this.receipts.find((r) => r.message_id === last.id) ?? null },
    };
  }

  handlers: Record<string, Handler> = {
    getMyProfile: () => this.me,
    setMyPhoto: (d) => Object.assign(this.me, { avatar_url: d.photo }),
    getLiveTopic: () => ({ topic: "live:test", calls: "calls:test" }),
    registerDevice: () => ({ id: DEVICE }),
    getChatKeys: () => ({}),
    registerDeviceKeys: () => ({ id: "50000000-0000-4000-8000-000000000001" }),
    sendCallSignal: () => ({ ok: true }),
    shareMyPresence: () => ({ online: this.online }),
    validateDeviceSession: () => ({ valid: true }),
    listConversations: () => [1, 2, 3].map((n) => this.conversation(n)),
    getConversation: (d) => {
      const c = [1, 2, 3].map((n) => this.conversation(n)).find((x) => x.id === d.conversation_id)!;
      const n = Number(d.conversation_id.slice(-12));
      const my_flags = { pinned: false, muted: false, archived: false, last_read_at: this.lastRead[n] ?? null };
      return { conversation: c, members: c.members, other: c.other, my_role: c.my_role, my_flags };
    },
    listMessages: (d) =>
      this.messages[d.conversation_id]
        .filter((m) => !d.before || m.created_at < d.before)
        .slice(-(d.limit ?? 50))
        .reverse(),
    getMessagesByIds: (d) => Object.values(this.messages).flat().filter((m) => d.ids.includes(m.id)),
    sendMessage: (d) => {
      const m = this.message(d.conversation_id, 1, d.body, 0, { client_id: d.client_id, reply_to_id: d.reply_to_id ?? null });
      this.messages[d.conversation_id].push(m);
      return m;
    },
    editMessage: (d) => {
      const m = Object.values(this.messages).flat().find((x) => x.id === d.message_id)!;
      Object.assign(m, { body: d.body, edited_at: minutesAgo(0) });
      return m;
    },
    startAttachmentUpload: (d) => {
      const id = `30000000-0000-4000-8000-${pad(this.uploads.size + 1, 12)}`;
      this.uploads.set(id, d);
      return { attachment: { id }, upload_url: "neon" };
    },
    sendAttachmentMessage: (d) => {
      const attachments = d.attachment_ids.map((id: string) => {
        const u = this.uploads.get(id);
        return { id, original_filename: u.filename, mime_type: u.mime_type, file_size: u.file_size };
      });
      const m = this.message(d.conversation_id, 1, d.body, 0, { attachments });
      this.messages[d.conversation_id].push(m);
      return m;
    },
    searchMessagesInConversation: (d) =>
      this.messages[d.conversation_id].filter((m) => m.body.toLowerCase().includes(d.q.toLowerCase())).reverse(),
    listMyMessageReceipts: () => this.receipts,
    listPins: () => ({ pins: [], messages: [] }),
    listFriendships: () => ({
      friendships: [{ id: "f1", requester_id: user(1), addressee_id: user(2), status: "accepted" }],
      profiles: { [user(2)]: this.asha },
    }),
    setConversationFlags: (d) => {
      const n = Number(d.conversation_id.slice(-12));
      if (d.muted === true) this.muted.add(n);
      if (d.muted === false) this.muted.delete(n);
      return { ok: true };
    },
    openDirectConversation: () => ({ conversation_id: chat(1) }),
    createGroupConversation: () => ({ conversation_id: chat(3) }),
    getPreferences: () => this.preferences,
    savePreferences: (d) => Object.assign(this.preferences, d),
    canDeleteAccount: () => true,
    listMyStarred: () => [{ message: this.messages[chat(1)][4], other: this.asha }],
  };

  callsTo(name: string) {
    return this.calls.filter((c) => c.name === name).map((c) => c.data);
  }

  private async serverFunction(route: Route) {
    const request = route.request();
    const url = new URL(request.url());
    // In dev, a server function's id is its file and export name.
    const id = url.pathname.split("/_serverFn/")[1];
    const name = (JSON.parse(Buffer.from(id, "base64url").toString()).export as string).replace(/_createServerFn_handler$/, "");
    const payload = url.searchParams.get("payload") ?? request.postData();
    const data = payload ? ((fromJSON(JSON.parse(payload) as SerovalJSON) as any)?.data ?? {}) : {};
    this.calls.push({ name, data });
    if (this.stuck.has(name)) return;
    if (this.offline.has(name)) return route.abort("internetdisconnected");
    const handler = this.handlers[name];
    // Unlisted lists are empty; unlisted actions succeed.
    try {
      const result = handler ? await handler(data) : name.startsWith("list") ? [] : { ok: true };
      return route.fulfill({ json: { result, context: {} } });
    } catch (err) {
      return route.fulfill({ status: 500, contentType: "text/plain", body: err instanceof Error ? err.message : String(err) });
    }
  }

  /** Friends using the app right now. */
  online: string[] = [];

  /** Who's signed in. */
  signedInAs = user(1);

  session() {
    const part = (o: object) => Buffer.from(JSON.stringify(o)).toString("base64url");
    const exp = Math.floor(Date.now() / 1000) + 86_400;
    return {
      access_token: `${part({ alg: "HS256", typ: "JWT" })}.${part({ sub: this.signedInAs, exp })}.c2ln`,
      refresh_token: "refresh",
      token_type: "bearer",
      expires_in: 86_400,
      expires_at: exp,
      user: { id: this.signedInAs, email: EMAIL, aud: "authenticated" },
    };
  }

  private async supabase(route: Route) {
    const request = route.request();
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers: CORS });
    const path = new URL(request.url()).pathname;
    if (path.endsWith("/token")) {
      const { email, password } = request.postDataJSON();
      return email === EMAIL && password === PASSWORD
        ? route.fulfill({ json: this.session(), headers: CORS })
        : route.fulfill({
            status: 400,
            json: { code: "invalid_credentials", message: "Invalid login credentials" },
            headers: { ...CORS, "x-supabase-api-version": "2024-01-01" },
          });
    }
    return route.fulfill({ json: {}, headers: CORS });
  }

  // ---- realtime: just enough of Supabase's protocol to join channels and push events
  private channels: { topic: string; send: (event: string, payload: object) => void; changes: any[] }[] = [];
  /** What the page itself sent over its live connection. */
  sent: { topic: string; event: string }[] = [];
  /** Hears what this page says straight to other devices. */
  onBroadcast?: (topic: string, event: string, payload: any) => void;
  /** How many times the open chat has connected. */
  joins = 0;

  private realtime(ws: WebSocketRoute) {
    this.sockets.push(ws);
    ws.onMessage((raw) => {
      // Broadcasts go out as binary: the topic and event are readable inside.
      if (typeof raw !== "string") {
        // A byte of kind, six of lengths, then the names and the payload.
        const [, join, ref, topicSize, eventSize, meta] = raw;
        let at = 7 + join + ref;
        const topic = raw.toString("utf8", at, (at += topicSize));
        const event = raw.toString("utf8", at, (at += eventSize));
        this.onBroadcast?.(topic, event, JSON.parse(raw.toString("utf8", at + meta)));
        return void this.sent.push({ topic: raw.toString("latin1"), event: "broadcast" });
      }
      const parsed = JSON.parse(raw);
      const array = Array.isArray(parsed);
      const [join_ref, ref, topic, event, payload] = array
        ? parsed
        : [parsed.join_ref, parsed.ref, parsed.topic, parsed.event, parsed.payload];
      const send = (ev: string, body: object, r: string | null = null) =>
        ws.send(JSON.stringify(array ? [join_ref, r, topic, ev, body] : { join_ref, ref: r, topic, event: ev, payload: body }));
      this.sent.push({ topic, event });
      let response = {};
      if (event === "phx_join") {
        const changes = (payload?.config?.postgres_changes ?? []).map((c: object, i: number) => ({ ...c, id: i + 1 }));
        response = { postgres_changes: changes };
        this.channels = this.channels.filter((c) => c.topic !== topic);
        this.channels.push({ topic, send, changes });
        if (topic.includes("chat:conv:")) this.joins++;
      }
      if (event === "phx_leave") this.channels = this.channels.filter((c) => c.topic !== topic);
      send("phx_reply", { status: "ok", response }, ref);
    });
  }

  private open(n: number) {
    return this.channels.find((c) => c.topic.endsWith(`chat:conv:${chat(n)}`));
  }

  /** Typing as chat lists hear it. Resolves once the list is listening. */
  async typing(n: number, from: number, active = true) {
    const find = () => this.channels.find((c) => c.topic.endsWith(`chat:typing:${chat(n)}`));
    await expect.poll(() => !!find()).toBe(true);
    find()!.send("broadcast", { type: "broadcast", event: "typing", payload: { user_id: user(from), typing: active } });
  }

  /** Resolves once the page is listening to a chat. */
  async listening(n: number) {
    await expect.poll(() => !!this.open(n)).toBe(true);
  }

  /** What the server sends when something changes. Nothing is announced by the database: it's in Neon. */
  async signal(kind: LiveChange["kind"], n?: number, message_id?: string, extra: Partial<LiveChange> = {}) {
    const inbox = () => this.channels.find((c) => c.topic.endsWith("live:test"));
    await expect.poll(() => !!inbox()).toBe(true);
    const payload: LiveChange = { kind, conversation_id: n ? chat(n) : undefined, message_id, ...extra };
    inbox()!.send("broadcast", { type: "broadcast", event: "change", payload });
  }

  /** What the server passes on from the other person in a call. */
  async call(event: string, payload: object) {
    const line = () => this.channels.find((c) => c.topic.endsWith("calls:test"));
    await expect.poll(() => !!line()).toBe(true);
    line()!.send("broadcast", { type: "broadcast", event, payload });
  }

  /** Every address the page listens on. */
  get listeningOn() {
    return this.channels.map((c) => c.topic);
  }

  /** The connection drops. The app is expected to connect again by itself. */
  async drop() {
    this.channels = [];
    await Promise.all(this.sockets.splice(0).map((ws) => ws.close()));
  }
  private sockets: WebSocketRoute[] = [];

  /** A message sent straight between devices. */
  broadcast(n: number, event: string, payload: object) {
    this.open(n)!.send("broadcast", { type: "broadcast", event, payload });
  }

  /** File names whose upload should fail. */
  brokenUploads = new Set<string>();
  private uploads = new Map<string, any>();
  /** Keeps files for real, instead of only saying so. `bytes` when it's an upload. */
  files?: (id: string, from: number, bytes: Buffer | null) => Promise<{ body: Buffer; size: number } | void>;

  private async upload(route: Route) {
    if (this.files) {
      const url = new URL(route.request().url());
      const got = await this.files(url.pathname.split("/").pop()!, Number(url.searchParams.get("from")), route.request().postDataBuffer());
      return route.fulfill({ body: got?.body ?? "", headers: { "x-file-size": String(got?.size ?? 0), "content-type": "application/octet-stream" } });
    }
    const file = this.uploads.get(new URL(route.request().url()).pathname.split("/").pop()!);
    return route.fulfill({ status: file && this.brokenUploads.has(file.filename) ? 500 : 200, body: "" });
  }

  async attach(page: Page) {
    await page.routeWebSocket(/supabase/, (ws) => this.realtime(ws));
    await page.route(/\/api\/attachments\//, (r) => this.upload(r));
    await page.route(/test\.supabase\.invalid/, (r) => this.supabase(r));
    await page.route(/\/_serverFn\//, (r) => this.serverFunction(r));
  }

  async signIn(page: Page) {
    await page.addInitScript((s) => {
      if (sessionStorage.getItem("seeded")) return; // don't undo a sign-out
      sessionStorage.setItem("seeded", "1");
      localStorage.setItem("sb-test-auth-token", JSON.stringify(s));
    }, this.session());
  }
}

/** `backend` is attached but signed out; `app` is the page, signed in. */
export const test = base.extend<{ backend: FakeBackend; app: Page }>({
  backend: async ({ page }, use) => {
    const backend = new FakeBackend();
    await backend.attach(page);
    await use(backend);
  },
  app: async ({ page, backend }, use) => {
    await backend.signIn(page);
    await use(page);
  },
});
export { expect };

export const composer = (page: Page) => page.getByLabel("Type a message");
export const bubble = (page: Page, text: string) =>
  page.locator(".bubble-in, .bubble-out").filter({ has: page.getByText(text, { exact: true }) });
