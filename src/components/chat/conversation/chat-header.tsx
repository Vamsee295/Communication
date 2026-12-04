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

type MenuItem = {
  icon: typeof Info;
  label: string;
  run: () => void;
  danger?: boolean;
  divider?: boolean;
  accent?: boolean;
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
  const noun = isGroup ? "Group" : "Chat";

  const items: MenuItem[] = [
    { icon: isGroup ? Info : User, label: isGroup ? "Group info & members" : "View profile", run: onOpenInfo, accent: true },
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
    "grid h-10 w-10 shrink-0 place-items-center rounded-xl text-foreground transition hover:bg-accent disabled:opacity-35 disabled:hover:bg-transparent";

  return (
    <header className="sticky top-0 z-30 flex items-center gap-1 border-b-2 border-ink-line bg-background/90 px-2 py-2 backdrop-blur-md sm:gap-1.5 sm:px-3">
      <button
        onClick={onBack}
        className="ink-btn grid h-10 w-10 shrink-0 place-items-center bg-card lg:hidden"
        aria-label="Back to chats"
      >
        <ArrowLeft className="h-4 w-4" />
      </button>

      <button
        type="button"
        className="flex min-w-0 flex-1 items-center gap-2.5 rounded-xl px-1.5 py-1 text-left transition hover:bg-accent/60"
        onClick={onOpenInfo}
      >
        <UserAvatar
          avatarUrl={avatarUrl}
          name={title}
          size="h-10 w-10"
          shape={isGroup ? "square" : "circle"}
          online={!isGroup && isOnline}
          fallback={isGroup ? <UsersRound className="h-5 w-5" aria-label="Group chat" /> : undefined}
        />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[15px] font-semibold text-foreground">{title}</span>
          <span className="block truncate text-[11px] text-muted-foreground">{subtitle}</span>
        </span>
      </button>

      <button
        onClick={() => setPrivacyOpen((v) => !v)}
        className="hidden shrink-0 items-center gap-1.5 rounded-full border-2 border-ink-line bg-card px-2.5 py-1 sm:flex"
        aria-label="Privacy information"
      >
        <Lock className="h-3 w-3 text-teal" />
        <span className="font-mono text-[10px] uppercase tracking-wider text-foreground">Private</span>
      </button>
      <button onClick={onOpenSearch} className={`${iconBtn} hidden sm:grid`} aria-label="Search in chat">
        <Search className="h-4 w-4" />
      </button>
      <button
        onClick={() => onCall("voice")}
        disabled={callDisabled}
        title={callTitle ? `Call ${callTitle}` : "Voice call"}
        className={iconBtn}
        aria-label="Voice call"
      >
        <Phone className="h-4 w-4" />
      </button>
      <button
        onClick={() => onCall("video")}
        disabled={callDisabled}
        title={callTitle ? `Video call with ${callTitle}` : "Video call"}
        className={iconBtn}
        aria-label="Video call"
      >
        <Video className="h-4 w-4" />
      </button>
      <button
        onClick={onToggleVanish}
        title={vanishActive ? "Exit vanish mode" : "Vanish mode"}
        aria-label={vanishActive ? "Exit vanish mode" : "Enter vanish mode"}
        aria-pressed={vanishActive}
        className={`${iconBtn} hidden sm:grid ${vanishActive ? "!bg-foreground !text-background" : ""}`}
      >
        <Moon className="h-4 w-4" />
      </button>
      <button
        onClick={() => setMenuOpen((v) => !v)}
        className={iconBtn}
        aria-label="More options"
        aria-expanded={menuOpen}
      >
        <MoreVertical className="h-4 w-4" />
      </button>

      {privacyOpen && (
        <>
          <div className="fixed inset-0 z-40" onClick={() => setPrivacyOpen(false)} />
          <div className="ink-card absolute right-3 top-[60px] z-50 w-72 p-4 text-[12px] leading-relaxed text-muted-foreground">
            <p className="mono-caps mb-1.5 text-teal">How this chat is protected</p>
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
            className="animate-scale-in absolute right-3 top-[60px] z-50 w-60 overflow-hidden rounded-2xl border-2 border-ink-line bg-popover py-1.5 shadow-ink"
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
                    "flex w-full items-center gap-2.5 px-3.5 py-2.5 text-left text-[13px] transition",
                    it.danger
                      ? "font-medium text-destructive hover:bg-destructive/10"
                      : "text-foreground hover:bg-accent",
                  ].join(" ")}
                >
                  <it.icon
                    className={[
                      "h-4 w-4",
                      it.danger ? "" : it.accent ? "text-primary" : "text-muted-foreground",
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
