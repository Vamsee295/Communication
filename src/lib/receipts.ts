export type Receipt = { delivered_at: string | null; read_at: string | null };

/** One receipt per message. In a group it counts as delivered or read once that's true for everyone. */
export function combineReceipts(rows: (Receipt & { message_id: string })[]): Map<string, Receipt> {
  const all = new Map<string, Receipt>();
  for (const r of rows) {
    const so = all.get(r.message_id);
    all.set(r.message_id, {
      delivered_at: so && !so.delivered_at ? null : r.delivered_at,
      read_at: so && !so.read_at ? null : r.read_at,
    });
  }
  return all;
}
