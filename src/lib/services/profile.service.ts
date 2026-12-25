import { ValidationError } from "@/lib/domain/errors";
import type { FriendProfile, Profile } from "@/lib/domain/types";
import type { FriendshipRepository, PreferenceRepository, ProfilePatch, ProfileRepository, UsernameAvailabilityResult } from "@/lib/repositories/ports";
import { normalizeUsername, validateUsername } from "@/lib/username";

export class ProfileService {
  constructor(
    private readonly userId: string,
    private readonly profiles: ProfileRepository,
    private readonly friendships?: FriendshipRepository,
    private readonly preferences?: PreferenceRepository,
  ) {}

  getMe(): Promise<Profile | null> {
    return this.profiles.getById(this.userId);
  }

  async updateMe(patch: ProfilePatch): Promise<Profile> {
    const cleanedPatch: ProfilePatch = { ...patch };
    if (patch.username !== undefined) {
      const val = validateUsername(patch.username);
      if (!val.valid) {
        throw new ValidationError(val.error ?? "Invalid username");
      }
      cleanedPatch.username = val.normalized;
    }
    return this.profiles.update(this.userId, cleanedPatch);
  }

  /** Without those who'd rather not be found, except by their friends. */
  async searchUsers(query: string): Promise<FriendProfile[]> {
    if (!query.trim()) throw new ValidationError("Query is required");
    const found = await this.profiles.search(query, this.userId);
    if (!this.preferences || !this.friendships || found.length === 0) return found;
    const [prefs, mine] = await Promise.all([this.preferences.of(found.map((p) => p.id)), this.friendships.listForUser(this.userId)]);
    // Known already: friends, and requests between us.
    const known = new Set(mine.filter((f) => f.status !== "blocked").flatMap((f) => [f.requester_id, f.addressee_id]));
    return found.filter((p) => prefs(p.id).searchable || known.has(p.id));
  }

  checkUsernameAvailability(username: string): Promise<UsernameAvailabilityResult> {
    return this.profiles.checkUsernameAvailability(username, this.userId);
  }

  async heartbeatLastSeen(lastSeen?: string): Promise<{ ok: true }> {
    await this.profiles.updateLastSeen(this.userId, lastSeen);
    return { ok: true };
  }
}
