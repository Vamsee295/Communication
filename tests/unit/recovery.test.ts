import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, expect, it } from "vitest";
import { keysIn } from "@/lib/e2ee/chat-keys";
import { createDeviceKeys, endorse, publicKeysOf, type DeviceKeys, type PublicDeviceKeys } from "@/lib/e2ee/keys";
import { copyKey, decryptMessage, encryptMessage, type Reader } from "@/lib/e2ee/message-crypto";
import { deviceCode, newRecoveryKey, readRecoveryKey, recoveryKeys, safetyCode } from "@/lib/e2ee/recovery";
import { DeviceKeyService } from "@/lib/services/device-key.service";
import { SealService } from "@/lib/services/seal.service";
import { createTestDatabase } from "../mocks/test-database";

let db: Awaited<ReturnType<typeof createTestDatabase>>;
let asha: string, ben: string, chat: string;
type Mine = PublicDeviceKeys & { keys: DeviceKeys };
const add = async (user: string, keys: DeviceKeys, device: string): Promise<Mine> => {
  const claim = await publicKeysOf(keys, user, device);
  return { ...claim, ...(await new DeviceKeyService(db.sql, user).register(claim)), user_id: user, keys };
};
const join = async (user: string) => {
  const [{ id }] = await db.sql<{ id: string }[]>`INSERT INTO public.devices (user_id, device_key) VALUES (${user}, ${randomUUID()}) RETURNING id`;
  return add(user, await createDeviceKeys(), id);
};
const devices = async () => keysIn(await new SealService(db.sql, asha, true).keysFor([chat]), chat)!.devices;
const say = async (from: Mine, text: string) => {
  const id = randomUUID();
  const e = await encryptMessage({ text, context: { conversationId: chat, senderId: from.user_id, clientId: id }, sender: { keysId: from.id, keys: from.keys }, devices: (await devices()).filter((d) => d.active) });
  await new SealService(db.sql, from.user_id, true).check(chat, "", e);
  await db.sql`INSERT INTO public.messages (id, conversation_id, sender_id, body, client_id, e2ee_envelope) VALUES (${id}, ${chat}, ${from.user_id}, '', ${id}, ${JSON.stringify(e)}::text::jsonb)`;
  return id;
};
const read = async (id: string, reader: Reader) => {
  const [m] = await db.sql<{ sender_id: string; e2ee_envelope: unknown }[]>`SELECT sender_id, e2ee_envelope FROM public.messages WHERE id = ${id}`;
  return decryptMessage({ envelope: m.e2ee_envelope, context: { conversationId: chat, senderId: m.sender_id, clientId: id }, me: reader, devices: await devices() });
};
beforeEach(async () => {
  db = await createTestDatabase();
  [asha, ben, chat] = [randomUUID(), randomUUID(), randomUUID()];
  for (const id of [asha, ben]) await db.sql`INSERT INTO public.profiles (id) VALUES (${id})`;
  await db.sql`INSERT INTO public.conversations (id, kind) VALUES (${chat}, 'direct')`;
  for (const id of [asha, ben]) await db.sql`INSERT INTO public.conversation_members (conversation_id, user_id) VALUES (${chat}, ${id})`;
}, 30_000);
afterEach(() => db.close());

it("a recovery key can be read back however it's typed, and a slip is caught", async () => {
  const key = await newRecoveryKey();
  expect(key).toMatch(/^([0-9A-HJKMNP-TV-Z]{4}-){6}[0-9A-HJKMNP-TV-Z]{4}$/);
  const secret = await readRecoveryKey(key);
  expect(secret).toHaveLength(16);
  expect(await readRecoveryKey(` ${key.toLowerCase().replace(/-/g, " ").replace(/0/g, "o").replace(/1/g, "l")} `)).toEqual(secret);
  const slip = (key[0] === "7" ? "8" : "7") + key.slice(1);
  for (const bad of [slip, key.slice(1), "", "U".repeat(28)]) expect(await readRecoveryKey(bad), bad).toBeNull();
  // Always the same keys for one person, others for someone else.
  const signing = async (who: string) => (await publicKeysOf(await recoveryKeys(secret!, who), who, who)).signing_key;
  expect(await signing(asha)).toBe(await signing(asha));
  expect(await signing(asha)).not.toBe(await signing(ben));
});

