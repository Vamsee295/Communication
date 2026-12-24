/**
 * UserAvatar — the one avatar component for Ghostline.
 *
 * Shows an <img> when avatar_url is present; otherwise a letter (or `fallback`
 * node, e.g. a group icon) on a faint neutral disc.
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

/** "Asha Rao" -> "AR", "leo" -> "L". Array.from keeps emoji and accented letters whole. */
function initials(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  const first = Array.from(words[0] ?? "?")[0];
  const last = words.length > 1 ? Array.from(words[words.length - 1])[0] : "";
  return (first + last).toUpperCase();
}

export function UserAvatar({
  avatarUrl,
  name,
  size = "h-10 w-10",
  className = "",
  online = false,
  fallback,
}: UserAvatarProps) {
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
        className={`${size} rounded-full bg-foreground/10 place-items-center ${size.includes("text-") ? "" : "text-[15px]"} font-medium text-foreground/75 ${avatarUrl ? "hidden" : "grid"}`}
        aria-hidden={!!avatarUrl}
      >
        {fallback ?? initials(name)}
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
