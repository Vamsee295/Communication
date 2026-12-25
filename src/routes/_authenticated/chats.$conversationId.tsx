import { MAIN_PANE } from "@/components/app-shell";
import { Aura } from "@/components/aura";
import { useCallback, useEffect, useRef, useState } from "react";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { useCalls } from "@/components/calls/call-provider";
import { CameraCaptureModal } from "@/components/chat/camera-capture-modal";
import { ChatAppearanceModal } from "@/components/chat/chat-appearance-modal";
import { ContactPickerModal, formatContactPayload } from "@/components/chat/contact-picker-modal";
import { SearchBar, SelectionBar } from "@/components/chat/conversation/chat-bars";
import { ChatHeader, type ChatConfirmAction } from "@/components/chat/conversation/chat-header";
import {
  ConfirmDeleteDialog,
  ConfirmDialog,
  ContextMenu,
  ForwardSheet,
  InfoDialog,
  type MenuState,
} from "@/components/chat/conversation/conversation-dialogs";
import { MessageComposer } from "@/components/chat/conversation/message-composer";
import { MessageList, type MessageListHandle } from "@/components/chat/conversation/message-list";
import { useChatActions } from "@/components/chat/conversation/use-chat-actions";
import { useLiveUpdates } from "@/components/chat/conversation/use-live-updates";
import { useMessageBox } from "@/components/chat/conversation/use-message-box";
import { useMessages } from "@/components/chat/conversation/use-messages";
import { useNotice } from "@/components/chat/conversation/use-notice";
import { useUploads } from "@/components/chat/conversation/use-uploads";
import { LocationPickerModal, formatLocationPayload } from "@/components/chat/location-picker-modal";
import { MediaViewerModal } from "@/components/chat/media-viewer-modal";
import { PinnedMessagesPanel } from "@/components/chat/pinned-messages-panel";
import { ChatNews } from "@/components/chat/safety-code";
import { UserProfileSheet } from "@/components/chat/user-profile-sheet";
import { GroupInfoSheet, type GroupMember } from "@/components/group/group-info-sheet";
import { usePresence } from "@/components/presence-provider";
import { useEvent } from "@/hooks/use-event";
import { useKeyboardInset } from "@/hooks/use-keyboard-inset";
import { getAuthenticatedAttachment } from "@/lib/authenticated-media";
import {
  deleteMessageForEveryone,
  getConversation,
  getMessageInfo,
  hideMessageForMe,
  pinMessage,
  toggleReaction,
  toggleStar,
  unpinMessage,
  type ChatProfile,
  type MessageRow,
} from "@/lib/chat.functions";
import { forwardMessages, listConversations } from "@/lib/sealed-messages";
import {
  CHAT_THEMES,
  CHAT_WALLPAPERS,
  getConversationAppearance,
  saveConversationAppearance,
} from "@/lib/chat-themes";
import type { Attachment } from "@/lib/domain/types";
import { getMyProfile } from "@/lib/profile.functions";

export const Route = createFileRoute("/_authenticated/chats/$conversationId")({
  head: () => ({ meta: [{ title: "Chat · Ghostline" }] }),
  validateSearch: (search: Record<string, unknown>): { jumpToMsg?: string } => ({
    jumpToMsg: typeof search.jumpToMsg === "string" ? search.jumpToMsg : undefined,
  }),
  component: ChatRoute,
});

/** Keyed by chat: without it a draft, reply or staged file would carry over into the next chat opened. */
function ChatRoute() {
  const { conversationId } = Route.useParams();
  return <ChatRoom key={conversationId} conversationId={conversationId} />;
}

const NO_ONE: ChatProfile[] = [];

/** The one thing open over the chat, besides the message menu and the photo viewer. */
type Panel =
  | { is: "camera" | "contact-picker" | "location-picker" | "theme" | "info" }
  | { is: "person"; userId: string }
  | { is: "message-info"; id: string }
  | { is: "forward"; ids: string[] }
  | { is: "delete-message"; id: string; mine: boolean }
  | { is: "confirm"; action: ChatConfirmAction };

const CONFIRM: Record<ChatConfirmAction, { title: (name: string) => string; body: string; action: string }> = {
  clear: {
    title: () => "Clear chat history?",
    body: "This will permanently delete all messages and shared media from this conversation.",
    action: "Clear chat",
  },
  delete: {
    title: () => "Delete chat?",
    body: "This will permanently delete this conversation and its message history.",
    action: "Delete chat",
  },
  block: {
    title: (name) => `Block ${name}?`,
    body: "They won't be able to message or call you until you unblock them.",
    action: "Block",
  },
  leave: {
    title: () => "Leave this group?",
    body: "You will leave this group conversation. You will no longer receive new messages.",
    action: "Leave",
  },
};

