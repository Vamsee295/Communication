/**
 * Encrypted files. Each has its own random key, which travels inside the encrypted message, with the
 * file's real name and type. The server stores bytes it can't open, under a name that says nothing.
 *
 * ponytail: the whole file at once, so it's all in memory. Fine up to the 10 MB limit.
 */
import { fromBase64, toBase64 } from "@/lib/e2ee/keys";

/** What the server is told instead of the real name and type. */
export const LOCKED_NAME = "encrypted.bin";
export const LOCKED_TYPE = "application/octet-stream";
/** How much bigger a file gets: the nonce and the seal. */
export const LOCKED_EXTRA = 28;

export type SealedFile = { id: string; key: string; name: string; type: string; size: number };

export async function lockFile(file: Blob): Promise<{ locked: File; key: string }> {
  const raw = crypto.getRandomValues(new Uint8Array(32));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await crypto.subtle.importKey("raw", raw, "AES-GCM", false, ["encrypt"]);
  const data = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, await file.arrayBuffer());
  return { locked: new File([iv, data], LOCKED_NAME, { type: LOCKED_TYPE }), key: toBase64(raw) };
}

/** Throws if even one byte was changed. */
export async function openFile(data: Blob, file: Pick<SealedFile, "key" | "type">): Promise<Blob> {
  const bytes = new Uint8Array(await data.arrayBuffer());
  const key = await crypto.subtle.importKey("raw", fromBase64(file.key), "AES-GCM", false, ["decrypt"]);
  return new Blob([await crypto.subtle.decrypt({ name: "AES-GCM", iv: bytes.subarray(0, 12) }, key, bytes.subarray(12))], { type: safeType(file.type) });
}

/** The sender chose the type, so nothing that could run as a page on our site (HTML, SVG) keeps it. */
export const safeType = (type: string) => (/^(image\/(?!svg)|video\/|audio\/|application\/pdf$)[\w.+-]*(;\s*codecs=[\w.,"-]+)?$/i.test(type) || type === "application/pdf" ? type : LOCKED_TYPE);

/** Keys of the files in messages opened here. In memory only: the messages themselves bring them back. */
const files = new Map<string, SealedFile>();
export const rememberFile = (file: SealedFile) => void files.set(file.id, file);
export const fileKey = (id: string) => files.get(id);
export const forgetFiles = () => files.clear();
