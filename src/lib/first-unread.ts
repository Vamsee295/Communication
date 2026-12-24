type Dated = { id: string; sender_id: string; created_at: string };

/**
 * The message the "New messages" line goes above, or undefined for no line.
 * `list` is oldest first. Messages that arrive after `openedAt` were watched coming in, so they
 * don't count, and writing back clears the line.
 */
export function firstUnreadId(
  list: Dated[],
  readUpTo: string | null | undefined,
  openedAt: number,
  meId: string | undefined,
): string | undefined {
  if (!readUpTo || !meId) return undefined;
  const read = Date.parse(readUpTo);
  const at = list.findIndex((m) => Date.parse(m.created_at) > read);
  // With nothing read above it, the real start is further up than what's loaded, or it's a new chat.
  if (at < 1 || Date.parse(list[at].created_at) > openedAt) return undefined;
  return list.slice(at).some((m) => m.sender_id === meId) ? undefined : list[at].id;
}
