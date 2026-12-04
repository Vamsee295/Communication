import { describe, it, expect, beforeEach } from "vitest";
import { MessageService } from "@/lib/services/message.service";
import type {
  ConversationRepository,
  MessageRepository,
  ProfileRepository,
} from "@/lib/repositories/ports";
import type { Conversation, Message } from "@/lib/domain/types";

describe("Strict V9 Vanish Mode Classification", () => {
  const currentUserId = "user-1111-1111";
  const convId = "conv-aaaa-aaaa";

  let conversationsStore: Conversation[];
  let messagesStore: Message[];

  let mockConversationsRepo: Partial<ConversationRepository>;
  let mockMessagesRepo: Partial<MessageRepository>;
  let mockProfilesRepo: Partial<ProfileRepository>;
  let msgService: MessageService;

  beforeEach(() => {
    conversationsStore = [
      {
        id: convId,
        kind: "direct",
        created_at: "2026-09-01T10:00:00.000Z",
        last_message_at: "2026-09-01T12:30:00.000Z",
        // This old DB flag MUST NOT override client's normal message intent in V9
        disappearing_messages_enabled: true, 
      },
    ];

    messagesStore = [];

    mockConversationsRepo = {
      getById: async (id) => conversationsStore.find((c) => c.id === id) ?? null,
    };

    mockMessagesRepo = {
      insert: async (row) => {
        const msg: Message = {
          id: `msg-${Date.now()}`,
          conversation_id: row.conversation_id,
          sender_id: row.sender_id,
          body: row.body,
          client_id: row.client_id ?? null,
          created_at: new Date().toISOString(),
          edited_at: null,
          deleted_at: null,
          reply_to_id: row.reply_to_id ?? null,
          forwarded_from_id: row.forwarded_from_id ?? null,
          is_vanish: row.is_vanish ?? false,
        };
        messagesStore.push(msg);
        return msg;
      },
      list: async (cId) => messagesStore.filter((m) => m.conversation_id === cId),
      getByIds: async () => [],
      listHiddenIds: async () => [],
    };

    mockProfilesRepo = {};

    const mockRateLimiter = {
      hit: async () => {},
    };

    msgService = new MessageService(
      currentUserId,
      mockMessagesRepo as MessageRepository,
      mockConversationsRepo as ConversationRepository,
      mockProfilesRepo as ProfileRepository,
      mockRateLimiter as any,
    );
  });

  it("1. Vanish OFF (client explicit) -> Persistent Neon Message, even if DB is stale", async () => {
    // The client explicitly sends is_vanish: false when Vanish Mode is OFF in UI.
    const msg = await msgService.send({
      conversation_id: convId,
      body: "Normal test message",
      is_vanish: false,
    });

    expect(msg.is_vanish).toBe(false);
    expect(messagesStore).toHaveLength(1);
    expect(messagesStore[0].is_vanish).toBe(false);
    expect(messagesStore[0].body).toBe("Normal test message");
  });

  it("2. Stale DB flag does NOT force normal messages into vanish messages", async () => {
    // Test that the V8 legacy behavior (forcing is_vanish=true) is completely removed.
    // We already seeded the DB with disappearing_messages_enabled: true
    expect(conversationsStore[0].disappearing_messages_enabled).toBe(true);

    const msg = await msgService.send({
      conversation_id: convId,
      body: "Should remain normal",
      is_vanish: false, 
    });

    // The backend must trust the client and not override
    expect(msg.is_vanish).toBe(false);
  });
});
