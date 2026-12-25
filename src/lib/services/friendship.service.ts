import { AuthorizationError, NotFoundError, ValidationError } from "@/lib/domain/errors";
import type { FriendProfile, Friendship } from "@/lib/domain/types";
import type { FriendshipRepository, PreferenceRepository, ProfileRepository } from "@/lib/repositories/ports";

export class FriendshipService {
  constructor(
    private readonly userId: string,
    private readonly friendships: FriendshipRepository,
    private readonly profiles: ProfileRepository,
    private readonly preferences?: PreferenceRepository,
  ) {}

  async list(): Promise<{ friendships: Friendship[]; profiles: Record<string, FriendProfile> }> {
    const friendships = await this.friendships.listForUser(this.userId);
    const otherIds = Array.from(
      new Set(friendships.map((r) => (r.requester_id === this.userId ? r.addressee_id : r.requester_id))),
    );
    if (otherIds.length === 0) return { friendships, profiles: {} };
    const rows = await this.profiles.getChatProfiles(otherIds);
    const map: Record<string, FriendProfile> = {};
    for (const p of rows) {
      map[p.id] = { id: p.id, username: p.username, display_name: p.display_name, avatar_url: p.avatar_url };
    }
    return { friendships, profiles: map };
  }

  async sendRequest(addresseeId: string): Promise<Friendship> {
    if (addresseeId === this.userId) throw new ValidationError("You can't friend yourself");

    const existing = await this.friendships.findByPair(addresseeId, this.userId);
    if (existing) {
      if (existing.status === "blocked") throw new AuthorizationError("You can't add this person");
      // Already friends, or my own request still waiting. Only theirs can be answered by asking back.
      if (existing.status === "accepted" || existing.requester_id === this.userId) return existing;
      return this.friendships.updateStatus(existing.id, "accepted", new Date().toISOString());
    }

    const from = (await this.preferences?.of([addresseeId]))?.(addresseeId).requests_from ?? "everyone";
    if (from === "nobody" || (from === "friends_of_friends" && !(await this.shareFriendWith(addresseeId)))) {
      throw new AuthorizationError("This person isn't taking friend requests");
    }

    return this.friendships.insert({
      requester_id: this.userId,
      addressee_id: addresseeId,
      status: "pending",
    });
  }

  private async shareFriendWith(otherId: string): Promise<boolean> {
    const [mine, theirs] = await Promise.all([this.userId, otherId].map(async (id) => {
      const all = await this.friendships.listForUser(id);
      return all.filter((f) => f.status === "accepted").map((f) => (f.requester_id === id ? f.addressee_id : f.requester_id));
    }));
    return mine.some((id) => theirs.includes(id));
  }

  async respond(friendshipId: string, action: "accept" | "decline" | "block"): Promise<Friendship | { ok: true }> {
    const request = await this.mine(friendshipId);
    if (request.status !== "pending" || request.addressee_id !== this.userId) {
      throw new AuthorizationError("Only the person who was asked can answer a request");
    }
    if (action === "decline") {
      await this.friendships.deleteAsAddressee(friendshipId, this.userId);
      return { ok: true };
    }
    if (action === "block") {
      // Recorded as mine, so it's on my blocked list and only I can undo it.
      await this.friendships.setBlockedBetween(this.userId, request.requester_id, new Date().toISOString());
      return { ok: true };
    }
    return this.friendships.updateStatus(friendshipId, "accepted", new Date().toISOString());
  }

  private async mine(friendshipId: string): Promise<Friendship> {
    const found = (await this.friendships.listForUser(this.userId)).find((f) => f.id === friendshipId);
    if (!found) throw new NotFoundError("Friendship not found");
    return found;
  }

  async remove(friendshipId: string): Promise<{ ok: true }> {
    const friendship = await this.mine(friendshipId);
    // On a block, the requester is the person who blocked.
    if (friendship.status === "blocked" && friendship.requester_id !== this.userId) {
      throw new AuthorizationError("You can't undo someone else's block");
    }
    await this.friendships.deleteForParticipant(friendshipId, this.userId);
    return { ok: true };
  }
}
