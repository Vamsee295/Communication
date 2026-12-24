import { Moon } from "lucide-react";

/**
 * EphemeralMessageBubble — renders a single ephemeral (Vanish Mode) message.
 *
 * Same shape as a normal bubble but inverted, with a moon by the time.
 * No reactions, receipts or editing: ephemeral only.
 *
 * IMPORTANT: These bubbles must never interact with Neon persistent state.
 */

interface EphemeralMessageBubbleProps {
  message: { id: string; created_at: string; sender_name?: string; body: string };
  mine: boolean;
  /** Show sender name (for group conversations). */
  showName?: boolean;
}

export function EphemeralMessageBubble({ message, mine, showName }: EphemeralMessageBubbleProps) {
  const time = new Date(message.created_at).toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit",
  });

  return (
    <li
      className={["mt-1 flex animate-rise-in px-2", mine ? "justify-end" : "justify-start"].join(" ")}
      aria-label={`Vanish message from ${mine ? "you" : message.sender_name}: ${message.body}`}
    >
      <div className="flow-root max-w-[85%] rounded-[10px] bg-foreground px-2.5 pb-1.5 pt-1 text-[15px] leading-[1.4] text-background shadow-sm sm:max-w-[70%]">
        {showName && !mine && <p className="text-[13px] font-semibold opacity-80">{message.sender_name}</p>}
        <span className="whitespace-pre-wrap break-words">{message.body}</span>
        <span className="relative top-1 float-right ml-3 mt-1.5 flex items-center gap-1 text-[11px] leading-none opacity-70">
          <Moon className="h-3 w-3" aria-hidden /> {time}
        </span>
      </div>
    </li>
  );
}
