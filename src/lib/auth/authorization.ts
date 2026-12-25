import { AuthorizationError, NotFoundError, ValidationError } from "@/lib/domain/errors";
import { canPerformGroupAction } from "@/lib/auth/group-permissions";
import type { Call, Conversation, Friendship, GroupAction, Message } from "@/lib/domain/types";
import type {
  CallRepository,
  ConversationRepository,
  FriendshipRepository,
  MessageRepository,
  PreferenceRepository,
} from "@/lib/repositories/ports";

export interface IConversationPolicy {
  requireMembership(userId: string, conversationId: string): Promise<Conversation>;
  requireMemberships(userId: string, conversationIds: string[]): Promise<Map<string, boolean>>;
  /**
   * Everything that puts something in a chat goes through here. In a direct chat, neither person may
   * have blocked the other. In a group, every action listed must be allowed; none only checks blocking.
   */
  requireCanSend(userId: string, conversationId: string, actions?: GroupAction[]): Promise<void>;
}

export interface IMessagePolicy {
  requireAccess(userId: string, messageId: string): Promise<Message>;
  requireOwner(userId: string, messageId: string): Promise<Message>;
  requireReplyValid(conversationId: string, replyToId: string): Promise<Message>;
  requireForwardAccess(userId: string, messageIds: string[]): Promise<Message[]>;
}

export interface ICallPolicy {
  requireParticipant(userId: string, callId: string): Promise<Call>;
  requireInitiation(userId: string, conversationId: string, calleeId: string): Promise<void>;
}

export interface IFriendshipPolicy {
  requireParticipant(userId: string, friendshipId: string): Promise<Friendship>;
}

/**
 * Conversation Authorization Policy
 * Enforces membership before reading, sending, pinning, or fetching metadata.
 */
export class ConversationPolicy implements IConversationPolicy {
  constructor(
    private readonly conversations: ConversationRepository,
    private readonly friendships: FriendshipRepository,
    private readonly preferences?: PreferenceRepository,
  ) {}

  async requireCanSend(
    userId: string,
    conversationId: string,
    actions: GroupAction[] = ["send_messages"],
  ): Promise<void> {
    const conversation = await this.requireMembership(userId, conversationId);
    const members = (await this.conversations.listMembers([conversationId])) ?? [];

    if (conversation?.kind !== "group") {
      const other = members.find((m) => m.user_id !== userId);
      const between = other && (await this.friendships.findByPair(userId, other.user_id));
      if (between?.status === "blocked") throw new AuthorizationError("You can't message this person");
      if (other && between?.status !== "accepted") {
        const theirs = await this.preferences?.of([other.user_id]);
        if (theirs?.(other.user_id).messages_from === "friends") throw new AuthorizationError("Only their friends can message this person");
      }
      return;
    }

    if (actions.length === 0) return;
    const role = members.find((m) => m.user_id === userId)?.role ?? "member";
    const [permissions, restriction] = await Promise.all([
      this.conversations.getGroupPermissions?.(conversationId) ?? null,
      this.conversations.getMemberRestriction?.(conversationId, userId) ?? null,
    ]);
    if (!actions.every((action) => canPerformGroupAction(role, action, permissions, restriction))) {
      throw new AuthorizationError("You do not have permission to send this in this group");
    }
  }

  async requireMembership(userId: string, conversationId: string): Promise<Conversation> {
    const memberships = await this.conversations.listMyMemberships(userId);
    const isMember = memberships.some((m) => m.conversation_id === conversationId);
    if (!isMember) {
      throw new AuthorizationError("You do not belong to this conversation");
    }
    return this.conversations.getById(conversationId);
  }

  async requireMemberships(userId: string, conversationIds: string[]): Promise<Map<string, boolean>> {
    if (conversationIds.length === 0) return new Map();
    const memberships = await this.conversations.listMyMemberships(userId);
    const myConvSet = new Set(memberships.map((m) => m.conversation_id));
    const result = new Map<string, boolean>();
    for (const cid of conversationIds) {
      result.set(cid, myConvSet.has(cid));
    }
    return result;
  }
}

/**
 * Message Authorization Policy
 * Enforces reading, editing, deletion, reply boundaries, and forwarding.
 */
