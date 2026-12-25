import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import type { Sql } from "postgres";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { completed, DEFAULTS, isQuiet, preferencesSchema, type Preferences } from "@/lib/preferences";
import { notifyRequest, PushDispatcher } from "@/lib/push/push-dispatcher";
import { sharePresence } from "@/lib/realtime/presence";
import { createPostgresRepositories } from "@/lib/repositories/postgres/create-postgres-repositories";
import { AccountService, requireFreshSignIn } from "@/lib/services/account.service";
import { createServices } from "@/lib/services/create-services";
import { createTestDatabase } from "../mocks/test-database";

const sent: { payload: Record<string, unknown> }[] = [];
vi.mock("@/lib/push/vapid-sender", () => ({
  sendWebPushNotification: async (_: unknown, payload: Record<string, unknown>) => (sent.push({ payload }), { success: true, statusCode: 201, removeSubscription: false }),
}));

let db: Awaited<ReturnType<typeof createTestDatabase>>;
let vik: string, asha: string, leo: string, chat: string, group: string;
const as = (id: string) => createServices(id, createPostgresRepositories(db.sql as Sql, id));
const choose = (id: string, patch: Partial<Preferences>) => createPostgresRepositories(db.sql as Sql, id).preferences!.save(id, patch);
const run = async (file: string) => {
  for (const q of readFileSync(file, "utf8").replace(/--.*$/gm, "").split(";").map((x) => x.trim()).filter(Boolean)) await db.sql(Object.assign([q], { raw: [q] }) as never);
};
const say = async (from: string, body: string, to = chat) => {
  const [m] = await db.sql<{ id: string; created_at: string }[]>`INSERT INTO public.messages (conversation_id, sender_id, body) VALUES (${to}, ${from}, ${body}) RETURNING id, created_at::text`;
  return m;
};

// Vik and Asha are friends with a chat. Leo is in a group with both, and nobody's friend.
beforeEach(async () => {
  sent.length = 0;
  vi.stubEnv("VAPID_PUBLIC_KEY", "x");
  vi.stubEnv("VAPID_PRIVATE_KEY", "x");
  db = await createTestDatabase();
  [vik, asha, leo, chat, group] = Array.from({ length: 5 }, () => randomUUID());
  for (const [id, name] of [[vik, "vik"], [asha, "asha"], [leo, "leo"]]) await db.sql`INSERT INTO public.profiles (id, username, display_name, last_seen) VALUES (${id}, ${name}, ${name}, now())`;
  await db.sql`INSERT INTO public.friendships (requester_id, addressee_id, status) VALUES (${vik}, ${asha}, 'accepted')`;
  await db.sql`INSERT INTO public.conversations (id, kind, title) VALUES (${chat}, 'direct', null), (${group}, 'group', 'Trip')`;
  for (const [c, u, role] of [[chat, vik, "member"], [chat, asha, "member"], [group, vik, "owner"], [group, asha, "member"], [group, leo, "admin"]])
    await db.sql`INSERT INTO public.conversation_members (conversation_id, user_id, role) VALUES (${c}, ${u}, ${role})`;
}, 30_000);
afterEach(async () => {
  vi.unstubAllEnvs();
  await db.close();
});

it("the database and the app agree on every setting, and unsaved ones are the defaults", async () => {
  const cols = await db.sql<{ column_name: string }[]>`SELECT column_name FROM information_schema.columns WHERE table_name = 'user_preferences'`;
  expect(cols.map((c) => c.column_name).filter((c) => !["user_id", "updated_at"].includes(c)).sort()).toEqual(Object.keys(preferencesSchema.shape).sort());
  expect(await choose(vik, {})).toEqual(DEFAULTS);
  expect(await choose(vik, { accent: "rose", quiet_from: 60, theme: "dark" })).toEqual({ ...DEFAULTS, accent: "rose", quiet_from: 60, theme: "dark" });
  expect(completed({ accent: "beige", compact: true, extra: 1 })).toEqual({ ...DEFAULTS, compact: true });
});

it("before the table exists everything works as if nobody had chosen, and says why it can't save", async () => {
  await db.sql`DROP TABLE public.user_preferences`;
  expect((await as(vik).conversations.get(chat)).other?.last_seen).toBeTruthy();
  expect((await sharePresence(vik, true, chat, db.sql)).online).toEqual([asha]);
  await expect(choose(vik, { compact: true })).rejects.toThrow(/settings\.sql/);
  await run("scripts/settings.sql");
  await run("scripts/settings.sql");
  expect((await choose(vik, { compact: true })).compact).toBe(true);
});

