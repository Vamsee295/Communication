import { Menu, type MenuItem } from "@/components/ui/menu";
import { SearchField } from "@/components/ui/field";
import { IconButton, LinkButton } from "@/components/ui/button";
import { Link, useNavigate, useRouterState } from "@tanstack/react-router";
import { useEffect, useMemo, useRef, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  SquarePen,
  UsersRound,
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
} from "lucide-react";
import { toast } from "sonner";
import { UserAvatar } from "@/components/user-avatar";
import { NewChatSheet } from "@/components/chat/new-chat-sheet";
import { Ticks } from "@/components/chat/ticks";
import { ConfirmDialog } from "@/components/chat/conversation/conversation-dialogs";
import { registerDevice } from "@/lib/devices.functions";
import { getMyProfile } from "@/lib/profile.functions";
import {
  listConversations,
  searchMessagesGlobal,
  setConversationFlags,
  markConversationUnread,
  leaveConversation,
  deleteConversation,
  blockContact,
  markRead,
  type ConversationSummary,
} from "@/lib/chat.functions";
import { getDeviceKey, guessDeviceName } from "@/lib/device-key";
import { listTime } from "@/lib/chat-dates";
import { useDraft } from "@/lib/drafts";
import { messagePreview } from "@/lib/message-preview";
import { listenForTyping, stopListeningForTyping, useTyping } from "@/lib/realtime/typing";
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
  const doRegister = useServerFn(registerDevice);
  const doFlags = useServerFn(setConversationFlags);
  const doUnread = useServerFn(markConversationUnread);
  const doLeave = useServerFn(leaveConversation);
  const doDeleteConversation = useServerFn(deleteConversation);
  const doBlock = useServerFn(blockContact);
  const doMarkRead = useServerFn(markRead);

  const profile = useQuery({
    queryKey: ["my-profile"],
    queryFn: () => fetchMyProfile(),
  });

  const [startingChat, setStartingChat] = useState(false);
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
    // Reading a chat updates many receipts at once: refresh once for the lot.
    let soon: ReturnType<typeof setTimeout>;
    const stop = realtimeService.subscribeInbox(profile.data.id, {
      onMessageInsert: () => {
        qc.invalidateQueries({ queryKey: ["conversations"] });
      },
      onFriendshipChange: () => {
        qc.invalidateQueries({ queryKey: ["friendships"] });
      },
      onReceipts: () => {
        clearTimeout(soon);
        soon = setTimeout(() => qc.invalidateQueries({ queryKey: ["conversations"] }), 500);
      },
    });
    return () => {
      clearTimeout(soon);
      stop();
    };
  }, [profile.data?.id, qc]);

  // ponytail: typing shows for the 20 most recent chats and the open one; each needs its own channel.
  const typingIn = [...new Set([...(conversations.data ?? []).slice(0, 20).map((c) => c.id), ...(activeId ? [activeId] : [])])].sort().join();
  useEffect(() => {
    if (typingIn) listenForTyping(typingIn.split(","));
  }, [typingIn]);
  useEffect(() => stopListeningForTyping, []);

  const [q, setQ] = useState("");
  const [showArchivedView, setShowArchivedView] = useState(false);
  const [filter, setFilter] = useState<Filter>("all");
  const [mobileSearch, setMobileSearch] = useState(false);
  const [menuFor, setMenuFor] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<Confirm>(null);
  const trimmed = q.trim();
  const items = conversations.data ?? [];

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
          <span className="grid w-12 shrink-0 place-items-center text-muted-foreground">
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
              <LinkButton onClick={() => conversations.refetch()} className="mt-2">
                Try again
              </LinkButton>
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
            "relative min-w-0 flex-1 flex-col bg-background lg:h-dvh lg:max-w-[400px] lg:flex-none lg:basis-[400px] lg:overflow-y-auto lg:border-r lg:border-foreground/10",
            className,
          ].join(" ")}
        >
          <header className="fade-top sticky top-0 z-20 shrink-0 px-4 pb-1 pt-3">
            <div className="flex h-10 items-center justify-between">
              {showArchivedView ? (
                <div className="flex items-center gap-3">
                  <IconButton
                    onClick={() => setShowArchivedView(false)}
                    className="-ml-2"
                    label="Back to active chats"
                  >
                    <ArrowLeft className="h-4 w-4" />
                  </IconButton>
                  <h1 className="text-[22px] font-semibold text-foreground">Archived</h1>
                </div>
              ) : (
                <>
                  <h1 className="text-[26px] font-semibold tracking-tight text-foreground">Chats</h1>
                  <div className="-mr-2 flex items-center">
                    <IconButton onClick={() => setStartingChat(true)} label="New chat">
                      <SquarePen className="h-5 w-5" />
                    </IconButton>
                  </div>
                </>
              )}
            </div>

            <SearchField
              className="mt-2"
              value={q}
              onChange={setQ}
              onFocus={(e) => {
                if (window.matchMedia("(max-width: 1023px)").matches) {
                  e.currentTarget.blur();
                  setMobileSearch(true);
                }
              }}
              placeholder={showArchivedView ? "Search archived chats" : "Search chats and messages"}
              hint="Ctrl K"
            />

            {!showArchivedView && (
              <div className="mt-3 flex gap-5 px-1" role="group" aria-label="Filter chats">
                {FILTERS.map((f) => (
                  <button
                    key={f.id}
                    onClick={() => setFilter(f.id)}
                    aria-pressed={filter === f.id}
                    className={[
                      "h-8 text-[15px] transition-colors",
                      filter === f.id ? "font-medium text-foreground" : "text-muted-foreground hover:text-foreground",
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
          action={confirm.kind === "delete" ? (confirm.conv.kind === "group" ? "Leave" : "Delete chat") : "Block"}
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
            <IconButton
              onClick={() => setMobileSearch(false)}
              label="Back"
            >
              <ArrowLeft className="h-4 w-4" />
            </IconButton>
            <SearchField autoFocus className="flex-1" value={q} onChange={setQ} placeholder="Search chats and messages" />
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

      {startingChat && <NewChatSheet onClose={() => setStartingChat(false)} />}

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
        : (senderName ? `${senderName}: ${messagePreview(last.body)}` : messagePreview(last.body)))
    : null;

  const ts = last ? listTime(last.created_at) : "";

  const { getUserStatusLabel } = usePresence();
  // Groups must NEVER display individual presence status or "Offline"
  const directStatus = !isGroup ? getUserStatusLabel(c.other?.id, c.id, c.other?.last_seen) : "";
  const memberCount = Math.max(c.member_count ?? 0, c.members?.length ?? 0);
  const groupMeta = `${memberCount} ${memberCount === 1 ? "member" : "members"}`;

  const subtitle = preview ?? (isGroup ? groupMeta : (directStatus || "Say hello"));
  const draft = useDraft(c.id);
  const typers = useTyping(c.id).flatMap((id) => (id === meId ? [] : (c.members?.find((m) => m.id === id) ?? [])));
  const typing =
    typers.length === 0
      ? null
      : !isGroup
        ? "typing…"
        : typers.length === 1
          ? `${(typers[0].display_name ?? typers[0].username ?? "Someone").split(" ")[0]} is typing…`
          : `${typers.length} people are typing…`;
  // Something new to read matters more than something half written.
  const showDraft = !typing && !active && c.unread === 0 && draft.trim() !== "";
  const longPress = useRef<ReturnType<typeof setTimeout> | null>(null);

  const noun = isGroup ? "group" : "chat";
  const items: MenuItem[] = [
    { icon: MailOpen, label: "Mark as unread", run: onUnread },
    { icon: c.pinned ? PinOff : Pin, label: c.pinned ? "Unpin" : "Pin", run: onPin },
    { icon: c.muted ? Bell : BellOff, label: c.muted ? "Unmute" : "Mute", run: onMute },
    c.archived
      ? { icon: ArchiveRestore, label: `Unarchive ${noun}`, run: onUnarchive ?? onArchive }
      : { icon: Archive, label: `Archive ${noun}`, run: onArchive },
    { icon: Trash2, label: isGroup ? "Leave group" : "Delete chat", run: onDelete, danger: true, divider: true },
    ...(isGroup ? [] : [{ icon: ShieldBan, label: "Block contact", run: onBlock, danger: true }]),
  ];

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
          "peer flex w-full items-center gap-3 rounded-xl px-3 py-3 text-left transition-colors",
          active ? "bg-foreground/10" : "hover:bg-foreground/5",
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
            <p className="flex min-w-0 items-center gap-1.5 text-base text-foreground">
              <span className={`truncate ${c.unread > 0 ? "font-semibold" : "font-medium"}`}>{name}</span>
            </p>
            <span
              className={[
                "shrink-0 text-xs tabular-nums",
                c.unread > 0 ? "text-foreground" : "text-muted-foreground",
              ].join(" ")}
            >
              {ts}
            </span>
          </div>
          <div className="mt-0.5 flex items-center gap-1">
            {mine && !last?.deleted_at && !typing && !showDraft && (
              <span className="text-muted-foreground">
                <Ticks receipt={last?.receipt} />
              </span>
            )}
            <p
              className={[
                "min-w-0 flex-1 truncate text-sm",
                typing ? "text-primary" : c.unread > 0 ? "font-medium text-foreground" : "text-muted-foreground",
              ].join(" ")}
            >
              {showDraft && <span className="font-medium text-foreground">Draft: </span>}
              {typing ?? (showDraft ? draft : subtitle)}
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

      </div>

      <Menu
        open={menuOpen}
        onOpenChange={onOpenMenu}
        items={items}
        trigger={
          <button
            type="button"
            aria-label={`Options for ${name}`}
            // Phones open this by holding the row; the button only marks where the menu appears.
            className="pointer-events-none absolute right-2 top-1/2 grid h-9 w-9 -translate-y-1/2 place-items-center rounded-full bg-background text-foreground opacity-0 focus-visible:opacity-100 data-[state=open]:opacity-100 lg:pointer-events-auto lg:hover:opacity-100 lg:peer-hover:opacity-100"
          >
            <MoreVertical className="h-4 w-4" />
          </button>
        }
      />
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
        search={{ tab: "find" }}
        className="press mt-5 inline-flex h-11 items-center rounded-full bg-primary px-6 text-[15px] font-semibold text-primary-foreground"
      >
        Find friends
      </Link>
    </div>
  );
}
