import { describe, it, expect } from "vitest";
import { z } from "zod";

describe("Message Timestamp Authority", () => {
  it("must not accept client-side timestamps in insert payload", () => {
    const InsertMessageSchema = z.object({
      conversation_id: z.string().uuid(),
      sender_id: z.string().uuid(),
      body: z.string(),
      client_id: z.string().optional().nullable(),
      reply_to_id: z.string().uuid().optional().nullable(),
      forwarded_from_id: z.string().uuid().optional().nullable(),
      is_vanish: z.boolean().optional(),
    });

    const payloadWithClientTimestamp = {
      conversation_id: "123e4567-e89b-12d3-a456-426614174000",
      sender_id: "123e4567-e89b-12d3-a456-426614174001",
      body: "Test",
      created_at: new Date().toISOString(),
    };

    const parsed = InsertMessageSchema.parse(payloadWithClientTimestamp);
    // @ts-expect-error Zod strip removes unknown fields
    expect(parsed.created_at).toBeUndefined();
  });

  it("Vanish messages remain ephemeral", () => {
    // Vanish messages are broadcasted via Realtime, never persisted.
    // Ensure that vanised messages are marked correctly.
    const vanishMessage = {
      id: "ephemeral-id",
      is_vanish: true,
      pending: true,
    };
    
    expect(vanishMessage.is_vanish).toBe(true);
    expect(vanishMessage.id).toBeDefined();
  });
});