export class MessagePolicy implements IMessagePolicy {
  constructor(
    private readonly messages: MessageRepository,
    private readonly conversationPolicy: IConversationPolicy,
  ) {}

  async requireAccess(userId: string, messageId: string): Promise<Message> {
    const msg = await this.messages.getById(messageId);
    if (!msg) {
      throw new NotFoundError("Message not found");
    }
    // Verify user belongs to the conversation containing this message
    await this.conversationPolicy.requireMembership(userId, msg.conversation_id);
    return msg;
  }

  async requireOwner(userId: string, messageId: string): Promise<Message> {
    const msg = await this.requireAccess(userId, messageId);
    if (msg.sender_id !== userId) {
      throw new AuthorizationError("Only the sender can perform this action");
    }
    return msg;
  }

  async requireReplyValid(conversationId: string, replyToId: string): Promise<Message> {
    const parent = await this.messages.getById(replyToId);
    if (!parent) {
      throw new NotFoundError("Reply target message not found");
    }
    if (parent.conversation_id !== conversationId) {
      throw new ValidationError("Cannot reply to a message from a different conversation");
    }
    return parent;
  }

  async requireForwardAccess(userId: string, messageIds: string[]): Promise<Message[]> {
    if (messageIds.length === 0) return [];
    const sourceMessages = await this.messages.getByIds(messageIds);
    if (sourceMessages.length !== messageIds.length) {
      throw new NotFoundError("One or more messages to forward were not found");
    }
    // Group by conversation and verify caller is member of each source conversation
    const convIds = Array.from(new Set(sourceMessages.map((m) => m.conversation_id)));
    for (const cid of convIds) {
      await this.conversationPolicy.requireMembership(userId, cid);
    }
    return sourceMessages;
  }
}

/**
 * Call Authorization Policy
 * Enforces participant authorization on call records and call initiation.
 */
export class CallPolicy implements ICallPolicy {
  constructor(
    private readonly calls: CallRepository,
    private readonly conversationPolicy: IConversationPolicy,
    private readonly friendships: FriendshipRepository,
    private readonly preferences?: PreferenceRepository,
  ) {}

  async requireParticipant(userId: string, callId: string): Promise<Call> {
    const call = await this.calls.getById(callId);
    if (!call) {
      throw new NotFoundError("Call record not found");
    }
    if (call.caller_id !== userId && call.callee_id !== userId) {
      throw new AuthorizationError("You are not an authorized participant in this call");
    }
    return call;
  }

  async requireInitiation(userId: string, conversationId: string, calleeId: string): Promise<void> {
    if (userId === calleeId) {
      throw new ValidationError("Cannot initiate a call with yourself");
    }
    // Must be a member of the conversation
    await this.conversationPolicy.requireMembership(userId, conversationId);

    // Friends, unless the person called chose otherwise
    const friendship = await this.friendships.findByPair(userId, calleeId);
    const from = (await this.preferences?.of([calleeId]))?.(calleeId).calls_from ?? "friends";
    if (friendship?.status === "blocked" || from === "nobody") throw new AuthorizationError("This person isn't taking calls");
    if (friendship?.status !== "accepted") {
      if (from !== "everyone") throw new AuthorizationError("Cannot initiate a call with non-friends");
      // Everyone means people they have a chat with, so they must really be in this one.
      await this.conversationPolicy.requireMembership(calleeId, conversationId);
    }
  }
}

/**
 * Composite Authorization Policies Container
 */
export class AuthorizationPolicies {
  readonly conversations: IConversationPolicy;
  readonly messages: IMessagePolicy;
  readonly calls: ICallPolicy;

  constructor(repos: {
    conversations: ConversationRepository;
    messages: MessageRepository;
    calls: CallRepository;
    friendships: FriendshipRepository;
    preferences?: PreferenceRepository;
  }) {
    this.conversations = new ConversationPolicy(repos.conversations, repos.friendships, repos.preferences);
    this.messages = new MessagePolicy(repos.messages, this.conversations);
    this.calls = new CallPolicy(repos.calls, this.conversations, repos.friendships, repos.preferences);
  }
}
