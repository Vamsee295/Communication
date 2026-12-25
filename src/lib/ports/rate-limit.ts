export type RateLimitBucket = "messages.send" | "files";

/** Throws when someone does too much too quickly. */
export interface RateLimiter {
  hit(bucket: RateLimitBucket, userId: string, amount?: number): Promise<void>;
}

/** For tests, and the Supabase driver. */
export class NoopRateLimiter implements RateLimiter {
  async hit(): Promise<void> {}
}
