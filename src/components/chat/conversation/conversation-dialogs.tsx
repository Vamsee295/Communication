import { useDialog } from "@/hooks/use-dialog";
import { useEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  Check,
  CheckSquare,
  Copy,
  Download,
  Forward,
  Info,
  Pencil,
  Pin,
  PinOff,
  Reply,
  Star,
  Trash2,
  UsersRound,
  X,
} from "lucide-react";
import { UserAvatar } from "@/components/user-avatar";
import { copyImageToClipboard, downloadAuthenticatedAttachment } from "@/lib/authenticated-media";
import type { ChatProfile, ConversationSummary, MessageRow } from "@/lib/chat.functions";

export type MenuState = { id: string; mine: boolean; x: number; y: number; msg: MessageRow } | null;

const QUICK_EMOJI = ["❤️", "😂", "😮", "😢", "👍", "🔥"];

export function ContextMenu({
  menu,
  isPinned,
  isStarred,
  onClose,
  onReact,
  onReply,
  onEdit,
  onCopy,
  onForward,
  onSelect,
  onDelete,
  onInfo,
  onPin,
  onStar,
  onShowToast,
  onTranslate,
}: {
  menu: NonNullable<MenuState>;
  isPinned: boolean;
  isStarred: boolean;
  onClose: () => void;
  onShowToast?: (msg: string) => void;
  onReact: (emoji: string) => void;
  onReply: () => void;
  onEdit: () => void;
  onCopy: () => void;
  onForward: () => void;
  onSelect: () => void;
  onDelete: () => void;
  onInfo: () => void;
  onPin: () => void;
  onStar: () => void;
  onTranslate?: () => void;
}) {
  const dialog = useDialog(onClose);
  const ref = useRef<HTMLDivElement>(null);
  const [isMobile, setIsMobile] = useState(() => typeof window !== "undefined" && window.innerWidth < 640);

  useEffect(() => {
    const handleResize = () => setIsMobile(window.innerWidth < 640);
    window.addEventListener("resize", handleResize);
    return () => window.removeEventListener("resize", handleResize);
  }, []);

  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) onClose();
    };
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [onClose]);

  const W = 220;
  const H = 430;
  const left = Math.max(12, Math.min(menu.x, (typeof window !== "undefined" ? window.innerWidth : 800) - W - 12));
  const top = Math.max(12, Math.min(menu.y, (typeof window !== "undefined" ? window.innerHeight : 600) - H - 12));

  const attachments = menu.msg.attachments ?? [];
  const firstImage = attachments.find((a) => a.mime_type.startsWith("image/"));
  const firstVideo = attachments.find((a) => a.mime_type.startsWith("video/"));
  const firstAudio = attachments.find((a) => a.mime_type.startsWith("audio/"));
  const firstFile = attachments.find((a) => !a.mime_type.startsWith("image/") && !a.mime_type.startsWith("video/") && !a.mime_type.startsWith("audio/"));

  const handleSaveMedia = async (att: { id: string; original_filename: string }) => {
    try {
      await downloadAuthenticatedAttachment(att.id, att.original_filename);
      onShowToast?.("Download started");
    } catch {
      onShowToast?.("Download failed");
    }
  };

  const handleCopyImage = async (attId: string) => {
    try {
      await copyImageToClipboard(attId);
      onShowToast?.("Image copied to clipboard");
    } catch {
      onShowToast?.("Could not copy image");
    }
  };

  const Item = ({
    icon: Icon,
    label,
    onClick,
    danger,
  }: {
    icon: any;
    label: string;
    onClick: () => void;
    danger?: boolean;
  }) => (
    <button
      type="button"
      onClick={() => { onClick(); onClose(); }}
      className={[
        "flex w-full items-center gap-3 rounded-xl px-3 py-2 text-left text-xs sm:text-sm font-medium transition hover:bg-muted active:scale-[0.98]",
        danger ? "text-destructive hover:bg-destructive/10" : "text-foreground",
      ].join(" ")}
    >
      <Icon className="h-4 w-4 shrink-0 opacity-80" />
      <span>{label}</span>
    </button>
  );

  return (
    <div {...dialog} className="fixed inset-0 z-50 flex flex-col justify-end sm:justify-start bg-black/40 backdrop-blur-[2px] animate-fade-in outline-none" onClick={onClose}>
      <div
        ref={ref}
        onClick={(e) => e.stopPropagation()}
        style={isMobile ? undefined : { position: "absolute", left, top, width: W }}
        className={
          isMobile
            ? "w-full max-w-lg mx-auto bg-card text-card-foreground border-2 border-b-0 border-border rounded-t-3xl p-4 animate-slide-up pb-[max(1rem,env(safe-area-inset-bottom))]"
            : "glass relative text-card-foreground rounded-2xl border border-border p-1.5 shadow-lg animate-scale-in"
        }
      >
        <div className="flex justify-around px-1 py-1">
          {QUICK_EMOJI.map((e) => (
            <button
              type="button"
              key={e}
              onClick={() => { onReact(e); onClose(); }}
              className="grid h-9 w-9 place-items-center rounded-full text-xl transition hover:scale-125 hover:bg-muted active:scale-95"
            >
              {e}
            </button>
          ))}
        </div>

        <div className="my-1.5 h-px bg-border/60" />

        {/* Media-specific actions */}
        {firstImage && (
          <>
            <Item icon={Download} label="Save image" onClick={() => void handleSaveMedia(firstImage)} />
            <Item icon={Copy} label="Copy image" onClick={() => void handleCopyImage(firstImage.id)} />
          </>
        )}
        {firstVideo && (
          <Item icon={Download} label="Save video" onClick={() => void handleSaveMedia(firstVideo)} />
        )}
        {firstAudio && (
          <Item icon={Download} label="Save audio" onClick={() => void handleSaveMedia(firstAudio)} />
        )}
        {firstFile && (
          <Item icon={Download} label="Download file" onClick={() => void handleSaveMedia(firstFile)} />
        )}

        {/* Messaging actions */}
        <Item icon={Reply} label="Reply" onClick={onReply} />
        {menu.mine && !firstImage && !firstAudio && !firstFile && menu.msg.body && (
          <Item icon={Pencil} label="Edit" onClick={onEdit} />
        )}
        {menu.msg.body && (
          <Item icon={Copy} label={firstImage || firstFile || firstAudio ? "Copy caption" : "Copy text"} onClick={onCopy} />
        )}
        <Item icon={Forward} label="Forward" onClick={onForward} />
        <Item icon={isPinned ? PinOff : Pin} label={isPinned ? "Unpin" : "Pin"} onClick={onPin} />
        <Item icon={Star} label={isStarred ? "Unstar" : "Star"} onClick={onStar} />
        <Item icon={CheckSquare} label="Select" onClick={onSelect} />
        {menu.mine && <Item icon={Info} label="Info" onClick={onInfo} />}
        <div className="my-1.5 h-px bg-border/60" />
        <Item icon={Trash2} label="Delete" onClick={onDelete} danger />
      </div>
    </div>
  );
}

