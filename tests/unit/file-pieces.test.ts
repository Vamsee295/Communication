import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { createTestDatabase } from "../mocks/test-database";

const here = vi.hoisted(() => ({ db: null as any, me: "" }));
vi.mock("@/lib/infra/postgres/client", () => ({ getPostgresClient: () => here.db.sql }));
vi.mock("@supabase/supabase-js", () => ({
  createClient: () => ({ auth: { getClaims: async () => ({ data: { claims: { sub: here.me } }, error: null }) } }),
}));
const { handleAttachmentApiRequest } = await import("@/lib/attachments.api");
const { AttachmentService } = await import("@/lib/attachments");
const { FILE_SIZE_HEADER, PIECE_BYTES } = await import("@/lib/file-pieces");

beforeAll(async () => {
  here.db = await createTestDatabase();
  here.me = here.db.userId;
}, 30_000);
afterAll(() => here.db.close());

const call = (id: string, from: number, body?: Uint8Array<ArrayBuffer>) =>
  handleAttachmentApiRequest(
    new Request(`http://localhost/api/attachments/${id}?from=${from}`, { method: body ? "PUT" : "GET", body, headers: { authorization: "Bearer t" } }),
  );
const start = async (file_size: number) =>
  (await new AttachmentService(here.db.sql, here.me).start({ conversation_id: here.db.conversationId, filename: "a.pdf", mime_type: "application/pdf", file_size })).attachment.id;

it("a file bigger than one request arrives and comes back whole", async () => {
  const file = new Uint8Array(PIECE_BYTES + 5000).map((_, i) => i % 251);
  const id = await start(file.length);
  expect((await call(id, 0, file.slice(0, PIECE_BYTES))).status).toBe(200);
  await expect(new AttachmentService(here.db.sql, here.me).confirm(id)).rejects.toThrow(/complete/);
  await here.db.sql`UPDATE public.attachments SET status = 'pending' WHERE id = ${id}`;
  expect((await call(id, PIECE_BYTES, file.slice(PIECE_BYTES))).status).toBe(200);
  await new AttachmentService(here.db.sql, here.me).confirm(id);

  const first = await call(id, 0);
  expect(first.headers.get(FILE_SIZE_HEADER)).toBe(String(file.length));
  const back = Buffer.concat([Buffer.from(await first.arrayBuffer()), Buffer.from(await (await call(id, PIECE_BYTES)).arrayBuffer())]);
  expect(back.equals(Buffer.from(file))).toBe(true);
}, 30_000);

it("refuses more than was announced, pieces that are too big, and gaps", async () => {
  const id = await start(100);
  expect((await call(id, 0, new Uint8Array(101))).status).toBe(413);
  expect((await call(id, 50, new Uint8Array(10))).status).toBe(409);
  expect((await call(id, 0, new Uint8Array(60))).status).toBe(200);
  expect((await call(id, 60, new Uint8Array(41))).status).toBe(413);
  expect((await call(await start(9_000_000), 0, new Uint8Array(PIECE_BYTES + 1))).status).toBe(413);
});
