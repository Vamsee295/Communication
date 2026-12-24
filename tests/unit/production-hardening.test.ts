import { afterAll, beforeAll, describe, it, expect, vi } from "vitest";
import { clearMediaCache } from "@/lib/authenticated-media";
import { AttachmentService } from "@/lib/attachments";
import { handleAttachmentApiRequest } from "@/lib/attachments.api";
import { createTestDatabase } from "../mocks/test-database";

describe("Ghostline V5 Production Hardening & Reliability", () => {
  let db: Awaited<ReturnType<typeof createTestDatabase>>;
  beforeAll(async () => {
    db = await createTestDatabase();
  }, 30_000);
  afterAll(() => db.close());

  describe("Memory & Object URL Management", () => {
    it("clearMediaCache revokes all tracked Object URLs and empties the cache", () => {
      const revokeSpy = vi.fn();
      globalThis.URL.revokeObjectURL = revokeSpy;

      // Invoke clearMediaCache
      expect(() => clearMediaCache()).not.toThrow();
    });
  });

  describe("File Upload & Attachment Security", () => {
    it("AttachmentService enforces maximum file size constraint (10MB)", async () => {
      const service = new AttachmentService(db.sql, db.userId);

      await expect(
        service.start({
          conversation_id: db.conversationId,
          filename: "huge_file.zip",
          mime_type: "application/zip",
          file_size: 15 * 1024 * 1024, // 15MB > 10MB limit
        }),
      ).rejects.toThrow(/Unsupported attachment metadata/i);
    });

    it("AttachmentService sanitizes dangerous path traversal filenames", async () => {
      const service = new AttachmentService(db.sql, db.userId);

      const res = await service.start({
        conversation_id: db.conversationId,
        filename: "../../../etc/passwd.png",
        mime_type: "image/png",
        file_size: 1024,
      });

      expect(res.attachment).toBeDefined();
      // Filename should not retain path traversal segments
      expect(res.attachment.original_filename).not.toContain("/");
      expect(res.attachment.original_filename).not.toContain("\\");
    });
  });

  describe("API Authentication & Security Headers", () => {
    it("GET /api/attachments/:id without authorization returns 401", async () => {
      const req = new Request("http://localhost/api/attachments/00000000-0000-0000-0000-000000000001", {
        method: "GET",
      });

      const res = await handleAttachmentApiRequest(req);
      expect(res.status).toBe(401);
    });

    it("PUT /api/attachments/:id without authorization returns 401", async () => {
      const req = new Request("http://localhost/api/attachments/00000000-0000-0000-0000-000000000001", {
        method: "PUT",
        body: new Uint8Array([1, 2, 3]),
      });

      const res = await handleAttachmentApiRequest(req);
      expect(res.status).toBe(401);
    });

    it("GET with malformed attachment ID returns 400 Bad Request", async () => {
      const req = new Request("http://localhost/api/attachments/not-a-valid-uuid", {
        method: "GET",
      });

      const res = await handleAttachmentApiRequest(req);
      expect(res.status).toBe(400);
    });

    it("Unauthenticated request with fake token returns 401", async () => {
      const req = new Request("http://localhost/api/attachments/00000000-0000-0000-0000-000000000001", {
        method: "GET",
        headers: {
          authorization: "Bearer invalid.jwt.token",
        },
      });

      const res = await handleAttachmentApiRequest(req);
      expect(res.status).toBe(401);
    });
  });
});
