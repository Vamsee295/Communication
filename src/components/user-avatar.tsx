/**
 * UserAvatar — the one avatar component for Ghostline.
 *
 * Shows an <img> when avatar_url is present; otherwise a letter (or `fallback`
 * node, e.g. a group icon) on a deterministic brand colour.
 * `shape="square"` is used for groups so they read differently from people.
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
  /** Circle for people, rounded square for groups. */
  shape?: "circle" | "square";
  /** Replaces the initial letter (e.g. a group icon). */
  fallback?: ReactNode;
}

/** Deterministic colour from the name → one of the Paper & Ink brand tints. */
const COLORS = [
  "bg-[#c8603a] text-[#fbf8f2]", // clay
  "bg-[#2f6f6a] text-[#fbf8f2]", // teal
  "bg-[#e3a72f] text-[#191614]", // gold
  "bg-[#7cc9b2] text-[#191614]", // mint
  "bg-[#191614] text-[#f5efe6] dark:bg-[#f5efe6] dark:text-[#191614]", // ink
  "bg-[#f08a5d] text-[#191614]", // light clay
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
  shape = "circle",
  fallback,
}: UserAvatarProps) {
  const initial = (name || "?").charAt(0).toUpperCase();
  const radius = shape === "square" ? "rounded-[30%]" : "rounded-full";

  return (
    <div className={`relative shrink-0 ${className}`}>
      {avatarUrl ? (
        <img
          src={avatarUrl}
          alt={name}
          className={`${size} ${radius} border-2 border-ink-line object-cover`}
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
        className={`${size} ${avatarColor(name)} ${radius} place-items-center border-2 border-ink-line font-label text-[15px] font-bold ${avatarUrl ? "hidden" : "grid"}`}
        aria-hidden={!!avatarUrl}
      >
        {fallback ?? initial}
      </div>
      {online && (
        <span
          className="absolute bottom-0 right-0 h-3 w-3 rounded-full border-2 border-background bg-teal"
          aria-label="Online"
        />
      )}
    </div>
  );
}