/**
 * Puts the parts together. Each part has one job:
 *   useMessages     loading messages and what's attached to them
 *   useLiveUpdates  changes from other people, typing, vanish mode
 *   useMessageBox   writing, replying, editing, sending
 *   useUploads      files
 *   MessageList     drawing messages and keeping your place
 */
function ChatRoom({ conversationId }: { conversationId: string }) {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const { jumpToMsg } = Route.useSearch();
  const keyboardInset = useKeyboardInset();
  const { setActiveConversationId, isUserOnline, getUserStatusLabel } = usePresence();
  const { startCall } = useCalls();
  const { notice, say, attempt } = useNotice();
  const listRef = useRef<MessageListHandle>(null);

  // ── Who and where ──────────────────────────────────────────────────────────
  const fetchProfile = useServerFn(getMyProfile);
  const fetchChat = useServerFn(getConversation);
  const me = useQuery({ queryKey: ["me"], queryFn: () => fetchProfile() });
  const chat = useQuery({
    queryKey: ["conversation", conversationId],
    queryFn: () => fetchChat({ data: { conversation_id: conversationId } }),
    staleTime: 30_000,
  });
  const meId = me.data?.id;
  const conversation = chat.data?.conversation;
  const members = chat.data?.members ?? NO_ONE;
  const other = chat.data?.other ?? null;
  const isGroup = conversation?.kind === "group";
  const isMuted = Boolean(chat.data?.my_flags?.muted);
  const isArchived = Boolean(chat.data?.my_flags?.archived);
  const otherName = other?.display_name ?? other?.username;
  const nameOf = useCallback(
    (id: string) => {
      const m = members.find((x) => x.id === id);
      return m?.display_name ?? m?.username ?? null;
    },
    [members],
  );

  const photoOf = useCallback((id: string) => members.find((x) => x.id === id)?.avatar_url, [members]);

  // Where I'd stopped reading, kept from before opening the chat marks it read.
  const [readUpTo, setReadUpTo] = useState<string | null>();
  if (readUpTo === undefined && chat.data) setReadUpTo(chat.data.my_flags?.last_read_at ?? null);

  useEffect(() => {
    setActiveConversationId(conversationId);
    return () => setActiveConversationId(null);
  }, [conversationId, setActiveConversationId]);

  // ── The parts ──────────────────────────────────────────────────────────────
  const live = useLiveUpdates({
    conversationId,
    meId,
    myName: me.data?.display_name ?? me.data?.username ?? "Ghost",
    onRemoved: (id) => messages.forget(id),
  });
  const messages = useMessages({ conversationId, meId, vanishing: live.vanishing, readStateKnown: !chat.isPending });
  const uploads = useUploads({ conversationId, say });
  const box = useMessageBox({
    conversationId,
    meId,
    vanishActive: live.vanishActive,
    sendVanishing: live.sendVanishing,
    tellTyping: live.tellTyping,
    setOutbox: messages.setOutbox,
    say,
    attempt,
  });
  const actions = useChatActions(conversationId, isGroup);

  // ── What's open ────────────────────────────────────────────────────────────
  const [panel, setPanel] = useState<Panel | null>(null);
  const [menu, setMenu] = useState<MenuState>(null);
  const [viewer, setViewer] = useState<{ attachments: Attachment[]; index: number } | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [searching, setSearching] = useState(false);
  const [hitId, setHitId] = useState<string>();
  const [pinsHidden, setPinsHidden] = useState(false);
  const [pinListOpen, setPinListOpen] = useState(false);
  const [pinIndex, setPinIndex] = useState(0);
  const [theme, setTheme] = useState(() => getConversationAppearance(conversationId));
  const close = () => setPanel(null);

  const openSearch = useCallback(() => {
    setHitId(undefined);
    setSearching(true);
  }, []);
  const closeSearch = () => {
    setSearching(false);
    setHitId(undefined);
  };

  useEffect(() => {
    // Ctrl/Cmd+K is the global palette.
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.shiftKey && e.key.toLowerCase() === "f") {
        e.preventDefault();
        openSearch();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [openSearch]);

  const openViewer = (id: string, attachments: Attachment[]) =>
    setViewer({ attachments, index: Math.max(0, attachments.findIndex((a) => a.id === id)) });

  const ring = (type: "voice" | "video") => {
    if (!other || other.id === meId) return;
    const { id, username, display_name, avatar_url } = other;
    void startCall({ conversationId, peerId: id, peer: { id, username, display_name, avatar_url }, type });
  };

  // ── Doing things to messages ───────────────────────────────────────────────
  const doReact = useServerFn(toggleReaction);
  const doStar = useServerFn(toggleStar);
  const doPin = useServerFn(pinMessage);
  const doUnpin = useServerFn(unpinMessage);
  const doHide = useServerFn(hideMessageForMe);
  const doDelete = useServerFn(deleteMessageForEveryone);
  const doForward = useServerFn(forwardMessages);
  const fetchInfo = useServerFn(getMessageInfo);
  const fetchChats = useServerFn(listConversations);
  const refresh = (key: string) => qc.invalidateQueries({ queryKey: [key, conversationId] });

  const react = useEvent(async (id: string, emoji: string) => {
    await attempt(() => doReact({ data: { message_id: id, emoji } }), "Couldn't add that reaction");
    void refresh("reactions");
  });

  const star = async (ids: string[]) => {
    await attempt(async () => {
      const results = await Promise.all(ids.map((id) => doStar({ data: { message_id: id } })));
      say(results.length === 1 && !results[0].starred ? "Unstarred" : "Starred");
      setSelected(new Set());
    }, "Couldn't star that");
    void refresh("stars-in-conv");
    qc.invalidateQueries({ queryKey: ["starred"] });
  };

  const togglePin = async (id: string) => {
    const pinned = messages.pinnedIds.has(id);
    await attempt(async () => {
      await (pinned ? doUnpin : doPin)({ data: { conversation_id: conversationId, message_id: id } });
      say(pinned ? "Unpinned" : "Pinned");
      if (pinned) setPinIndex(0);
      else setPinsHidden(false);
    }, pinned ? "Couldn't unpin that" : "Couldn't pin that");
    void refresh("pins");
  };

  const viewPins = () => {
    const [first] = messages.pins;
    if (!first) return void toast(isGroup ? "No pinned messages in this group" : "No pinned messages in this chat");
    setPinsHidden(false);
    void listRef.current?.show(first.message_id);
  };

  const hide = async (ids: string[]) => {
    ids.forEach(messages.forget);
    await attempt(() => Promise.all(ids.map((id) => doHide({ data: { message_id: id } }))), "Couldn't delete — try again");
  };
  const deleteForEveryone = async (id: string) => {
    messages.forget(id);
    await attempt(() => doDelete({ data: { message_id: id } }), "Couldn't delete for everyone");
  };

  const copy = (text: string) =>
    navigator.clipboard.writeText(text).then(
      () => say("Copied"),
      () => say("Copy failed"),
    );

  const toggleSelect = useCallback((id: string) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (!next.delete(id)) next.add(id);
      return next;
    }), []);

  // Steady identities, so typing doesn't redraw the conversation.
  const reply = box.setReplyTo;
  const retry = useEvent(box.retry);
  const openAttachment = useEvent((m: MessageRow, id: string) => {
    if (m.attachments) openViewer(id, m.attachments);
  });
  const viewPerson = useCallback((userId: string) => setPanel({ is: "person", userId }), []);

  // ── Screen ─────────────────────────────────────────────────────────────────
  const wallpaper = CHAT_WALLPAPERS[theme.wallpaperId] ?? CHAT_WALLPAPERS.plain;
  const person =
    panel?.is === "info" ? other : panel?.is === "person" ? (members.find((m) => m.id === panel.userId) ?? null) : null;

  return (
    <div
      className={`relative flex flex-col overflow-hidden overscroll-none bg-chat max-lg:animate-page-in lg:h-[calc(100dvh-1rem)]! lg:bg-transparent ${MAIN_PANE} ${CHAT_THEMES[theme.themeId]?.bubbleClass ?? ""}`}
      style={
        {
          "--aura": "var(--out, var(--bubble-out))",
          height: `calc(100dvh - ${keyboardInset}px)`,
          // The home bar is behind the keyboard, so there's nothing to clear.
          "--safe-bottom": keyboardInset > 0 ? "0px" : "env(safe-area-inset-bottom)",
        } as React.CSSProperties
      }
      {...live.vanishGesture}
    >
      <Aura photo={isGroup ? conversation?.avatar_url : other?.avatar_url} />
      {theme.wallpaperId !== "plain" && (
        <div
          aria-hidden
          className={`pointer-events-none absolute inset-0 ${theme.wallpaperId === "doodle" ? "chat-doodle" : ""}`}
          style={{
            opacity: theme.wallpaperOpacity ?? 0.08,
            ...(theme.wallpaperId !== "doodle" && { backgroundImage: wallpaper.patternCss, backgroundSize: "24px 24px" }),
          }}
        />
      )}

      <ChatHeader
        isGroup={isGroup}
        title={isGroup ? (conversation?.title ?? "Group chat") : (otherName ?? "Ghost")}
        avatarUrl={isGroup ? conversation?.avatar_url : other?.avatar_url}
        subtitle={
          isGroup ? (
            `${members.length} ${members.length === 1 ? "member" : "members"}`
          ) : (
            <span className={isUserOnline(other?.id) ? "text-primary" : ""}>
              {getUserStatusLabel(other?.id, conversationId, other?.last_seen)}
            </span>
          )
        }
        isOnline={isUserOnline(other?.id)}
        isMuted={isMuted}
        isArchived={isArchived}
        encrypted={messages.list.some((m) => m.sealed)}
        vanishActive={live.vanishActive}
        callDisabled={!other || other.id === meId}
        callTitle={otherName ?? undefined}
        onBack={() => navigate({ to: "/chats" })}
        onOpenInfo={() => setPanel({ is: "info" })}
        onOpenSearch={openSearch}
        onViewPins={viewPins}
        onToggleMute={() => actions.mute(!isMuted)}
        onToggleVanish={live.toggleVanish}
        onToggleArchive={() => actions.archive(!isArchived)}
        onCall={ring}
        onConfirm={(action) => setPanel({ is: "confirm", action })}
      />

      {searching && (
        <SearchBar
          conversationId={conversationId}
          say={say}
          onHit={(id) => {
            setHitId(id);
            if (id) void listRef.current?.show(id);
          }}
          onClose={closeSearch}
        />
      )}

      {messages.pins.length > 0 && !pinsHidden && (
        <PinnedMessagesPanel
          pins={messages.pins}
          messages={messages.pinnedMessages}
          activePinIndex={Math.min(pinIndex, messages.pins.length - 1)}
          onSetActiveIndex={setPinIndex}
          onJump={(id) => void listRef.current?.show(id)}
          onUnpin={togglePin}
          onCollapse={() => {
            setPinsHidden(true);
            setPinListOpen(false);
          }}
          onOpenPanel={() => setPinListOpen((open) => !open)}
          isPanelOpen={pinListOpen}
        />
      )}

      {selected.size > 0 && (
        <SelectionBar
          count={selected.size}
          onForward={() => setPanel({ is: "forward", ids: [...selected] })}
          // Toggling one that's already starred would unstar it.
          onStar={() => void star([...selected].filter((id) => !messages.starredIds.has(id)))}
          onCopy={() => {
            void copy([...selected].map((id) => messages.byId.get(id)?.body).filter(Boolean).join("\n"));
            setSelected(new Set());
          }}
          onDelete={() => {
            void hide([...selected]);
            setSelected(new Set());
          }}
          onClose={() => setSelected(new Set())}
        />
      )}

      {meId && <ChatNews conversationId={conversationId} meId={meId} nameOf={nameOf} />}

      <MessageList
        ref={listRef}
        messages={messages}
        meId={meId}
        isGroup={isGroup}
        nameOf={nameOf}
        photoOf={photoOf}
        readUpTo={readUpTo}
        typingNames={live.typingNames}
        themeClass={CHAT_THEMES[theme.themeId]?.bubbleClass}
        initialId={jumpToMsg}
        selected={selected}
        highlightedId={hitId}
        holdStill={searching}
        say={say}
        onToggleSelect={toggleSelect}
        onMenu={setMenu}
        onReply={reply}
        onRetry={retry}
        onReact={react}
        onOpenAttachment={openAttachment}
        onViewContact={viewPerson}
      />

      <MessageComposer
        box={box}
        uploads={uploads}
        vanishActive={live.vanishActive}
        say={say}
        onTyping={live.tellTyping}
        onOpen={(is) => setPanel({ is })}
      />

      {notice && (
        <div role="status" className="pointer-events-none fixed inset-x-0 bottom-24 z-50 flex justify-center">
          <div className="rounded-full bg-foreground px-4 py-2 text-sm text-background">{notice}</div>
        </div>
      )}

      {menu && (
        <ContextMenu
          menu={menu}
          isPinned={messages.pinnedIds.has(menu.id)}
          isStarred={messages.starredIds.has(menu.id)}
          onClose={() => setMenu(null)}
          onShowToast={say}
          onReact={(emoji) => void react(menu.id, emoji)}
          onReply={() => box.setReplyTo(menu.msg)}
          onEdit={() => box.startEditing(menu.msg)}
          onCopy={() => void copy(menu.msg.body)}
          onForward={() => setPanel({ is: "forward", ids: [menu.id] })}
          onSelect={() => toggleSelect(menu.id)}
          onDelete={() => setPanel({ is: "delete-message", id: menu.id, mine: menu.mine })}
          onInfo={() => setPanel({ is: "message-info", id: menu.id })}
          onPin={() => void togglePin(menu.id)}
          onStar={() => void star([menu.id])}
        />
      )}

      {panel?.is === "camera" && (
        <CameraCaptureModal
          onClose={close}
          onCapture={(file, caption) => {
            void uploads.add([file]);
            if (caption) uploads.setCaption(caption);
            close();
          }}
        />
      )}
      {panel?.is === "contact-picker" && (
        <ContactPickerModal
          onClose={close}
          onSendContact={(c) => box.sendReady(formatContactPayload(c), "Couldn't share that contact", "Contact shared")}
        />
      )}
      {panel?.is === "location-picker" && (
        <LocationPickerModal
          onClose={close}
          onSendLocation={(l) => box.sendReady(formatLocationPayload(l), "Couldn't share that location", "Location shared")}
        />
      )}
      {panel?.is === "theme" && (
        <ChatAppearanceModal
          currentSettings={theme}
          onClose={close}
          onSave={(next) => {
            setTheme(next);
            saveConversationAppearance(conversationId, next);
            say("Theme saved");
          }}
        />
      )}

      {panel?.is === "info" && isGroup && conversation && (
        <GroupInfoSheet
          conversationId={conversationId}
          title={conversation.title ?? "Group chat"}
          description={conversation.description}
          avatar_url={conversation.avatar_url}
          created_by={conversation.created_by ?? null}
          members={members as unknown as GroupMember[]}
          myRole={chat.data!.my_role}
          meId={meId}
          onClose={close}
          onOpenMedia={openViewer}
        />
      )}
      {person && (
        <UserProfileSheet
          user={person}
          meId={meId}
          encrypted={messages.list.some((m) => m.sealed)}
          conversationId={conversationId}
          isOnline={isUserOnline(person.id)}
          statusLabel={getUserStatusLabel(person.id, conversationId, person.last_seen)}
          isMuted={isMuted}
          onClose={close}
          onVoiceCall={() => ring("voice")}
          onVideoCall={() => ring("video")}
          onSearch={openSearch}
          onToggleMute={() => void actions.mute(!isMuted)}
          onClearChat={() => setPanel({ is: "confirm", action: "clear" })}
          onBlock={() => setPanel({ is: "confirm", action: "block" })}
          onOpenMedia={openViewer}
        />
      )}

      {panel?.is === "message-info" && <InfoDialog messageId={panel.id} fetchInfo={fetchInfo} onClose={close} />}
      {panel?.is === "delete-message" && (
        <ConfirmDeleteDialog
          mine={panel.mine}
          onCancel={close}
          onDeleteForMe={() => {
            close();
            void hide([panel.id]);
          }}
          onDeleteForEveryone={() => {
            close();
            void deleteForEveryone(panel.id);
          }}
        />
      )}
      {panel?.is === "forward" && (
        <ForwardSheet
          fetchConversations={fetchChats}
          currentConversationId={conversationId}
          messageIds={panel.ids}
          onClose={close}
          onSend={(to) =>
            attempt(async () => {
              const { count } = await doForward({ data: { message_ids: panel.ids, conversation_ids: to } });
              close();
              setSelected(new Set());
              qc.invalidateQueries({ queryKey: ["conversations"] });
              say(`Forwarded to ${count} ${count === 1 ? "chat" : "chats"}`);
            }, "Forward failed")
          }
        />
      )}
      {panel?.is === "confirm" && (
        <ConfirmDialog
          title={CONFIRM[panel.action].title(otherName ?? "this user")}
          body={CONFIRM[panel.action].body}
          action={CONFIRM[panel.action].action}
          onCancel={close}
          onConfirm={() => {
            close();
            if (panel.action === "block") void actions.block(other?.id);
            else void actions[panel.action]();
          }}
        />
      )}

      {viewer && (
        <MediaViewerModal
          attachments={viewer.attachments}
          startIndex={viewer.index}
          onClose={() => setViewer(null)}
          onRequestUrl={async (id) => (await getAuthenticatedAttachment(id)).objectUrl}
        />
      )}
    </div>
  );
}
