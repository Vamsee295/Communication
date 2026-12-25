import type { Sql } from "postgres";
import { AttachmentService } from "../../../src/lib/attachments";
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
  const serve = (backend: FakeBackend, n: 1 | 2 | 3) => {
    const me = user(n);
    backend.signedInAs = me;
    const app = createServices(me, createPostgresRepositories(db.sql as Sql, me));
    const seal = () => new SealService(db.sql, me, world.switchedOn);
    const files = new AttachmentService(db.sql, me);
    const trim = (rows: any[]) => seal().forReader(rows);
    const withFiles = async (rows: any[]) => {
      const attached = await files.forMessages(rows.map((m) => m.id));
      return (await trim(rows)).map((m) => ({ ...m, attachments: attached[m.id] ?? [] }));
    };
    // As attachments.api.ts does, without the signing in.
    backend.files = async (id, from, bytes) => {
      if (bytes) return void (await db.sql`UPDATE public.attachments SET file_data = CASE WHEN ${from}::int = 0 THEN ${bytes}::bytea ELSE file_data || ${bytes}::bytea END WHERE id = ${id}`);
      const [f] = await db.sql<{ piece: Uint8Array; size: number }[]>`SELECT substring(file_data FROM ${from + 1}::int) AS piece, octet_length(file_data) AS size FROM public.attachments WHERE id = ${id}`;
      return { body: Buffer.from(f.piece), size: f.size };
    };
    Object.assign(backend.handlers, {
      getMyProfile: () => app.profiles.getMe(),
      registerDevice: (d: any) => app.devices.register(d),
      registerDeviceKeys: (d: any) => new DeviceKeyService(db.sql, me).register(d),
      getMyEncryption: async () => (world.switchedOn ? { on: true, keys: await new DeviceKeyService(db.sql, me).mine() } : { on: false, keys: [] }),
      endorseDeviceKeys: (d: any) => new DeviceKeyService(db.sql, me).endorse(d.id, d.endorsed_by, d.endorsement),
      listMissingKeys: (d: any) => new DeviceKeyService(db.sql, me).missing(d.mine, d.target, d.after),
      saveKeyCopies: (d: any) => new DeviceKeyService(db.sql, me).addCopies(d.target, d.copies),
      getChatKeys: (d: any) => seal().keysFor(d.conversation_ids),
      startAttachmentUpload: async ({ kind: _, ...d }: any) => {
        await seal().checkFile(d.conversation_id, d.filename, d.mime_type);
        return files.start(d);
      },
      confirmAttachmentUpload: (d: any) => files.confirm(d.attachment_id),
      sendAttachmentMessage: async ({ envelope, ...d }: any) => files.send({ ...d, e2ee_envelope: await seal().check(d.conversation_id, d.body, envelope, true) }),
      createCall: (d: any) => app.calls.create(d),
      updateCallStatus: (d: any) => app.calls.updateStatus(d.call_id, d.status, d.duration_seconds),
      listConversations: async () => {
        const list = await app.conversations.list();
        const latest = await trim(list.map((c) => c.last_message ?? {}));
        return list.map((c, i) => ({ ...c, last_message: c.last_message && latest[i] }));
      },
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
  /** What each says straight to the other's devices arrives there, and call signals go through the server's rules. */
  const connect = (a: FakeBackend, b: FakeBackend, wire: any[] = []) => {
    for (const [from, to] of [[a, b], [b, a]]) {
      const app = createServices(from.signedInAs, createPostgresRepositories(db.sql as Sql, from.signedInAs));
      from.onBroadcast = (topic, event, payload) => {
        if (!topic.includes("chat:conv:")) return;
        wire.push({ event, payload });
        to.broadcast(1, event, payload);
      };
      from.handlers.sendCallSignal = async ({ event, ...signal }: any) => {
        const { to: _, ...about } = await app.calls.signal(signal.call_id, event);
        wire.push({ event, payload: signal });
        void to.call(event, { ...signal, ...about, from: from.signedInAs });
        return { ok: true };
      };
    }
    return wire;
  };
  return {
    db,
    connect,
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
