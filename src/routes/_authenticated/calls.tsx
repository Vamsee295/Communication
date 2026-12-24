import { SearchField } from "@/components/ui/field";
import { Button, IconButton, LinkButton } from "@/components/ui/button";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useMemo, useRef, useState, useEffect, useCallback } from "react";
import { useServerFn } from "@tanstack/react-start";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Phone,
  PhoneIncoming,
  PhoneOutgoing,
  PhoneMissed,
  Video,
  X,
  Trash2,
  CheckCircle2,
  Circle,
} from "lucide-react";
import { toast } from "sonner";
import { AppShell, NothingSelected, TwoPanels } from "@/components/app-shell";
import { PersonPanel } from "@/components/person-panel";
import { useIsDesktop } from "@/hooks/use-is-desktop";
import { ConfirmDialog } from "@/components/chat/conversation/conversation-dialogs";
import { LoadState } from "@/components/load-state";
import { UserAvatar } from "@/components/user-avatar";
import { groupCalls } from "@/lib/call-groups";
import {
  listCalls,
  deleteCallFromHistory,
  deleteCallsFromHistory,
  clearCallHistory,
  type CallHistoryItem,
} from "@/lib/calls.functions";
import { listConversations } from "@/lib/chat.functions";
import { useCalls } from "@/components/calls/call-provider";
import { formatDuration } from "@/lib/webrtc-config";