it("brings old messages to a new device, and new ones are locked for it by themselves", async () => {
  const [phone, bens] = [await join(asha), await join(ben)];
  const old = await say(bens, "before the key");
  const secret = (await readRecoveryKey(await newRecoveryKey()))!;
  const recovery = await add(asha, await recoveryKeys(secret, asha), asha);
  const mine = new DeviceKeyService(db.sql, asha);
  const copy = async (from: Mine, to: Mine) => {
    const page = await mine.missing(from.id, to.id);
    return mine.addCopies(to.id, await Promise.all(page.map(async (m) => ({ message_id: m.id, sig: m.sig, copy: await copyKey(m, m.copy, from, to) }))));
  };
  expect(await copy(phone, recovery)).toEqual([chat]);
  expect(await copy(phone, recovery)).toEqual([]);
  const later = await say(bens, "after the key");

  // The phone is lost. All that's left is what was written down.
  await db.sql`DELETE FROM public.devices WHERE id = ${phone.device_id}`;
  const laptop = await join(asha);
  await expect(read(old, laptop)).rejects.toMatchObject({ reason: "not_for_this_device" });
  await copy({ ...recovery, keys: await recoveryKeys(secret, asha) }, laptop);
  expect([await read(old, laptop), await read(later, laptop)]).toEqual(["before the key", "after the key"]);
});

it("nobody can add copies for someone else, or see which are missing", async () => {
  const [a, b] = [await join(asha), await join(ben)];
  const id = await say(b, "hi");
  const a2 = await join(asha);
  const [m] = await new DeviceKeyService(db.sql, asha).missing(a.id, a2.id);
  const copies = [{ message_id: id, sig: m.sig, copy: await copyKey(m, m.copy, a, a2) }];
  expect(await new DeviceKeyService(db.sql, ben).missing(b.id, a2.id)).toEqual([]);
  expect(await new DeviceKeyService(db.sql, ben).addCopies(a2.id, copies)).toEqual([]);
  // Edited meanwhile: the old key is no use, and must not look like the new one.
  expect(await new DeviceKeyService(db.sql, asha).addCopies(a2.id, [{ ...copies[0], sig: "other" }])).toEqual([]);
  expect(await new DeviceKeyService(db.sql, asha).addCopies(a2.id, copies)).toEqual([chat]);
});

it("keeps only what one of my own keys really said about another", async () => {
  const [a, a2, b] = [await join(asha), await join(asha), await join(ben)];
  const mine = new DeviceKeyService(db.sql, asha);
  const good = await endorse(a.keys, a.signing_key, a2);
  await expect(mine.endorse(a2.id, a.id, await endorse(b.keys, a.signing_key, a2))).rejects.toThrow(/check out/);
  await expect(mine.endorse(b.id, a.id, good)).rejects.toThrow(/Not one of your/);
  await mine.endorse(a2.id, a.id, good);
  expect((await mine.mine()).find((k) => k.id === a2.id)).toMatchObject({ endorsed_by: a.id, endorsement: good });
});

it("the safety code is the same for both, and changes with anyone's keys", async () => {
  await Promise.all([join(asha), join(ben)]);
  const code = await safetyCode(await devices(), [asha, ben]);
  expect(code).toHaveLength(12);
  expect(code.every((g) => /^\d{5}$/.test(g))).toBe(true);
  expect(await safetyCode((await devices()).reverse(), [ben, asha])).toEqual(code);
  const extra = await join(ben);
  expect(await safetyCode(await devices(), [asha, ben])).not.toEqual(code);
  expect(await deviceCode(extra)).toHaveLength(6);
});

it("works on a database that hasn't had the script yet, and the script can run twice", async () => {
  await db.sql`ALTER TABLE public.device_keys DROP COLUMN endorsed_by, DROP COLUMN endorsement`;
  await Promise.all([join(asha), join(ben)]);
  expect(await devices()).toMatchObject([{ endorsed_by: null, endorsement: null }, { endorsed_by: null }]);
  const steps = readFileSync("scripts/e2ee-stage-3-6.sql", "utf8").replace(/--.*$/gm, "").split(";").map((q) => q.trim()).filter(Boolean);
  for (const q of [...steps, ...steps]) await db.sql(Object.assign([q], { raw: [q] }) as never);
  const [{ n }] = await db.sql<{ n: number }[]>`SELECT count(*)::int AS n FROM information_schema.columns WHERE table_name = 'device_keys' AND column_name LIKE 'endorse%'`;
  expect(n).toBe(2);
});