export function ConfirmDeleteDialog({
  mine,
  onCancel,
  onDeleteForMe,
  onDeleteForEveryone,
}: {
  mine: boolean;
  onCancel: () => void;
  onDeleteForMe: () => void;
  onDeleteForEveryone: () => void;
}) {
  const dialog = useDialog(onCancel);
  return (
    <div {...dialog} className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 p-4 animate-fade-in sm:items-center outline-none" onClick={onCancel}>
      <div
        onClick={(e) => e.stopPropagation()}
        className="rounded-2xl glass relative shadow-lg w-full max-w-sm p-5 animate-scale-in border border-border"
      >
        <h3 className="font-semibold tracking-tight text-2xl">Delete message?</h3>
        <p className="mt-1 text-sm text-muted-foreground">
          {mine
            ? "Choose who to delete this message for. This can't be undone."
            : "This message will be removed from your chat history on all your devices."}
        </p>
        <div className="mt-5 flex flex-col gap-2">
          {mine && (
            <button
              onClick={onDeleteForEveryone}
              className="rounded-full transition active:scale-95 h-11 bg-destructive font-semibold text-base text-destructive-foreground"
            >
              Delete for everyone
            </button>
          )}
          <button
            onClick={onDeleteForMe}
            className="rounded-full transition active:scale-95 h-11 bg-primary font-semibold text-base text-primary-foreground"
          >
            Delete for me
          </button>
          <button onClick={onCancel} className="rounded-full transition active:scale-95 h-11 bg-surface-2 font-semibold text-base">
            Cancel
          </button>
        </div>
      </div>
    </div>
  );
}

