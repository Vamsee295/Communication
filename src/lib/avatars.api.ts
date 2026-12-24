import { decodeAvatar } from "@/lib/avatar";
import { getDb, type DbClient } from "@/lib/infra/postgres/client";
import { logger } from "@/lib/infra/logger";

const PATH = /^\/api\/avatars\/(groups\/)?([0-9a-f-]{36})$/i;

/**
 * GET /api/avatars/:userId?v=:hash and /api/avatars/groups/:conversationId?v=:hash
 *
 * <img> can't send an auth header, so the link itself is the key: `v` is a hash of the photo
 * and is only handed out with profiles and groups the caller may see. An id alone gets nothing.
 */
export async function handleAvatarRequest(request: Request, db: DbClient = getDb()): Promise<Response> {
  const url = new URL(request.url);
  const [, group, id] = PATH.exec(url.pathname) ?? [];
  const version = url.searchParams.get("v") ?? "";
  const notFound = () => new Response("Not found", { status: 404, headers: { "cache-control": "no-store" } });
  if (request.method !== "GET" || !id || !/^[0-9a-f]{32}$/.test(version)) return notFound();

  try {
    const rows = group
      ? await db<{ avatar_url: string }[]>`
          SELECT avatar_url FROM public.conversations
           WHERE id = ${id} AND avatar_url LIKE 'data:%' AND md5(avatar_url) = ${version}
           LIMIT 1;
        `
      : await db<{ avatar_url: string }[]>`
          SELECT avatar_url FROM public.profiles
           WHERE id = ${id} AND avatar_url LIKE 'data:%' AND md5(avatar_url) = ${version}
           LIMIT 1;
        `;
    const bytes = rows[0] && decodeAvatar(rows[0].avatar_url);
    if (!bytes) return notFound();
    return new Response(bytes as unknown as BodyInit, {
      headers: {
        "content-type": "image/jpeg",
        // A new photo gets a new link, so this one never changes.
        "cache-control": "private, max-age=31536000, immutable",
        "x-content-type-options": "nosniff",
        "content-security-policy": "default-src 'none'",
      },
    });
  } catch (err) {
    logger.error("Avatar request failed", {}, err);
    return new Response("Unavailable", { status: 503, headers: { "cache-control": "no-store" } });
  }
}
