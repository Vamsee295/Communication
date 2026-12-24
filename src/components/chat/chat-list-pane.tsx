import { useDialog } from "@/hooks/use-dialog";
import { Link, useNavigate, useRouterState } from "@tanstack/react-router";
import { useEffect, useMemo, useRef, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  UserPlus,
  UsersRound,
  Search,
  X,
  MoreVertical,
  Pin,
  PinOff,
  Bell,
  BellOff,
  Archive,
  ArchiveRestore,
  Trash2,
  ShieldBan,
  MailOpen,
  ArrowLeft,
  Check,
} from "lucide-react";
import { toast } from "sonner";
import { UserAvatar } from "@/components/user-avatar";
import { ConfirmDialog } from "@/components/chat/conversation/conversation-dialogs";
import { registerDevice } from "@/lib/devices.functions";
import { getMyProfile } from "@/lib/profile.functions";
import {
  listConversations,
  createGroupConversation,
  searchMessagesGlobal,
  setConversationFlags,
  markConversationUnread,
  leaveConversation,
  deleteConversation,
  blockContact,
  markRead,
  type ConversationSummary,
} from "@/lib/chat.functions";
import { listFriendships, type FriendshipRow } from "@/lib/friendships.functions";
import { getDeviceKey, guessDeviceName } from "@/lib/device-key";
import { listTime } from "@/lib/chat-dates";
import { usePresence } from "@/components/presence-provider";
import { realtimeService } from "@/lib/realtime/create-realtime";


type Filter = "all" | "unread" | "groups";
const FILTERS: { id: Filter; label: string }[] = [
  { id: "all", label: "All" },
  { id: "unread", label: "Unread" },
  { id: "groups", label: "Groups" },
];

type Confirm =
  | { kind: "delete"; conv: ConversationSummary }
  | { kind: "block"; conv: ConversationSummary }
  | null;

/**
 * The chat list. Rendered by the /chats layout so it stays mounted while a
 * conversation is open beside it on desktop.
 */
