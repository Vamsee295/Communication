import { expect, it } from "vitest";
import { messagePreview } from "@/lib/message-preview";
import { combineReceipts } from "@/lib/receipts";
import { formatStickerPayload, GHOSTLINE_STICKER_PACKS } from "@/lib/stickers";

it("a group message is read only once everyone has read it", () => {
  const row = (message_id: string, delivered: boolean, read: boolean) => ({
    message_id,
    delivered_at: delivered ? "2026-01-01" : null,
    read_at: read ? "2026-01-02" : null,
  });
  const all = combineReceipts([row("a", true, true), row("a", true, false), row("b", true, true), row("b", true, true), row("c", false, false), row("c", true, true)]);
  expect(all.get("a")).toEqual({ delivered_at: "2026-01-01", read_at: null });
  expect(all.get("b")).toEqual({ delivered_at: "2026-01-01", read_at: "2026-01-02" });
  expect(all.get("c")).toEqual({ delivered_at: null, read_at: null });
});

it("stickers, files and the like get a readable name", () => {
  expect(messagePreview(formatStickerPayload(GHOSTLINE_STICKER_PACKS[0].stickers[0]))).toBe("Sticker");
  expect(messagePreview("ghostline:location:1:2:Home")).toBe("Location");
  expect(messagePreview("")).toBe("Attachment");
  expect(messagePreview("ghostline: is that the name?")).toBe("ghostline: is that the name?");
});
