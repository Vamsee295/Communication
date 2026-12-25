/**
 * Encrypted messages, envelope version 1. The app uses it through sealed-messages.ts. See docs/e2ee-plan.md.
 *
 * A fresh random key locks the text (AES-256-GCM). That key is locked again for each device: X25519
 * between a one-off key and the device's own, through HKDF-SHA256. The sending device signs it all,
 * together with the chat, the sender and the message's id, so the server can't alter it, credit it to
 * someone else, move it to another chat, or play an old message again as a new one.
 *
 * ponytail: no forward secrecy. Whoever steals a device's keys can open what was sent to it. `v` leaves
 * room for MLS.
 */
import { fromBase64, toBase64, verifyDeviceKeys, verifySignature, type DeviceKeys, type PublicDeviceKeys } from "@/lib/e2ee/keys";

/** Which message this is. All of it comes from the message's row, and all of it is signed. */
export type MessageContext = { conversationId: string; senderId: string; clientId: string };

export type Envelope = {
  v: 1;
  /** The sending device's keys, by id. */
  from: string;
  /** The one-off public key. */
  eph: string;
  iv: string;
  ct: string;
  /** The message key, locked for each device: keys id → iv and locked key. */
  to: Record<string, [iv: string, key: string]>;
  sig: string;
};

export class DecryptError extends Error {
  constructor(public readonly reason: "malformed" | "unknown_sender" | "bad_signature" | "not_for_this_device" | "corrupt") {
    super(`Message could not be decrypted (${reason})`);
    this.name = "DecryptError";
  }
}

const utf8 = (text: string) => new TextEncoder().encode(text);
const random = (n: number) => crypto.getRandomValues(new Uint8Array(n));
const about = (c: MessageContext, from: string) => utf8(["ghostline-message-v1", c.conversationId, c.senderId, c.clientId, from].join("\n"));

const signedPart = (e: Omit<Envelope, "sig">, c: MessageContext) =>
  utf8(JSON.stringify(["ghostline-envelope-v1", c.conversationId, c.senderId, c.clientId, e.from, e.eph, e.iv, e.ct,
    Object.keys(e.to).sort().map((id) => [id, ...e.to[id]])]));

/** The key that locks the message key for one device. */
async function lockFor(mine: CryptoKey, theirs: string, eph: string, keysId: string, agreementKey: string, use: "encrypt" | "decrypt") {
  const publicKey = await crypto.subtle.importKey("raw", fromBase64(theirs), { name: "X25519" }, false, []);
  const shared = await crypto.subtle.deriveBits({ name: "X25519", public: publicKey }, mine, 256);
  const base = await crypto.subtle.importKey("raw", shared, "HKDF", false, ["deriveKey"]);
  return crypto.subtle.deriveKey(
    { name: "HKDF", hash: "SHA-256", salt: fromBase64(eph), info: utf8(["ghostline-wrap-v1", keysId, agreementKey].join("\n")) },
    base,
    { name: "AES-GCM", length: 256 },
    false,
    [use],
  );
}

const messageKey = (raw: BufferSource, use: "encrypt" | "decrypt") => crypto.subtle.importKey("raw", raw, "AES-GCM", false, [use]);

/** Locks a message for `devices`, which should include the sender's own. Devices whose keys don't check out are skipped. */
export async function encryptMessage(input: {
  text: string;
  context: MessageContext;
  sender: { keysId: string; keys: DeviceKeys };
  devices: PublicDeviceKeys[];
}): Promise<Envelope> {
  const { context, sender } = input;
  const genuine = await Promise.all(input.devices.map(verifyDeviceKeys));
  const targets = input.devices.filter((_, i) => genuine[i]);
  if (targets.length === 0) throw new Error("No device to encrypt for");

  const raw = random(32);
  const iv = random(12);
  const ct = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv, additionalData: about(context, sender.keysId) },
    await messageKey(raw, "encrypt"),
    utf8(input.text),
  );
  const oneOff = (await crypto.subtle.generateKey({ name: "X25519" }, false, ["deriveBits"])) as CryptoKeyPair;
  const eph = toBase64(new Uint8Array(await crypto.subtle.exportKey("raw", oneOff.publicKey)));
  const to: Envelope["to"] = {};
  for (const d of targets) {
    const lock = await lockFor(oneOff.privateKey, d.agreement_key, eph, d.id, d.agreement_key, "encrypt");
    const wrapIv = random(12);
    to[d.id] = [toBase64(wrapIv), toBase64(new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv: wrapIv }, lock, raw)))];
  }
  raw.fill(0);

  const unsigned = { v: 1 as const, from: sender.keysId, eph, iv: toBase64(iv), ct: toBase64(new Uint8Array(ct)), to };
  const sig = await crypto.subtle.sign("Ed25519", sender.keys.signing.privateKey, signedPart(unsigned, context));
  return { ...unsigned, sig: toBase64(new Uint8Array(sig)) };
}

/** Whether it has the right shape. Needs no keys, so the server can check too. */
export function isEnvelope(e: unknown): e is Envelope {
  const text = (v: unknown) => typeof v === "string" && v.length > 0;
  const { v, from, eph, iv, ct, to, sig } = (e ?? {}) as Partial<Envelope>;
  return v === 1 && [from, eph, iv, ct, sig].every(text) && typeof to === "object" && to !== null &&
    Object.values(to).every((w) => Array.isArray(w) && w.length === 2 && w.every(text));
}

/** Checks who sent it, then opens it. `devices` must include the sender's, signed out or not. */
export async function decryptMessage(input: {
  envelope: unknown;
  context: MessageContext;
  me: { id: string; agreement_key: string; keys: DeviceKeys };
  devices: PublicDeviceKeys[];
}): Promise<string> {
  const { envelope: e, context, me } = input;
  if (!isEnvelope(e)) throw new DecryptError("malformed");
  const sender = input.devices.find((d) => d.id === e.from);
  if (!sender || sender.user_id !== context.senderId || !(await verifyDeviceKeys(sender))) throw new DecryptError("unknown_sender");
  const signed = await verifySignature(sender.signing_key, e.sig, signedPart(e, context)).catch(() => false);
  if (!signed) throw new DecryptError("bad_signature");
  const mine = Object.hasOwn(e.to, me.id) ? e.to[me.id] : undefined;
  if (!mine) throw new DecryptError("not_for_this_device");
  try {
    const lock = await lockFor(me.keys.agreement.privateKey, e.eph, e.eph, me.id, me.agreement_key, "decrypt");
    const raw = await crypto.subtle.decrypt({ name: "AES-GCM", iv: fromBase64(mine[0]) }, lock, fromBase64(mine[1]));
    const text = await crypto.subtle.decrypt(
      { name: "AES-GCM", iv: fromBase64(e.iv), additionalData: about(context, e.from) },
      await messageKey(raw, "decrypt"),
      fromBase64(e.ct),
    );
    return new TextDecoder().decode(text);
  } catch {
    throw new DecryptError("corrupt");
  }
}
