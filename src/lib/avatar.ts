import { z } from "zod";

/** Photos are cropped to this square before upload. */
export const AVATAR_SIZE = 320;
/** Decoded size limit. A 320px JPEG is normally 15 to 40 KB. */
export const AVATAR_MAX_BYTES = 100 * 1024;

const DATA_URL = /^data:image\/jpeg;base64,([A-Za-z0-9+/]+={0,2})$/;

/** Decodes a stored or submitted photo. Null unless it really is a small JPEG. */
export function decodeAvatar(dataUrl: string): Uint8Array | null {
  if (dataUrl.length > AVATAR_MAX_BYTES * 1.4) return null;
  const base64 = DATA_URL.exec(dataUrl)?.[1];
  if (!base64) return null;
  let bytes: Uint8Array;
  try {
    bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
  } catch {
    return null;
  }
  const isJpeg = bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  return isJpeg && bytes.length <= AVATAR_MAX_BYTES ? bytes : null;
}

/** Server-side check for a submitted photo; null removes it. */
export const photoSchema = z
  .string()
  .refine((v) => decodeAvatar(v) !== null, "That photo can't be used")
  .nullable();

/**
 * Centre-crops a picture to a small square JPEG in the browser. Redrawing it also drops
 * the original's metadata, including where it was taken.
 */
export async function makeAvatar(file: File): Promise<string> {
  const bitmap = await createImageBitmap(file);
  try {
    const side = Math.min(bitmap.width, bitmap.height);
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = AVATAR_SIZE;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Canvas unavailable");
    ctx.fillStyle = "#ffffff"; // JPEG has no transparency
    ctx.fillRect(0, 0, AVATAR_SIZE, AVATAR_SIZE);
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(
      bitmap,
      (bitmap.width - side) / 2,
      (bitmap.height - side) / 2,
      side,
      side,
      0,
      0,
      AVATAR_SIZE,
      AVATAR_SIZE,
    );
    return canvas.toDataURL("image/jpeg", 0.85);
  } finally {
    bitmap.close();
  }
}
