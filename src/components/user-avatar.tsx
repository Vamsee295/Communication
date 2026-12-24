/**
 * UserAvatar — the one avatar component for Ghostline.
 *
 * Shows an <img> when avatar_url is present; otherwise a letter (or `fallback`
 * node, e.g. a group icon) on a deterministic brand colour.
 */

import type { ReactNode } from "react";

interface UserAvatarProps {
  /** Public URL of the uploaded avatar image. Null/undefined → letter fallback. */
  avatarUrl?: string | null;
  /** Display name or username used to derive the fallback initial + colour. */
  name: string;
  /** Tailwind size classes, e.g. "h-11 w-11". Defaults to "h-10 w-10". */
  size?: string;
  /** Extra classes appended to the outer element. */
  className?: string;
  /** Whether to show the online-indicator dot. */
  online?: boolean;
  /** Replaces the initial letter (e.g. a group icon). */
  fallback?: ReactNode;
}

/** Deterministic colour from the name. All pass 4.5:1 with white text. */
const COLORS = [
  "bg-[#00796b]",
  "bg-[#1f6fb2]",
  "bg-[#7a4fb5]",
  "bg-[#b0436e]",
  "bg-[#a8551a]",
  "bg-[#4a6572]",
];

function avatarColor(name: string): string {
  let hash = 0;
  for (let i = 0; i < name.length; i++) hash = name.charCodeAt(i) + ((hash << 5) - hash);
  return COLORS[Math.abs(hash) % COLORS.length];
}

export function UserAvatar({
  avatarUrl,
  name,
  size = "h-10 w-10",
  className = "",
  online = false,
  fallback,
}: UserAvatarProps) {
  const initial = (name || "?").charAt(0).toUpperCase();

  return (
    <div key={avatarUrl ?? ""} className={`relative shrink-0 ${className}`}>
      {avatarUrl ? (
        <img
          src={avatarUrl}
          referrerPolicy="no-referrer"
          alt={name}
          className={`${size} rounded-full object-cover`}
          onError={(e) => {
            (e.currentTarget as HTMLImageElement).style.display = "none";
            const sibling = (e.currentTarget as HTMLImageElement)
              .nextElementSibling as HTMLElement | null;
            if (sibling) sibling.style.display = "grid";
          }}
        />
      ) : null}
      {/* Letter fallback — always in DOM, hidden when the image loads */}
      <div
        className={`${size} ${avatarColor(name)} rounded-full place-items-center ${size.includes("text-") ? "" : "text-[17px]"} font-medium text-white ${avatarUrl ? "hidden" : "grid"}`}
        aria-hidden={!!avatarUrl}
      >
        {fallback ?? initial}
      </div>
      {online && (
        <span
          className="absolute bottom-0 right-0 h-3 w-3 rounded-full border-2 border-background bg-primary"
          aria-label="Online"
        />
      )}
    </div>
  );
}
