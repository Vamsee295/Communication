import { randomUUID } from "node:crypto";
import type { Sql } from "postgres";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createPostgresRepositories } from "@/lib/repositories/postgres/create-postgres-repositories";
import { AttachmentService } from "@/lib/attachments";
import { PostgresRateLimiter } from "@/lib/infra/postgres/rate-limiter";
import { sharePresence } from "@/lib/realtime/presence";
import { createServices } from "@/lib/services/create-services";
import { createTestDatabase } from "../mocks/test-database";

let db: Awaited<ReturnType<typeof createTestDatabase>>;
let asha: string, ben: string, cara: string;
const as = (id: string) => createServices(id, createPostgresRepositories(db.sql as Sql, id));
const friendship = async () =>
  (await db.sql<{ id: string; requester_id: string; status: string }[]>`
    SELECT id, requester_id, status FROM public.friendships
     WHERE ${asha} IN (requester_id, addressee_id) AND ${ben} IN (requester_id, addressee_id)`)[0];
const befriend = (a: string, b: string) =>
  db.sql`INSERT INTO public.friendships (requester_id, addressee_id, status) VALUES (${a}, ${b}, 'accepted')`;

beforeEach(async () => {
  db = await createTestDatabase();
  [asha, ben, cara] = [randomUUID(), randomUUID(), randomUUID()];
  for (const [id, name] of [[asha, "asha"], [ben, "ben"], [cara, "cara"]])
    await db.sql`INSERT INTO public.profiles (id, username) VALUES (${id}, ${name})`;
}, 30_000);
afterEach(() => db.close());

describe("friendship needs both people", () => {
  it("asking twice isn't an answer, and nobody can answer for someone else", async () => {
    await as(asha).friendships.sendRequest(ben);
    await as(asha).friendships.sendRequest(ben);
    expect((await friendship()).status).toBe("pending");
    const { id } = await friendship();
    await expect(as(asha).friendships.respond(id, "accept")).rejects.toThrow();
    await expect(as(cara).friendships.respond(id, "accept")).rejects.toThrow();
    await expect(as(cara).friendships.respond(id, "block")).rejects.toThrow();
    await as(ben).friendships.respond(id, "accept");
    expect((await friendship()).status).toBe("accepted");
  });

  it("two people asking each other become friends", async () => {
    await as(asha).friendships.sendRequest(ben);
    await as(ben).friendships.sendRequest(asha);
    expect((await friendship()).status).toBe("accepted");
  });

  it("blocking and unblocking a stranger doesn't make them a friend", async () => {
    await as(asha).conversations.blockContact(ben);
    await as(asha).conversations.unblockContact(ben);
    expect(await friendship()).toBeUndefined();
  });

  it("blocking a request puts the person on my blocked list", async () => {
    await as(asha).friendships.sendRequest(ben);
    await as(ben).friendships.respond((await friendship()).id, "block");
    expect((await as(ben).conversations.listBlocked()).map((p) => p.id)).toEqual([asha]);
  });
});

describe("blocking", () => {
  let chat: string, sent: string, file: string;
  beforeEach(async () => {
    await befriend(asha, ben);
    chat = (await as(asha).conversations.openDirect(ben)).conversation_id;
    sent = (await as(asha).messages.send({ conversation_id: chat, body: "Hi" })).id;
    file = (await as(ben).messages.send({ conversation_id: chat, body: "Hello" })).id;
    await as(ben).conversations.blockContact(asha);
  });

  it("stops messages, edits, forwards, reactions, files and groups, both ways", async () => {
    for (const [me, other] of [[asha, ben], [ben, asha]]) {
      const app = as(me);
      const mine = me === asha ? sent : file;
      await expect(app.messages.send({ conversation_id: chat, body: "Still here" })).rejects.toThrow();
      await expect(app.messages.edit(mine, "Still here")).rejects.toThrow();
      await expect(app.messages.forward([mine], [chat])).rejects.toThrow();
      await expect(app.reactions.toggle(mine, "👍")).rejects.toThrow();
      await expect(app.policies.conversations.requireCanSend(me, chat)).rejects.toThrow();
      await expect(app.conversations.createGroup("Hi", [other])).rejects.toThrow();
    }
    expect((await as(ben).messages.list(chat, { limit: 10 })).length).toBe(2);
  });

  it("can only be undone by the person who did it", async () => {
    const { id } = await friendship();
    const app = as(asha);
    await app.friendships.sendRequest(ben).catch(() => {});
    await app.friendships.respond(id, "accept").catch(() => {});
    await app.friendships.respond(id, "decline").catch(() => {});
    await app.friendships.remove(id).catch(() => {});
    await app.conversations.blockContact(ben);
    await app.conversations.unblockContact(ben);
    expect(await friendship()).toMatchObject({ status: "blocked", requester_id: ben });

    await as(ben).conversations.unblockContact(asha);
    await app.messages.send({ conversation_id: chat, body: "Thanks" });
  });
});

