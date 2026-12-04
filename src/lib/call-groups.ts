/**
 * Collapse back-to-back calls with the same person, same kind (missed / incoming /
 * outgoing) and same calendar day into one row, like WhatsApp's "Vamsee (3)".
 * Input must already be ordered (newest first); order is preserved.
 */
export type GroupableCall = {
  id: string;
  created_at: string;
  peer?: { id?: string | null } | null;
};

export function groupCalls<T extends GroupableCall>(
  calls: T[],
  kindOf: (c: T) => string,
): { lead: T; ids: string[] }[] {
  const out: { lead: T; ids: string[] }[] = [];
  for (const c of calls) {
    const prev = out[out.length - 1];
    if (
      prev &&
      prev.lead.peer?.id === c.peer?.id &&
      kindOf(prev.lead) === kindOf(c) &&
      new Date(prev.lead.created_at).toDateString() === new Date(c.created_at).toDateString()
    ) {
      prev.ids.push(c.id);
    } else {
      out.push({ lead: c, ids: [c.id] });
    }
  }
  return out;
}
