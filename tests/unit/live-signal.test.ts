import { randomUUID } from "node:crypto";
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { createTestDatabase } from "../mocks/test-database";

const holder = vi.hoisted(() => ({ sql: null as unknown }));
vi.mock("@/lib/infra/postgres/client", () => ({ getPostgresClient: () => holder.sql }));
import { live, liveTopic, signalChats } from "@/lib/realtime/live-signal";

let db: Awaited<ReturnType<typeof createTestDatabase>>;
const other = randomUUID();
const stranger = randomUUID();
let messageId: string;
const posted: { topic: string; event: string; payload: Record<string, unknown> }[] = [];
const post = vi.fn(async (_url: string, init: RequestInit) => {
  posted.push(...JSON.parse(init.body as string).messages);
  return new Response(null, { status: 202 });
});
const topics = () => posted.map((p) => p.topic).sort();
const both = () => [liveTopic(db.userId)!, liveTopic(other)!].sort();
const ctx = <D>(data: D) => ({ data, context: { userId: db.userId } });

beforeAll(async () => {
  db = await createTestDatabase();
  holder.sql = db.sql;
  for (const [id, name] of [[other, "other"], [stranger, "stranger"]]) await db.sql`INSERT INTO public.profiles (id, username) VALUES (${id}, ${name})`;
  await db.sql`INSERT INTO public.conversation_members (conversation_id, user_id) VALUES (${db.conversationId}, ${other})`;
}, 30_000);
afterAll(() => db.close());
beforeEach(async () => {
  vi.stubEnv("DATA_REPOSITORY_DRIVER", "neon");
  vi.stubGlobal("fetch", post);
  posted.length = 0;
  [{ id: messageId }] = await db.sql<{ id: string }[]>`
    INSERT INTO public.messages (conversation_id, sender_id, body) VALUES (${db.conversationId}, ${db.userId}, 'Hello there') RETURNING id`;
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

it("tells everyone in the chat, nobody else, and never what was said", async () => {
  await signalChats([db.conversationId], { kind: "message" });
  expect(topics()).toEqual(both());
  expect(posted[0].payload).toEqual({ kind: "message", conversation_id: db.conversationId });
  expect(JSON.stringify(posted)).not.toContain("Hello");
  // Addresses can't be worked out from an id.
  expect(topics().join()).not.toContain(other);
  expect(liveTopic(stranger)).not.toBe(liveTopic(other));
});

it("finds who to tell from a message, also when the action deletes it", async () => {
  const remove = live("removed", async ({ data }: { data: { message_id: string }; context: { userId: string } }) => {
    await db.sql`DELETE FROM public.messages WHERE id = ${data.message_id}`;
    return { ok: true };
  }, { before: true });
  expect(await remove(ctx({ message_id: messageId }))).toEqual({ ok: true });
  expect(topics()).toEqual(both());
  expect(posted[0].payload).toEqual({ kind: "removed", conversation_id: db.conversationId, message_id: messageId });
});

it("tells the members of a chat that was just made", async () => {
  await live("conversation", async () => ({ conversation_id: db.conversationId }))(ctx({ title: "New" }));
  expect(topics()).toEqual(both());
});

it("says nothing when the action fails, and a failed signal doesn't undo a success", async () => {
  await expect(live("pins", async () => { throw new Error("Not allowed"); })(ctx({ conversation_id: db.conversationId }))).rejects.toThrow("Not allowed");
  expect(posted).toEqual([]);
  const quiet = vi.spyOn(console, "error").mockImplementation(() => {});
  vi.stubGlobal("fetch", async () => { throw new Error("offline"); });
  expect(await live("pins", async () => "pinned")(ctx({ conversation_id: db.conversationId }))).toBe("pinned");
  quiet.mockRestore();
});

it("stays silent with the Supabase driver", async () => {
  vi.stubEnv("DATA_REPOSITORY_DRIVER", "supabase");
  await signalChats([db.conversationId], { kind: "message" });
  expect(posted).toEqual([]);
  expect(liveTopic(other)).toBeNull();
});
