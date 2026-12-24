import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useMemo, useRef, useState, useCallback, Fragment } from "react";
import { useServerFn } from "@tanstack/react-start";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { GroupInfoSheet, type GroupMember } from "@/components/group/group-info-sheet";
import { UserProfileSheet } from "@/components/chat/user-profile-sheet";
import { MessageBubble } from "@/components/chat/message-bubble";
import { PinnedMessagesPanel } from "@/components/chat/pinned-messages-panel";
import { CameraCaptureModal } from "@/components/chat/camera-capture-modal";
import { type StagedFile } from "@/components/chat/media-preview-bar";
import { MediaViewerModal } from "@/components/chat/media-viewer-modal";
import {
  Copy,
  Forward,
  Trash2,
  Star,
  X,
  Search,
  ChevronUp,
  ChevronDown,
  Moon,
} from "lucide-react";
import { getAuthenticatedAttachment } from "@/lib/authenticated-media";
import { optimizeImageBeforeUpload } from "@/lib/image-optimizer";
import type { Attachment } from "@/lib/domain/types";
import {
  sortMessagesChronologically,
  oldestMessage,
  dedupeMessages,
  compareMessagesChronologically,
} from "@/lib/domain/message-ordering";
import { ContactPickerModal, formatContactPayload } from "@/components/chat/contact-picker-modal";
import { LocationPickerModal, formatLocationPayload } from "@/components/chat/location-picker-modal";
import { ChatAppearanceModal } from "@/components/chat/chat-appearance-modal";
import {
  CHAT_THEMES,
  CHAT_WALLPAPERS,
  getConversationAppearance,
  saveConversationAppearance,
  type ChatAppearanceSettings,
} from "@/lib/chat-themes";
import {
  getConversation,
  listMessages,
  sendMessage,
  markRead,
  listMyMessageReceipts,
  hideMessageForMe,
  deleteMessageForEveryone,
  editMessage,
  toggleReaction,
  listReactions,
  listPins,
  pinMessage,
  unpinMessage,
  toggleStar,
  listMyStarIds,
  listConversations,
  forwardMessages,
  getMessagesByIds,
  getMessageInfo,
  searchMessagesInConversation,
  leaveConversation,
  clearConversationHistory,
  deleteConversation,
  finalizeVanishSession,
  setConversationFlags,
  blockContact,
  startAttachmentUpload,
  confirmAttachmentUpload,
  getAttachmentAccessUrl,
  sendAttachmentMessage,
  type MessageRow,
  type ChatProfile,
  type ConversationSummary,
} from "@/lib/chat.functions";
import { getMyProfile } from "@/lib/profile.functions";
import { supabase } from "@/integrations/supabase/client";
import { useKeyboardInset } from "@/hooks/use-keyboard-inset";
import { usePresence } from "@/components/presence-provider";
import { useCalls } from "@/components/calls/call-provider";
import { dayLabel } from "@/lib/chat-dates";
import { useVanishMode } from "@/hooks/use-vanish-mode";
import { EphemeralMessageBubble } from "@/components/chat/ephemeral-message-bubble";
import { ChatHeader } from "@/components/chat/conversation/chat-header";
import { MessageComposer } from "@/components/chat/conversation/message-composer";
import {
  ConfirmDeleteDialog,
  ConfirmDialog,
  ContextMenu,
  ForwardSheet,
  InfoDialog,
  TypingDot,
  type MenuState,
} from "@/components/chat/conversation/conversation-dialogs";

export const Route = createFileRoute("/_authenticated/chats/$conversationId")({
  head: () => ({ meta: [{ title: "Chat · Ghostline" }] }),
  validateSearch: (search: Record<string, unknown>): { jumpToMsg?: string } => ({
    jumpToMsg: typeof search.jumpToMsg === "string" ? search.jumpToMsg : undefined,
  }),
  component: ChatRoom,
});

type OptimisticMsg = MessageRow & { pending?: boolean; failed?: boolean };

