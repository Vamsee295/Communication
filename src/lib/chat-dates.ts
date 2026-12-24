const DAY_MS = 86_400_000;

function daysAgo(d: Date, now: Date): number {
  const midnight = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  // Round: a DST change makes some days 23 or 25 hours long.
  return Math.round((midnight(now) - midnight(d)) / DAY_MS);
}

/** Separator between days in a conversation: Today, Yesterday, Monday, 12 March 2026. */
export function dayLabel(iso: string, now = new Date()): string {
  const d = new Date(iso);
  const ago = daysAgo(d, now);
  if (ago <= 0) return "Today";
  if (ago === 1) return "Yesterday";
  if (ago < 7) return d.toLocaleDateString([], { weekday: "long" });
  return d.toLocaleDateString([], { day: "numeric", month: "long", year: "numeric" });
}

/** Chat list stamp: the time for today, otherwise the day or date. */
export function listTime(iso: string, now = new Date()): string {
  const d = new Date(iso);
  const ago = daysAgo(d, now);
  if (ago <= 0) return d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  if (ago < 7) return dayLabel(iso, now);
  return d.toLocaleDateString();
}