export const Route = createFileRoute("/_authenticated/calls")({
  head: () => ({
    meta: [
      { title: "Calls · Ghostline" },
      {
        name: "description",
        content: "Your private voice and video call history on Ghostline — encrypted, peer-to-peer, never recorded.",
      },
      { property: "og:title", content: "Calls · Ghostline" },
      { property: "og:description", content: "Private peer-to-peer voice and video calls." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: CallsPage,
});

function label(c: CallHistoryItem) {
  if (c.status === "missed" || c.status === "declined") return "Missed";
  return c.direction === "incoming" ? "Incoming" : "Outgoing";
}

function when(iso: string) {
  const d = new Date(iso);
  const today = new Date();
  const sameDay = d.toDateString() === today.toDateString();
  const yesterday = new Date(today.getTime() - 86400000).toDateString() === d.toDateString();
  const time = d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  if (sameDay) return `Today, ${time}`;
  if (yesterday) return `Yesterday, ${time}`;
  return `${d.toLocaleDateString([], { day: "numeric", month: "short" })}, ${time}`;
}

interface ConfirmModalState {
  type: "single" | "bulk" | "clear";
  title: string;
  message: string;
  action: string;
  callId?: string;
  callIds?: string[];
}

function CallsPage() {
  const fetchCalls = useServerFn(listCalls);
  const fetchConversations = useServerFn(listConversations);
  const doDelete = useServerFn(deleteCallFromHistory);
  const doDeleteMany = useServerFn(deleteCallsFromHistory);
  const doClearHistory = useServerFn(clearCallHistory);

  const { startCall } = useCalls();
  const qc = useQueryClient();

  const [q, setQ] = useState("");
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [isSelectionMode, setIsSelectionMode] = useState(false);
  const [confirmModal, setConfirmModal] = useState<ConfirmModalState | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  const desktop = useIsDesktop();

  // Long-press and drag refs
  const longPressTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const startPointerRef = useRef<{ x: number; y: number } | null>(null);
  const isDragActiveRef = useRef(false);

  const calls = useQuery({
    queryKey: ["calls"],
    queryFn: () => fetchCalls(),
    refetchInterval: 20000,
  });
  const conversations = useQuery({
    queryKey: ["conversations"],
    queryFn: () => fetchConversations(),
  });

  const allCalls = useMemo(() => calls.data ?? [], [calls.data]);

  // Exit selection mode if list becomes empty
  useEffect(() => {
    if (allCalls.length === 0 && isSelectionMode) {
      setIsSelectionMode(false);
      setSelectedIds(new Set());
    }
  }, [allCalls.length, isSelectionMode]);

  // Escape key handler
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        if (confirmModal) {
          setConfirmModal(null);
        } else if (isSelectionMode || selectedIds.size > 0) {
          setIsSelectionMode(false);
          setSelectedIds(new Set());
        }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [confirmModal, isSelectionMode, selectedIds.size]);

  // Single Delete Mutation
  const deleteSingle = useMutation({
    mutationFn: (callId: string) => doDelete({ data: { call_id: callId } }),
    onMutate: async (callId) => {
      await qc.cancelQueries({ queryKey: ["calls"] });
      const previous = qc.getQueryData<CallHistoryItem[]>(["calls"]);
      if (previous) {
        qc.setQueryData(
          ["calls"],
          previous.filter((c) => c.id !== callId)
        );
      }
      return { previous };
    },
    onError: (_err, _id, context) => {
      if (context?.previous) {
        qc.setQueryData(["calls"], context.previous);
      }
      toast.error("Could not delete call");
    },
    onSuccess: (_data, callId) => {
      toast.success("Call removed from history");
      setSelectedIds((prev) => {
        const next = new Set(prev);
        next.delete(callId);
        return next;
      });
      qc.invalidateQueries({ queryKey: ["calls"] });
    },
    onSettled: () => setConfirmModal(null),
  });

  // Bulk Delete Mutation
  const deleteBulk = useMutation({
    mutationFn: (callIds: string[]) => doDeleteMany({ data: { call_ids: callIds } }),
    onMutate: async (callIds) => {
      await qc.cancelQueries({ queryKey: ["calls"] });
      const previous = qc.getQueryData<CallHistoryItem[]>(["calls"]);
      const idSet = new Set(callIds);
      if (previous) {
        qc.setQueryData(
          ["calls"],
          previous.filter((c) => !idSet.has(c.id))
        );
      }
      return { previous };
    },
    onError: (_err, _ids, context) => {
      if (context?.previous) {
        qc.setQueryData(["calls"], context.previous);
      }
      toast.error("Could not delete selected calls");
    },
    onSuccess: (_res, callIds) => {
      toast.success(`Removed ${callIds.length} call${callIds.length === 1 ? "" : "s"} from history`);
      setSelectedIds(new Set());
      setIsSelectionMode(false);
      qc.invalidateQueries({ queryKey: ["calls"] });
    },
    onSettled: () => setConfirmModal(null),
  });

  // Clear History Mutation
  const clearHistory = useMutation({
    mutationFn: () => doClearHistory(),
    onMutate: async () => {
      await qc.cancelQueries({ queryKey: ["calls"] });
      const previous = qc.getQueryData<CallHistoryItem[]>(["calls"]);
      if (previous) {
        qc.setQueryData(["calls"], []);
      }
      return { previous };
    },
    onError: (_err, _vars, context) => {
      if (context?.previous) {
        qc.setQueryData(["calls"], context.previous);
      }
      toast.error("Could not clear call history");
    },
    onSuccess: () => {
      toast.success("All call history cleared");
      setSelectedIds(new Set());
      setIsSelectionMode(false);
      qc.invalidateQueries({ queryKey: ["calls"] });
    },
    onSettled: () => setConfirmModal(null),
  });

  const convByPeer = useMemo(() => {
    const map = new Map<string, string>();
    for (const c of conversations.data ?? []) if (c.other?.id) map.set(c.other.id, c.id);
    return map;
  }, [conversations.data]);

  const items = useMemo(() => {
    const list = allCalls;
    const needle = q.trim().toLowerCase();
    if (!needle) return list;
    return list.filter((c) =>
      `${c.peer?.display_name ?? ""} ${c.peer?.username ?? ""}`.toLowerCase().includes(needle)
    );
  }, [allCalls, q]);

  const groups = useMemo(() => groupCalls(items, label), [items]);

  const ring = (c: CallHistoryItem, type: "voice" | "video") => {
    const peerId = c.peer?.id;
    const conversationId = peerId ? convByPeer.get(peerId) ?? c.conversation_id : c.conversation_id;
    if (!peerId) return;
    void startCall({ conversationId, peerId, peer: c.peer, type });
  };

  const toggleSelect = useCallback((ids: string[]) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      const allSelected = ids.every((id) => next.has(id));
      for (const id of ids) {
        if (allSelected) next.delete(id);
        else next.add(id);
      }
      if (next.size === 0) {
        setIsSelectionMode(false);
      } else {
        setIsSelectionMode(true);
      }
      return next;
    });
  }, []);

  const selectAllCalls = useCallback(() => {
    setSelectedIds(new Set(items.map((c) => c.id)));
    setIsSelectionMode(true);
  }, [items]);

  const cancelSelection = useCallback(() => {
    setSelectedIds(new Set());
    setIsSelectionMode(false);
  }, []);

  // Pointer events for long press & drag selection
  const handlePointerDownRow = (e: React.PointerEvent<HTMLLIElement>, ids: string[]) => {
    startPointerRef.current = { x: e.clientX, y: e.clientY };

    longPressTimerRef.current = setTimeout(() => {
      try {
        if ("vibrate" in navigator) {
          navigator.vibrate?.(40);
        }
      } catch {}

      setIsSelectionMode(true);
      setIsDragging(true);
      isDragActiveRef.current = true;
      setSelectedIds((prev) => new Set([...prev, ...ids]));
    }, 480);
  };

  const handlePointerMoveContainer = (e: React.PointerEvent) => {
    if (!startPointerRef.current) return;

    const dx = Math.abs(e.clientX - startPointerRef.current.x);
    const dy = Math.abs(e.clientY - startPointerRef.current.y);

    if (!isDragActiveRef.current && (dx > 10 || dy > 10)) {
      if (longPressTimerRef.current) {
        clearTimeout(longPressTimerRef.current);
        longPressTimerRef.current = null;
      }
      return;
    }

    if (isDragActiveRef.current && isSelectionMode) {
      const el = document.elementFromPoint(e.clientX, e.clientY);
      const row = el?.closest("[data-call-ids]") as HTMLElement | null;
      const rowIds = row?.dataset.callIds?.split(",") ?? [];
      if (rowIds.length > 0) {
        setSelectedIds((prev) =>
          rowIds.every((id) => prev.has(id)) ? prev : new Set([...prev, ...rowIds]),
        );
      }
    }
  };

  const handlePointerUp = () => {
    if (longPressTimerRef.current) {
      clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
    startPointerRef.current = null;
    isDragActiveRef.current = false;
    setIsDragging(false);
  };

  const handleRowClick = (ids: string[]) => {
    if (isSelectionMode) toggleSelect(ids);
    else if (desktop) setOpenId(ids[0]);
  };

  const handleConfirmAction = () => {
    if (!confirmModal) return;
    if (confirmModal.type === "single" && confirmModal.callId) {
      deleteSingle.mutate(confirmModal.callId);
    } else if (confirmModal.type === "bulk" && confirmModal.callIds) {
      deleteBulk.mutate(confirmModal.callIds);
    } else if (confirmModal.type === "clear") {
      clearHistory.mutate();
    }
  };

  const list = (
      <div
        className={`mx-auto w-full max-w-2xl px-4 pb-12 pt-3 ${
          isDragging ? "select-none touch-none" : ""
        }`}
        onPointerMove={handlePointerMoveContainer}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
      >
        {/* Header / Selection Toolbar */}
        {!isSelectionMode ? (
          <header>
            <div className="flex items-center justify-between gap-3">
              <h1 className="font-semibold tracking-tight text-[22px] text-foreground">Calls</h1>
              {allCalls.length > 0 && (
                <Button variant="quiet" size="sm"
                  onClick={() =>
                    setConfirmModal({
                      type: "clear",
                      title: "Clear call history?",
                      message:
                        "This will permanently remove all call records from your history.",
                      action: "Clear",
                    })
                  }
                  title="Clear all call history"
                  aria-label="Clear all call history"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  <span>Clear all</span>
                </Button>
              )}
            </div>

            <SearchField className="mt-2" value={q} onChange={setQ} placeholder="Search calls" />
          </header>
        ) : (
          /* Selection Mode Sticky Toolbar */
          <header className="sticky top-2 z-30 flex h-12 items-center justify-between gap-2 rounded-full bg-accent px-2 text-accent-foreground shadow-sm">
            <div className="flex items-center gap-2.5">
              <IconButton size="sm"
                onClick={cancelSelection}
                label="Cancel selection"
              >
                <X className="h-4 w-4 text-foreground" />
              </IconButton>
              <span className="text-sm font-semibold text-foreground">
                {selectedIds.size} selected
              </span>
            </div>

            <div className="flex items-center gap-2">
              <LinkButton
                onClick={selectAllCalls}
                className="text-xs"
              >
                Select all
              </LinkButton>
              <Button variant="danger" size="sm"
                onClick={() => {
                  if (selectedIds.size === 0) return;
                  setConfirmModal({
                    type: "bulk",
                    title: selectedIds.size === 1 ? "Remove call?" : "Remove calls?",
                    message:
                      selectedIds.size === 1
                        ? "This call will be permanently removed from your call history."
                        : `These ${selectedIds.size} calls will be permanently removed from your call history.`,
                    action: "Delete",
                    callIds: Array.from(selectedIds),
                  });
                }}
                disabled={selectedIds.size === 0 || deleteBulk.isPending}
                aria-label="Delete selected calls"
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span>Delete</span>
              </Button>
            </div>
          </header>
        )}

        {/* Call Items List / Empty State */}
        <LoadState query={calls}>
        {items.length === 0 ? (
          <div className="bg-card mt-8 flex flex-col items-center gap-3 rounded-2xl px-6 py-14 text-center">
            <div className="grid h-12 w-12 place-items-center rounded-2xl bg-primary/10 text-primary ring-1 ring-primary/20 shadow-xs">
              <Phone className="h-6 w-6" />
            </div>
            <h2 className="text-base font-semibold text-foreground">
              {q ? "No matching calls" : "No calls yet"}
            </h2>
            <p className="max-w-xs text-sm text-muted-foreground">
              {q
                ? "Try searching for another contact name or clear the search filter."
                : "Start a voice or video call from any conversation. Calls are peer-to-peer and never recorded."}
            </p>
            {!q && (
              <Link
                to="/chats"
                className="press mt-2 inline-flex h-10 items-center rounded-xl bg-primary px-5 text-sm font-semibold text-primary-foreground shadow-xs"
              >
                Open chats
              </Link>
            )}
          </div>
        ) : (
          <div className="mt-3">
            <h2 className="mb-1 px-3 text-sm font-medium text-muted-foreground">Recent</h2>
            <ul>
              {groups.map(({ lead: c, ids }) => {
                const name = c.peer?.display_name ?? c.peer?.username ?? "Ghost";
                const missed = c.status === "missed" || c.status === "declined";
                const Icon = missed
                  ? PhoneMissed
                  : c.direction === "incoming"
                    ? PhoneIncoming
                    : PhoneOutgoing;
                const isSelected = ids.every((id) => selectedIds.has(id));

                return (
                  <li
                    key={c.id}
                    data-call-ids={ids.join(",")}
                    onPointerDown={(e) => handlePointerDownRow(e, ids)}
                    onClick={() => handleRowClick(ids)}
                    role={isSelectionMode ? "checkbox" : undefined}
                    aria-checked={isSelectionMode ? isSelected : undefined}
                    aria-selected={isSelected}
                    aria-current={(desktop && ids.includes(openId ?? "")) || undefined}
                    tabIndex={0}
                    onKeyDown={(e) => {
                      if (e.key === " " || e.key === "Enter") {
                        // Not when the key is for a button inside the row.
                        if (e.target !== e.currentTarget) return;
                        e.preventDefault();
                        handleRowClick(ids);
                      } else if (e.key === "Delete" || e.key === "Backspace") {
                        setConfirmModal({
                          type: "bulk",
                          title: ids.length === 1 ? "Remove from history?" : `Remove ${ids.length} calls?`,
                          message: "These calls will be permanently removed from your call history.",
                          action: "Delete",
                          callIds: ids,
                        });
                      }
                    }}
                    className={[
                      "group relative flex min-w-0 cursor-pointer select-none items-center gap-3 rounded-xl px-3 py-2.5 transition-colors",
                      isSelected ? "bg-accent" : desktop && ids.includes(openId ?? "") ? "bg-foreground/10" : "hover:bg-foreground/5",
                    ].join(" ")}
                  >
                    {/* Selection indicator / avatar */}
                    {isSelectionMode ? (
                      <div className="grid h-11 w-11 shrink-0 place-items-center">
                        {isSelected ? (
                          <CheckCircle2 className="h-6 w-6 fill-primary text-primary-foreground" />
                        ) : (
                          <Circle className="h-6 w-6 text-muted-foreground/50" />
                        )}
                      </div>
                    ) : (
                      <UserAvatar avatarUrl={c.peer?.avatar_url} name={name} size="h-12 w-12" />
                    )}

                    {/* Peer info & call metadata */}
                    <div className="min-w-0 flex-1">
                      <p
                        className={`truncate text-base font-medium ${
                          missed ? "text-destructive" : "text-foreground"
                        }`}
                      >
                        {name}
                        {ids.length > 1 && (
                          <span className="ml-1 text-sm font-normal text-muted-foreground">
                            ({ids.length})
                          </span>
                        )}
                      </p>
                      <p className="mt-0.5 flex items-center gap-1.5 truncate text-sm text-muted-foreground">
                        <Icon
                          className={`h-3.5 w-3.5 shrink-0 ${
                            missed ? "text-destructive" : "text-muted-foreground"
                          }`}
                        />
                        <span className="sr-only sm:max-lg:not-sr-only">{label(c)}</span>
                        <span className="hidden sm:max-lg:inline">·</span>
                        <span>{when(c.created_at)}</span>
                        {c.status === "ended" && !!c.duration_seconds && c.duration_seconds > 0 && (
                          // No room in the side panel; the detail beside it has this.
                          <span className="tabular-nums lg:hidden">· {formatDuration(c.duration_seconds)}</span>
                        )}
                      </p>
                    </div>

                    {/* Actions in normal mode */}
                    {!isSelectionMode && (
                      <div className="flex shrink-0 items-center gap-1">
                        <IconButton tone="accent"
                          onClick={(e) => {
                            e.stopPropagation();
                            ring(c, "voice");
                          }}
                          label={`Voice call ${name}`}
                        >
                          <Phone className="h-5 w-5" />
                        </IconButton>
                        <IconButton tone="accent"
                          onClick={(e) => {
                            e.stopPropagation();
                            ring(c, "video");
                          }}
                          label={`Video call ${name}`}
                        >
                          <Video className="h-5 w-5" />
                        </IconButton>
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          </div>
        )}
        </LoadState>
      </div>
  );

  const opened = allCalls.find((c) => c.id === openId);
  const detail = opened?.peer ? (
    <PersonPanel person={opened.peer} canReach conversationId={convByPeer.get(opened.peer.id) ?? opened.conversation_id}>
      <h3 className="mb-1 mt-10 text-[15px] font-semibold">Calls</h3>
      <ul aria-label="Calls with this person">
        {allCalls
          .filter((c) => c.peer?.id === opened.peer?.id)
          .map((c) => {
            const missed = label(c) === "Missed";
            const Icon = missed ? PhoneMissed : c.direction === "incoming" ? PhoneIncoming : PhoneOutgoing;
            return (
              <li key={c.id} className="flex items-center gap-4 py-2.5">
                <Icon className={`h-5 w-5 shrink-0 ${missed ? "text-destructive" : "text-muted-foreground"}`} aria-hidden />
                <span className="min-w-0 flex-1">
                  <span className="block text-base">
                    {label(c)} {c.call_type} call
                  </span>
                  <span className="block text-sm text-muted-foreground">{when(c.created_at)}</span>
                </span>
                {c.status === "ended" && !!c.duration_seconds && (
                  <span className="text-sm tabular-nums text-muted-foreground">{formatDuration(c.duration_seconds)}</span>
                )}
              </li>
            );
          })}
      </ul>
    </PersonPanel>
  ) : (
    <NothingSelected title="Select a call to see the details" />
  );

  return (
    <AppShell>
      <TwoPanels list={list} detail={detail} detailKey={opened?.peer?.id} />

      {/* Confirmation Dialog */}
      {confirmModal && (
        <ConfirmDialog
          title={confirmModal.title}
          body={confirmModal.message}
          action={confirmModal.action}
          busy={deleteSingle.isPending || deleteBulk.isPending || clearHistory.isPending}
          onCancel={() => setConfirmModal(null)}
          onConfirm={handleConfirmAction}
        />
      )}
    </AppShell>
  );
}
