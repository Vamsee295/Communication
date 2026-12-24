import type { DbClient } from "@/lib/infra/postgres/client";

/**
 * SELECT expression for avatar_url. An uploaded photo is kept there as a small data URL;
 * readers get a link to it instead (served by avatars.api.ts), so lists don't carry every photo.
 * ponytail: photos live in the row itself; move to object storage if they outgrow ~100 KB.
 */
export function avatarLink(db: DbClient, path: "/api/avatars/" | "/api/avatars/groups/") {
  return db`CASE WHEN avatar_url LIKE 'data:%'
      THEN ${path}::text || id::text || '?v=' || md5(avatar_url)
      ELSE avatar_url END AS avatar_url`;
}
