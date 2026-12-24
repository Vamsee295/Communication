const KINDS: Record<string, string> = { sticker: "Sticker", gif: "GIF", contact: "Contact", location: "Location" };

/** A message in one line. Stickers and the like are stored as `ghostline:sticker:…`, files as no text. */
export function messagePreview(body: string): string {
  const kind = /^ghostline:(\w+):/.exec(body)?.[1];
  return (kind && KINDS[kind]) || body.trim() || "Attachment";
}
