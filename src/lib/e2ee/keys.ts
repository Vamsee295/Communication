/**
 * A device's keys. Two pairs, made by the browser itself: one signs (Ed25519), one agrees on secrets
 * (X25519). The private halves can be used but not read, even by our own code, so they can't be copied out.
 */
export type DeviceKeys = { signing: CryptoKeyPair; agreement: CryptoKeyPair };

/** What everyone may know about a device, as kept by the server. Base64. */
export type PublicDeviceKeys = {
  id: string;
  user_id: string;
  device_id: string;
  signing_key: string;
  agreement_key: string;
  /** Made with signing_key, over agreement_key and whose device this is. */
  signature: string;
};

export function toBase64(bytes: Uint8Array): string {
  let text = "";
  for (let i = 0; i < bytes.length; i += 0x8000) text += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(text);
}

export const fromBase64 = (text: string): Uint8Array<ArrayBuffer> => Uint8Array.from(atob(text), (c) => c.charCodeAt(0));

/** Fails on browsers that can't do this (before Chrome 137, Firefox 130 and Safari 17). */
export async function createDeviceKeys(): Promise<DeviceKeys> {
  const [signing, agreement] = await Promise.all([
    crypto.subtle.generateKey({ name: "Ed25519" }, false, ["sign", "verify"]),
    crypto.subtle.generateKey({ name: "X25519" }, false, ["deriveBits"]),
  ]);
  return { signing: signing as CryptoKeyPair, agreement: agreement as CryptoKeyPair };
}

/** Naming the owner stops the server passing one person's keys off as someone else's. */
const claim = (userId: string, deviceId: string, agreementKey: string) =>
  new TextEncoder().encode(["ghostline-device-v1", userId, deviceId, agreementKey].join("\n"));

export async function publicKeysOf(keys: DeviceKeys, userId: string, deviceId: string) {
  const raw = async (key: CryptoKey) => toBase64(new Uint8Array(await crypto.subtle.exportKey("raw", key)));
  const [signing_key, agreement_key] = await Promise.all([raw(keys.signing.publicKey), raw(keys.agreement.publicKey)]);
  const signature = await crypto.subtle.sign("Ed25519", keys.signing.privateKey, claim(userId, deviceId, agreement_key));
  return { device_id: deviceId, signing_key, agreement_key, signature: toBase64(new Uint8Array(signature)) };
}

/** Whether these keys belong together, and to this person's device. Never throws. */
export async function verifyDeviceKeys(device: Omit<PublicDeviceKeys, "id">): Promise<boolean> {
  try {
    if (fromBase64(device.agreement_key).length !== 32) return false;
    return await verifySignature(device.signing_key, device.signature, claim(device.user_id, device.device_id, device.agreement_key));
  } catch {
    return false;
  }
}

/** One of a person's keys saying "this one is mine too", so others needn't wonder when it turns up. */
const vouching = (userId: string, by: { signing_key: string }, d: PublicDeviceKeys) =>
  new TextEncoder().encode(["ghostline-endorse-v1", userId, by.signing_key, d.device_id, d.signing_key, d.agreement_key].join("\n"));

export async function endorse(by: DeviceKeys, bySigningKey: string, device: PublicDeviceKeys): Promise<string> {
  const sig = await crypto.subtle.sign("Ed25519", by.signing.privateKey, vouching(device.user_id, { signing_key: bySigningKey }, device));
  return toBase64(new Uint8Array(sig));
}

/** Only counts between keys of the same person. Never throws. */
export async function verifyEndorsement(by: PublicDeviceKeys, device: PublicDeviceKeys, endorsement: string): Promise<boolean> {
  if (by.user_id !== device.user_id || by.signing_key === device.signing_key) return false;
  return verifySignature(by.signing_key, endorsement, vouching(device.user_id, by, device)).catch(() => false);
}

export async function verifySignature(signingKey: string, signature: string, data: Uint8Array<ArrayBuffer>): Promise<boolean> {
  const key = await crypto.subtle.importKey("raw", fromBase64(signingKey), { name: "Ed25519" }, false, ["verify"]);
  return crypto.subtle.verify("Ed25519", key, fromBase64(signature), data);
}
