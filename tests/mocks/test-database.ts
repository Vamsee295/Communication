import fs from "node:fs";
import { randomUUID } from "node:crypto";
import { PGlite } from "@electric-sql/pglite";
import { pgcrypto } from "@electric-sql/pglite/contrib/pgcrypto";
import { uuid_ossp } from "@electric-sql/pglite/contrib/uuid_ossp";
import type { DbClient } from "@/lib/infra/postgres/client";

/** A throwaway Postgres in memory, with the project's real schema and one person in one chat. */
export async function createTestDatabase() {
  const pg = await PGlite.create({ extensions: { pgcrypto, uuid_ossp } });
  await pg.exec(fs.readFileSync("src/lib/infra/postgres/schema.sql", "utf8"));

  // ponytail: covers sql`...${value}` only. Add sql(...) helpers or begin() when a test needs them.
  const sql = (async (parts: TemplateStringsArray, ...values: unknown[]) => {
    const query = parts.reduce((text, part, i) => `${text}$${i}${part}`);
    return (await pg.query(query, values)).rows;
  }) as unknown as DbClient;

  const userId = randomUUID();
  const conversationId = randomUUID();
  await sql`INSERT INTO public.profiles (id, username) VALUES (${userId}, 'tester')`;
  await sql`INSERT INTO public.conversations (id, created_by) VALUES (${conversationId}, ${userId})`;
  await sql`INSERT INTO public.conversation_members (conversation_id, user_id) VALUES (${conversationId}, ${userId})`;

  return { sql, userId, conversationId, close: () => pg.close() };
}
