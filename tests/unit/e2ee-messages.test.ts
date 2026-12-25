import { beforeAll, describe, expect, it } from "vitest";
import { createDeviceKeys, fromBase64, publicKeysOf, toBase64, verifyDeviceKeys, type DeviceKeys, type PublicDeviceKeys } from "@/lib/e2ee/keys";
import { decryptMessage, encryptMessage, type Envelope } from "@/lib/e2ee/message-crypto";

type Device = { pub: PublicDeviceKeys; keys: DeviceKeys };
const device = async (id: string, user_id: string): Promise<Device> => {
  const keys = await createDeviceKeys();
  return { keys, pub: { id, user_id, ...(await publicKeysOf(keys, user_id, `device-${id}`)) } };
};
const SECRET = "meet at the old lighthouse at 9 🗼";
const context = { conversationId: "chat-1", senderId: "asha", clientId: "m-1" };

let asha: Device, laptop: Device, ben: Device, eve: Device, all: PublicDeviceKeys[];
beforeAll(async () => {
  [asha, laptop, ben, eve] = await Promise.all([device("a1", "asha"), device("a2", "asha"), device("b1", "ben"), device("e1", "eve")]);
  all = [asha.pub, laptop.pub, ben.pub];
});
const lock = (devices = all, sender = asha) => encryptMessage({ text: SECRET, context, sender: { keysId: sender.pub.id, keys: sender.keys }, devices });
const open = (envelope: unknown, me: Device, over: Partial<typeof context> = {}, devices = [...all, eve.pub]) =>
  decryptMessage({ envelope, context: { ...context, ...over }, me: { ...me.pub, keys: me.keys }, devices });

describe("keys", () => {
  it("can't be taken out of the browser", async () => {
    for (const pair of [asha.keys.signing, asha.keys.agreement])
      for (const format of ["pkcs8", "jwk"] as const) await expect(crypto.subtle.exportKey(format, pair.privateKey)).rejects.toThrow();
  });
  it("only count for the person and device they were made for", async () => {
    expect(await verifyDeviceKeys(asha.pub)).toBe(true);
    for (const change of [{ user_id: "eve" }, { device_id: "other" }, { agreement_key: eve.pub.agreement_key }, { signing_key: eve.pub.signing_key }, { signature: "??" }])
      expect(await verifyDeviceKeys({ ...asha.pub, ...change }), JSON.stringify(change)).toBe(false);
  });
});

describe("messages", () => {
  it("open on every device in the chat, the sender's others too, after a trip through the database", async () => {
    const e = JSON.parse(JSON.stringify(await lock()));
    for (const d of [asha, laptop, ben]) expect(await open(e, d)).toBe(SECRET);
  });
  it("show nothing of the text, and never look the same twice", async () => {
    const [a, b] = [await lock(), await lock()];
    expect(new TextDecoder().decode(fromBase64(a.ct))).not.toContain("lighthouse");
    expect([a.ct === b.ct, a.eph === b.eph, a.iv === b.iv]).toEqual([false, false, false]);
  });
  it("stay shut for anyone else", async () => {
    const e = await lock();
    await expect(open(e, eve)).rejects.toMatchObject({ reason: "not_for_this_device" });
    // Eve swaps in someone else's copy of the key, and signs nothing.
    await expect(open({ ...e, to: { ...e.to, e1: e.to.b1 } }, eve)).rejects.toMatchObject({ reason: "bad_signature" });
  });
  it("can't be changed, moved, credited to someone else, or played again", async () => {
    const e = await lock();
    const flip = (text: string) => { const b = fromBase64(text); b[0] ^= 1; return toBase64(b); };
    for (const change of [{ ct: flip(e.ct) }, { iv: flip(e.iv) }, { eph: eve.pub.agreement_key }, { to: { b1: e.to.b1 } }, { sig: flip(e.sig) }])
      await expect(open({ ...e, ...change }, ben)).rejects.toMatchObject({ reason: "bad_signature" });
    await expect(open(e, ben, { conversationId: "chat-2" })).rejects.toMatchObject({ reason: "bad_signature" });
    await expect(open(e, ben, { clientId: "m-2" })).rejects.toMatchObject({ reason: "bad_signature" });
    await expect(open(e, ben, { senderId: "ben" })).rejects.toMatchObject({ reason: "unknown_sender" });
    // Eve writes one herself and claims it's Asha's.
    await expect(open({ ...(await lock(all, eve)), from: "a1" } satisfies Envelope, ben)).rejects.toMatchObject({ reason: "bad_signature" });
  });
  it("skip a device the server made up in someone's name", async () => {
    const fake = { ...eve.pub, user_id: "ben" };
    expect(Object.keys((await lock([asha.pub, fake])).to)).toEqual(["a1"]);
    await expect(lock([fake])).rejects.toThrow(/No device/);
  });
  it("refuse nonsense", async () => {
    for (const bad of [null, "x", {}, { ...(await lock()), v: 2 }, { ...(await lock()), to: { b1: ["x"] } }])
      await expect(open(bad, ben)).rejects.toMatchObject({ reason: "malformed" });
  });
});
