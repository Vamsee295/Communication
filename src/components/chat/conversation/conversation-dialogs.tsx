import { Button, IconButton } from "@/components/ui/button";
import { Dialog, DialogTitle } from "@/components/ui/dialog";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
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
import type { ConversationSummary, MessageRow } from "@/lib/chat.functions";

/** `el` is the message as drawn, so it can stay bright while its menu is open. */
export type MenuState = { id: string; mine: boolean; x: number; y: number; el: HTMLElement | null; msg: MessageRow } | null;

const QUICK_EMOJI = ["❤️", "😂", "😮", "😢", "👍", "🔥"];

/** A copy of the message above the dimmed page. On phones it moves up if the sheet would cover it. */
function HeldMessage({ el, aboveSheet }: { el: HTMLElement; aboveSheet: boolean }) {
  const holder = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const box = holder.current!;
    const rect = el.getBoundingClientRect();
    const copy = el.cloneNode(true) as HTMLElement;
    copy.style.maxWidth = "none";
    box.replaceChildren(copy);
    // Bubbles are partly see-through: put the page's colour behind, not the dimming.
    const bubble = copy.querySelector<HTMLElement>(".bubble-in, .bubble-out");
    if (bubble) {
      const tint = getComputedStyle(bubble).backgroundColor;
      bubble.style.background = `linear-gradient(${tint}, ${tint}) var(--background)`;
    }

    const sheet = box.parentElement?.nextElementSibling as HTMLElement | null;
    const floor = window.innerHeight - (aboveSheet && sheet ? sheet.offsetHeight : 0) - 12;
    const top = Math.max(12, Math.min(rect.top, floor - rect.height));
    Object.assign(box.style, { left: `${rect.left}px`, top: `${top}px`, width: `${rect.width}px`, maxHeight: `${floor - top}px` });
    if (Math.abs(top - rect.top) < 1) return;

    // It moved, so don't leave the original behind it as well.
    el.style.visibility = "hidden";
    if (!window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      box.animate([{ transform: `translateY(${rect.top - top}px)` }, { transform: "none" }], { duration: 220, easing: "ease-out" });
    }
    return () => {
      el.style.visibility = "";
    };
  }, [el, aboveSheet]);
  return <div ref={holder} inert className="pointer-events-none fixed overflow-hidden" />;
}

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
  const [isMobile, setIsMobile] = useState(() => typeof window !== "undefined" && window.innerWidth < 640);

  useEffect(() => {
    const handleResize = () => setIsMobile(window.innerWidth < 640);
    window.addEventListener("resize", handleResize);
    return () => window.removeEventListener("resize", handleResize);
  }, []);

  const W = 220;
  const H = 430;
  // Beside the message where there's room, so it stays readable; otherwise where it was clicked.
  const [rect] = useState(() => menu.el?.getBoundingClientRect());
  const before = rect && rect.left - W - 8 >= 12 ? rect.left - W - 8 : undefined;
  const after = rect && rect.right + 8 + W + 12 <= window.innerWidth ? rect.right + 8 : undefined;
  const left =
    (menu.mine ? (before ?? after) : (after ?? before)) ?? Math.max(12, Math.min(menu.x, window.innerWidth - W - 12));
  const top = Math.max(12, Math.min(rect ? Math.max(rect.top, 12) : menu.y, window.innerHeight - H - 12));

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
        "flex w-full items-center gap-3 rounded-xl px-3 py-2 text-left text-sm font-medium transition hover:bg-muted pointer-coarse:min-h-11 pointer-coarse:text-base",
        danger ? "text-destructive hover:bg-destructive/10" : "text-foreground",
      ].join(" ")}
    >
      <Icon className="h-4 w-4 shrink-0 opacity-80" />
      <span>{label}</span>
    </button>
  );

  return (
    <Dialog onClose={onClose} label="Message options" behind={menu.el && <HeldMessage el={menu.el} aboveSheet={isMobile} />} layout={isMobile ? "sheet" : "free"} style={isMobile ? undefined : { left, top, width: W, maxHeight: `calc(100dvh - ${top + 12}px)` }} className={isMobile ? "max-h-[75dvh] px-3 pb-3 pt-2" : "rounded-2xl p-1.5"}>
        <div className="flex justify-around px-1 py-1">
          {QUICK_EMOJI.map((e) => (
            <button
              type="button"
              key={e}
              onClick={() => { onReact(e); onClose(); }}
              aria-label={`React with ${e}`}
              className="grid h-9 w-9 place-items-center rounded-full text-xl transition hover:scale-125 hover:bg-muted active:scale-95 pointer-coarse:h-12 pointer-coarse:w-12"
            >
              {e}
            </button>
          ))}
        </div>

        <div className="my-1.5 h-px shrink-0 bg-border/60" />

        {/* Scrolls on short screens; the reactions stay. */}
        <div className="min-h-0 overflow-y-auto overscroll-contain">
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
        {menu.mine && !firstImage && !firstAudio && !firstFile && menu.msg.body && !menu.msg.locked && (
          <Item icon={Pencil} label="Edit" onClick={onEdit} />
        )}
        {menu.msg.body && !menu.msg.locked && (
          <Item icon={Copy} label={firstImage || firstFile || firstAudio ? "Copy caption" : "Copy text"} onClick={onCopy} />
        )}
        {!menu.msg.locked && <Item icon={Forward} label="Forward" onClick={onForward} />}
        <Item icon={isPinned ? PinOff : Pin} label={isPinned ? "Unpin" : "Pin"} onClick={onPin} />
        <Item icon={Star} label={isStarred ? "Unstar" : "Star"} onClick={onStar} />
        <Item icon={CheckSquare} label="Select" onClick={onSelect} />
        {menu.mine && <Item icon={Info} label="Info" onClick={onInfo} />}
        <div className="my-1.5 h-px bg-border/60" />
        <Item icon={Trash2} label="Delete" onClick={onDelete} danger />
        </div>
      </Dialog>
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
  return (
    <Dialog onClose={onCancel} layout="center" className="p-5">
        <DialogTitle>Delete message?</DialogTitle>
        <p className="mt-1 text-sm text-muted-foreground">
          {mine
            ? "Choose who to delete this message for. This can't be undone."
            : "This message will be removed from your chat history on all your devices."}
        </p>
        <div className="mt-5 flex flex-col gap-2">
          {mine && (
            <Button variant="danger" size="lg"
              onClick={onDeleteForEveryone}
            >
              Delete for everyone
            </Button>
          )}
          <Button size="lg"
            onClick={onDeleteForMe}
          >
            Delete for me
          </Button>
          <Button variant="secondary" size="lg" onClick={onCancel}>
            Cancel
          </Button>
        </div>
      </Dialog>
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
  const info = useQuery({
    queryKey: ["message-info", messageId],
    queryFn: () => fetchInfo({ data: { message_id: messageId } }),
  });

  const delivered = info.data?.receipts.find((r) => r.delivered_at)?.delivered_at ?? null;
  const read = info.data?.receipts.find((r) => r.read_at)?.read_at ?? null;

  return (
    <Dialog onClose={onClose} layout="center" className="p-5">
        <DialogTitle>Message info</DialogTitle>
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
                <p className="text-sm font-semibold text-muted-foreground">
                  Edit history ({info.data.edits.length})
                </p>
                <ul className="mt-2 grid gap-1.5 max-h-40 overflow-y-auto">
                  {info.data.edits.map((e, i) => (
                    <li key={i} className="rounded-lg border border-border p-2 text-sm">
                      <p className="text-sm text-muted-foreground">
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
        <Button size="lg" onClick={onClose} className="mt-5 w-full">
          Close
        </Button>
      </Dialog>
  );
}

export function ForwardSheet({
  fetchConversations,
  currentConversationId,
  messageIds,
  onClose,
  onSend,
}: {
  fetchConversations: () => Promise<ConversationSummary[]>;
  currentConversationId: string;
  messageIds: string[];
  onClose: () => void;
  onSend: (convIds: string[]) => void;
}) {
  const list = useQuery({ queryKey: ["conversations"], queryFn: () => fetchConversations() });
  const [picked, setPicked] = useState<Set<string>>(new Set());

  return (
    <Dialog onClose={onClose} layout="sheet" className="max-h-[80dvh] p-4">
        <div className="flex items-center justify-between">
          <DialogTitle>Forward to…</DialogTitle>
          <IconButton label="Close" size="sm" onClick={onClose}>
            <X className="h-4 w-4" />
          </IconButton>
        </div>
        <p className="mt-1 text-sm text-muted-foreground">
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
                      <p className="truncate text-sm text-muted-foreground">{subtitle}</p>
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
        <Button size="lg"
          onClick={() => onSend(Array.from(picked))}
          disabled={picked.size === 0}
          className="mt-3"
        >
          {picked.size > 1 ? `Send to ${picked.size} chats` : "Send"}
        </Button>
      </Dialog>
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
  return (
    <Dialog onClose={onCancel} layout="center" className="p-6">
        <DialogTitle>{title}</DialogTitle>
        <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{body}</p>
        <div className="mt-5 flex justify-end gap-2.5">
          <Button variant="secondary"
            onClick={onCancel}
          >
            Cancel
          </Button>
          <button
            onClick={onConfirm}
            disabled={busy}
            className={[
              "h-10 rounded-full px-5 text-base font-semibold text-destructive-foreground transition active:scale-95 disabled:opacity-60",
              danger ? "bg-destructive hover:bg-destructive/90" : "bg-primary hover:bg-primary/90",
            ].join(" ")}
          >
            {busy ? "Working…" : action}
          </button>
        </div>
      </Dialog>
  );
}
