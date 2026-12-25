import { randomUUID } from "node:crypto";
import { afterEach, beforeEach, expect, it } from "vitest";
import { keysIn } from "@/lib/e2ee/chat-keys";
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
  const { devices } = keysIn(await seal(from.user).keysFor([chat]), chat)!;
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
  const on = async (switched = true) => (await seal(asha, switched).keysFor([chat])).chats[chat].on;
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
  await expect(seal().check(chat, "", { ...e, ct: "A".repeat(270_000) })).rejects.toThrow(/Malformed/);
  await expect(seal(ben).check(chat, "", e)).rejects.toThrow(/devices have changed/);
  expect(await seal().check(chat, "", e)).toEqual(e);
  await join(ben);
  await expect(seal().check(chat, "", e)).rejects.toThrow(/devices have changed/);
  await db.sql`UPDATE public.devices SET revoked_at = now() WHERE id = ${b.device}`;
  const now = await lock(a);
  expect((await seal().check(chat, "", now))!.to).not.toHaveProperty(b.id);
  // Not a key too many either: that would be for a device that's signed out.
  await expect(seal().check(chat, "", { ...now, to: { ...now.to, [b.id]: now.to[a.id] } })).rejects.toThrow(/devices have changed/);
});

it("refuses files it could read, before they're uploaded and when they're sent", async () => {
  await join(asha);
  await expect(seal().checkFile(chat, "beach.jpg", "image/jpeg")).resolves.toBeUndefined();
  await join(ben);
  await expect(seal().checkFile(chat, "beach.jpg", "image/jpeg")).rejects.toThrow(/encrypted/);
  await expect(seal().check(chat, "", null, true)).rejects.toThrow(/encrypted/);
  await expect(seal().checkFile(chat, "encrypted.bin", "application/octet-stream")).resolves.toBeUndefined();
  for (const off of [seal(asha, false)]) {
    await expect(off.checkFile(chat, "beach.jpg", "image/jpeg")).resolves.toBeUndefined();
    expect(await off.check(chat, "", null, true)).toBeNull();
  }
});

it("hands each reader only their own copies of the keys", async () => {
  const [a, b] = [await join(asha), await join(ben)];
  const e = await lock(a);
  const [forBen, plain] = await seal(ben).forReader<{ e2ee_envelope?: typeof e | null }>([{ e2ee_envelope: e }, {}]);
  expect(Object.keys(forBen.e2ee_envelope!.to)).toEqual([b.id]);
  expect(forBen.e2ee_envelope).toMatchObject({ ct: e.ct, sig: e.sig });
  expect(plain).toEqual({});
});

it("tells outsiders nothing, and won't copy text for anyone", async () => {
  const a = await join(asha);
  await join(ben);
  const outsider = seal(db.userId);
  expect(await outsider.keysFor([chat])).toEqual({ devices: [], chats: {} });
  await expect(outsider.check(chat, "", await lock(a))).rejects.toThrow();
  await expect(seal().refuseServerForward([], [chat])).rejects.toThrow(/from your device/);
});
