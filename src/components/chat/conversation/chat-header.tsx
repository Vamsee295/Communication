import { Button } from "@/components/ui/button";
import { Dialog, DialogTitle } from "@/components/ui/dialog";
import { Menu, type MenuItem } from "@/components/ui/menu";
import { useState, type ReactNode } from "react";
import {
  Archive,
  ArchiveRestore,
  ArrowLeft,
  Bell,
  BellOff,
  Info,
  Lock,
  LogOut,
  Moon,
  MoreVertical,
  Phone,
  Pin,
  Search,
  ShieldBan,
  Trash2,
  User,
  UsersRound,
  Video,
} from "lucide-react";
import { UserAvatar } from "@/components/user-avatar";

export type ChatConfirmAction = "clear" | "delete" | "block" | "leave";

export function ChatHeader({
  isGroup,
  title,
  avatarUrl,
  subtitle,
  isOnline,
  isMuted,
  isArchived,
  encrypted,
  vanishActive,
  callDisabled,
  callTitle,
  onBack,
  onOpenInfo,
  onOpenSearch,
  onViewPins,
  onToggleMute,
  onToggleVanish,
  onToggleArchive,
  onCall,
  onConfirm,
}: {
  isGroup: boolean;
  title: string;
  avatarUrl?: string | null;
  subtitle: ReactNode;
  isOnline: boolean;
  isMuted: boolean;
  isArchived: boolean;
  /** Its messages are end-to-end encrypted. */
  encrypted: boolean;
  vanishActive: boolean;
  callDisabled: boolean;
  callTitle?: string;
  onBack: () => void;
  onOpenInfo: () => void;
  onOpenSearch: () => void;
  onViewPins: () => void;
  onToggleMute: () => void;
  onToggleVanish: () => void;
  onToggleArchive: () => void;
  onCall: (kind: "voice" | "video") => void;
  onConfirm: (action: ChatConfirmAction) => void;
}) {
  const [privacyOpen, setPrivacyOpen] = useState(false);
  const noun = isGroup ? "Group" : "Chat";

  const items: MenuItem[] = [
    { icon: isGroup ? Info : User, label: isGroup ? "Group info & members" : "View profile", run: onOpenInfo },
    { icon: Search, label: `Search in ${noun.toLowerCase()}`, run: onOpenSearch },
    { icon: Pin, label: "Pinned messages", run: onViewPins },
    { icon: isMuted ? BellOff : Bell, label: isMuted ? "Unmute notifications" : "Mute notifications", run: onToggleMute },
    { icon: Moon, label: vanishActive ? "Exit vanish mode" : "Vanish mode", run: onToggleVanish },
    { icon: Lock, label: "Privacy & security", run: () => setPrivacyOpen(true) },
    { icon: isArchived ? ArchiveRestore : Archive, label: `${isArchived ? "Unarchive" : "Archive"} ${noun.toLowerCase()}`, run: onToggleArchive },
    { icon: Trash2, label: "Clear chat", run: () => onConfirm("clear"), danger: true, divider: true },
    ...(isGroup
      ? [{ icon: LogOut, label: "Leave group", run: () => onConfirm("leave"), danger: true }]
      : [
          { icon: Trash2, label: "Delete chat", run: () => onConfirm("delete"), danger: true },
          { icon: ShieldBan, label: "Block user", run: () => onConfirm("block"), danger: true },
        ]),
  ];

  const iconBtn =
    "tap grid h-10 w-10 shrink-0 place-items-center rounded-full text-foreground transition-colors hover:bg-foreground/5 disabled:opacity-35";

  return (
    <header className="sticky top-0 z-30 h-16 shrink-0 px-2 pt-2 sm:px-3">
      <div className="glass relative flex h-14 items-center gap-0.5 rounded-full px-1.5">
      <button
        onClick={onBack}
        className={`${iconBtn} lg:hidden`}
        aria-label="Back to chats"
      >
        <ArrowLeft className="h-5 w-5" />
      </button>

      <button
        type="button"
        className="flex min-w-0 flex-1 items-center gap-3 rounded-full px-1 py-1 text-left"
        onClick={onOpenInfo}
      >
        <UserAvatar
          avatarUrl={avatarUrl}
          name={title}
          size="h-10 w-10"
          online={!isGroup && isOnline}
          fallback={isGroup ? <UsersRound className="h-5 w-5" aria-label="Group chat" /> : undefined}
        />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-base font-medium text-foreground">{title}</span>
          <span className="block truncate text-sm text-muted-foreground">{subtitle}</span>
        </span>
      </button>

      <button onClick={onOpenSearch} className={`${iconBtn} hidden sm:grid`} aria-label="Search in chat">
        <Search className="h-5 w-5" />
      </button>
      <button
        onClick={() => onCall("voice")}
        disabled={callDisabled}
        title={callTitle ? `Call ${callTitle}` : "Voice call"}
        className={iconBtn}
        aria-label="Voice call"
      >
        <Phone className="h-5 w-5" />
      </button>
      <button
        onClick={() => onCall("video")}
        disabled={callDisabled}
        title={callTitle ? `Video call with ${callTitle}` : "Video call"}
        className={iconBtn}
        aria-label="Video call"
      >
        <Video className="h-5 w-5" />
      </button>
      <Menu
        items={items}
        trigger={
          <button type="button" className={iconBtn} aria-label="More options">
            <MoreVertical className="h-5 w-5" />
          </button>
        }
      />

      </div>

      {privacyOpen && (
        <Dialog onClose={() => setPrivacyOpen(false)} layout="center" className="p-5">
          <DialogTitle>How this chat is protected</DialogTitle>
          <p className="mt-2 text-base leading-relaxed text-muted-foreground">
            Calls go directly between devices when possible, are encrypted on the way, and are never recorded.
            {encrypted
              ? "New messages are locked on your device and can only be opened on this chat's devices. That goes for files and calls too. Our server can't read them, but it can see when you write and to whom. Messages from before aren't covered."
              : "Messages are encrypted on the way to our server, and only people in this chat can open them. End-to-end encryption for messages isn't available yet."}
          </p>
          <Button variant="secondary" className="mt-5 self-end" onClick={() => setPrivacyOpen(false)}>
            Close
          </Button>
        </Dialog>
      )}
    </header>
  );
}
