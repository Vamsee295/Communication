import { createHash } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import { AVATAR_MAX_BYTES, decodeAvatar } from "@/lib/avatar";
import { handleAvatarRequest } from "@/lib/avatars.api";

const jpeg = (size = 20) => {
  const b = Buffer.alloc(size, 1);
  b.set([0xff, 0xd8, 0xff]);
  return `data:image/jpeg;base64,${b.toString("base64")}`;
};
const id = "00000000-0000-4000-8000-000000000001";
const md5 = (s: string) => createHash("md5").update(s).digest("hex");
const get = (path: string) => new Request(`https://x.test${path}`);

describe("profile photos", () => {
  it("accepts only small real JPEGs", () => {
    expect(decodeAvatar(jpeg())?.length).toBe(20);
    expect(decodeAvatar(jpeg(AVATAR_MAX_BYTES + 1))).toBeNull();
    expect(decodeAvatar("https://tracker.test/me.jpg")).toBeNull();
    expect(decodeAvatar("data:image/svg+xml;base64,PHN2Zz4=")).toBeNull();
    expect(decodeAvatar(`data:image/jpeg;base64,${btoa("<script>")}`)).toBeNull();
  });

  it("serves the photo for a full link", async () => {
    const db = vi.fn().mockResolvedValue([{ avatar_url: jpeg() }]);
    const res = await handleAvatarRequest(get(`/api/avatars/${id}?v=${md5(jpeg())}`), db as never);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("image/jpeg");
    expect((await res.arrayBuffer()).byteLength).toBe(20);
  });

  it("looks up group photos in conversations, not profiles", async () => {
    const db = vi.fn().mockResolvedValue([{ avatar_url: jpeg() }]);
    const res = await handleAvatarRequest(get(`/api/avatars/groups/${id}?v=${md5(jpeg())}`), db as never);
    expect(res.status).toBe(200);
    expect(db.mock.calls[0][0].join("")).toContain("public.conversations");
  });

  it("gives nothing for a user id without the photo's hash", async () => {
    const db = vi.fn();
    expect((await handleAvatarRequest(get(`/api/avatars/${id}`), db as never)).status).toBe(404);
    expect((await handleAvatarRequest(get(`/api/avatars/nope?v=${md5("a")}`), db as never)).status).toBe(404);
    expect(db).not.toHaveBeenCalled();
  });
});
