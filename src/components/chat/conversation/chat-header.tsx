import { useEffect, useState, type ReactNode } from "react";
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

type MenuItem = {
  icon: typeof Info;
  label: string;
  run: () => void;
  danger?: boolean;
  divider?: boolean;
};

export function ChatHeader({
  isGroup,
  title,
  avatarUrl,
  subtitle,
  isOnline,
  isMuted,
  isArchived,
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
  const [menuOpen, setMenuOpen] = useState(false);
  useEffect(() => {
    if (!menuOpen && !privacyOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      setMenuOpen(false);
      setPrivacyOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [menuOpen, privacyOpen]);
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
    "grid h-10 w-10 shrink-0 place-items-center rounded-full text-foreground transition-colors hover:bg-foreground/5 disabled:opacity-35";

  return (
    <header className="sticky top-0 z-30 flex h-16 shrink-0 items-center gap-0.5 glass-bar border-b border-border px-2 sm:px-3">
      <button
        onClick={onBack}
        className={`${iconBtn} lg:hidden`}
        aria-label="Back to chats"
      >
        <ArrowLeft className="h-5 w-5" />
      </button>

      <button
        type="button"
        className="flex min-w-0 flex-1 items-center gap-3 rounded-lg px-1 py-1 text-left"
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
          <span className="block truncate text-[13px] text-muted-foreground">{subtitle}</span>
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
      <button
        onClick={() => setMenuOpen((v) => !v)}
        className={iconBtn}
        aria-label="More options"
        aria-expanded={menuOpen}
      >
        <MoreVertical className="h-5 w-5" />
      </button>

      {privacyOpen && (
        <>
          <div className="fixed inset-0 z-40" onClick={() => setPrivacyOpen(false)} />
          <div className="absolute right-3 top-[60px] z-50 w-72 animate-scale-in rounded-xl border border-border glass p-4 text-sm leading-relaxed text-muted-foreground shadow-lg">
            <p className="mb-1 font-semibold text-foreground">How this chat is protected</p>
            Voice and video calls connect peer-to-peer and are encrypted in transit (DTLS-SRTP). They
            are never recorded. Messages are encrypted in transit and only members of this
            conversation can read them. End-to-end encryption for messages is not enabled yet.
          </div>
        </>
      )}

      {menuOpen && (
        <>
          <div className="fixed inset-0 z-40" onClick={() => setMenuOpen(false)} />
          <div
            role="menu"
            className="absolute right-3 top-[60px] z-50 w-60 animate-scale-in overflow-hidden rounded-xl border border-border glass py-2 shadow-lg"
          >
            {items.map((it) => (
              <div key={it.label}>
                {it.divider && <div className="my-1.5 h-px bg-border" />}
                <button
                  role="menuitem"
                  onClick={() => {
                    setMenuOpen(false);
                    it.run();
                  }}
                  className={[
                    "flex w-full items-center gap-3 px-4 py-2.5 text-left text-sm",
                    it.danger
                      ? "text-destructive hover:bg-destructive/10"
                      : "text-foreground hover:bg-surface-2",
                  ].join(" ")}
                >
                  <it.icon
                    className={[
                      "h-4 w-4",
                      it.danger ? "" : "text-muted-foreground",
                    ].join(" ")}
                  />
                  {it.label}
                </button>
              </div>
            ))}
          </div>
        </>
      )}
    </header>
  );
}
