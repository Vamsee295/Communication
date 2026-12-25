import { ValidationError } from "@/lib/domain/errors";
import type { DbClient } from "@/lib/infra/postgres/client";
import { completed, DEFAULTS, type Preferences } from "@/lib/preferences";
import type { PreferenceRepository } from "@/lib/repositories/ports";

/** The table comes with scripts/settings.sql. Until it has run, everyone has the defaults. */
const noTableYet = (err: unknown) => (err as { code?: string })?.code === "42P01";

export class PostgresPreferenceRepository implements PreferenceRepository {
  constructor(private readonly db: DbClient) {}

  async of(userIds: string[]): Promise<(userId: string) => Preferences> {
    let rows: Record<string, unknown>[] = [];
    if (userIds.length > 0) {
      try {
        rows = await this.db<Record<string, unknown>[]>`SELECT * FROM public.user_preferences WHERE user_id = ANY(${userIds})`;
      } catch (err) {
        if (!noTableYet(err)) throw err;
      }
    }
    const known = new Map(rows.map((r) => [r.user_id, completed(r)]));
    return (userId) => known.get(userId) ?? DEFAULTS;
  }

  async save(userId: string, patch: Partial<Preferences>): Promise<Preferences> {
    try {
      await this.db`INSERT INTO public.user_preferences (user_id) VALUES (${userId}) ON CONFLICT (user_id) DO NOTHING`;
      if (Object.keys(patch).length > 0) {
        await this.db`UPDATE public.user_preferences SET ${this.db(patch as Record<string, unknown>)}, updated_at = now() WHERE user_id = ${userId}`;
      }
    } catch (err) {
      if (noTableYet(err)) throw new ValidationError("Settings can't be saved yet: the database needs scripts/settings.sql");
      throw err;
    }
    return (await this.of([userId]))(userId);
  }
}
