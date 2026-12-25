import type { Sql } from "postgres";
import { createDeviceKeys, publicKeysOf } from "../../../src/lib/e2ee/keys";
import { createPostgresRepositories } from "../../../src/lib/repositories/postgres/create-postgres-repositories";
import { createServices } from "../../../src/lib/services/create-services";
import { DeviceKeyService } from "../../../src/lib/services/device-key.service";
import { SealService } from "../../../src/lib/services/seal.service";
import { createTestDatabase } from "../../mocks/test-database";
import { chat, type FakeBackend, user } from "./fake-backend";

/**
 * A chat between users 1 and 2, and another between 1 and 3, who has a device but no browser here. On the server's real code and a real database in memory. For tests where
 * what the server stores, accepts and refuses is the point. Follows chat.functions.ts.
 */
export async function realChat({ switchedOn = true } = {}) {
  const db = await createTestDatabase();
  const id = chat(1);
  for (const [n, name] of [[1, "Vik Shah"], [2, "Asha Rao"]] as const)
    await db.sql`INSERT INTO public.profiles (id, username, display_name) VALUES (${user(n)}, ${`user${n}`}, ${name})`;
  await db.sql`INSERT INTO public.friendships (requester_id, addressee_id, status) VALUES (${user(1)}, ${user(2)}, 'accepted')`;
  await db.sql`INSERT INTO public.conversations (id, kind, created_by) VALUES (${id}, 'direct', ${user(1)})`;
  for (const n of [1, 2]) await db.sql`INSERT INTO public.conversation_members (conversation_id, user_id) VALUES (${id}, ${user(n)})`;

  const leo = user(3);
  await db.sql`INSERT INTO public.profiles (id, username, display_name) VALUES (${leo}, 'user3', 'Leo Martin')`;
  await db.sql`INSERT INTO public.conversations (id, kind, last_message_at) VALUES (${chat(2)}, 'direct', now() - interval '1 day')`;
  for (const u of [user(1), leo]) await db.sql`INSERT INTO public.conversation_members (conversation_id, user_id) VALUES (${chat(2)}, ${u})`;
  const [device] = await db.sql<{ id: string }[]>`INSERT INTO public.devices (user_id, device_key) VALUES (${leo}, 'leo') RETURNING id`;
  await new DeviceKeyService(db.sql, leo).register(await publicKeysOf(await createDeviceKeys(), leo, device.id));

  const world = { switchedOn };
  const serve = (backend: FakeBackend, n: 1 | 2) => {
    const me = user(n);
    backend.signedInAs = me;
    const app = createServices(me, createPostgresRepositories(db.sql as Sql, me));
    const seal = () => new SealService(db.sql, me, world.switchedOn);
    const withFiles = <T extends object>(rows: T[]) => rows.map((m) => ({ ...m, attachments: [] }));
    Object.assign(backend.handlers, {
      getMyProfile: () => app.profiles.getMe(),
      registerDevice: (d: any) => app.devices.register(d),
      registerDeviceKeys: (d: any) => new DeviceKeyService(db.sql, me).register(d),
      getChatKeys: (d: any) => seal().keysFor(d.conversation_ids),
      listConversations: () => app.conversations.list(),
      getConversation: (d: any) => app.conversations.get(d.conversation_id),
      listMessages: async (d: any) => withFiles(await app.messages.list(d.conversation_id, d)),
      getMessagesByIds: async (d: any) => withFiles(await app.messages.getByIds(d.ids)),
      sendMessage: async ({ envelope, ...d }: any) => app.messages.send({ ...d, e2ee_envelope: await seal().check(d.conversation_id, d.body, envelope) }),
      editMessage: async (d: any) => {
        const [m] = await app.messages.getByIds([d.message_id]);
        return app.messages.edit(d.message_id, d.body, await seal().check(m.conversation_id, d.body, d.envelope));
      },
      forwardMessages: (d: any) => seal().refuseServerForward(d.message_ids, d.conversation_ids),
      searchMessagesInConversation: (d: any) => app.messages.searchInConversation(d.conversation_id, d.q),
      searchMessagesGlobal: (d: any) => app.messages.searchGlobal(d.q),
      listMyMessageReceipts: () => [],
      listMyStarred: () => app.stars.listMine(),
      toggleStar: (d: any) => app.stars.toggle(d.message_id),
      markRead: () => ({ ok: true }),
    });
  };
  return {
    db,
    id,
    world,
    serve,
    /** Everything the server holds, as text, to search for what it shouldn't know. */
    everything: async () => {
      const tables = await db.sql<{ t: string }[]>`SELECT tablename AS t FROM pg_tables WHERE schemaname = 'public'`;
      const rows = await Promise.all(tables.map(({ t }) => { const q = [`SELECT to_jsonb(x)::text AS row FROM public.${t} x`]; return db.sql<{ row: string }[]>(Object.assign(q, { raw: q }) as never); }));
      return rows.flat().map((r) => r.row).join("\n");
    },
  };
}
