import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, expect, it } from "vitest";
import { combineReceipts } from "@/lib/receipts";
import { PostgresMessageRepository } from "@/lib/repositories/postgres/postgres-message-repository";
import { createTestDatabase } from "../mocks/test-database";

let db: Awaited<ReturnType<typeof createTestDatabase>>;
const [asha, leo] = [randomUUID(), randomUUID()];

beforeAll(async () => {
  db = await createTestDatabase();
  for (const [id, name] of [[asha, "asha"], [leo, "leo"]]) {
    await db.sql`INSERT INTO public.profiles (id, username) VALUES (${id}, ${name})`;
    await db.sql`INSERT INTO public.conversation_members (conversation_id, user_id) VALUES (${db.conversationId}, ${id})`;
  }
}, 30_000);
afterAll(() => db.close());

it("goes from sent to delivered to read, as each person's app catches up", async () => {
  const repo = new PostgresMessageRepository(db.sql);
  const [{ id }] = await db.sql<{ id: string }[]>`
    INSERT INTO public.messages (conversation_id, sender_id, body) VALUES (${db.conversationId}, ${db.userId}, 'Hi') RETURNING id`;
  const state = async () => combineReceipts(await repo.listReceiptsForMessages([id])).get(id)!;
  const ashas = async () => (await repo.listReceipts(id)).find((r) => r.user_id === asha)!;

  expect(await state()).toEqual({ delivered_at: null, read_at: null });

  // The sender is told, once.
  const sender = [{ conversation_id: db.conversationId, sender_id: db.userId }];
  expect(await repo.markReceiptsDelivered(asha, "2026-01-01T10:00:00Z")).toEqual(sender);
  expect(await repo.markReceiptsDelivered(asha, "2026-01-01T10:00:01Z")).toEqual([]);
  expect((await state()).delivered_at).toBeNull(); // Leo's app hasn't got it yet
  await repo.markReceiptsDelivered(leo, "2026-01-01T10:05:00Z");
  expect((await state()).delivered_at).not.toBeNull();

  // Loading the list again doesn't move the time.
  const first = (await ashas()).delivered_at;
  await repo.markReceiptsDelivered(asha, "2026-01-01T11:00:00Z");
  expect((await ashas()).delivered_at).toBe(first);

  expect(await repo.markReceiptsRead(asha, [id], "2026-01-01T12:00:00Z")).toEqual(sender);
  expect(await repo.markReceiptsRead(asha, [id], "2026-01-01T12:00:01Z")).toEqual([]);
  expect((await ashas()).delivered_at).toBe(first);
  expect((await state()).read_at).toBeNull();
  await repo.markReceiptsRead(leo, [id], "2026-01-01T12:00:00Z");
  expect((await state()).read_at).not.toBeNull();
});

it("reading a message that was never marked delivered counts as both", async () => {
  const repo = new PostgresMessageRepository(db.sql);
  const [{ id }] = await db.sql<{ id: string }[]>`
    INSERT INTO public.messages (conversation_id, sender_id, body) VALUES (${db.conversationId}, ${db.userId}, 'Again') RETURNING id`;
  await repo.markReceiptsRead(asha, [id], "2026-01-01T12:00:00Z");
  const receipt = (await repo.listReceipts(id)).find((r) => r.user_id === asha)!;
  expect(receipt.delivered_at).not.toBeNull();
  expect(receipt.delivered_at).toBe(receipt.read_at);
});