export function InfoDialog({
  messageId,
  fetchInfo,
  onClose,
}: {
  messageId: string;
  fetchInfo: (args: { data: { message_id: string } }) => Promise<{
    message: { id: string; created_at: string; body: string; edited_at: string | null };
    receipts: Array<{ user_id: string; delivered_at: string | null; read_at: string | null }>;
    edits: Array<{ previous_body: string; edited_at: string }>;
  }>;
  onClose: () => void;
}) {
  const dialog = useDialog(onClose);
  const info = useQuery({
    queryKey: ["message-info", messageId],
    queryFn: () => fetchInfo({ data: { message_id: messageId } }),
  });

  const delivered = info.data?.receipts.find((r) => r.delivered_at)?.delivered_at ?? null;
  const read = info.data?.receipts.find((r) => r.read_at)?.read_at ?? null;

  return (
    <div {...dialog} className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 animate-fade-in outline-none" onClick={onClose}>
      <div
        onClick={(e) => e.stopPropagation()}
        className="rounded-2xl glass relative shadow-lg w-full max-w-sm p-5 animate-scale-in border border-border"
      >
        <h3 className="font-semibold tracking-tight text-2xl">Message info</h3>
        {!info.data ? (
          <p className="mt-4 text-sm text-muted-foreground">Loading…</p>
        ) : (
          <>
            <dl className="mt-4 grid grid-cols-3 gap-y-2 text-sm">
              <dt className="col-span-1 text-muted-foreground">Sent</dt>
              <dd className="col-span-2">{new Date(info.data.message.created_at).toLocaleString()}</dd>
              <dt className="col-span-1 text-muted-foreground">Delivered</dt>
              <dd className="col-span-2">{delivered ? new Date(delivered).toLocaleString() : "—"}</dd>
              <dt className="col-span-1 text-muted-foreground">Read</dt>
              <dd className="col-span-2">{read ? new Date(read).toLocaleString() : "—"}</dd>
              {info.data.message.edited_at && (
                <>
                  <dt className="col-span-1 text-muted-foreground">Edited</dt>
                  <dd className="col-span-2">{new Date(info.data.message.edited_at).toLocaleString()}</dd>
                </>
              )}
            </dl>
            {info.data.edits.length > 0 && (
              <div className="mt-4">
                <p className="text-xs font-semibold text-muted-foreground">
                  Edit history ({info.data.edits.length})
                </p>
                <ul className="mt-2 grid gap-1.5 max-h-40 overflow-y-auto">
                  {info.data.edits.map((e, i) => (
                    <li key={i} className="rounded-lg border border-border p-2 text-xs">
                      <p className="text-[11px] text-muted-foreground">
                        {new Date(e.edited_at).toLocaleString()}
                      </p>
                      <p className="mt-0.5 line-clamp-2">{e.previous_body}</p>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </>
        )}
        <button onClick={onClose} className="rounded-full transition active:scale-95 mt-5 h-11 w-full bg-primary font-semibold text-base text-primary-foreground">
          Close
        </button>
      </div>
    </div>
  );
}

export function ForwardSheet({
  fetchConversations,
  currentConversationId,
  messageIds,
  onClose,
  onSend,
  me,
  selfProfile,
}: {
  fetchConversations: () => Promise<ConversationSummary[]>;
  currentConversationId: string;
  messageIds: string[];
  onClose: () => void;
  onSend: (convIds: string[]) => void;
  me: { id: string } | undefined;
  selfProfile: ChatProfile | null;
}) {
  const dialog = useDialog(onClose);
  const list = useQuery({ queryKey: ["conversations"], queryFn: () => fetchConversations() });
  const [picked, setPicked] = useState<Set<string>>(new Set());
  void me;
  void selfProfile;

  return (
    <div {...dialog} className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 animate-fade-in outline-none" onClick={onClose}>
      <div
        onClick={(e) => e.stopPropagation()}
        className="rounded-2xl glass relative shadow-lg w-full max-w-md !rounded-b-none p-4 animate-slide-up max-h-[80vh] overflow-hidden flex flex-col border border-border"
      >
        <div className="flex items-center justify-between">
          <h3 className="font-semibold tracking-tight text-2xl">Forward to…</h3>
          <button onClick={onClose} className="grid h-8 w-8 place-items-center rounded-full hover:bg-foreground/10">
            <X className="h-4 w-4" />
          </button>
        </div>
        <p className="mt-1 text-xs text-muted-foreground">
          Forwarding {messageIds.length} message{messageIds.length === 1 ? "" : "s"}
        </p>
        <ul className="mt-3 flex-1 overflow-y-auto grid gap-1.5 pb-2">
          {(list.data ?? [])
            .filter((c) => c.id !== currentConversationId)
            .map((c) => {
              const title = c.kind === "group"
                ? (c.title ?? "Group chat")
                : (c.other?.display_name ?? c.other?.username ?? "Ghost");
              const subtitle = c.kind === "group"
                ? `${c.member_count} members`
                : `@${c.other?.username ?? ""}`;
              const on = picked.has(c.id);
              return (
                <li key={c.id}>
                  <button
                    onClick={() =>
                      setPicked((s) => {
                        const n = new Set(s);
                        if (n.has(c.id)) n.delete(c.id);
                        else n.add(c.id);
                        return n;
                      })
                    }
                    className={[
                      "flex w-full items-center gap-3 rounded-2xl px-3 py-2 text-left transition",
                      on ? "bg-accent ring-2 ring-primary" : "hover:bg-foreground/5",
                    ].join(" ")}
                  >
                    <UserAvatar
                      avatarUrl={c.kind === "group" ? c.avatar_url : c.other?.avatar_url}
                      name={title}
                      fallback={c.kind === "group" ? <UsersRound className="h-5 w-5" aria-label="Group chat" /> : undefined}
                    />
                    <div className="min-w-0 flex-1">
                      <p className="flex items-center gap-1.5 truncate text-sm font-semibold">
                        <span className="truncate">{title}</span>
                      </p>
                      <p className="truncate text-[11px] text-muted-foreground">{subtitle}</p>
                    </div>
                    {on && <Check className="h-4 w-4 text-primary" />}
                  </button>
                </li>
              );
            })}
          {list.data && list.data.filter((c) => c.id !== currentConversationId).length === 0 && (
            <p className="py-8 text-center text-sm text-muted-foreground">No other conversations</p>
          )}
        </ul>
        <button
          onClick={() => onSend(Array.from(picked))}
          disabled={picked.size === 0}
          className="rounded-full transition active:scale-95 mt-3 h-11 bg-primary font-semibold text-base text-primary-foreground disabled:opacity-40"
        >
          Send to {picked.size || 0}
        </button>
      </div>
    </div>
  );
}

export function TypingDot({ delay }: { delay: string }) {
  return (
    <span
      className="inline-block h-1.5 w-1.5 animate-bounce rounded-full bg-muted-foreground"
      style={{ animationDelay: delay }}
    />
  );
}

export function ConfirmDialog({
  title,
  body,
  action,
  danger = true,
  busy = false,
  onCancel,
  onConfirm,
}: {
  title: string;
  body: string;
  action: string;
  danger?: boolean;
  busy?: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  const dialog = useDialog(onCancel);
  return (
    <div {...dialog} className="fixed inset-0 z-[80] grid place-items-center bg-black/50 p-4 backdrop-blur-sm animate-fade-in outline-none">
      <div className="rounded-2xl glass relative shadow-lg animate-rise-in w-full max-w-sm p-6 border border-border">
        <h2 className="font-semibold tracking-tight text-2xl text-foreground">{title}</h2>
        <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{body}</p>
        <div className="mt-5 flex justify-end gap-2.5">
          <button
            onClick={onCancel}
            className="rounded-full transition active:scale-95 h-10 bg-surface-2 px-4 font-semibold text-[15px] text-foreground"
          >
            Cancel
          </button>
          <button
            onClick={onConfirm}
            disabled={busy}
            className={[
              "h-10 rounded-full px-5 text-[15px] font-semibold text-destructive-foreground transition active:scale-95 disabled:opacity-60",
              danger ? "bg-destructive hover:bg-destructive/90" : "bg-primary hover:bg-primary/90",
            ].join(" ")}
          >
            {busy ? "Working…" : action}
          </button>
        </div>
      </div>
    </div>
  );
}