it("online status and last seen reach only the people chosen", async () => {
  const online = async (me: string) => (await sharePresence(me, true, null, db.sql)).online;
  const seen = async (viewer: string, who: string) => !!(await as(viewer).conversations.get(group)).members.find((m) => m.id === who)?.last_seen;
  expect([await online(asha), await online(leo)]).toEqual([[vik], []]);
  expect([await seen(asha, vik), await seen(leo, vik)]).toEqual([true, false]);
  await choose(vik, { online_visibility: "everyone", last_seen_visibility: "everyone" });
  expect([await online(leo), await seen(leo, vik)]).toEqual([[vik], true]);
  // Hiding the one hides the other: "last seen just now" would give it away.
  await choose(vik, { online_visibility: "nobody" });
  expect([await online(asha), await seen(asha, vik)]).toEqual([[], false]);
  await choose(vik, { online_visibility: "everyone" });
  await db.sql`INSERT INTO public.friendships (requester_id, addressee_id, status) VALUES (${vik}, ${leo}, 'blocked')`;
  expect([await online(leo), await seen(leo, vik)]).toEqual([[], false]);
});

it("without read receipts nobody can find out, now or later, while unread counts still work", async () => {
  await choose(asha, { read_receipts: false });
  const m = await say(vik, "seen this?");
  await as(asha).messages.markRead(chat, new Date(Date.now() + 1000).toISOString());
  const receipt = async () => (await as(vik).messages.listMyReceipts(chat)).find((r) => r.message_id === m.id)!;
  expect(await receipt()).toMatchObject({ read_at: null, delivered_at: expect.any(String) });
  expect((await as(asha).conversations.list()).find((c) => c.id === chat)!.unread).toBe(0);
  await choose(asha, { read_receipts: true });
  expect((await receipt()).read_at).toBeNull();
  await as(asha).messages.markRead(chat, new Date(Date.now() + 1000).toISOString());
  expect((await receipt()).read_at).not.toBeNull();
});

