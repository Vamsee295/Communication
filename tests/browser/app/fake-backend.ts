import { test as base, expect, type Page, type Route } from "@playwright/test";
import { fromJSON, type SerovalJSON } from "seroval";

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
    const members = group ? [this.me, this.asha, this.leo] : [this.me, other];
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
      muted: false,
      archived: false,
      my_role: group ? "owner" : "member",
      disappearing_messages_enabled: false,
      last_message_at: last?.created_at ?? minutesAgo(0),
      last_message: last,
    };
  }

  handlers: Record<string, Handler> = {
    getMyProfile: () => this.me,
    setMyPhoto: (d) => Object.assign(this.me, { avatar_url: d.photo }),
    validateDeviceSession: () => ({ valid: true }),
    listConversations: () => [1, 2, 3].map((n) => this.conversation(n)),
    getConversation: (d) => {
      const c = [1, 2, 3].map((n) => this.conversation(n)).find((x) => x.id === d.conversation_id)!;
      return { conversation: c, members: c.members, other: c.other, my_role: c.my_role };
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
    listMyMessageReceipts: () => this.receipts,
    listPins: () => ({ pins: [], messages: [] }),
    listFriendships: () => ({
      friendships: [{ id: "f1", requester_id: user(1), addressee_id: user(2), status: "accepted" }],
      profiles: { [user(2)]: this.asha },
    }),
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
    if (this.offline.has(name)) return route.abort("internetdisconnected");
    const handler = this.handlers[name];
    // Unlisted lists are empty; unlisted actions succeed.
    const result = handler ? handler(data) : name.startsWith("list") ? [] : { ok: true };
    return route.fulfill({ json: { result, context: {} } });
  }

  session() {
    const part = (o: object) => Buffer.from(JSON.stringify(o)).toString("base64url");
    const exp = Math.floor(Date.now() / 1000) + 86_400;
    return {
      access_token: `${part({ alg: "HS256", typ: "JWT" })}.${part({ sub: user(1), exp })}.c2ln`,
      refresh_token: "refresh",
      token_type: "bearer",
      expires_in: 86_400,
      expires_at: exp,
      user: { id: user(1), email: EMAIL, aud: "authenticated" },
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

  async attach(page: Page) {
    await page.routeWebSocket(/supabase/, () => {}); // realtime: connected but silent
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
