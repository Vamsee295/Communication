import fs from "node:fs";
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, expect, it } from "vitest";
import { createDeviceKeys, publicKeysOf } from "@/lib/e2ee/keys";
import { DeviceKeyService } from "@/lib/services/device-key.service";
import { createTestDatabase } from "../mocks/test-database";

let db: Awaited<ReturnType<typeof createTestDatabase>>;
let other: ReturnType<typeof randomUUID>;
beforeAll(async () => {
  db = await createTestDatabase();
  other = randomUUID();
  await db.sql`INSERT INTO public.profiles (id, username) VALUES (${other}, 'other')`;
}, 30_000);
afterAll(() => db.close());
const device = async (user: string = db.userId) =>
  (await db.sql<{ id: string }[]>`INSERT INTO public.devices (user_id, device_key) VALUES (${user}, ${randomUUID()}) RETURNING id`)[0].id;
const register = (keys: Awaited<ReturnType<typeof publicKeysOf>>, user: string = db.userId) => new DeviceKeyService(db.sql, user).register(keys);

it("the same keys keep the same id; new ones get another, and the old stay", async () => {
  const id = await device();
  const first = await publicKeysOf(await createDeviceKeys(), db.userId, id);
  const saved = await register(first);
  expect(await register(first)).toEqual(saved);
  expect((await register(await publicKeysOf(await createDeviceKeys(), db.userId, id))).id).not.toBe(saved.id);
  await db.sql`DELETE FROM public.devices WHERE id = ${id}`;
  expect(await db.sql`SELECT id FROM public.device_keys WHERE device_id = ${id}`).toHaveLength(2);
});

it("only for my own device, still signed in, with keys made for it", async () => {
  const keys = await createDeviceKeys();
  const mine = await device();
  const theirs = await device(other);
  await expect(register(await publicKeysOf(keys, db.userId, theirs))).rejects.toThrow(/not found/);
  await expect(register(await publicKeysOf(keys, other, mine))).rejects.toThrow(/check out/);
  await db.sql`UPDATE public.devices SET revoked_at = now() WHERE id = ${mine}`;
  await expect(register(await publicKeysOf(keys, db.userId, mine))).rejects.toThrow(/not found/);
  // The same browser keys can't be claimed for a second account.
  const [a, b] = [await device(), await device(other)];
  await register(await publicKeysOf(keys, db.userId, a));
  await expect(register(await publicKeysOf(keys, other, b), other)).rejects.toThrow(/another device/);
});

it("the change for the live database matches schema.sql, and can run twice", async () => {
  const sql = fs.readFileSync("scripts/e2ee-stage-1.sql", "utf8");
  expect(fs.readFileSync("src/lib/infra/postgres/schema.sql", "utf8").replaceAll("\r\n", "\n")).toContain(sql.replaceAll("\r\n", "\n").split("-- Public keys")[1].trim());
  const steps = sql.replace(/--.*$/gm, "").split(";").map((s) => s.trim()).filter(Boolean);
  for (const step of [...steps, ...steps]) {
    expect(step).toMatch(/^(CREATE (TABLE|INDEX) IF NOT EXISTS|ALTER TABLE \S+ ADD COLUMN IF NOT EXISTS) /); // only adds
    await db.sql(Object.assign([step], { raw: [step] }));
  }
});
