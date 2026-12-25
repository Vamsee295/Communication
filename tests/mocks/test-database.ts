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

  // schema.sql lags behind the migrations. The Supabase-only parts of those can't run here.
  await pg.exec(`
    ALTER TABLE public.messages ADD COLUMN IF NOT EXISTS is_vanish boolean NOT NULL DEFAULT false;
    ALTER TABLE public.conversations ADD COLUMN IF NOT EXISTS disappearing_messages_enabled boolean NOT NULL DEFAULT false;`);
  await pg.exec(fs.readFileSync("supabase/migrations/20261012000000_group_system_v1.sql", "utf8"));

  // ponytail: covers sql`...${value}`, nested fragments and begin(). No sql(...) helpers, no real rollback.
  type Query = { parts: readonly string[]; values: unknown[] };
  const isQuery = (v: unknown): v is Query => typeof v === "object" && v !== null && "parts" in v;
  const build = ({ parts, values }: Query, params: unknown[]): string =>
    parts.reduce((text, part, i) => {
      const v = values[i - 1];
      return text + (isQuery(v) ? build(v, params) : `$${params.push(v)}`) + part;
    });
  const sql = ((parts: TemplateStringsArray, ...values: unknown[]) => {
    const query: Query = { parts, values };
    const run = async () => {
      const params: unknown[] = [];
      const text = build(query, params);
      return (await pg.query(text, params)).rows;
    };
    // Like the real client, a query only runs when awaited.
    return Object.assign(query, {
      then: (ok?: (rows: unknown) => unknown, no?: (e: unknown) => unknown) => run().then(ok, no),
      catch: (no: (e: unknown) => unknown) => run().catch(no),
    });
  }) as unknown as DbClient;
  Object.assign(sql, { begin: (work: (tx: DbClient) => unknown) => work(sql) });

  const userId = randomUUID();
  const conversationId = randomUUID();
  await sql`INSERT INTO public.profiles (id, username) VALUES (${userId}, 'tester')`;
  await sql`INSERT INTO public.conversations (id, created_by) VALUES (${conversationId}, ${userId})`;
  await sql`INSERT INTO public.conversation_members (conversation_id, user_id) VALUES (${conversationId}, ${userId})`;

  return { sql, userId, conversationId, close: () => pg.close() };
}
