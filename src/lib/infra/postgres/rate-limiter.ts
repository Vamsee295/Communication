import { RateLimitError } from "@/lib/domain/errors";
import type { DbClient } from "@/lib/infra/postgres/client";
import type { RateLimitBucket, RateLimiter } from "@/lib/ports/rate-limit";

/** Generous for a person typing or forwarding, tight for a script. */
const MESSAGES = { burst: 20, perMinute: 120 };
const FILES_PER_MINUTE = 30;

/**
 * Counts what's already saved, so it holds across servers and restarts without a table of its own.
 * ponytail: two requests at the same instant can both squeeze in, and a deleted message no longer counts.
 */
export class PostgresRateLimiter implements RateLimiter {
  constructor(private readonly db: DbClient) {}

  async hit(bucket: RateLimitBucket, userId: string, amount = 1): Promise<void> {
    if (bucket === "files") {
      const [{ n }] = await this.db<{ n: number }[]>`
        SELECT count(*)::int AS n FROM public.attachments
         WHERE uploader_id = ${userId} AND created_at > now() - interval '1 minute'`;
      if (n + amount > FILES_PER_MINUTE) throw new RateLimitError("You're sending files too fast. Wait a minute.");
      return;
    }
    // Forwarding many at once is normal, so it only counts towards the minute.
    const [{ minute, burst }] = await this.db<{ minute: number; burst: number }[]>`
      SELECT count(*)::int AS minute,
             count(*) FILTER (WHERE created_at > now() - interval '10 seconds' AND forwarded_from_id IS NULL)::int AS burst
        FROM public.messages
       WHERE sender_id = ${userId} AND created_at > now() - interval '1 minute'`;
    if (minute + amount > MESSAGES.perMinute || burst >= MESSAGES.burst) {
      throw new RateLimitError("You're sending messages too fast. Wait a moment.");
    }
  }
}
