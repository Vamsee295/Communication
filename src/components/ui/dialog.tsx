import { useState, type CSSProperties, type ReactNode } from "react";
import * as Radix from "@radix-ui/react-dialog";
import { X } from "lucide-react";
import { useDragToClose } from "@/hooks/use-drag-to-close";
import { useKeyboardInset } from "@/hooks/use-keyboard-inset";
import { IconButton } from "@/components/ui/button";

const LAYOUT = {
  /** Small question in the middle of the screen. */
  center:
    "left-1/2 top-1/2 w-[calc(100%-2rem)] max-w-sm -translate-x-1/2 -translate-y-1/2 animate-scale-in rounded-2xl border",
  /** Slides up from the bottom on phones, centred on larger screens. */
  sheet:
    "inset-x-0 bottom-0 mx-auto w-full max-w-md animate-slide-up rounded-t-3xl border-t sm:inset-x-auto sm:bottom-auto sm:left-1/2 sm:top-1/2 sm:-translate-x-1/2 sm:-translate-y-1/2 sm:animate-scale-in sm:rounded-2xl sm:border",
  /** Full-height panel on the right. */
  side: "inset-y-0 right-0 w-full animate-panel-in sm:max-w-[420px] sm:border-l",
  /** Caller positions it. */
  free: "border",
};

/**
 * Mounted only while open. Radix handles Escape, outside clicks, the focus trap, returning focus
 * and hiding the page behind from screen readers. Give it a DialogTitle, or a `label` if none shows.
 */
export function Dialog({
  onClose,
  layout = "sheet",
  label,
  className = "",
  style,
  behind,
  children,
}: {
  onClose: () => void;
  layout?: keyof typeof LAYOUT;
  label?: string;
  className?: string;
  style?: CSSProperties;
  /** What the dialog is about, kept bright on top of the dimmed page. */
  behind?: ReactNode;
  children: ReactNode;
}) {
  // Radix only returns focus to its own trigger, and these open from anywhere.
  const [opener] = useState(() => (typeof document === "undefined" ? null : (document.activeElement as HTMLElement | null)));
  // Sheets sit on top of the keyboard, not behind it.
  const keyboard = useKeyboardInset();
  const raised =
    layout === "sheet" && keyboard > 0 && window.innerWidth < 640
      ? { bottom: keyboard, maxHeight: `calc(100dvh - ${keyboard}px)` }
      : undefined;
  const drag = useDragToClose(layout === "side" ? "right" : layout === "sheet" ? "down" : null, onClose);
  return (
    <Radix.Root open onOpenChange={(open) => !open && onClose()}>
      <Radix.Portal>
        <Radix.Overlay className="fixed inset-0 z-[80] animate-fade-in bg-black/50">{behind}</Radix.Overlay>
        <Radix.Content
          ref={drag}
          aria-describedby={undefined}
          onOpenAutoFocus={(e) => {
            // A menu of choices: starting on the first would look as if it were already chosen.
            if (!behind) return;
            e.preventDefault();
            (e.currentTarget as HTMLElement).focus();
          }}
          onCloseAutoFocus={(e) => {
            e.preventDefault();
            // Unless what was chosen has already moved focus on, e.g. to a text box.
            if (document.activeElement === document.body && opener?.isConnected) opener.focus({ preventScroll: true });
          }}
          style={{ ...style, ...raised }}
          className={`glass fixed z-[80] flex max-h-dvh flex-col overflow-hidden border-foreground/10 text-foreground shadow-lg outline-none ${LAYOUT[layout]} ${className}`}
        >
          {layout === "sheet" && <div aria-hidden className="mx-auto -mb-1 mt-2 h-1 w-10 shrink-0 rounded-full bg-foreground/20 sm:hidden" />}
          {label && <Radix.Title className="sr-only">{label}</Radix.Title>}
          {children}
          {/* Clears the phone's home bar without fighting the caller's padding. */}
          {layout === "sheet" && <div className="h-[env(safe-area-inset-bottom)] shrink-0 sm:hidden" />}
        </Radix.Content>
      </Radix.Portal>
    </Radix.Root>
  );
}

export function DialogTitle({ className = "text-lg font-semibold", children }: { className?: string; children: ReactNode }) {
  return <Radix.Title className={className}>{children}</Radix.Title>;
}

/** Title row with a close button. */
export function DialogHeader({ title, hint, onClose }: { title: ReactNode; hint?: string; onClose: () => void }) {
  return (
    <div className="flex shrink-0 items-center gap-3 px-5 pb-2 pt-4">
      <div className="min-w-0 flex-1">
        <DialogTitle>{title}</DialogTitle>
        {hint && <p className="text-sm text-muted-foreground">{hint}</p>}
      </div>
      <IconButton label="Close" className="-mr-2" onClick={onClose}>
        <X className="h-5 w-5" />
      </IconButton>
    </div>
  );
}
