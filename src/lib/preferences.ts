import { z } from "zod";

/** Who something is for. "Everyone" means people I share a chat with: strangers never see any of it. */
export type Audience = "everyone" | "friends" | "nobody";
const audience = z.enum(["everyone", "friends", "nobody"]);
const minute = z.number().int().min(0).max(1439);

/** Everything a person can choose. Kept in Neon, one column each: user_preferences. */
export const preferencesSchema = z.object({
  /** Null: never chosen, so each device keeps its own. */
  theme: z.enum(["light", "dark", "system"]).nullable(),
  accent: z.enum(["green", "blue", "purple", "rose"]),
  text_size: z.enum(["small", "medium", "large"]),
  compact: z.boolean(),
  reduce_motion: z.boolean(),
  high_contrast: z.boolean(),
  list_previews: z.boolean(),

  online_visibility: audience,
  last_seen_visibility: audience,
  read_receipts: z.boolean(),
  typing_indicator: z.boolean(),
  searchable: z.boolean(),
  requests_from: z.enum(["everyone", "friends_of_friends", "nobody"]),
  messages_from: z.enum(["everyone", "friends"]),
  calls_from: audience,

  notify_messages: z.boolean(),
  notify_groups: z.boolean(),
  notify_requests: z.boolean(),
  notify_reactions: z.boolean(),
  notify_preview: z.enum(["full", "sender", "none"]),
  notify_sound: z.boolean(),
  quiet_hours: z.boolean(),
  /** Minutes after midnight, in `time_zone`. */
  quiet_from: minute,
  quiet_to: minute,
  time_zone: z.string().max(60).refine((zone) => {
    try {
      new Intl.DateTimeFormat("en", { timeZone: zone });
      return true;
    } catch {
      return false;
    }
  }, "Unknown time zone"),

  call_sound: z.boolean(),
  enter_sends: z.boolean(),
  link_previews: z.boolean(),
  unread_first: z.boolean(),
  auto_media: z.enum(["all", "photos", "none"]),
  original_photos: z.boolean(),
});
export type Preferences = z.infer<typeof preferencesSchema>;

export const DEFAULTS: Preferences = {
  theme: null,
  accent: "green",
  text_size: "medium",
  compact: false,
  reduce_motion: false,
  high_contrast: false,
  list_previews: true,
  online_visibility: "friends",
  last_seen_visibility: "friends",
  read_receipts: true,
  typing_indicator: true,
  searchable: true,
  requests_from: "everyone",
  messages_from: "everyone",
  calls_from: "friends",
  notify_messages: true,
  notify_groups: true,
  notify_requests: true,
  notify_reactions: false,
  notify_preview: "sender",
  notify_sound: true,
  quiet_hours: false,
  quiet_from: 22 * 60,
  quiet_to: 7 * 60,
  time_zone: "UTC",
  call_sound: true,
  enter_sends: true,
  link_previews: true,
  unread_first: false,
  auto_media: "all",
  original_photos: false,
};

/** Fills gaps, and drops anything unknown or no longer valid. */
export function completed(row: Record<string, unknown> | null | undefined): Preferences {
  const known = Object.entries(preferencesSchema.shape).flatMap(([key, rule]) => {
    const checked = rule.safeParse(row?.[key]);
    return checked.success ? [[key, checked.data]] : [];
  });
  return { ...DEFAULTS, ...Object.fromEntries(known) };
}

export const allows = (who: Audience, friends: boolean) => who === "everyone" || (who === "friends" && friends);

/** Also when it runs past midnight. */
export function isQuiet(p: Pick<Preferences, "quiet_hours" | "quiet_from" | "quiet_to" | "time_zone">, now = new Date()): boolean {
  if (!p.quiet_hours || p.quiet_from === p.quiet_to) return false;
  const [h, m] = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: p.time_zone }).format(now).split(":").map(Number);
  const at = h * 60 + m;
  return p.quiet_from < p.quiet_to ? at >= p.quiet_from && at < p.quiet_to : at >= p.quiet_from || at < p.quiet_to;
}
