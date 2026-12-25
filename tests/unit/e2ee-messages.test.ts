import { beforeAll, describe, expect, it } from "vitest";
import { createDeviceKeys, fromBase64, publicKeysOf, toBase64, verifyDeviceKeys, type DeviceKeys, type PublicDeviceKeys } from "@/lib/e2ee/keys";
import { LOCKED_EXTRA, LOCKED_NAME, lockFile, openFile, safeType } from "@/lib/e2ee/file-crypto";
import { copyKey, decryptMessage, encryptMessage, type Envelope } from "@/lib/e2ee/message-crypto";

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
    // Someone else's copy of the key is no use to Eve.
    await expect(open({ ...e, to: { ...e.to, e1: e.to.b1 } }, eve)).rejects.toMatchObject({ reason: "corrupt" });
  });
  it("can be opened by a device added later, once one that could open it locks another copy", async () => {
    const e = await lock();
    const phone = await device("b2", "ben");
    const copy = await copyKey(e, e.to.b1, { ...ben.pub, keys: ben.keys }, phone.pub);
    expect(await open({ ...e, to: { b2: copy } }, phone)).toBe(SECRET);
    // Only for that device, and only this message's key.
    await expect(open({ ...e, to: { e1: copy } }, eve)).rejects.toMatchObject({ reason: "corrupt" });
    await expect(open({ ...(await lock()), to: { b2: copy } }, phone)).rejects.toMatchObject({ reason: "corrupt" });
    await expect(copyKey(e, e.to.b1, { ...eve.pub, keys: eve.keys }, phone.pub)).rejects.toThrow();
  });
  it("can't be changed, moved, credited to someone else, or played again", async () => {
    const e = await lock();
    const flip = (text: string) => { const b = fromBase64(text); b[0] ^= 1; return toBase64(b); };
    for (const change of [{ ct: flip(e.ct) }, { iv: flip(e.iv) }, { eph: eve.pub.agreement_key }, { kc: flip(e.kc) }, { sig: flip(e.sig) }])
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

describe("files", () => {
  const photo = new File([new Uint8Array(3000).fill(7)], "Asha at the beach.jpg", { type: "image/jpeg" });
  it("open again exactly, and say nothing about themselves until then", async () => {
    const { locked, key } = await lockFile(photo);
    expect([locked.name, locked.type, locked.size]).toEqual([LOCKED_NAME, "application/octet-stream", photo.size + LOCKED_EXTRA]);
    const opened = await openFile(locked, { key, type: photo.type });
    expect(opened.type).toBe("image/jpeg");
    expect(new Uint8Array(await opened.arrayBuffer())).toEqual(new Uint8Array(await photo.arrayBuffer()));
  });
  it("don't open with another key, or after a change", async () => {
    const { locked, key } = await lockFile(photo);
    await expect(openFile(locked, { key: (await lockFile(photo)).key, type: "" })).rejects.toThrow();
    const bytes = new Uint8Array(await locked.arrayBuffer());
    bytes[500] ^= 1;
    await expect(openFile(new Blob([bytes]), { key, type: "" })).rejects.toThrow();
  });
  it("never come back as something that could run on our site", () => {
    for (const ok of ["image/png", "video/mp4", "audio/webm;codecs=opus", "application/pdf"]) expect(safeType(ok)).toBe(ok);
    for (const bad of ["text/html", "image/svg+xml", "application/xhtml+xml", "", "image/png\ntext/html", "application/pdfx"]) expect(safeType(bad), bad).toBe("application/octet-stream");
  });
});