it("requests, search, messages and calls follow who may reach me", async () => {
  await choose(asha, { requests_from: "nobody", searchable: false });
  await expect(as(leo).friendships.sendRequest(asha)).rejects.toThrow(/isn't taking friend requests/);
  expect([(await as(leo).profiles.searchUsers("asha")).length, (await as(vik).profiles.searchUsers("asha")).length]).toEqual([0, 1]);
  await choose(asha, { requests_from: "friends_of_friends" });
  await expect(as(leo).friendships.sendRequest(asha)).rejects.toThrow();
  await db.sql`INSERT INTO public.friendships (requester_id, addressee_id, status) VALUES (${leo}, ${vik}, 'accepted')`;
  expect((await as(leo).friendships.sendRequest(asha)).status).toBe("pending");

  const call = (from: string, to: string, where: string) => as(from).calls.create({ conversation_id: where, callee_id: to, call_type: "voice" });
  await expect(call(leo, asha, group)).rejects.toThrow();
  await choose(asha, { calls_from: "everyone" });
  await expect(call(leo, asha, group)).resolves.toBeTruthy();
  await expect(call(leo, asha, chat)).rejects.toThrow(/do not belong/);
  await choose(asha, { calls_from: "nobody" });
  await expect(call(vik, asha, chat)).rejects.toThrow(/isn't taking calls/);

  await db.sql`DELETE FROM public.friendships WHERE requester_id = ${vik}`;
  const write = () => as(vik).messages.send({ conversation_id: chat, body: "hi" });
  await expect(write()).resolves.toBeTruthy();
  await choose(asha, { messages_from: "friends" });
  await expect(write()).rejects.toThrow(/Only their friends/);
});

it("quiet hours run past midnight, in the person's own time zone", () => {
  const p = { quiet_hours: true, quiet_from: 22 * 60, quiet_to: 7 * 60, time_zone: "Asia/Kolkata" };
  const at = (utc: string) => isQuiet(p, new Date(`2026-12-25T${utc}Z`));
  expect([at("16:29:00"), at("16:30:00"), at("20:00:00"), at("01:29:00"), at("01:30:00")]).toEqual([false, true, true, true, false]);
  expect(isQuiet({ ...p, quiet_hours: false }, new Date("2026-12-25T20:00:00Z"))).toBe(false);
});

it("notifications say only as much as was chosen, or nothing", async () => {
  await db.sql`INSERT INTO public.push_subscriptions (user_id, endpoint, p256dh, auth) VALUES (${asha}, 'https://push.example/1', 'k', 'a')`;
  const told = async (to = chat, extra = {}) => {
    sent.length = 0;
    const m = await say(vik, "The code is 4417", to);
    await new PushDispatcher(db.sql).consume({ type: "message.created", conversation_id: to, event_id: "e", timestamp: "", message: { ...m, sender_id: vik, body: "The code is 4417", conversation_id: to, ...extra } } as never);
    return sent.map((s) => s.payload);
  };
  expect(JSON.stringify(await told())).not.toContain("4417");
  expect((await told())[0]).toMatchObject({ senderName: "vik" });
  await choose(asha, { notify_preview: "full", notify_sound: false });
  expect((await told())[0]).toMatchObject({ body: "The code is 4417", silent: true });
  expect(JSON.stringify(await told(chat, { body: "", e2ee_envelope: { v: 1 } }))).not.toContain("Attachment");
  await choose(asha, { notify_preview: "none" });
  expect(JSON.stringify(await told())).not.toMatch(/vik|4417/);
  await choose(asha, { notify_groups: false });
  expect([(await told(group)).length, (await told()).length]).toEqual([0, 1]);
  await choose(asha, { notify_messages: false, notify_groups: true });
  expect([(await told(group)).length, (await told()).length]).toEqual([1, 0]);
  await choose(asha, { quiet_hours: true, quiet_from: 0, quiet_to: 1439 });
  expect(await told(group)).toEqual([]);
  await choose(asha, { quiet_hours: false, notify_requests: false });
  sent.length = 0;
  await notifyRequest(db.sql, leo, asha);
  expect(sent).toEqual([]);
});

it("an export holds my things and nothing private of anyone else's", async () => {
  await db.sql`UPDATE public.profiles SET bio = 'my secret bio' WHERE id = ${asha}`;
  await say(asha, "asha's words");
  const text = JSON.stringify(await new AccountService(db.sql as Sql, vik).export());
  expect(text).toContain('"username":"asha"');
  expect(text).toContain("Trip");
  for (const theirs of ["my secret bio", "asha's words", leo, asha]) expect(text).not.toContain(theirs);
});

it("deleting an account leaves nothing of it, hands groups on, and spares everyone else", async () => {
  await Promise.all([say(vik, "bye", group), say(vik, "bye"), say(asha, "wait")]);
  const stays = await say(asha, "who's driving?", group);
  await db.sql`INSERT INTO public.attachments (conversation_id, uploader_id, storage_key, original_filename, mime_type, file_size, status) VALUES (${group}, ${vik}, 'k', 'a.png', 'image/png', 1, 'attached')`;
  await db.sql`INSERT INTO public.calls (conversation_id, caller_id, callee_id, call_type, status) VALUES (${chat}, ${vik}, ${asha}, 'voice', 'ended')`;
  await choose(vik, { compact: true });
  await new AccountService(db.sql as Sql, vik).erase();
  const tables = await db.sql<{ t: string }[]>`SELECT tablename AS t FROM pg_tables WHERE schemaname = 'public'`;
  for (const { t } of tables) {
    const q = [`SELECT to_jsonb(x)::text AS row FROM public.${t} x`];
    const rows = await db.sql<{ row: string }[]>(Object.assign(q, { raw: q }) as never);
    expect(rows.map((r) => r.row).join(), t).not.toContain(vik);
  }
  expect((await db.sql`SELECT id FROM public.messages`).map((m) => m.id)).toEqual([stays.id]);
  const [{ user_id }] = await db.sql<{ user_id: string }[]>`SELECT user_id FROM public.conversation_members WHERE conversation_id = ${group} AND role = 'owner'`;
  expect(user_id).toBe(leo);
  expect((await as(asha).conversations.list()).map((c) => c.id)).toEqual([group]);
});

it("deleting needs a password typed just now, not only being signed in", () => {
  const now = Date.now(), at = (s: number) => ({ amr: [{ method: "password", timestamp: Math.floor(now / 1000) - s }] });
  expect(() => requireFreshSignIn(at(30), now)).not.toThrow();
  for (const old of [at(3600), {}, { amr: [] }, { amr: ["password"] }]) expect(() => requireFreshSignIn(old, now)).toThrow(/password again/);
});
