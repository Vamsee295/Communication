/**
 * The recovery key: 128 random bits the person writes down. From it come the same kind of keys a device
 * has, so messages are locked for it like for any device. The server only ever sees the public halves.
 */
import { type DeviceKeys, type PublicDeviceKeys } from "@/lib/e2ee/keys";

// Crockford's base32: no I, L, O or U, so it survives being written by hand.
const LETTERS = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
const BYTES = 16;

const bitsOf = (bytes: Uint8Array) => Array.from(bytes, (b) => b.toString(2).padStart(8, "0")).join("");
const sha256 = async (bytes: Uint8Array<ArrayBuffer>) => new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));

/** 26 letters of key and 2 that catch a slip of the pen, in groups of four. */
async function write(secret: Uint8Array<ArrayBuffer>): Promise<string> {
  const bits = `${bitsOf(secret)}00${bitsOf(await sha256(secret)).slice(0, 10)}`;
  const letters = bits.match(/.{5}/g)!.map((b) => LETTERS[parseInt(b, 2)]);
  return letters.join("").match(/.{4}/g)!.join("-");
}

export const newRecoveryKey = () => write(crypto.getRandomValues(new Uint8Array(BYTES)));

/** Null if it can't be right. Forgives case, spaces, dashes and lookalikes. */
export async function readRecoveryKey(text: string): Promise<Uint8Array<ArrayBuffer> | null> {
  const letters = text.toUpperCase().replace(/[^0-9A-Z]/g, "").replace(/O/g, "0").replace(/[IL]/g, "1");
  if (letters.length !== 28 || [...letters].some((c) => !LETTERS.includes(c))) return null;
  const bits = [...letters].map((c) => LETTERS.indexOf(c).toString(2).padStart(5, "0")).join("");
  const secret = Uint8Array.from({ length: BYTES }, (_, i) => parseInt(bits.slice(i * 8, i * 8 + 8), 2));
  return (await write(secret)).replace(/-/g, "") === letters ? secret : null;
}

/** The same secret and person always give the same keys. */
export async function recoveryKeys(secret: Uint8Array<ArrayBuffer>, userId: string): Promise<DeviceKeys> {
  const base = await crypto.subtle.importKey("raw", secret, "HKDF", false, ["deriveBits"]);
  const pair = async (name: "Ed25519" | "X25519", oid: number, use: KeyUsage[], publicUse: KeyUsage[]): Promise<CryptoKeyPair> => {
    const text = new TextEncoder();
    const seed = await crypto.subtle.deriveBits({ name: "HKDF", hash: "SHA-256", salt: text.encode(`ghostline-recovery-v1\n${userId}`), info: text.encode(name) }, base, 256);
    // PKCS #8 around the bare seed: the only way browsers take one.
    const der = new Uint8Array([0x30, 0x2e, 2, 1, 0, 0x30, 5, 6, 3, 0x2b, 0x65, oid, 4, 0x22, 4, 0x20, ...new Uint8Array(seed)]);
    const { x } = await crypto.subtle.exportKey("jwk", await crypto.subtle.importKey("pkcs8", der, { name }, true, use));
    return {
      privateKey: await crypto.subtle.importKey("pkcs8", der, { name }, false, use),
      publicKey: await crypto.subtle.importKey("jwk", { kty: "OKP", crv: name, x }, { name }, true, publicUse),
    };
  };
  const [signing, agreement] = await Promise.all([pair("Ed25519", 0x70, ["sign"], ["verify"]), pair("X25519", 0x6e, ["deriveBits"], [])]);
  return { signing, agreement };
}

// ── Codes people compare ─────────────────────────────────────────────────────

/** Six groups of five digits: about 100 bits, too many to find a second set of keys that matches. */
async function digits(parts: string[]): Promise<string[]> {
  const hash = new Uint8Array(await crypto.subtle.digest("SHA-512", new TextEncoder().encode(parts.join("\n"))));
  return Array.from({ length: 6 }, (_, i) => {
    const n = hash.subarray(i * 5, i * 5 + 5).reduce((sum, b) => sum * 256 + b, 0);
    return String(n % 100_000).padStart(5, "0");
  });
}

/** One device, shown on both of a person's own devices when one approves the other. */
export const deviceCode = (d: PublicDeviceKeys) => digits(["ghostline-device-code-v1", d.user_id, d.signing_key, d.agreement_key]);

/** Two people's keys, the same on both sides. `devices`: those in use, of both. */
export async function safetyCode(devices: PublicDeviceKeys[], people: [string, string]): Promise<string[]> {
  const sides = await Promise.all(
    [...people].sort().map((who) =>
      digits(["ghostline-safety-v1", who, ...devices.filter((d) => d.user_id === who).map((d) => `${d.signing_key} ${d.agreement_key}`).sort()]),
    ),
  );
  return sides.flat();
}