export function ChatListPane({ className = "" }: { className?: string }) {
  const activeId = useRouterState({
    select: (st) => st.location.pathname.match(/^\/chats\/([^/]+)/)?.[1],
  });
  const qc = useQueryClient();
  const navigate = useNavigate();

  const fetchConversations = useServerFn(listConversations);
  const fetchMyProfile = useServerFn(getMyProfile);
  const fetchFriendships = useServerFn(listFriendships);
  const doRegister = useServerFn(registerDevice);
  const doFlags = useServerFn(setConversationFlags);
  const doUnread = useServerFn(markConversationUnread);
  const doLeave = useServerFn(leaveConversation);
  const doDeleteConversation = useServerFn(deleteConversation);
  const doBlock = useServerFn(blockContact);
  const doMarkRead = useServerFn(markRead);
  const doCreateGroup = useServerFn(createGroupConversation);

  const profile = useQuery({
    queryKey: ["my-profile"],
    queryFn: () => fetchMyProfile(),
  });

  const [showNewGroup, setShowNewGroup] = useState(false);
  const { isUserOnline } = usePresence();

  // Register device key on mount once we know our profile
  useEffect(() => {
    if (!profile.data?.id) return;
    doRegister({
      data: {
        device_key: getDeviceKey(profile.data.id),
        device_name: guessDeviceName(),
        // Capacitor (Android/iOS shell) reports its native platform; plain browsers are "web".
        platform:
          (typeof window !== "undefined" &&
            (window as { Capacitor?: { getPlatform?: () => string } }).Capacitor?.getPlatform?.()) ||
          "web",
        user_agent: typeof navigator !== "undefined" ? navigator.userAgent.slice(0, 500) : undefined,
      },
    }).catch(() => {});
  }, [profile.data?.id, doRegister]);

  // If user has no username yet, bounce them to onboarding
  useEffect(() => {
    if (profile.data && !profile.data.username) {
      window.location.replace("/onboarding");
    }
  }, [profile.data]);

  const conversations = useQuery({
    queryKey: ["conversations"],
    queryFn: () => fetchConversations(),
    enabled: !!profile.data?.username,
    staleTime: 15_000,
  });

  // Realtime: any message insert refreshes conversation list
  useEffect(() => {
    if (!profile.data?.id) return;
    return realtimeService.subscribeInbox(profile.data.id, {
      onMessageInsert: () => {
        qc.invalidateQueries({ queryKey: ["conversations"] });
      },
      onFriendshipChange: () => {
        qc.invalidateQueries({ queryKey: ["friendships"] });
      },
    });
  }, [profile.data?.id, qc]);

  const [q, setQ] = useState("");
  const [showArchivedView, setShowArchivedView] = useState(false);
  const [filter, setFilter] = useState<Filter>("all");
  const [mobileSearch, setMobileSearch] = useState(false);
  const [menuFor, setMenuFor] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<Confirm>(null);
  const trimmed = q.trim();
  const items = conversations.data ?? [];

  useEffect(() => {
    if (!menuFor) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setMenuFor(null);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [menuFor]);

  const refresh = () => qc.invalidateQueries({ queryKey: ["conversations"] });

  const flags = useMutation({
    mutationFn: (v: { conversation_id: string; pinned?: boolean; muted?: boolean; archived?: boolean }) =>
      doFlags({ data: v }),
    onSuccess: (_, variables) => {
      if (variables.archived === true) {
        toast.success("Chat archived");
      } else if (variables.archived === false) {
        toast.success("Chat unarchived");
      }
      refresh();
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Could not update chat"),
  });
  const unread = useMutation({
    mutationFn: (id: string) => doUnread({ data: { conversation_id: id } }),
    onSuccess: () => {
      toast.success("Marked as unread");
      refresh();
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Could not mark as unread"),
  });
  const leave = useMutation({
    mutationFn: (id: string) => doLeave({ data: { conversation_id: id } }),
    onSuccess: () => {
      toast.success("Left group");
      refresh();
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Could not leave group"),
  });
  const deleteConv = useMutation({
    mutationFn: (id: string) => doDeleteConversation({ data: { conversation_id: id } }),
    onSuccess: () => {
      toast.success("Chat deleted");
      refresh();
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Could not delete chat"),
  });
  const block = useMutation({
    mutationFn: (userId: string) => doBlock({ data: { user_id: userId } }),
    onSuccess: () => {
      toast.success("Contact blocked");
      qc.invalidateQueries({ queryKey: ["friendships"] });
      qc.invalidateQueries({ queryKey: ["blocked"] });
      refresh();
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Could not block contact"),
  });

  const createGroup = useMutation({
    mutationFn: (v: { title: string; member_ids: string[] }) => doCreateGroup({ data: v }),
    onSuccess: (res) => {
      refresh();
      setShowNewGroup(false);
      navigate({ to: "/chats/$conversationId", params: { conversationId: res.conversation_id } });
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Could not create group"),
  });

  const archivedItems = useMemo(() => items.filter((c) => c.archived), [items]);
  const activeItems = useMemo(() => items.filter((c) => !c.archived), [items]);

  const filtered = useMemo(() => {
    const pool = showArchivedView
      ? archivedItems
      : activeItems.filter((c) =>
          filter === "unread" ? c.unread > 0 : filter === "groups" ? c.kind === "group" : true,
        );
    if (!trimmed) return pool;
    const needle = trimmed.toLowerCase();
    return pool.filter((c) => {
      const n = (c.other?.display_name ?? c.title ?? "").toLowerCase();
      const u = (c.other?.username ?? "").toLowerCase();
      return n.includes(needle) || u.includes(needle);
    });
  }, [showArchivedView, archivedItems, activeItems, trimmed, filter]);

  const pinned = filtered.filter((c) => c.pinned);
  const recent = filtered.filter((c) => !c.pinned);

  const fetchGlobalSearch = useServerFn(searchMessagesGlobal);
  const globalHits = useQuery({
    queryKey: ["global-search", trimmed],
    queryFn: () => fetchGlobalSearch({ data: { q: trimmed } }),
    enabled: trimmed.length >= 2,
  });

  const renderRow = (c: ConversationSummary) => (
    <ChatRow
      key={c.id}
      c={c}
      active={c.id === activeId}
      meId={profile.data?.id}
      online={isUserOnline(c.other?.id)}
      menuOpen={menuFor === c.id}
      onOpenMenu={(open) => setMenuFor(open ? c.id : null)}
      onOpen={() => {
        qc.setQueryData<ConversationSummary[]>(["conversations"], (old) => {
          if (!old) return old;
          return old.map((conv) => (conv.id === c.id ? { ...conv, unread: 0 } : conv));
        });
        doMarkRead({ data: { conversation_id: c.id, up_to_created_at: new Date().toISOString() } })
          .then(() => qc.invalidateQueries({ queryKey: ["conversations"] }))
          .catch(() => {});
        navigate({ to: "/chats/$conversationId", params: { conversationId: c.id } });
      }}
      onUnread={() => unread.mutate(c.id)}
      onPin={() => flags.mutate({ conversation_id: c.id, pinned: !c.pinned })}
      onMute={() => flags.mutate({ conversation_id: c.id, muted: !c.muted })}
      onArchive={() => flags.mutate({ conversation_id: c.id, archived: true })}
      onUnarchive={() => flags.mutate({ conversation_id: c.id, archived: false })}
      onDelete={() => setConfirm({ kind: "delete", conv: c })}
      onBlock={() => setConfirm({ kind: "block", conv: c })}
    />
  );

  const renderResults = () => (
    <>
      {!showArchivedView && archivedItems.length > 0 && !trimmed && (
        <button
          onClick={() => setShowArchivedView(true)}
          className="flex w-full items-center gap-4 rounded-xl px-3 py-3 text-left hover:bg-surface-2"
        >
          <span className="grid w-12 shrink-0 place-items-center text-primary">
            <Archive className="h-5 w-5" />
          </span>
          <span className="flex-1 text-[15px] font-medium text-foreground">Archived</span>
          <span className="text-xs text-muted-foreground">{archivedItems.length}</span>
        </button>
      )}

      {showArchivedView && filtered.length === 0 ? (
        <div className="py-16 text-center text-muted-foreground">
          <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-surface-2 text-muted-foreground">
            <Archive className="h-6 w-6" />
          </div>
          <p className="text-[14px] font-semibold text-foreground">No archived chats</p>
          <p className="mt-1 text-[13px] text-muted-foreground">Archived conversations will appear here.</p>
          <button
            onClick={() => setShowArchivedView(false)}
            className="mt-4 inline-flex items-center gap-1.5 rounded-xl bg-primary/10 px-4 py-2 text-xs font-semibold text-primary hover:bg-primary/15 transition cursor-pointer"
          >
            <ArrowLeft className="h-3.5 w-3.5" /> Back to active chats
          </button>
        </div>
      ) : filtered.length === 0 && !trimmed && conversations.isSuccess ? (
        filter === "all" ? (
          <EmptyState />
        ) : (
          <p className="py-16 text-center text-sm text-muted-foreground">
            {filter === "unread" ? "No unread chats" : "No groups yet"}
          </p>
        )
      ) : (
        <>
          {conversations.isError && (
            <div className="py-12 text-center text-sm text-muted-foreground">
              <p>Couldn't load your chats.</p>
              <button onClick={() => conversations.refetch()} className="mt-2 font-semibold text-primary">
                Try again
              </button>
            </div>
          )}
          {(conversations.isLoading || profile.isLoading) && <ListSkeleton />}
          <ul>{[...pinned, ...recent].map(renderRow)}</ul>
        </>
      )}

      {trimmed.length >= 2 && (globalHits.data ?? []).length > 0 && (
        <div className="mt-6">
          <p className="text-[13px] font-medium mb-2 px-3 text-muted-foreground">Messages</p>
          <ul className="grid gap-0.5">
            {(globalHits.data ?? []).map((h) => {
              const name = h.other?.display_name ?? h.other?.username ?? "Ghost";
              return (
                <li key={h.message.id}>
                  <button
                    onClick={() =>
                      navigate({
                        to: "/chats/$conversationId",
                        params: { conversationId: h.conversation_id },
                        search: { jumpToMsg: h.message.id },
                      })
                    }
                    className="w-full rounded-xl px-3 py-2.5 text-left transition hover:bg-surface-2/70"
                  >
                    <div className="flex items-baseline justify-between gap-2">
                      <p className="truncate text-[13px] font-semibold">{name}</p>
                      <p className="shrink-0 text-[11px] text-muted-foreground">
                        {new Date(h.message.created_at).toLocaleDateString()}
                      </p>
                    </div>
                    <p className="mt-0.5 line-clamp-2 text-[13px] text-muted-foreground">
                      {h.message.body}
                    </p>
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      )}
      {trimmed.length >= 2 &&
        globalHits.isSuccess &&
        (globalHits.data ?? []).length === 0 &&
        filtered.length === 0 && (
          <p className="mt-10 text-center text-sm text-muted-foreground">No matches for "{trimmed}"</p>
        )}
    </>
  );

  return (
    <>
        <section
          className={[
            "relative min-w-0 flex-1 flex-col bg-background lg:h-dvh lg:max-w-[400px] lg:flex-none lg:basis-[400px] lg:overflow-y-auto lg:border-r lg:border-border",
            className,
          ].join(" ")}
        >
          <header className="glass-bar z-20 shrink-0 border-b border-border px-4 pb-3 pt-3 sticky top-0">
            <div className="flex h-10 items-center justify-between">
              {showArchivedView ? (
                <div className="flex items-center gap-3">
                  <button
                    onClick={() => setShowArchivedView(false)}
                    className="-ml-2 grid h-10 w-10 shrink-0 place-items-center rounded-full hover:bg-surface-2"
                    aria-label="Back to active chats"
                  >
                    <ArrowLeft className="h-4 w-4" />
                  </button>
                  <h1 className="text-[22px] font-semibold text-foreground">Archived</h1>
                </div>
              ) : (
                <>
                  <h1 className="text-[22px] font-semibold text-foreground">Chats</h1>
                  <div className="-mr-2 flex items-center">
                    <button
                      onClick={() => setShowNewGroup(true)}
                      className="grid h-10 w-10 place-items-center rounded-full text-foreground hover:bg-surface-2"
                      aria-label="New Group"
                      title="New group chat"
                    >
                      <UsersRound className="h-5 w-5" />
                    </button>
                    <Link
                      to="/contacts"
                      className="grid h-10 w-10 place-items-center rounded-full text-foreground hover:bg-surface-2"
                      aria-label="Add friend"
                    >
                      <UserPlus className="h-5 w-5" />
                    </Link>
                  </div>
                </>
              )}
            </div>

            <div className="mt-2 flex h-10 items-center gap-3 rounded-full bg-surface-2 px-4 focus-within:ring-2 focus-within:ring-primary">
              <Search className="h-4 w-4 shrink-0 text-muted-foreground" />
              <input
                value={q}
                onChange={(e) => setQ(e.target.value)}
                onFocus={(e) => {
                  if (window.matchMedia("(max-width: 1023px)").matches) {
                    e.currentTarget.blur();
                    setMobileSearch(true);
                  }
                }}
                placeholder={showArchivedView ? "Search archived chats" : "Search chats and messages"}
                className="min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-muted-foreground"
              />
              {q ? (
                <button
                  onClick={() => setQ("")}
                  className="grid h-6 w-6 shrink-0 place-items-center rounded-full text-muted-foreground transition hover:bg-border"
                  aria-label="Clear"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              ) : (
                <kbd className="hidden shrink-0 text-xs text-muted-foreground lg:block">
                  Ctrl K
                </kbd>
              )}
            </div>

            {!showArchivedView && (
              <div className="mt-2.5 flex gap-2" role="group" aria-label="Filter chats">
                {FILTERS.map((f) => (
                  <button
                    key={f.id}
                    onClick={() => setFilter(f.id)}
                    aria-pressed={filter === f.id}
                    className={[
                      "h-8 rounded-full px-3.5 text-sm font-medium transition-colors",
                      filter === f.id
                        ? "bg-accent text-accent-foreground"
                        : "bg-surface-2 text-muted-foreground hover:text-foreground",
                    ].join(" ")}
                  >
                    {f.label}
                  </button>
                ))}
              </div>
            )}
          </header>

          <div className="flex-1 px-2 pb-6 pt-2">{renderResults()}</div>
        </section>


      {confirm && (
        <ConfirmDialog
          title={
            confirm.kind === "delete"
              ? (confirm.conv.kind === "group" ? "Leave this group?" : "Delete chat?")
              : "Block this contact?"
          }
          body={
            confirm.kind === "delete"
              ? (confirm.conv.kind === "group"
                  ? "You will leave this group conversation. You will no longer receive new messages from this group."
                  : "This will permanently delete this conversation and its message history.")
              : "They won't be able to message or call you until you unblock them."
          }
          action={confirm.kind === "delete" ? (confirm.conv.kind === "group" ? "Leave" : "Delete Chat") : "Block"}
          onCancel={() => setConfirm(null)}
          onConfirm={() => {
            if (confirm.kind === "delete") {
              if (confirm.conv.kind === "group") {
                leave.mutate(confirm.conv.id);
              } else {
                deleteConv.mutate(confirm.conv.id);
              }
            } else if (confirm.conv.other?.id) {
              block.mutate(confirm.conv.other.id);
            }
            setConfirm(null);
          }}
        />
      )}
      {mobileSearch && (
        <div className="fixed inset-0 z-[70] flex flex-col bg-background lg:hidden">
          <header className="flex items-center gap-2 px-3 pb-3 pt-[max(0.75rem,env(safe-area-inset-top))]">
            <button
              onClick={() => setMobileSearch(false)}
              className="press grid h-11 w-11 shrink-0 place-items-center rounded-full border border-border"
              aria-label="Back"
            >
              <ArrowLeft className="h-4 w-4" />
            </button>
            <div className="flex min-w-0 flex-1 items-center gap-2.5 rounded-xl border border-border bg-surface-2/60 px-3.5 py-2.5">
              <Search className="h-4 w-4 shrink-0 text-muted-foreground" />
              <input
                autoFocus
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder="Search chats and messages"
                className="min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-muted-foreground"
              />
              {q && (
                <button
                  onClick={() => setQ("")}
                  className="grid h-8 w-8 shrink-0 place-items-center rounded-full text-muted-foreground"
                  aria-label="Clear"
                >
                  <X className="h-4 w-4" />
                </button>
              )}
            </div>
          </header>
          <div className="flex-1 overflow-y-auto px-3 pb-[max(1rem,env(safe-area-inset-bottom))]">
            {trimmed ? (
              renderResults()
            ) : (
              <p className="mt-16 text-center text-sm text-muted-foreground">
                Search your chats and messages
              </p>
            )}
          </div>
        </div>
      )}

      {showNewGroup && (
        <NewGroupSheet
          fetchFriendships={fetchFriendships}
          onClose={() => setShowNewGroup(false)}
          onSubmit={(title, memberIds) => createGroup.mutate({ title, member_ids: memberIds })}
          isPending={createGroup.isPending}
        />
      )}

    </>
  );
}

function ChatRow({
  c,
  active,
  meId,
  online,
  menuOpen,
  onOpenMenu,
  onOpen,
  onUnread,
  onPin,
  onMute,
  onArchive,
  onUnarchive,
  onDelete,
  onBlock,
}: {
  c: ConversationSummary;
  active: boolean;
  meId?: string;
  online: boolean;
  menuOpen: boolean;
  onOpenMenu: (open: boolean) => void;
  onOpen: () => void;
  onUnread: () => void;
  onPin: () => void;
  onMute: () => void;
  onArchive: () => void;
  onUnarchive?: () => void;
  onDelete: () => void;
  onBlock: () => void;
}) {
  const isGroup = c.kind === "group";
  const name = isGroup
    ? (c.title ?? "Group chat")
    : (c.other?.display_name ?? c.other?.username ?? "Ghost");
  const last = c.last_message;
  const mine = last?.sender_id === meId;

  // Prefix sender name in group message previews when sent by another member
  const sender = isGroup && !mine && !last?.deleted_at && c.members?.find((m) => m.id === last?.sender_id);
  const senderName = sender ? (sender.display_name ?? sender.username) : null;

  const preview = last
    ? (last.deleted_at
        ? "Message deleted"
        : (senderName ? `${senderName}: ${last.body}` : last.body))
    : null;

  const ts = last ? listTime(last.created_at) : "";

  const { getUserStatusLabel } = usePresence();
  // Groups must NEVER display individual presence status or "Offline"
  const directStatus = !isGroup ? getUserStatusLabel(c.other?.id, c.id, c.other?.last_seen) : "";
  const memberCount = Math.max(c.member_count ?? 0, c.members?.length ?? 0);
  const groupMeta = `${memberCount} ${memberCount === 1 ? "member" : "members"}`;

  const subtitle = preview ?? (isGroup ? groupMeta : (directStatus || "Say hello"));
  const longPress = useRef<ReturnType<typeof setTimeout> | null>(null);

  const item = (icon: React.ReactNode, label: string, run: () => void, danger = false) => (
    <button
      onClick={(e) => {
        e.stopPropagation();
        onOpenMenu(false);
        run();
      }}
      className={[
        "flex w-full items-center gap-3 px-4 py-2.5 text-left text-sm hover:bg-surface-2",
        danger ? "text-destructive" : "text-foreground",
      ].join(" ")}
    >
      {icon}
      {label}
    </button>
  );

  return (
    <li className="relative">
      <div
        role="button"
        tabIndex={0}
        onClick={onOpen}
        onKeyDown={(e) => {
          if (e.key === "Enter") onOpen();
        }}
        onContextMenu={(e) => {
          e.preventDefault();
          onOpenMenu(true);
        }}
        onTouchStart={() => {
          longPress.current = setTimeout(() => onOpenMenu(true), 500);
        }}
        onTouchEnd={() => {
          if (longPress.current) clearTimeout(longPress.current);
        }}
        aria-current={active ? "page" : undefined}
        className={[
          "group flex w-full items-center gap-3 rounded-xl px-3 py-3 text-left transition-colors",
          active ? "bg-surface-2" : "hover:bg-surface-2/60 active:bg-surface-2",
        ].join(" ")}
      >
        <UserAvatar
          avatarUrl={isGroup ? c.avatar_url : c.other?.avatar_url}
          name={name}
          size="h-12 w-12"
          online={!isGroup && online}
          fallback={isGroup ? <UsersRound className="h-6 w-6" aria-hidden="true" /> : undefined}
        />

        {/* Content */}
        <div className="min-w-0 flex-1">
          <div className="flex items-center justify-between gap-2">
            <p className="flex min-w-0 items-center gap-1.5 text-base font-medium text-foreground">
              <span className="truncate">{name}</span>
            </p>
            <span
              className={[
                "shrink-0 text-xs tabular-nums",
                c.unread > 0 ? "font-semibold text-primary" : "text-muted-foreground",
              ].join(" ")}
            >
              {ts}
            </span>
          </div>
          <div className="mt-0.5 flex items-center gap-1">
            <p
              className={[
                "min-w-0 flex-1 truncate text-sm",
                c.unread > 0 ? "font-medium text-foreground" : "text-muted-foreground",
              ].join(" ")}
            >
              {mine && !last?.deleted_at && "You: "}
              {subtitle}
            </p>
            {c.muted && <BellOff aria-label="Muted" className="h-4 w-4 shrink-0 text-muted-foreground" />}
            {c.pinned && <Pin aria-label="Pinned" className="h-4 w-4 shrink-0 text-muted-foreground" />}
            {c.unread > 0 && (
              <span
                title={c.unread > 9 ? "9+ new messages" : `${c.unread} new messages`}
                aria-label={c.unread > 9 ? "9+ new messages" : `${c.unread} new messages`}
                className="flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full bg-primary px-1.5 text-xs font-semibold text-primary-foreground"
              >
                {c.unread > 9 ? "9+" : c.unread}
              </span>
            )}
          </div>
        </div>

        <button
          onClick={(e) => {
            e.stopPropagation();
            onOpenMenu(!menuOpen);
          }}
          aria-label={`Options for ${name}`}
          className="absolute right-2 top-1/2 hidden h-9 w-9 -translate-y-1/2 place-items-center rounded-full bg-card text-foreground opacity-0 shadow-sm focus:opacity-100 group-hover:opacity-100 lg:grid border border-border"
        >
          <MoreVertical className="h-4 w-4" />
        </button>
      </div>

      {menuOpen && (
        <>
          <div className="fixed inset-0 z-30" onClick={() => onOpenMenu(false)} />
          <div className="absolute right-3 top-12 z-40 w-52 animate-scale-in overflow-hidden rounded-xl border border-border glass py-2 text-popover-foreground shadow-lg">
            {item(<MailOpen className="h-4 w-4" />, "Mark as unread", onUnread)}
            {item(
              c.pinned ? <PinOff className="h-4 w-4" /> : <Pin className="h-4 w-4" />,
              c.pinned ? "Unpin" : "Pin",
              onPin,
            )}
            {item(
              c.muted ? <Bell className="h-4 w-4" /> : <BellOff className="h-4 w-4" />,
              c.muted ? "Unmute" : "Mute",
              onMute,
            )}
            {c.archived
              ? item(
                  <ArchiveRestore className="h-4 w-4" />,
                  isGroup ? "Unarchive group" : "Unarchive chat",
                  onUnarchive ?? onArchive,
                )
              : item(
                  <Archive className="h-4 w-4" />,
                  isGroup ? "Archive group" : "Archive chat",
                  onArchive,
                )}
            <div className="my-1 h-px bg-border" />
            {isGroup ? (
              item(<Trash2 className="h-4 w-4" />, "Leave group", onDelete, true)
            ) : (
              <>
                {item(<Trash2 className="h-4 w-4" />, "Delete chat", onDelete, true)}
                {item(<ShieldBan className="h-4 w-4" />, "Block contact", onBlock, true)}
              </>
            )}
          </div>
        </>
      )}
    </li>
  );
}

function ListSkeleton() {
  return (
    <ul aria-label="Loading chats" className="animate-pulse">
      {Array.from({ length: 7 }, (_, i) => (
        <li key={i} className="flex items-center gap-3 px-3 py-3">
          <span className="h-12 w-12 rounded-full bg-surface-2" />
          <span className="grid flex-1 gap-2">
            <span className="h-3.5 w-1/3 rounded bg-surface-2" />
            <span className="h-3 w-2/3 rounded bg-surface-2" />
          </span>
        </li>
      ))}
    </ul>
  );
}

function EmptyState() {
  return (
    <div className="flex flex-col items-center px-6 py-16 text-center">
      <h2 className="text-lg font-semibold text-foreground">No chats yet</h2>
      <p className="mt-1 text-sm text-muted-foreground">Add a friend to start your first conversation.</p>
      <Link
        to="/contacts"
        className="press mt-5 inline-flex h-11 items-center rounded-full bg-primary px-6 text-[15px] font-semibold text-primary-foreground"
      >
        Find friends
      </Link>
    </div>
  );
}

function NewGroupSheet({
  fetchFriendships,
  onClose,
  onSubmit,
  isPending,
}: {
  fetchFriendships: () => Promise<{ friendships: FriendshipRow[]; profiles: Record<string, unknown> }>;
  onClose: () => void;
  onSubmit: (title: string, memberIds: string[]) => void;
  isPending: boolean;
}) {
  const dialog = useDialog(onClose);
  const fetchProfile = useServerFn(getMyProfile);
  const me = useQuery({ queryKey: ["me"], queryFn: () => fetchProfile() });
  const friendships = useQuery({ queryKey: ["friendships-for-group"], queryFn: () => fetchFriendships() });
  
  const meId = me.data?.id;
  const accepted = (friendships.data?.friendships ?? []).filter((f) => f.status === "accepted");
  const profilesMap = (friendships.data?.profiles ?? {}) as Record<string, { display_name?: string | null; username?: string | null; avatar_url?: string | null }>;

  const [title, setTitle] = useState("");
  const [picked, setPicked] = useState<Set<string>>(new Set());

  const toggle = (id: string) =>
    setPicked((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });

  const canSubmit = title.trim().length > 0 && picked.size > 0 && !isPending;

  return (
    <div
      {...dialog}
      className="outline-none fixed inset-0 z-50 flex items-end justify-center bg-black/40 animate-fade-in sm:items-center sm:p-4"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="rounded-2xl glass relative shadow-lg flex max-h-[85vh] w-full max-w-md flex-col overflow-hidden !rounded-b-none p-4 animate-slide-up sm:!rounded-b-2xl border border-border"
      >
        <div className="flex items-center justify-between">
          <h3 className="font-semibold tracking-tight text-3xl">New group</h3>
          <button
            aria-label="Close"
            onClick={onClose}
            className="grid h-8 w-8 place-items-center rounded-full hover:bg-secondary"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-3">
          <input
            autoFocus
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Group name…"
            maxLength={100}
            className="w-full rounded-xl border border-border bg-card px-3.5 py-2.5 text-sm outline-none placeholder:text-muted-foreground"
          />
        </div>

        <p className="text-[13px] font-medium mt-4 text-muted-foreground">
          Add members ({picked.size} selected)
        </p>
        <ul className="mt-2 flex-1 overflow-y-auto grid gap-1 pb-2">
          {friendships.isPending && (
            <li className="py-8 text-center text-sm text-muted-foreground">Loading friends…</li>
          )}
          {!friendships.isPending && accepted.length === 0 && (
            <li className="py-8 text-center text-sm text-muted-foreground">No friends to add yet.</li>
          )}
          {accepted.map((f) => {
            const friendId = f.requester_id === meId ? f.addressee_id : f.requester_id;
            const prof = profilesMap[friendId];
            const name = prof?.display_name ?? prof?.username ?? "Ghost Friend";
            const handle = prof?.username ? `@${prof.username}` : undefined;
            const on = picked.has(friendId);

            return (
              <li key={f.id}>
                <button
                  onClick={() => toggle(friendId)}
                  className={[
                    "flex w-full items-center gap-3 rounded-2xl px-3 py-2 text-left transition",
                    on ? "bg-accent ring-2 ring-primary" : "hover:bg-accent/60",
                  ].join(" ")}
                >
                  <UserAvatar avatarUrl={prof?.avatar_url} name={name} />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-semibold">{name}</p>
                    {handle && <p className="truncate text-[11px] text-muted-foreground">{handle}</p>}
                  </div>
                  {on && <Check className="h-4 w-4 text-primary" />}
                </button>
              </li>
            );
          })}
        </ul>

        <button
          onClick={() => onSubmit(title.trim(), Array.from(picked))}
          disabled={!canSubmit}
          className="rounded-full transition active:scale-95 mt-3 h-11 bg-primary font-semibold text-base text-primary-foreground disabled:opacity-40"
        >
          {isPending ? "Creating…" : `Create group (${picked.size} member${picked.size === 1 ? "" : "s"})`}
        </button>
      </div>
    </div>
  );
}