describe("groups", () => {
  let group: string;
  beforeEach(async () => {
    await befriend(asha, ben);
    await befriend(asha, cara);
    group = (await as(asha).conversations.createGroup("Trip", [ben, cara])).conversation_id;
  });
  const role = async (id: string) =>
    (await db.sql<{ role: string }[]>`SELECT role FROM public.conversation_members WHERE conversation_id = ${group} AND user_id = ${id}`)[0]?.role;

  it("adding someone who's already in changes nothing", async () => {
    await as(asha).conversations.updateMemberRole(group, ben, "admin");
    await befriend(ben, cara);
    await as(ben).conversations.addMember(group, asha).catch(() => {});
    await as(asha).conversations.addMember(group, ben).catch(() => {});
    expect([await role(asha), await role(ben)]).toEqual(["owner", "admin"]);
  });

  it("only friends can be added", async () => {
    await expect(as(asha).conversations.addMember(group, db.userId)).rejects.toThrow();
    await expect(as(ben).conversations.createGroup("Spam", [cara])).rejects.toThrow();
  });

  it("admins-only covers files and forwards too", async () => {
    const source = (await as(cara).messages.send({ conversation_id: group, body: "Hi" })).id;
    await as(asha).conversations.setGroupPermissions(group, { send_messages: false });
    await expect(as(cara).messages.send({ conversation_id: group, body: "x" })).rejects.toThrow();
    await expect(as(cara).messages.forward([source], [group])).rejects.toThrow();
    await expect(as(cara).policies.conversations.requireCanSend(cara, group, ["send_messages", "send_files"])).rejects.toThrow();
    await as(asha).policies.conversations.requireCanSend(asha, group, ["send_messages", "send_files"]);
  });

  it("photos can be turned off by themselves", async () => {
    await as(asha).conversations.setGroupPermissions(group, { send_media: false });
    await expect(as(cara).policies.conversations.requireCanSend(cara, group, ["send_media"])).rejects.toThrow();
    await as(cara).messages.send({ conversation_id: group, body: "Text is fine" });
  });
});

describe("calls", () => {
  let chat: string, call: string;
  beforeEach(async () => {
    await befriend(asha, ben);
    chat = (await as(asha).conversations.openDirect(ben)).conversation_id;
    call = (await as(asha).calls.create({ conversation_id: chat, callee_id: ben, call_type: "voice" })).id;
  });

  it("signals go only between the two people, each in their own part", async () => {
    expect(await as(asha).calls.signal(call, "call-offer")).toMatchObject({ to: ben, call_type: "voice", peer: { username: "asha" } });
    expect(await as(ben).calls.signal(call, "call-answer")).toMatchObject({ to: asha });
    await expect(as(ben).calls.signal(call, "call-offer")).rejects.toThrow();
    await expect(as(asha).calls.signal(call, "call-answer")).rejects.toThrow();
    for (const event of ["call-offer", "call-answer", "ice-candidate", "call-end"] as const)
      await expect(as(cara).calls.signal(call, event)).rejects.toThrow();
  });

  it("an old call can't ring again, and neither can a blocked person", async () => {
    await db.sql`UPDATE public.calls SET created_at = now() - interval '5 minutes' WHERE id = ${call}`;
    await expect(as(asha).calls.signal(call, "call-offer")).rejects.toThrow();
    await db.sql`UPDATE public.calls SET created_at = now() WHERE id = ${call}`;
    await as(ben).conversations.blockContact(asha);
    await expect(as(asha).calls.signal(call, "call-offer")).rejects.toThrow();
  });
});

describe("online status", () => {
  it("is for friends only, and stops at a block", async () => {
    await befriend(asha, ben);
    const chat = (await as(asha).conversations.openDirect(ben)).conversation_id;
    const group = (await as(asha).conversations.createGroup("Trip", [ben])).conversation_id;
    await db.sql`INSERT INTO public.conversation_members (conversation_id, user_id) VALUES (${group}, ${cara})`;
    const seenBy = async (me: string, other: string) => (await as(me).conversations.get(group)).members.find((m) => m.id === other)!.last_seen;
    const share = (me: string) => sharePresence(me, true, null, db.sql);

    await share(ben);
    expect(await share(asha)).toEqual({ online: [ben] });
    expect(await share(cara)).toEqual({ online: [] });
    expect([await seenBy(asha, ben), await seenBy(cara, ben)]).toEqual([expect.any(String), null]);

    await as(ben).conversations.blockContact(asha);
    expect(await share(asha)).toEqual({ online: [] });
    expect((await as(asha).conversations.get(chat)).other!.last_seen).toBeNull();
  });
});

describe("limits", () => {
  const limited = (id: string) => createServices(id, createPostgresRepositories(db.sql as Sql, id), new PostgresRateLimiter(db.sql));
  it("a burst of messages is stopped, for that person only, and only for a while", async () => {
    await befriend(asha, ben);
    const conversation_id = (await as(asha).conversations.openDirect(ben)).conversation_id;
    const send = (id: string) => limited(id).messages.send({ conversation_id, body: "Hi" });
    for (let i = 0; i < 20; i++) await send(asha);
    await expect(send(asha)).rejects.toThrow(/too fast/);
    await send(ben);
    await db.sql`UPDATE public.messages SET created_at = created_at - interval '11 seconds' WHERE sender_id = ${asha}`;
    const { id } = await send(asha);
    // 21 in the last minute: room for 99 more.
    await expect(limited(asha).messages.forward(Array(10).fill(id), Array(10).fill(conversation_id))).rejects.toThrow(/too fast/);
  });

  it("files too", async () => {
    const files = new AttachmentService(db.sql, db.userId);
    const start = () => files.start({ conversation_id: db.conversationId, filename: "a.txt", mime_type: "text/plain", file_size: 1 });
    for (let i = 0; i < 30; i++) await start();
    await expect(start()).rejects.toThrow(/too fast/);
  });
});
