import type { Message } from "@/lib/domain/types";

/**
 * Ghostline canonical message ordering.
 *
 * The repository and therefore the React Query cache serve messages
 * newest-first (`ORDER BY created_at DESC`). This module is the ONE place
 * that converts any set of messages into the canonical DISPLAY order:
 *
 *     oldest → newest   (newest message visually closest to the composer)
 *
 * It also exposes a single robust timestamp parser, which the previous
 * ad-hoc `getTime()` failed to do: Postgres `timestamptz::text` yields
 * `"2026-09-14 05:14:00.123456+00"`, and `new Date("...+00")` is `Invalid
 * Date`/`NaN` in V8 (it needs `+00:00`). Every DB row therefore compared as
 * `NaN`, so rows fell through to a meaningless id-based ordering and new
 * messages interleaved at the wrong position. All callers must use
 * `normalizeMessageTimestamp` / `sortMessagesChronologically`.
 */

const ISO_FULL_OFFSET = /[+-]\d\d:\d\d$/;
const HAS_ZONE = /Z$|[+-]\d\d:\d\d$/;

/** Normalize any supported message timestamp to epoch milliseconds. */
export function normalizeMessageTimestamp(ts: string | number | null | undefined): number {
  if (ts == null || ts === "") return NaN;
  let s = String(ts).trim();
  if (s === "") return NaN;

  // Space-separated (Postgres ::text) → T separator.
  if (!s.includes("T")) s = s.replace(" ", "T");

  // Postgres emits +/-HH (no minutes), e.g. "+00" / "-0530". V8 rejects that,
  // so expand to "+00:00"/"+05:30". Guard with ":" so a bare date such as
  // "2026-09-14" is never mistaken for an offset.
  if (s.includes(":") && /[+-]\d\d$/.test(s) && !ISO_FULL_OFFSET.test(s)) {
    s = s.replace(/[+-](\d\d)$/, (mm) => `${mm[0]}${mm.slice(1)}:00`);
  }

  // Naive timestamp with no zone: treat as UTC.
  if (!HAS_ZONE.test(s)) s += "Z";

  const ms = new Date(s).getTime();
  return isNaN(ms) ? NaN : ms;
}

function compareTimestampMs(a: string | null | undefined, b: string | null | undefined): number {
  const ta = normalizeMessageTimestamp(a);
  const tb = normalizeMessageTimestamp(b);
  if (ta !== tb) return (ta - tb) || 0;
  return 0;
}

/** Stable chronological comparator: authoritative created_at, then id, then client_id. */
export function compareMessagesChronologically<M extends Pick<Message, "id" | "created_at" | "client_id">>(
  a: M,
  b: M,
): number {
  const byTime = compareTimestampMs(a.created_at, b.created_at);
  if (byTime !== 0) return byTime;
  if (a.id !== b.id) return (a.id ?? "").localeCompare(b.id ?? "");
  return (a.client_id ?? "").localeCompare(b.client_id ?? "");
}

/**
 * Sort into canonical display order (oldest → newest).
 * Returns a NEW array; never mutates the input.
 */
export function sortMessagesChronologically<
  M extends Pick<Message, "id" | "created_at" | "client_id">,
>(messages: readonly M[]): M[] {
  return [...messages].sort((a, b) => compareMessagesChronologically(a, b)).map((m) => m);
}

/**
 * Deduplicate by canonical identity:
 *  - by stable `id`
 *  - by `client_id`, preferring the persisted server row over a pending /
 *    ephemeral row that carries the same client_id. Per sender: someone else's
 *    message can't take the place of mine by using its client_id.
 */
export function dedupeMessages<M extends Pick<Message, "id" | "client_id"> & Partial<Pick<Message, "sender_id">>>(
  messages: readonly M[],
): M[] {
  const seenId = new Set<string>();
  const byClient = new Map<string, M>(); // client_id -> best (server) row kept
  const out: M[] = [];

  const isServerRow = (m: M) => Boolean(m.id && m.id !== m.client_id);

  for (const m of messages) {
    if (m.id) {
      if (seenId.has(m.id)) continue;
      seenId.add(m.id);
    }

    if (m.client_id) {
      const key = `${m.sender_id ?? ""}:${m.client_id}`;
      const existing = byClient.get(key);
      if (existing) {
        // A persisted row (real id) replaces an earlier pending/ephemeral row
        // that carried the same client_id; a pending never replaces a server row.
        if (isServerRow(m) && !isServerRow(existing)) {
          const idx = out.indexOf(existing);
          out[idx] = m;
          byClient.set(key, m);
        }
        continue; // otherwise keep the first occurrence
      }
      byClient.set(key, m);
    }

    out.push(m);
  }
  return out;
}

/** Oldest message given a set (canonical display order start), or null. */
export function oldestMessage<M extends Pick<Message, "id" | "created_at" | "client_id">>(
  messages: readonly M[],
): M | null {
  if (messages.length === 0) return null;
  const ordered = sortMessagesChronologically(messages);
  return ordered[0] ?? null;
}