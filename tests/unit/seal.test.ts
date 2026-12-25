import { randomUUID } from "node:crypto";
import { afterEach, beforeEach, expect, it } from "vitest";
import { createDeviceKeys, publicKeysOf, type DeviceKeys } from "@/lib/e2ee/keys";
import { encryptMessage } from "@/lib/e2ee/message-crypto";
import { DeviceKeyService } from "@/lib/services/device-key.service";
import { SealService } from "@/lib/services/seal.service";
import { createTestDatabase } from "../mocks/test-database";

let db: Awaited<ReturnType<typeof createTestDatabase>>;
let asha: string, ben: string, chat: string;
const seal = (me = asha, on = true) => new SealService(db.sql, me, on);
type Device = { user: string; device: string; id: string; keys: DeviceKeys };
const join = async (user: string): Promise<Device> => {
  const [{ id: device }] = await db.sql<{ id: string }[]>`INSERT INTO public.devices (user_id, device_key) VALUES (${user}, ${randomUUID()}) RETURNING id`;
  const keys = await createDeviceKeys();
  const { id } = await new DeviceKeyService(db.sql, user).register(await publicKeysOf(keys, user, device));
  return { user, device, id, keys };
};
const lock = async (from: Device) => {
  const { devices } = (await seal(from.user).keysFor([chat]))[chat];
  return encryptMessage({ text: "hi", context: { conversationId: chat, senderId: from.user, clientId: "1" }, sender: { keysId: from.id, keys: from.keys }, devices: devices.filter((d) => d.active) });
};
beforeEach(async () => {
  db = await createTestDatabase();
  [asha, ben, chat] = [randomUUID(), randomUUID(), randomUUID()];
  for (const id of [asha, ben]) await db.sql`INSERT INTO public.profiles (id) VALUES (${id})`;
  await db.sql`INSERT INTO public.conversations (id, kind) VALUES (${chat}, 'direct')`;
  for (const id of [asha, ben]) await db.sql`INSERT INTO public.conversation_members (conversation_id, user_id) VALUES (${chat}, ${id})`;
}, 30_000);
afterEach(() => db.close());

it("a chat is encrypted once both people have a device, only with the switch on, and never goes back", async () => {
  const on = async (switched = true) => (await seal(asha, switched).keysFor([chat]))[chat].on;
  const a = await join(asha);
  expect(await on()).toBe(false);
  const b = await join(ben);
  expect([await on(), await on(false)]).toEqual([true, false]);
  await db.sql`INSERT INTO public.messages (conversation_id, sender_id, body, e2ee_envelope) VALUES (${chat}, ${asha}, '', ${JSON.stringify(await lock(a))}::text::jsonb)`;
  await db.sql`UPDATE public.devices SET revoked_at = now() WHERE id = ${b.device}`;
  expect(await on()).toBe(true);
});

it("takes only envelopes from my device, for every device in the chat", async () => {
  const [a, b] = [await join(asha), await join(ben)];
  const e = await lock(a);
  await expect(seal().check(chat, "readable", null)).rejects.toThrow(/encrypted/);
  await expect(seal().check(chat, "readable", e)).rejects.toThrow(/readable/);
  await expect(seal().check(chat, "", { ...e, ct: 5 })).rejects.toThrow(/Malformed/);
  await expect(seal().check(chat, "", { ...e, ct: "A".repeat(70_000) })).rejects.toThrow(/Malformed/);
  await expect(seal(ben).check(chat, "", e)).rejects.toThrow(/devices have changed/);
  expect(await seal().check(chat, "", e)).toEqual(e);
  await join(ben);
  await expect(seal().check(chat, "", e)).rejects.toThrow(/devices have changed/);
  await db.sql`UPDATE public.devices SET revoked_at = now() WHERE id = ${b.device}`;
  expect((await seal().check(chat, "", await lock(a)))!.to).not.toHaveProperty(b.id);
});

it("tells outsiders nothing, leaves groups out, and won't copy text for anyone", async () => {
  const a = await join(asha);
  await join(ben);
  const outsider = seal(db.userId);
  expect(await outsider.keysFor([chat])).toEqual({});
  await expect(outsider.check(chat, "", await lock(a))).rejects.toThrow();
  await expect(seal().refuseServerForward([], [chat])).rejects.toThrow(/from your device/);
  await db.sql`UPDATE public.conversations SET kind = 'group' WHERE id = ${chat}`;
  expect(await seal().keysFor([chat])).toEqual({});
});