function ChatRoom() {
  const { conversationId } = Route.useParams();
  const navigate = useNavigate();
  const qc = useQueryClient();

  const fetchConv = useServerFn(getConversation);
  const fetchMessages = useServerFn(listMessages);
  const fetchReceipts = useServerFn(listMyMessageReceipts);
  const fetchProfile = useServerFn(getMyProfile);
  const fetchReactions = useServerFn(listReactions);
  const fetchPins = useServerFn(listPins);
  const fetchStarIds = useServerFn(listMyStarIds);
  const fetchConversationsList = useServerFn(listConversations);
  const fetchMsgsByIds = useServerFn(getMessagesByIds);
  const fetchMessageInfo = useServerFn(getMessageInfo);
  const doSend = useServerFn(sendMessage);
  const doMarkRead = useServerFn(markRead);
  const doHide = useServerFn(hideMessageForMe);
  const doDeleteAll = useServerFn(deleteMessageForEveryone);
  const doEdit = useServerFn(editMessage);
  const doReact = useServerFn(toggleReaction);
  const doPin = useServerFn(pinMessage);
  const doUnpin = useServerFn(unpinMessage);
  const doStar = useServerFn(toggleStar);
  const doForward = useServerFn(forwardMessages);
  const doSearch = useServerFn(searchMessagesInConversation);
  const doBlock = useServerFn(blockContact);
  const doFlags = useServerFn(setConversationFlags);
  const doLeave = useServerFn(leaveConversation);
  const doClearHistory = useServerFn(clearConversationHistory);
  const doDeleteConversation = useServerFn(deleteConversation);
  const doFinalizeVanishSession = useServerFn(finalizeVanishSession);
  const doStartAttachmentUpload = useServerFn(startAttachmentUpload);
  const doConfirmAttachmentUpload = useServerFn(confirmAttachmentUpload);
  const doGetAttachmentAccessUrl = useServerFn(getAttachmentAccessUrl);
  const doSendAttachmentMessage = useServerFn(sendAttachmentMessage);

  const me = useQuery({ queryKey: ["me"], queryFn: () => fetchProfile() });

  useEffect(() => {
    return () => {
      // Explicitly clean up vanish mode session when navigating away
      doFinalizeVanishSession({ data: { conversation_id: conversationId } }).catch(console.error);
    };
  }, [conversationId, doFinalizeVanishSession]);

  const conv = useQuery({
    queryKey: ["conversation", conversationId],
    queryFn: () => fetchConv({ data: { conversation_id: conversationId } }),
    staleTime: 30_000,
  });

  const messages = useQuery({
    queryKey: ["messages", conversationId],
    queryFn: () => fetchMessages({ data: { conversation_id: conversationId, limit: 50 } }),
  });

  const receipts = useQuery({
    queryKey: ["receipts", conversationId],
    queryFn: () => fetchReceipts({ data: { conversation_id: conversationId } }),
  });

  const reactions = useQuery({
    queryKey: ["reactions", conversationId],
    queryFn: () => fetchReactions({ data: { conversation_id: conversationId } }),
    staleTime: 15_000,
  });

  const pins = useQuery({
    queryKey: ["pins", conversationId],
    queryFn: () => fetchPins({ data: { conversation_id: conversationId } }),
    staleTime: 30_000,
  });

  const stars = useQuery({
    queryKey: ["stars-in-conv", conversationId],
    queryFn: () => fetchStarIds({ data: { conversation_id: conversationId } }),
    staleTime: 30_000,
  });

  const searchParams = Route.useSearch();
  const [optimistic, setOptimistic] = useState<OptimisticMsg[]>([]);
  const [ephemeralMessages, setEphemeralMessages] = useState<MessageRow[]>([]);
  const [typingUsers, setTypingUsers] = useState<Map<string, { name: string; at: number }>>(new Map());
  const [presentIds, setPresentIds] = useState<Set<string>>(new Set());
  const [removingIds, setRemovingIds] = useState<Set<string>>(new Set());
  const [locallyGone, setLocallyGone] = useState<Set<string>>(new Set());
  const [menu, setMenu] = useState<MenuState>(null);
  const [confirmDelete, setConfirmDelete] = useState<{ id: string; mine: boolean } | null>(null);
  const [infoFor, setInfoFor] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [replyTo, setReplyTo] = useState<MessageRow | null>(null);
  const [editing, setEditing] = useState<MessageRow | null>(null);
  const [forwardFrom, setForwardFrom] = useState<string[] | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const selectMode = selected.size > 0;
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQ, setSearchQ] = useState("");
  const [searchHits, setSearchHits] = useState<string[]>([]);
  const [searchIdx, setSearchIdx] = useState(0);
  const [pinsCollapsed, setPinsCollapsed] = useState(false);
  const [showGroupInfo, setShowGroupInfo] = useState(false);
  const [showProfile, setShowProfile] = useState(false);
  const [confirmAction, setConfirmAction] = useState<"clear" | "block" | "leave" | "delete" | null>(null);

  // ── Scroll & Unread state ───────────────────────────────────────────────
  const [isScrolledUp, setIsScrolledUp] = useState(false);
  const [newBelowCount, setNewBelowCount] = useState(0);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [hasMoreOlder, setHasMoreOlder] = useState(true);

  // ── Attachment / media state ──────────────────────────────────────────────
  const [showVoiceRecorder, setShowVoiceRecorder] = useState(false);
  const [showCamera, setShowCamera] = useState(false);
  const [stagedFiles, setStagedFiles] = useState<StagedFile[]>([]);
  const [attachCaption, setAttachCaption] = useState("");
  const [isSendingAttachment, setIsSendingAttachment] = useState(false);
  const [mediaViewer, setMediaViewer] = useState<{ messageId?: string; attachments?: Attachment[]; index: number } | null>(null);
  const [activePinIndex, setActivePinIndex] = useState(0);
  const [pinPanelOpen, setPinPanelOpen] = useState(false);

  const [showContactPicker, setShowContactPicker] = useState(false);
  const [showLocationPicker, setShowLocationPicker] = useState(false);
  const [showAppearanceModal, setShowAppearanceModal] = useState(false);
  const [appearanceSettings, setAppearanceSettings] = useState<ChatAppearanceSettings>(() =>
    getConversationAppearance(conversationId)
  );
  const [viewContactUserId, setViewContactUserId] = useState<string | null>(null);

  const composerRef = useRef<HTMLTextAreaElement>(null);
  const keyboardInset = useKeyboardInset();
  const scrollerRef = useRef<HTMLDivElement>(null);
  const bubbleRefs = useRef<Map<string, HTMLLIElement>>(new Map());

  const handleJumpToMessage = (messageId: string) => {
    const el = bubbleRefs.current.get(messageId);
    if (el) {
      el.scrollIntoView({ behavior: "smooth", block: "center" });
      el.classList.add("ring-2", "ring-primary", "ring-offset-2");
      setTimeout(() => el.classList.remove("ring-2", "ring-primary", "ring-offset-2"), 2500);
    }
  };

  const meId = me.data?.id;
  const otherId = conv.data?.other?.id;
  const otherProfile = conv.data?.other ?? null;
  const { setActiveConversationId, isUserOnline, getUserStatusLabel } = usePresence();
  const { startCall } = useCalls();

  // ── Desktop Keyboard Shortcuts (Ctrl/Cmd+K, Ctrl/Cmd+Shift+F, ArrowUp) ────
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === "k") {
        e.preventDefault();
        setSearchQ("");
        setSearchHits([]);
        setSearchOpen(true);
      } else if ((e.metaKey || e.ctrlKey) && e.shiftKey && (e.key === "F" || e.key === "f")) {
        e.preventDefault();
        setSearchQ("");
        setSearchHits([]);
        setSearchOpen(true);
      } else if (e.key === "Escape") {
        setSearchOpen(false);
        setShowContactPicker(false);
        setShowLocationPicker(false);
        setShowAppearanceModal(false);
        setMenu(null);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, []);

  const isGroup = conv.data?.conversation?.kind === "group";
  const isMuted = Boolean(conv.data?.my_flags?.muted);
  const isArchived = Boolean(conv.data?.my_flags?.archived);

  const handleViewPins = () => {
    const pinList = pins.data?.pins ?? [];
    if (pinList.length === 0) {
      import("sonner").then((m) => m.toast(isGroup ? "No pinned messages in this group" : "No pinned messages in this chat"));
      return;
    }
    setPinsCollapsed(false);
    const targetId = pinList[0]?.message_id;
    if (targetId) {
      const el = bubbleRefs.current.get(targetId);
      if (el) {
        el.scrollIntoView({ behavior: "smooth", block: "center" });
        el.classList.add("ring-2", "ring-primary", "ring-offset-2");
        setTimeout(() => el.classList.remove("ring-2", "ring-primary", "ring-offset-2"), 2000);
      }
    }
    import("sonner").then((m) =>
      m.toast.success(`Showing ${pinList.length} pinned message${pinList.length === 1 ? "" : "s"}`),
    );
  };

  const handleToggleMute = async () => {
    try {
      await doFlags({
        data: {
          conversation_id: conversationId,
          muted: !isMuted,
        },
      });
      qc.invalidateQueries({ queryKey: ["conversation", conversationId] });
      qc.invalidateQueries({ queryKey: ["conversations"] });
      import("sonner").then((m) => m.toast.success(isMuted ? "Notifications unmuted" : "Notifications muted"));
    } catch (e) {
      import("sonner").then((m) =>
        m.toast.error(e instanceof Error ? e.message : "Failed to update notification settings"),
      );
    }
  };

  const handleArchive = async () => {
    try {
      await doFlags({
        data: {
          conversation_id: conversationId,
          archived: true,
        },
      });
      qc.invalidateQueries({ queryKey: ["conversation", conversationId] });
      qc.invalidateQueries({ queryKey: ["conversations"] });
      import("sonner").then((m) => m.toast.success(isGroup ? "Group archived" : "Chat archived"));
      navigate({ to: "/chats" });
    } catch (e) {
      import("sonner").then((m) =>
        m.toast.error(e instanceof Error ? e.message : "Failed to archive conversation"),
      );
    }
  };

  const handleUnarchive = async () => {
    try {
      await doFlags({
        data: {
          conversation_id: conversationId,
          archived: false,
        },
      });
      qc.invalidateQueries({ queryKey: ["conversation", conversationId] });
      qc.invalidateQueries({ queryKey: ["conversations"] });
      import("sonner").then((m) => m.toast.success(isGroup ? "Group unarchived" : "Chat unarchived"));
    } catch (e) {
      import("sonner").then((m) =>
        m.toast.error(e instanceof Error ? e.message : "Failed to unarchive conversation"),
      );
    }
  };

  const handleClearChat = async () => {
    try {
      await doClearHistory({ data: { conversation_id: conversationId } });
      qc.setQueryData(["messages", conversationId], []);
      qc.invalidateQueries({ queryKey: ["messages", conversationId] });
      qc.invalidateQueries({ queryKey: ["pins", conversationId] });
      qc.invalidateQueries({ queryKey: ["stars-in-conv", conversationId] });
      qc.invalidateQueries({ queryKey: ["reactions", conversationId] });
      qc.invalidateQueries({ queryKey: ["conversations"] });
      setPinsCollapsed(true);
      setPinPanelOpen(false);
      import("sonner").then((m) => m.toast.success("Chat history cleared"));
    } catch (e) {
      import("sonner").then((m) =>
        m.toast.error(e instanceof Error ? e.message : "Failed to clear chat history"),
      );
    } finally {
      setConfirmAction(null);
    }
  };

  const handleDeleteChat = async () => {
    try {
      await doDeleteConversation({ data: { conversation_id: conversationId } });
      qc.invalidateQueries({ queryKey: ["conversations"] });
      import("sonner").then((m) => m.toast.success("Chat deleted"));
      navigate({ to: "/chats" });
    } catch (e) {
      import("sonner").then((m) =>
        m.toast.error(e instanceof Error ? e.message : "Failed to delete conversation"),
      );
    } finally {
      setConfirmAction(null);
    }
  };

  const handleBlockUser = async () => {
    if (!otherId) return;
    try {
      await doBlock({ data: { user_id: otherId } });
      qc.invalidateQueries({ queryKey: ["conversations"] });
      import("sonner").then((m) => m.toast.success("Contact blocked"));
      navigate({ to: "/chats" });
    } catch (e) {
      import("sonner").then((m) => m.toast.error(e instanceof Error ? e.message : "Failed to block user"));
    } finally {
      setConfirmAction(null);
    }
  };

  const handleLeaveGroup = async () => {
    try {
      await doLeave({ data: { conversation_id: conversationId } });
      qc.invalidateQueries({ queryKey: ["conversations"] });
      import("sonner").then((m) => m.toast.success("Left group"));
      navigate({ to: "/chats" });
    } catch (e) {
      import("sonner").then((m) => m.toast.error(e instanceof Error ? e.message : "Failed to leave group"));
    } finally {
      setConfirmAction(null);
    }
  };

  useEffect(() => {
    setActiveConversationId(conversationId);
    return () => setActiveConversationId(null);
  }, [conversationId, setActiveConversationId]);

  // Preview cache for reply targets outside window
  const [previewCache, setPreviewCache] = useState<Map<string, MessageRow>>(new Map());

  const rendered = useMemo(() => {
    const server = (messages.data ?? []).filter((m) => !locallyGone.has(m.id));
    const seen = new Set(server.map((m) => m.client_id).filter(Boolean) as string[]);
    const pending = optimistic.filter((m) => !(m.client_id && seen.has(m.client_id)));

    // Canonical display order: oldest → newest. See lib/domain/message-ordering.
    return sortMessagesChronologically([...server, ...pending, ...ephemeralMessages]);
  }, [messages.data, optimistic, locallyGone, ephemeralMessages]);

  const messageById = useMemo(() => {
    const m = new Map<string, MessageRow>();
    for (const r of rendered) m.set(r.id, r);
    for (const [k, v] of previewCache) if (!m.has(k)) m.set(k, v);
    return m;
  }, [rendered, previewCache]);

  // Fetch missing reply-target previews
  useEffect(() => {
    const missing = new Set<string>();
    for (const m of rendered) {
      if (m.reply_to_id && !messageById.has(m.reply_to_id)) missing.add(m.reply_to_id);
    }
    if (missing.size === 0) return;
    fetchMsgsByIds({ data: { ids: Array.from(missing) } })
      .then((rows) => {
        setPreviewCache((prev) => {
          const n = new Map(prev);
          for (const r of rows) n.set(r.id, r);
          return n;
        });
      })
      .catch(() => {});
  }, [rendered, messageById, fetchMsgsByIds]);

  const receiptByMsg = useMemo(() => {
    const map = new Map<string, { delivered_at: string | null; read_at: string | null }>();
    for (const r of receipts.data ?? []) {
      map.set(r.message_id, { delivered_at: r.delivered_at, read_at: r.read_at });
    }
    return map;
  }, [receipts.data]);

  const reactionsByMsg = useMemo(() => {
    const map = new Map<string, { emoji: string; count: number; mine: boolean }[]>();
    for (const r of reactions.data ?? []) {
      const bucket = map.get(r.message_id) ?? [];
      const found = bucket.find((b) => b.emoji === r.emoji);
      if (found) {
        found.count += 1;
        if (r.user_id === meId) found.mine = true;
      } else {
        bucket.push({ emoji: r.emoji, count: 1, mine: r.user_id === meId });
      }
      map.set(r.message_id, bucket);
    }
    return map;
  }, [reactions.data, meId]);

  const starSet = useMemo(() => new Set(stars.data ?? []), [stars.data]);
  const pinnedIds = useMemo(
    () => new Set((pins.data?.pins ?? []).map((p) => p.message_id)),
    [pins.data],
  );

  const collapseAndForget = useCallback(
    (id: string) => {
      setRemovingIds((s) => new Set(s).add(id));
      setTimeout(() => {
        setLocallyGone((s) => new Set(s).add(id));
        setRemovingIds((s) => {
          const n = new Set(s);
          n.delete(id);
          return n;
        });
        qc.invalidateQueries({ queryKey: ["messages", conversationId] });
        qc.invalidateQueries({ queryKey: ["conversations"] });
      }, 260);
    },
    [conversationId, qc],
  );

  // Realtime
  const channelRef = useRef<ReturnType<typeof supabase.channel> | null>(null);
  const [channelReady, setChannelReady] = useState(false);

  // ── Vanish Mode (ephemeral messaging — zero Neon writes) ──────────────
  const myDisplayName = me.data
    ? ((me.data as { display_name?: string | null; username?: string | null }).display_name ??
       (me.data as { username?: string | null }).username ??
       "Ghost")
    : "Ghost";

  const {
    vanishActive,
    enterVanishMode,
    exitVanishMode,
    handleRemoteVanishEvent,
    touchHandlers,
  } = useVanishMode(
    conversationId,
    () => {
      setEphemeralMessages([]);
    },
    () => channelRef.current
  );
  // ────────────────────────────────────────────────────────────────────────

  useEffect(() => {
    if (!meId) return;
    setChannelReady(false);
    const channel = supabase
      .channel(`chat:conv:${conversationId}`, {
        config: { presence: { key: meId }, broadcast: { self: false } },
      })
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "messages", filter: `conversation_id=eq.${conversationId}` },
        () => {
          qc.invalidateQueries({ queryKey: ["messages", conversationId] });
          qc.invalidateQueries({ queryKey: ["conversations"] });
        },
      )
      .on(
        "postgres_changes",
        { event: "UPDATE", schema: "public", table: "conversations", filter: `id=eq.${conversationId}` },
        (payload) => {
          const newConv = payload.new as { disappearing_messages_enabled?: boolean } | undefined;
          if (newConv && newConv.disappearing_messages_enabled === false) {
            // Optimistically purge vanish messages immediately on remote disable
            qc.setQueryData(["messages", conversationId], (old: any[] | undefined) => {
              if (!old) return old;
              return old.filter((m: any) => !m.is_vanish);
            });
            qc.invalidateQueries({ queryKey: ["messages", conversationId] });
          }
          qc.invalidateQueries({ queryKey: ["conversation", conversationId] });
        },
      )
      .on(
        "postgres_changes",
        { event: "UPDATE", schema: "public", table: "messages", filter: `conversation_id=eq.${conversationId}` },
        () => qc.invalidateQueries({ queryKey: ["messages", conversationId] }),
      )
      .on(
        "postgres_changes",
        { event: "DELETE", schema: "public", table: "messages", filter: `conversation_id=eq.${conversationId}` },
        (payload) => {
          const oldId = (payload.old as { id?: string } | undefined)?.id;
          if (oldId) collapseAndForget(oldId);
        },
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "message_receipts" },
        () => {
          if (receiptsTimer) clearTimeout(receiptsTimer);
          receiptsTimer = setTimeout(() => {
            qc.invalidateQueries({ queryKey: ["receipts", conversationId] });
          }, 150);
        },
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "message_reactions" },
        () => {
          if (reactionsTimer) clearTimeout(reactionsTimer);
          reactionsTimer = setTimeout(() => {
            qc.invalidateQueries({ queryKey: ["reactions", conversationId] });
          }, 150);
        },
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "pinned_messages", filter: `conversation_id=eq.${conversationId}` },
        () => qc.invalidateQueries({ queryKey: ["pins", conversationId] }),
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "conversation_members", filter: `conversation_id=eq.${conversationId}` },
        () => {
          qc.invalidateQueries({ queryKey: ["conv", conversationId] });
          qc.invalidateQueries({ queryKey: ["conversations"] });
        },
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "group_permissions", filter: `conversation_id=eq.${conversationId}` },
        () => {
          qc.invalidateQueries({ queryKey: ["group-permissions", conversationId] });
          qc.invalidateQueries({ queryKey: ["conv", conversationId] });
        },
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "member_restrictions", filter: `conversation_id=eq.${conversationId}` },
        () => {
          qc.invalidateQueries({ queryKey: ["member-restrictions", conversationId] });
          qc.invalidateQueries({ queryKey: ["conv", conversationId] });
        },
      )
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "message_hidden", filter: `user_id=eq.${meId}` },
        (payload) => {
          const mid = (payload.new as { message_id?: string } | undefined)?.message_id;
          if (mid) collapseAndForget(mid);
        },
      )
      .on("broadcast", { event: "typing" }, (payload) => {
        const p = payload.payload as { user_id?: string; name?: string; typing?: boolean };
        if (!p.user_id || p.user_id === meId) return;
        setTypingUsers((prev) => {
          const next = new Map(prev);
          if (p.typing === false) {
            next.delete(p.user_id!);
          } else {
            next.set(p.user_id!, {
              name: p.name || conv.data?.members.find((mb) => mb.id === p.user_id)?.display_name || otherProfile?.display_name || "Someone",
              at: Date.now(),
            });
          }
          return next;
        });
      })
      .on("broadcast", { event: "ephemeral_message" }, (payload) => {
        const msg = payload.payload as MessageRow;
        if (!msg || msg.sender_id === meId) return; // We already added our own optimistically
        
        setEphemeralMessages((prev) => {
          // Prevent duplicates
          if (prev.some((m) => m.id === msg.id || m.client_id === msg.id)) return prev;
          
          // Ensure expiration is strictly attached
          if (!msg.expires_at) {
             msg.expires_at = Date.now() + 30000;
          }
          
          return [...prev, msg];
        });
      })
      .on("broadcast", { event: "vanish_mode_started" }, () => {
        handleRemoteVanishEvent(true);
      })
      .on("broadcast", { event: "vanish_mode_ended" }, () => {
        handleRemoteVanishEvent(false);
      })
      // Vanish Mode uses Postgres changes on the conversation row now
      // ────────────────────────────────────────────────────────────────────────
      .on("presence", { event: "sync" }, () => {
        const state = channel.presenceState() as Record<string, unknown>;
        setPresentIds(new Set(Object.keys(state).filter((k) => k !== meId)));
      })
      .subscribe(async (status) => {
        if (status === "SUBSCRIBED") {
          await channel.track({ user_id: meId, at: Date.now() });
          setChannelReady(true);
        }
      });

    let receiptsTimer: ReturnType<typeof setTimeout> | null = null;
    let reactionsTimer: ReturnType<typeof setTimeout> | null = null;

    channelRef.current = channel;
    return () => {
      if (receiptsTimer) clearTimeout(receiptsTimer);
      if (reactionsTimer) clearTimeout(reactionsTimer);
      channelRef.current = null;
      setChannelReady(false);
      supabase.removeChannel(channel);
    };
  }, [conversationId, meId, qc, collapseAndForget, conv.data?.members, otherProfile?.display_name]);

  // ── Vanish Message Expiration Sweeper ──────────────
  // Guarantees vanish messages disappear precisely when their deadline hits,
  // without polluting React Query cache or touching Postgres.
  useEffect(() => {
    const sweep = () => {
      setEphemeralMessages((prev) => {
        if (prev.length === 0) return prev;
        
        const now = Date.now();
        let changed = false;
        const next = prev.filter((m) => {
          if (now > (m.expires_at ?? 0)) {
            changed = true;
            return false; // Remove expired message
          }
          return true;
        });
        
        return changed ? next : prev;
      });
    };

    sweep();
    const interval = setInterval(sweep, 1000);
    return () => clearInterval(interval);
  }, []);
  // Clean up stale typing indicators (after 3.5s of silence)
  useEffect(() => {
    if (typingUsers.size === 0) return;
    const timer = setInterval(() => {
      const now = Date.now();
      setTypingUsers((prev) => {
        let changed = false;
        const next = new Map(prev);
        for (const [uid, item] of next.entries()) {
          if (now - item.at > 3500) {
            next.delete(uid);
            changed = true;
          }
        }
        return changed ? next : prev;
      });
    }, 1000);
    return () => clearInterval(timer);
  }, [typingUsers.size]);

  // Format typing indicator label
  const typingLabel = useMemo(() => {
    const names = Array.from(typingUsers.values()).map((u) => u.name);
    if (names.length === 0) return null;
    if (!isGroup) return "typing...";
    if (names.length === 1) return `${names[0]} is typing...`;
    if (names.length === 2) return `${names[0]} and ${names[1]} are typing...`;
    return "Several people are typing...";
  }, [typingUsers, isGroup]);

  // Auto-scroll on initial load or non-scrolled state
  useEffect(() => {
    const el = scrollerRef.current;
    if (!el || searchOpen || isScrolledUp) return;
    el.scrollTop = el.scrollHeight;
  }, [rendered.length, searchOpen, isScrolledUp]);

  // Unread messages calculation
  const myLastReadAt = useMemo(() => {
    const myMember = conv.data?.members.find((mb) => mb.id === meId) as (ChatProfile & { last_read_at?: string }) | undefined;
    return myMember?.last_read_at ?? null;
  }, [conv.data?.members, meId]);

  const firstUnreadMsgId = useMemo(() => {
    if (!myLastReadAt) return null;
    const lastReadDate = new Date(myLastReadAt).getTime();
    const unreadMsg = rendered.find(
      (m) => m.sender_id !== meId && new Date(m.created_at).getTime() > lastReadDate,
    );
    return unreadMsg?.id ?? null;
  }, [rendered, myLastReadAt, meId]);

  // Track incoming new messages when user is scrolled up
  const prevRenderedLength = useRef(rendered.length);
  useEffect(() => {
    if (rendered.length > prevRenderedLength.current) {
      if (isScrolledUp) {
        setNewBelowCount((c) => c + (rendered.length - prevRenderedLength.current));
      }
    }
    prevRenderedLength.current = rendered.length;
  }, [rendered.length, isScrolledUp]);

  const loadOlderMessages = useCallback(async () => {
    if (loadingOlder || !hasMoreOlder) return;
    const serverMessages = messages.data ?? [];
    if (serverMessages.length === 0) return;
    // The cache is DESC (newest-first). The oldest message we hold is the
    // correct keyset cursor for "load older"; serverMessages[0] would be the
    // newest and would drag in the entire history on the first page load.
    const oldest = oldestMessage(serverMessages);
    if (!oldest?.created_at) return;

    const scroller = scrollerRef.current;
    const previousScrollHeight = scroller ? scroller.scrollHeight : 0;
    const previousScrollTop = scroller ? scroller.scrollTop : 0;

    setLoadingOlder(true);
    try {
      const older = await fetchMessages({
        data: {
          conversation_id: conversationId,
          before: oldest.created_at,
          limit: 50,
        },
      });

      if (!older || older.length === 0) {
        setHasMoreOlder(false);
      } else {
        if (older.length < 50) {
          setHasMoreOlder(false);
        }
        qc.setQueryData<MessageRow[]>(["messages", conversationId], (existing) => {
          const current = existing ?? [];
          // Keep the cache in the server's newest-first order, deduping by
          // both id and client_id. The display sort (`rendered`) re-sorts
          // ascending, so older prepends land at the top.
          return dedupeMessages([...(older as MessageRow[]), ...current]).sort((a, b) =>
            compareMessagesChronologically(b, a),
          );
        });

        requestAnimationFrame(() => {
          if (scroller) {
            const newScrollHeight = scroller.scrollHeight;
            scroller.scrollTop = previousScrollTop + (newScrollHeight - previousScrollHeight);
          }
        });
      }
    } catch (err) {
      console.error("[Ghostline] Failed to load older messages", err);
    } finally {
      setLoadingOlder(false);
    }
  }, [loadingOlder, hasMoreOlder, messages.data, fetchMessages, conversationId, qc]);

  const handleScroll = () => {
    const el = scrollerRef.current;
    if (!el) return;
    const distFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    const scrolledUp = distFromBottom > 240;
    setIsScrolledUp(scrolledUp);
    if (!scrolledUp) {
      setNewBelowCount(0);
    }

    if (el.scrollTop < 100 && hasMoreOlder && !loadingOlder) {
      loadOlderMessages();
    }
  };

  useEffect(() => {
    qc.setQueryData<ConversationSummary[]>(["conversations"], (old) => {
      if (!old) return old;
      return old.map((c) => (c.id === conversationId ? { ...c, unread: 0 } : c));
    });

    const last = rendered.length ? rendered[rendered.length - 1] : null;
    const upTo = last?.created_at
      ? (!isNaN(Date.parse(last.created_at)) ? new Date(last.created_at).toISOString() : new Date().toISOString())
      : new Date().toISOString();

    doMarkRead({ data: { conversation_id: conversationId, up_to_created_at: upTo } })
      .then(() => qc.invalidateQueries({ queryKey: ["conversations"] }))
      .catch((err) => console.error("[Ghostline] markRead error:", err));
  }, [rendered.length, conversationId, doMarkRead, qc]);

  const send = useMutation({
    mutationFn: async (body: string) => {
      const client_id = crypto.randomUUID();
      const parentId = replyTo?.id ?? null;
      
      const pending: OptimisticMsg = {
        id: client_id,
        conversation_id: conversationId,
        sender_id: meId!,
        body,
        client_id,
        created_at: new Date().toISOString(),
        edited_at: null,
        deleted_at: null,
        reply_to_id: parentId,
        forwarded_from_id: null,
        is_vanish: vanishActive,
        pending: true,
      };
      
      setOptimistic((prev) => [...prev, pending]);
      setReplyTo(null);
      
      try {
        if (vanishActive) {
          const now = Date.now();
          const ephemeralMsg = {
            ...pending,
            pending: false, // It's no longer pending, it's "delivered" to the ephemeral network
            ephemeral: true,
            expires_at: now + 30000,
          };
          
          // 1. Broadcast strictly via Realtime (Zero Neon Persistence)
          channelRef.current?.send({
            type: "broadcast",
            event: "ephemeral_message",
            payload: ephemeralMsg
          });
          
          // 2. Insert into our purely local ephemeral state
          setEphemeralMessages((prev) => {
            if (prev.some((m) => m.id === ephemeralMsg.id)) return prev;
            return [...prev, ephemeralMsg as unknown as MessageRow];
          });
          
          setOptimistic((prev) => prev.filter((m) => m.client_id !== client_id));
          return ephemeralMsg;
        }

        // Normal Flow (Persisted in Neon)
        const row = await doSend({
          data: {
            conversation_id: conversationId,
            body,
            client_id,
            reply_to_id: parentId,
            is_vanish: false,
          },
        });
        qc.invalidateQueries({ queryKey: ["messages", conversationId] });
        setOptimistic((prev) => prev.filter((m) => m.client_id !== client_id));
        return row;
      } catch (err) {
        setOptimistic((prev) =>
          prev.map((m) => (m.client_id === client_id ? { ...m, pending: false, failed: true } : m)),
        );
        throw err;
      }
    },
  });

  const commitEdit = useMutation({
    mutationFn: async ({ id, body }: { id: string; body: string }) => {
      await doEdit({ data: { message_id: id, body } });
      qc.invalidateQueries({ queryKey: ["messages", conversationId] });
    },
    onSuccess: () => setEditing(null),
    onError: () => showToast("Couldn't save edit"),
  });

  const lastTypingAt = useRef(0);
  const notifyTyping = useCallback((typing = true) => {
    const ch = channelRef.current;
    if (!ch || !channelReady || !meId) return;
    const now = Date.now();
    if (typing && now - lastTypingAt.current < 1500) return;
    lastTypingAt.current = now;
    ch.send({
      type: "broadcast",
      event: "typing",
      payload: { user_id: meId, name: myDisplayName, typing },
    });
  }, [channelReady, meId, myDisplayName]);

  const [text, setText] = useState("");

  // ── Draft message persistence ───────────────────────────────────────────
  const draftKey = `ghostline:draft:${conversationId}`;
  useEffect(() => {
    if (typeof window === "undefined") return;
    try {
      const saved = localStorage.getItem(draftKey);
      if (saved && !editing) {
        setText(saved);
      }
    } catch {}
  }, [conversationId, draftKey, editing]);

  useEffect(() => {
    if (typeof window === "undefined" || vanishActive || editing) return;
    try {
      if (text.trim()) {
        localStorage.setItem(draftKey, text);
      } else {
        localStorage.removeItem(draftKey);
      }
    } catch {}
  }, [text, conversationId, draftKey, vanishActive, editing]);

  useEffect(() => {
    if (editing) {
      setText(editing.body);
      composerRef.current?.focus();
    }
  }, [editing]);

  // Reset the auto-grown composer height once it is emptied
  useEffect(() => {
    if (text === "" && composerRef.current) composerRef.current.style.height = "";
  }, [text]);

  // Auto-send voice messages the moment they are staged by VoiceRecorder
  useEffect(() => {
    if (
      stagedFiles.length === 1 &&
      stagedFiles[0].file.name.startsWith("voice_") &&
      stagedFiles[0].progress === 0 &&
      !isSendingAttachment
    ) {
      uploadAndSendAttachments();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stagedFiles]);

  const submit = () => {
    const body = text.trim();
    if (!body) return;

    if (editing) {
      commitEdit.mutate({ id: editing.id, body });
      setText("");
      return;
    }
    setText("");
    try {
      localStorage.removeItem(draftKey);
    } catch {}
    notifyTyping(false);
    send.mutate(body);
  };


  const showToast = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(null), 1800);
  };

  const doDeleteForMe = async (ids: string[]) => {
    for (const id of ids) collapseAndForget(id);
    try {
      await Promise.all(ids.map((id) => doHide({ data: { message_id: id } })));
    } catch {
      showToast("Couldn't delete — try again");
    }
  };

  const doDeleteForAll = async (id: string) => {
    collapseAndForget(id);
    try {
      await doDeleteAll({ data: { message_id: id } });
    } catch {
      showToast("Couldn't delete for everyone");
    }
  };

  const highlightBubble = (el: HTMLLIElement) => {
    el.scrollIntoView({ behavior: "smooth", block: "center" });
    el.animate(
      [
        { boxShadow: "0 0 0 3px oklch(0.72 0.19 240 / 0.55)" },
        { boxShadow: "0 0 0 0 transparent" },
      ],
      { duration: 1600, easing: "ease-out" },
    );
  };

  const scrollToMessage = useCallback(async (id: string) => {
    // 1. Already in DOM — instant
    const el = bubbleRefs.current.get(id);
    if (el) { highlightBubble(el); return; }

    // 2. Not in DOM — fetch the message, merge into query cache, then highlight
    try {
      const fetched = await fetchMsgsByIds({ data: { ids: [id] } });
      if (fetched.length === 0) { showToast("Message not found"); return; }
      // Merge fetched message into the existing message list cache
      qc.setQueryData<MessageRow[]>(["messages", conversationId], (old) => {
        if (!old) return dedupeMessages(fetched);
        if (old.some((m) => m.id === id)) return old;
        return dedupeMessages([...old, ...fetched]).sort((a, b) =>
          compareMessagesChronologically(b, a),
        );
      });
      // Wait a frame for the DOM to update, then highlight
      requestAnimationFrame(() => {
        const rendered = bubbleRefs.current.get(id);
        if (rendered) highlightBubble(rendered);
        else showToast("Scroll up to see message");
      });
    } catch {
      showToast("Message not in view — scroll up");
    }
  }, [conversationId, fetchMsgsByIds, qc]);

  const stageFiles = async (files: File[]) => {
    const processedFiles: File[] = [];
    const MAX_SIZE = 10 * 1024 * 1024; // 10 MB

    for (const f of files) {
      if (f.size > MAX_SIZE) {
        showToast(`File too large: ${f.name} (Max 10 MB)`);
        continue;
      }
      if (f.type.startsWith("image/")) {
        const optimized = await optimizeImageBeforeUpload(f);
        processedFiles.push(optimized);
      } else {
        processedFiles.push(f);
      }
    }
    const newStaged: StagedFile[] = processedFiles.map((file) => ({
      id: crypto.randomUUID(),
      file,
      progress: 0,
    }));
    setStagedFiles((prev) => [...prev, ...newStaged]);
  };

  const uploadAndSendAttachments = async () => {
    if (stagedFiles.length === 0) return;
    setIsSendingAttachment(true);
    try {
      const attachmentIds: string[] = [];
      for (const sf of stagedFiles) {
        try {
          const { attachment, upload_url } = await doStartAttachmentUpload({
            data: {
              conversation_id: conversationId,
              filename: sf.file.name,
              mime_type: sf.file.type || "application/octet-stream",
              file_size: sf.file.size,
            },
          });
          const attachment_id = attachment.id;


          // 2. Upload directly to R2 or Neon fallback
          setStagedFiles((prev) =>
            prev.map((s) => (s.id === sf.id ? { ...s, progress: 0.1 } : s)),
          );
          
          const uploadTarget = upload_url === "neon" ? `/api/attachments/${attachment_id}` : upload_url;
          const session = (await supabase.auth.getSession()).data.session;
          const uploadHeaders: Record<string, string> = {};
          if (upload_url === "neon" && session?.access_token) {
            uploadHeaders["Authorization"] = `Bearer ${session.access_token}`;
          } else if (upload_url !== "neon") {
            uploadHeaders["Content-Type"] = sf.file.type || "application/octet-stream";
          }

          const res = await fetch(uploadTarget, {
            method: "PUT",
            body: sf.file,
            headers: uploadHeaders,
          });
          if (!res.ok) throw new Error(`Upload failed: ${res.status}`);
          setStagedFiles((prev) =>
            prev.map((s) => (s.id === sf.id ? { ...s, progress: 0.9 } : s)),
          );

          // 3. Confirm upload
          await doConfirmAttachmentUpload({ data: { attachment_id } });
          setStagedFiles((prev) =>
            prev.map((s) => (s.id === sf.id ? { ...s, progress: 1, attachmentId: attachment_id } : s)),
          );
          attachmentIds.push(attachment_id);
        } catch (err) {
          setStagedFiles((prev) =>
            prev.map((s) => (s.id === sf.id ? { ...s, error: "Upload failed" } : s)),
          );
          console.error("[Ghostline] Attachment upload error:", err);
        }
      }

      if (attachmentIds.length === 0) {
        showToast("Upload failed — please try again");
        return;
      }

      // 4. Send message with attachment IDs + optional caption
      const msg = await doSendAttachmentMessage({
        data: {
          conversation_id: conversationId,
          body: attachCaption.trim(),
          attachment_ids: attachmentIds,
        },
      });
      qc.invalidateQueries({ queryKey: ["messages", conversationId] });
      setStagedFiles([]);
      setAttachCaption("");
    } catch (err) {
      console.error("[Ghostline] sendAttachmentMessage error:", err);
      showToast("Failed to send — please try again");
    } finally {
      setIsSendingAttachment(false);
    }
  };

  const openMenu = (e: React.MouseEvent, m: MessageRow) => {
    e.preventDefault();
    if (selectMode) {
      toggleSelect(m.id);
      return;
    }
    setMenu({ id: m.id, mine: m.sender_id === meId, x: e.clientX, y: e.clientY, msg: m });
  };

  const longPress = (m: MessageRow) => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    return {
      onTouchStart: (e: React.TouchEvent) => {
        const t = e.touches[0];
        timer = setTimeout(() => {
          if (selectMode) {
            toggleSelect(m.id);
          } else {
            setMenu({ id: m.id, mine: m.sender_id === meId, x: t.clientX, y: t.clientY, msg: m });
          }
        }, 450);
      },
      onTouchEnd: () => { if (timer) clearTimeout(timer); },
      onTouchMove: () => { if (timer) clearTimeout(timer); },
    };
  };

  const toggleSelect = (id: string) => {
    setSelected((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  };

  const runSearch = async (q: string) => {
    if (!q.trim()) {
      setSearchHits([]);
      setSearchIdx(0);
      return;
    }
    try {
      const hits = await doSearch({ data: { conversation_id: conversationId, q } });
      const ids = hits.map((h) => h.id);
      setSearchHits(ids);
      setSearchIdx(0);
      if (ids[0]) scrollToMessage(ids[0]);
    } catch {
      showToast("Search failed");
    }
  };

  const nextHit = () => {
    if (searchHits.length === 0) return;
    const n = (searchIdx + 1) % searchHits.length;
    setSearchIdx(n);
    scrollToMessage(searchHits[n]);
  };
  const prevHit = () => {
    if (searchHits.length === 0) return;
    const n = (searchIdx - 1 + searchHits.length) % searchHits.length;
    setSearchIdx(n);
    scrollToMessage(searchHits[n]);
  };

  const isOnline = isUserOnline(otherId);
  const pinnedMessages = pins.data?.messages ?? [];

  const ring = (type: "voice" | "video") => {
    if (!otherId || otherId === meId) return;
    void startCall({
      conversationId,
      peerId: otherId,
      peer: otherProfile
        ? {
            id: otherProfile.id,
            username: otherProfile.username,
            display_name: otherProfile.display_name,
            avatar_url: otherProfile.avatar_url,
          }
        : null,
      type,
    });
  };


  const wallpaperId = appearanceSettings?.wallpaperId ?? "doodle";
  const wallpaper = CHAT_WALLPAPERS[wallpaperId] ?? CHAT_WALLPAPERS.doodle;

  return (
    <div
      className="relative flex min-w-0 flex-1 flex-col overscroll-none bg-chat"
      style={{ height: `calc(100dvh - ${keyboardInset}px)` }}
      {...touchHandlers}
    >
      {wallpaperId !== "plain" && (
        <div
          aria-hidden
          className={`pointer-events-none absolute inset-0 ${wallpaperId === "doodle" ? "chat-doodle" : ""}`}
          style={{
            ...(wallpaperId === "doodle"
              ? {}
              : { backgroundImage: wallpaper.patternCss, backgroundSize: "24px 24px" }),
            opacity: appearanceSettings?.wallpaperOpacity ?? 0.08,
          }}
        />
      )}
      <ChatHeader
        isGroup={isGroup}
        title={
          isGroup
            ? (conv.data?.conversation?.title ?? "Group chat")
            : (otherProfile?.display_name ?? otherProfile?.username ?? "Ghost")
        }
        avatarUrl={isGroup ? conv.data?.conversation?.avatar_url : otherProfile?.avatar_url}
        subtitle={
          isGroup ? (
            `${(conv.data?.members ?? []).length} member${(conv.data?.members ?? []).length === 1 ? "" : "s"}`
          ) : (
            <>
                            <span className={isOnline ? "text-primary" : ""}>
                {getUserStatusLabel(otherId, conversationId, otherProfile?.last_seen)}
              </span>
            </>
          )
        }
        isOnline={isOnline}
        isMuted={isMuted}
        isArchived={isArchived}
        vanishActive={vanishActive}
        callDisabled={!otherId || otherId === meId}
        callTitle={otherProfile ? (otherProfile.display_name ?? otherProfile.username ?? undefined) : undefined}
        onBack={() => navigate({ to: "/chats" })}
        onOpenInfo={() => (isGroup ? setShowGroupInfo(true) : setShowProfile(true))}
        onOpenSearch={() => {
          setSearchQ("");
          setSearchHits([]);
          setSearchOpen(true);
        }}
        onViewPins={handleViewPins}
        onToggleMute={handleToggleMute}
        onToggleVanish={() => (vanishActive ? exitVanishMode() : enterVanishMode())}
        onToggleArchive={() => (isArchived ? handleUnarchive() : handleArchive())}
        onCall={ring}
        onConfirm={setConfirmAction}
      />

      {searchOpen && (
        <div className="relative z-20 flex items-center gap-2 border-b border-border bg-card px-3 py-2">
          <Search className="h-4 w-4 text-muted-foreground" />
          <input
            autoFocus
            value={searchQ}
            onChange={(e) => setSearchQ(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") runSearch(searchQ);
              if (e.key === "Escape") setSearchOpen(false);
            }}
            placeholder="Search in chat"
            className="flex-1 bg-transparent text-sm outline-none placeholder:text-muted-foreground"
          />
          {searchHits.length > 0 && (
            <span className="text-[11px] text-muted-foreground">
              {searchIdx + 1}/{searchHits.length}
            </span>
          )}
          <button onClick={prevHit} className="grid h-8 w-8 place-items-center rounded-full hover:bg-foreground/10" aria-label="Prev">
            <ChevronUp className="h-4 w-4" />
          </button>
          <button onClick={nextHit} className="grid h-8 w-8 place-items-center rounded-full hover:bg-foreground/10" aria-label="Next">
            <ChevronDown className="h-4 w-4" />
          </button>
          <button onClick={() => setSearchOpen(false)} className="grid h-8 w-8 place-items-center rounded-full hover:bg-foreground/10" aria-label="Close">
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {(pins.data?.pins ?? []).length > 0 && !pinsCollapsed && (
        <PinnedMessagesPanel
          pins={pins.data?.pins ?? []}
          messages={pins.data?.messages ?? []}
          activePinIndex={activePinIndex}
          onSetActiveIndex={setActivePinIndex}
          onJump={(id) => scrollToMessage(id)}
          onUnpin={async (messageId) => {
            await doUnpin({ data: { conversation_id: conversationId, message_id: messageId } });
            qc.invalidateQueries({ queryKey: ["pins", conversationId] });
            const newLen = (pins.data?.pins ?? []).length - 1;
            if (newLen === 0) { setPinsCollapsed(true); setPinPanelOpen(false); }
            else setActivePinIndex((prev) => Math.min(prev, newLen - 1));
          }}
          onCollapse={() => { setPinsCollapsed(true); setPinPanelOpen(false); }}
          onOpenPanel={() => setPinPanelOpen((v) => !v)}
          isPanelOpen={pinPanelOpen}
        />
      )}


      {selectMode && (
        <div className="relative z-20 flex items-center gap-2 border-b border-border bg-card px-3 py-2">
          <button onClick={() => setSelected(new Set())} className="grid h-8 w-8 place-items-center rounded-full hover:bg-foreground/10">
            <X className="h-4 w-4" />
          </button>
          <p className="flex-1 text-sm font-semibold">{selected.size} selected</p>
          <button
            onClick={() => setForwardFrom(Array.from(selected))}
            className="grid h-8 w-8 place-items-center rounded-full hover:bg-foreground/10"
            aria-label="Forward"
          >
            <Forward className="h-4 w-4" />
          </button>
          <button
            onClick={async () => {
              await Promise.all(Array.from(selected).map((id) => doStar({ data: { message_id: id } })));
              qc.invalidateQueries({ queryKey: ["stars-in-conv", conversationId] });
              setSelected(new Set());
              showToast("Starred");
            }}
            className="grid h-8 w-8 place-items-center rounded-full hover:bg-foreground/10"
            aria-label="Star"
          >
            <Star className="h-4 w-4" />
          </button>
          <button
            onClick={() => {
              const text = Array.from(selected)
                .map((id) => messageById.get(id)?.body ?? "")
                .filter(Boolean)
                .join("\n");
              navigator.clipboard.writeText(text).then(() => showToast("Copied")).catch(() => {});
              setSelected(new Set());
            }}
            className="grid h-8 w-8 place-items-center rounded-full hover:bg-foreground/10"
            aria-label="Copy"
          >
            <Copy className="h-4 w-4" />
          </button>
          <button
            onClick={() => {
              doDeleteForMe(Array.from(selected));
              setSelected(new Set());
            }}
            className="grid h-8 w-8 place-items-center rounded-full text-destructive hover:bg-foreground/10"
            aria-label="Delete"
          >
            <Trash2 className="h-4 w-4" />
          </button>
        </div>
      )}


      <div
        ref={scrollerRef}
        className="relative z-10 flex-1 overflow-y-auto px-2 py-3 sm:px-6"
      >
        <ul className="mx-auto flex min-h-full max-w-4xl flex-col">
          {rendered.map((m, i) => {
            const mine = m.sender_id === meId;
            const prev = rendered[i - 1];
            const day = dayLabel(m.created_at);
            const newDay = !prev || dayLabel(prev.created_at) !== day;
            const grouped = !newDay && prev.sender_id === m.sender_id;
            const nameOf = (uid: string) => {
              const mb = conv.data?.members?.find((x) => x.id === uid);
              return mb?.display_name ?? mb?.username ?? null;
            };
            const receipt = mine ? receiptByMsg.get(m.id) : undefined;
            const removing = removingIds.has(m.id);
            const rlist = reactionsByMsg.get(m.id) ?? [];
            const isStarred = starSet.has(m.id);
            const isSelected = selected.has(m.id);
            const parent = m.reply_to_id ? messageById.get(m.reply_to_id) : null;
            const isSearchHit = searchHits[searchIdx] === m.id;
            const isFirstVanish = m.is_vanish && (!prev || !prev.is_vanish);

            return (
              <Fragment key={m.id}>
                {newDay && (
                  <li className="my-3 flex justify-center">
                    <span className="rounded-lg bg-card px-3 py-1.5 text-xs text-muted-foreground shadow-sm border border-border">{day}</span>
                  </li>
                )}
                {isFirstVanish && (
                  <li className="my-3 flex select-none justify-center text-xs text-muted-foreground">
                    <span className="flex items-center gap-1.5 rounded-lg bg-card px-3 py-1.5 shadow-sm border border-border"><Moon className="h-3 w-3" /> Vanish mode on</span>
                  </li>
                )}
                {m.is_vanish ? (
                  <EphemeralMessageBubble
                    message={{ ...m, sender_name: conv.data?.members?.find((mb) => mb.id === m.sender_id)?.display_name ?? "User" }}
                    mine={mine}
                    showName={isGroup}
                  />
                ) : (
                  <MessageBubble
                    id={m.id}
                    body={m.body}
                    sender_id={m.sender_id}
                    created_at={m.created_at}
                    edited_at={m.edited_at}
                    forwarded_from_id={m.forwarded_from_id}
                    reply_to_id={m.reply_to_id}
                    mine={mine}
                    grouped={Boolean(grouped)}
                    removing={removing}
                    isSelected={isSelected}
                    selectMode={selectMode}
                    isStarred={isStarred}
                    isSearchHit={isSearchHit}
                    pending={(m as OptimisticMsg).pending}
                    failed={(m as OptimisticMsg).failed}
                    receipt={receipt}
                    reactions={rlist}
                    parent={
                      parent
                        ? {
                            id: parent.id,
                            body: parent.body,
                            sender_name: parent.sender_id === meId ? "You" : (nameOf(parent.sender_id) ?? undefined),
                          }
                        : null
                    }
                    senderName={isGroup ? nameOf(m.sender_id) : undefined}
                    attachments={m.attachments}
                    themeClass={mine ? CHAT_THEMES[appearanceSettings?.themeId]?.bubbleClass : undefined}
                    onViewContact={(uid) => setViewContactUserId(uid)}
                    onSwipeReply={(msg) => setReplyTo(msg)}
                    onImageClick={(attachmentId) => {
                      if (!m.attachments) return;
                      const idx = m.attachments.findIndex((a) => a.id === attachmentId);
                      if (idx !== -1) setMediaViewer({ messageId: m.id, index: idx });
                    }}
                    onToggleSelect={toggleSelect}
                    onOpenMenu={(e, msgId) => {
                      const msg = messageById.get(msgId) ?? m;
                      openMenu(e as React.MouseEvent, msg);
                    }}
                    onScrollToParent={scrollToMessage}
                    onReact={async (msgId, emoji) => {
                      await doReact({ data: { message_id: msgId, emoji } });
                      qc.invalidateQueries({ queryKey: ["reactions", conversationId] });
                    }}
                    bubbleRef={(el) => {
                      if (el) bubbleRefs.current.set(m.id, el);
                      else bubbleRefs.current.delete(m.id);
                    }}
                    longPressProps={longPress(m)}
                  />
                )}
              </Fragment>
            );
          })}
          {messages.isSuccess && rendered.length === 0 && (
            <li className="flex flex-1 flex-col items-center justify-center py-16 text-center">
              <p className="rounded-lg bg-card px-4 py-2 text-sm text-muted-foreground shadow-sm border border-border">
                {isGroup
                  ? "Be the first to break the silence in this group."
                  : "Send the first message to start this conversation."}
              </p>
            </li>
          )}
          {typingUsers.size > 0 && (
            <li className="flex justify-start">
              <div className="bubble-in tail-in ml-2 mt-2 flex items-center gap-1 px-3 py-2.5">
                <TypingDot delay="0ms" />
                <TypingDot delay="150ms" />
                <TypingDot delay="300ms" />
                {typingLabel && <span className="ml-1.5 text-xs text-muted-foreground">{typingLabel}</span>}
              </div>
            </li>
          )}
        </ul>
      </div>

      <MessageComposer
        text={text}
        setText={setText}
        vanishActive={vanishActive}
        notifyTyping={notifyTyping}
        replyTo={replyTo}
        setReplyTo={setReplyTo}
        editing={editing}
        setEditing={setEditing}
        stagedFiles={stagedFiles}
        setStagedFiles={setStagedFiles}
        attachCaption={attachCaption}
        setAttachCaption={setAttachCaption}
        stageFiles={stageFiles}
        uploadAndSendAttachments={uploadAndSendAttachments}
        isSendingAttachment={isSendingAttachment}
        isBusy={send.isPending || commitEdit.isPending}
        showVoiceRecorder={showVoiceRecorder}
        setShowVoiceRecorder={setShowVoiceRecorder}
        setShowCamera={setShowCamera}
        setShowContactPicker={setShowContactPicker}
        setShowLocationPicker={setShowLocationPicker}
        setShowAppearanceModal={setShowAppearanceModal}
        composerRef={composerRef}
        scrollerRef={scrollerRef}
        submit={submit}
        showToast={showToast}
        onSendRaw={async (body) => {
          await doSend({ data: { conversation_id: conversationId, body } });
          qc.invalidateQueries({ queryKey: ["messages", conversationId] });
        }}
      />

      {showCamera && (
        <CameraCaptureModal
          onCapture={(file, caption) => {
            void stageFiles([file]);
            if (caption) setAttachCaption(caption);
            setShowCamera(false);
          }}
          onClose={() => setShowCamera(false)}
        />
      )}

      {menu && (
        <ContextMenu
          menu={menu}
          isPinned={pinnedIds.has(menu.id)}
          isStarred={starSet.has(menu.id)}
          onClose={() => setMenu(null)}
          onShowToast={showToast}
          onReact={async (emoji) => {
            await doReact({ data: { message_id: menu.id, emoji } });
            qc.invalidateQueries({ queryKey: ["reactions", conversationId] });
          }}
          onReply={() => setReplyTo(menu.msg)}
          onEdit={() => setEditing(menu.msg)}
          onCopy={async () => {
            try { await navigator.clipboard.writeText(menu.msg.body); showToast("Copied"); }
            catch { showToast("Copy failed"); }
          }}
          onForward={() => setForwardFrom([menu.id])}
          onSelect={() => toggleSelect(menu.id)}
          onDelete={() => setConfirmDelete({ id: menu.id, mine: menu.mine })}
          onInfo={() => setInfoFor(menu.id)}
          onPin={async () => {
            try {
              if (pinnedIds.has(menu.id)) {
                await doUnpin({ data: { conversation_id: conversationId, message_id: menu.id } });
                showToast("Unpinned");
              } else {
                await doPin({ data: { conversation_id: conversationId, message_id: menu.id } });
                showToast("Pinned");
                setPinsCollapsed(false);
              }
              qc.invalidateQueries({ queryKey: ["pins", conversationId] });
            } catch (e) {
              showToast(e instanceof Error ? e.message : "Pin failed");
            }
          }}
          onStar={async () => {
            const res = await doStar({ data: { message_id: menu.id } });
            qc.invalidateQueries({ queryKey: ["stars-in-conv", conversationId] });
            qc.invalidateQueries({ queryKey: ["starred"] });
            showToast(res.starred ? "Starred" : "Unstarred");
          }}
        />
      )}

      {showContactPicker && (
        <ContactPickerModal
          onClose={() => setShowContactPicker(false)}
          onSendContact={async (contact) => {
            await doSend({
              data: {
                conversation_id: conversationId,
                body: formatContactPayload(contact),
              },
            });
            qc.invalidateQueries({ queryKey: ["messages", conversationId] });
            showToast("Contact shared");
          }}
        />
      )}

      {showLocationPicker && (
        <LocationPickerModal
          onClose={() => setShowLocationPicker(false)}
          onSendLocation={async (loc) => {
            await doSend({
              data: {
                conversation_id: conversationId,
                body: formatLocationPayload(loc),
              },
            });
            qc.invalidateQueries({ queryKey: ["messages", conversationId] });
            showToast("Location shared");
          }}
        />
      )}

      {showAppearanceModal && (
        <ChatAppearanceModal
          currentSettings={appearanceSettings}
          onClose={() => setShowAppearanceModal(false)}
          onSave={(newSettings) => {
            setAppearanceSettings(newSettings);
            saveConversationAppearance(conversationId, newSettings);
            showToast("Appearance saved");
          }}
        />
      )}

      {viewContactUserId && (() => {
        const targetMember = conv.data?.members.find((m) => m.id === viewContactUserId) ?? (conv.data?.other?.id === viewContactUserId ? conv.data.other : null);
        if (!targetMember) return null;
        return (
          <UserProfileSheet
            user={targetMember}
            conversationId={conversationId}
            isOnline={isUserOnline(viewContactUserId)}
            statusLabel={getUserStatusLabel(viewContactUserId, conversationId, targetMember.last_seen)}
            isMuted={isMuted}
            onClose={() => setViewContactUserId(null)}
            onVoiceCall={() => {
              setViewContactUserId(null);
              ring("voice");
            }}
            onVideoCall={() => {
              setViewContactUserId(null);
              ring("video");
            }}
            onSearch={() => {
              setViewContactUserId(null);
              setSearchQ("");
              setSearchHits([]);
              setSearchOpen(true);
            }}
            onToggleMute={handleToggleMute}
            onClearChat={() => {
              setViewContactUserId(null);
              setConfirmAction("clear");
            }}
            onBlock={() => {
              setViewContactUserId(null);
              setConfirmAction("block");
            }}
          />
        );
      })()}

      {confirmDelete && (
        <ConfirmDeleteDialog
          mine={confirmDelete.mine}
          onCancel={() => setConfirmDelete(null)}
          onDeleteForMe={() => {
            const id = confirmDelete.id;
            setConfirmDelete(null);
            void doDeleteForMe([id]);
          }}
          onDeleteForEveryone={() => {
            const id = confirmDelete.id;
            setConfirmDelete(null);
            void doDeleteForAll(id);
          }}
        />
      )}

      {infoFor && (
        <InfoDialog
          messageId={infoFor}
          fetchInfo={fetchMessageInfo}
          onClose={() => setInfoFor(null)}
        />
      )}

      {forwardFrom && (
        <ForwardSheet
          fetchConversations={fetchConversationsList}
          currentConversationId={conversationId}
          messageIds={forwardFrom}
          onClose={() => setForwardFrom(null)}
          onSend={async (convIds) => {
            try {
              const res = await doForward({ data: { message_ids: forwardFrom, conversation_ids: convIds } });
              setForwardFrom(null);
              setSelected(new Set());
              qc.invalidateQueries({ queryKey: ["conversations"] });
              showToast(`Forwarded to ${res.count} chat${res.count === 1 ? "" : "s"}`);
            } catch {
              showToast("Forward failed");
            }
          }}
          me={me.data as { id: string } | undefined}
          selfProfile={otherProfile}
        />
      )}

      {showGroupInfo && isGroup && conv.data?.conversation && (
        <GroupInfoSheet
          conversationId={conversationId}
          title={conv.data.conversation.title ?? "Group chat"}
          description={conv.data.conversation.description}
          avatar_url={conv.data.conversation.avatar_url}
          created_by={conv.data.conversation.created_by ?? null}
          members={(conv.data.members as unknown as GroupMember[]) ?? []}
          myRole={conv.data.my_role}
          meId={meId}
          onClose={() => setShowGroupInfo(false)}
          onOpenMedia={(id, allMedia) => {
            const idx = allMedia.findIndex((a) => a.id === id);
            setMediaViewer({ attachments: allMedia, index: Math.max(0, idx) });
          }}
        />
      )}

      {showProfile && conv.data?.other && (
        <UserProfileSheet
          user={conv.data.other}
          conversationId={conversationId}
          isOnline={isOnline}
          statusLabel={getUserStatusLabel(otherId, conversationId, otherProfile?.last_seen)}
          isMuted={isMuted}
          onClose={() => setShowProfile(false)}
          onVoiceCall={() => ring("voice")}
          onVideoCall={() => ring("video")}
          onSearch={() => {
            setSearchQ("");
            setSearchHits([]);
            setSearchOpen(true);
          }}
          onToggleMute={handleToggleMute}
          onClearChat={() => setConfirmAction("clear")}
          onBlock={() => setConfirmAction("block")}
          onOpenMedia={(id, allMedia) => {
            const idx = allMedia.findIndex((a) => a.id === id);
            setMediaViewer({ attachments: allMedia, index: Math.max(0, idx) });
          }}
        />
      )}

      {confirmAction && (
        <ConfirmDialog
          title={
            confirmAction === "clear"
              ? "Clear chat history?"
              : confirmAction === "delete"
              ? "Delete chat?"
              : confirmAction === "block"
              ? `Block ${otherProfile?.display_name ?? otherProfile?.username ?? "this user"}?`
              : "Leave this group?"
          }
          body={
            confirmAction === "clear"
              ? "This will permanently delete all messages and shared media from this conversation."
              : confirmAction === "delete"
              ? "This will permanently delete this conversation and its message history."
              : confirmAction === "block"
              ? "They won't be able to message or call you until you unblock them."
              : "You will leave this group conversation. You will no longer receive new messages."
          }
          action={
            confirmAction === "clear"
              ? "Clear Chat"
              : confirmAction === "delete"
              ? "Delete Chat"
              : confirmAction === "block"
              ? "Block"
              : "Leave"
          }
          onCancel={() => setConfirmAction(null)}
          onConfirm={() => {
            if (confirmAction === "clear") handleClearChat();
            else if (confirmAction === "delete") handleDeleteChat();
            else if (confirmAction === "block") handleBlockUser();
            else if (confirmAction === "leave") handleLeaveGroup();
          }}
        />
      )}

      {toast && (
        <div className="pointer-events-none fixed inset-x-0 bottom-24 z-50 flex justify-center">
          <div className="rounded-full bg-foreground px-4 py-2 text-sm text-background shadow-sm">{toast}</div>
        </div>
      )}

      {mediaViewer && (
        <MediaViewerModal
          attachments={
            mediaViewer.attachments ??
            (mediaViewer.messageId ? messageById.get(mediaViewer.messageId)?.attachments ?? [] : [])
          }
          startIndex={mediaViewer.index}
          onClose={() => setMediaViewer(null)}
          onRequestUrl={async (id) => {
            const media = await getAuthenticatedAttachment(id);
            return media.objectUrl;
          }}
        />
      )}
    </div>
  );
}
