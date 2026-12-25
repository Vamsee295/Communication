import React, { memo, useState, useRef } from "react";
import { CircleAlert, Clock, ExternalLink, Forward, MapPin, Reply, Star } from "lucide-react";
import { UserAvatar } from "@/components/user-avatar";
import type { Attachment } from "@/lib/domain/types";
import { AttachmentRenderer, AudioAttachment, FileAttachment } from "./attachment-renderer";
import { LinkPreviewCard } from "./link-preview-card";
import { usePreference } from "@/lib/my-preferences";
import { Ticks } from "./ticks";
import { messagePreview } from "@/lib/message-preview";
import { extractUrls, LINK } from "@/lib/link-preview.functions";
import { parseStickerMessage } from "@/lib/stickers";
import { parseGifMessage } from "./gif-picker";
import { parseContactMessage } from "./contact-picker-modal";
import { parseLocationMessage } from "./location-picker-modal";

export interface ParentMessageInfo {
  id: string;
  body: string;
  sender_name?: string;
  media_type?: "image" | "video" | "audio" | "file";
}

export interface MessageBubbleProps {
  id: string;
  body: string;
  sender_id: string;
  created_at: string;
  edited_at?: string | null;
  /** It was encrypted. */
  sealed?: boolean;
  /** It was, but couldn't be opened: `body` says why. */
  locked?: boolean;
  /** Said under a readable message in an encrypted chat. */
  notEncrypted?: string;
  forwarded_from_id?: string | null;
  reply_to_id?: string | null;
  mine: boolean;
  grouped: boolean;
  /** Last of a run by the same person: the only one that shows its time. */
  endsRun?: boolean;
  removing: boolean;
  isSelected: boolean;
  selectMode: boolean;
  isStarred: boolean;
  isSearchHit: boolean;
  pending?: boolean;
  failed?: boolean;
  onRetry?: () => void;
  receipt?: { delivered_at?: string | null; read_at?: string | null };
  reactions: Array<{ emoji: string; count: number; mine: boolean }>;
  parent?: ParentMessageInfo | null;
  attachments?: Attachment[];
  themeClass?: string;
  /** Shown above the first bubble of a run in group chats. */
  senderName?: string | null;
  /** Group chats: the sender's photo, or null to only leave room for it. */
  avatar?: { userId: string; name: string; url?: string | null } | null;
  onToggleSelect: (id: string) => void;
  onOpenMenu: (e: React.MouseEvent | React.TouchEvent, msgId: string) => void;
  onImageClick?: (attachmentId: string) => void;
  onScrollToParent?: (parentId: string) => void;
  onReact: (messageId: string, emoji: string) => void;
  onViewContact?: (userId: string) => void;
  onSwipeReply?: (msg: any) => void;
  bubbleRef?: (el: HTMLLIElement | null) => void;
  longPressProps?: Record<string, any>;
}

/** How far a message must be swiped for letting go to reply. */
const REPLY_AT = 56;

export const MessageBubble = memo(function MessageBubble({
  id,
  body,
  created_at,
  edited_at,
  sealed,
  locked,
  notEncrypted,
  forwarded_from_id,
  mine,
  grouped,
  endsRun = true,
  removing,
  isSelected,
  selectMode,
  isStarred,
  isSearchHit,
  pending,
  failed,
  onRetry,
  receipt,
  reactions,
  parent,
  attachments,
  themeClass,
  senderName,
  avatar,
  onToggleSelect,
  onOpenMenu,
  onImageClick,
  onScrollToParent,
  onReact,
  onViewContact,
  onSwipeReply,
  bubbleRef,
  longPressProps,
}: MessageBubbleProps) {
  const formattedTime = new Date(created_at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });

  // Swipe to reply touch gesture
  const swipe = useRef<{ x: number; y: number; on: boolean } | null>(null);
  const [swipeOffset, setSwipeOffset] = useState<number>(0);

  const handleTouchStart = (e: React.TouchEvent) => {
    longPressProps?.onTouchStart?.(e);
    if (!selectMode && onSwipeReply) {
      swipe.current = { x: e.touches[0].clientX, y: e.touches[0].clientY, on: false };
    }
  };

  const handleTouchMove = (e: React.TouchEvent) => {
    longPressProps?.onTouchMove?.(e);
    const s = swipe.current;
    if (!s) return;
    const [dx, dy] = [e.touches[0].clientX - s.x, Math.abs(e.touches[0].clientY - s.y)];
    if (!s.on) {
      if (Math.max(Math.abs(dx), dy) < 10) return;
      // Scrolling, not swiping: leave this touch alone.
      if (dx <= dy) {
        swipe.current = null;
        return;
      }
      s.on = true;
    }
    // Gets heavier past the point where letting go replies.
    const next = dx <= REPLY_AT ? Math.max(0, dx - 10) : REPLY_AT - 10 + (dx - REPLY_AT) * 0.25;
    if (next >= REPLY_AT - 10 && swipeOffset < REPLY_AT - 10) navigator.vibrate?.(10);
    setSwipeOffset(Math.min(next, 72));
  };

  const handleTouchEnd = (e: React.TouchEvent) => {
    longPressProps?.onTouchEnd?.(e);
    if (e.type === "touchend" && swipeOffset >= REPLY_AT - 10 && onSwipeReply) {
      onSwipeReply({ id, body, sender_id: mine ? "me" : "other" });
    }
    swipe.current = null;
    setSwipeOffset(0);
  };

  const hasAttachments = Boolean(attachments && attachments.length > 0);
  const isPureImage = hasAttachments && attachments!.every((a) => a.mime_type.startsWith("image/")) && !body && !parent && !forwarded_from_id;
  const isPureAudio = hasAttachments && attachments!.length === 1 && attachments![0].mime_type.startsWith("audio/") && !body && !parent && !forwarded_from_id;
  const isPureFile = hasAttachments && attachments!.length === 1 && !attachments![0].mime_type.startsWith("image/") && !attachments![0].mime_type.startsWith("audio/") && !body && !parent && !forwarded_from_id;

  // Rich message entities
  const sticker = parseStickerMessage(body);
  const gif = parseGifMessage(body);
  const contact = parseContactMessage(body);
  const location = parseLocationMessage(body);
  // Fetching a preview would tell the server which link was sent.
  const previews = usePreference("link_previews");
  const urls = sealed || locked || !previews ? [] : extractUrls(body);

  // Things worth saying on any message; the plain time only closes a run.
  const showStatus = endsRun || notEncrypted || isStarred || Boolean(edited_at) || failed || pending;
  const status = (overlay = false) => showStatus && (
    <span
      className={[
        "flex select-none items-center gap-1 text-xs leading-none",
        overlay
          ? "absolute bottom-2 right-2 rounded-full bg-black/55 px-2 py-1 text-white"
          : "relative top-1 float-right ml-3 mt-1.5 text-foreground/60",
      ].join(" ")}
    >
      {isStarred && <Star aria-label="Starred" className="h-3 w-3 fill-current" />}
      {notEncrypted && <span className="text-destructive">{notEncrypted}</span>}
      {edited_at && <span>Edited</span>}
      <span className="tabular-nums">{formattedTime}</span>
      {mine &&
        (failed ? (
          <CircleAlert aria-label="Not sent" className="h-3.5 w-3.5 text-destructive" />
        ) : pending ? (
          <Clock aria-label="Sending" className="h-3 w-3" />
        ) : (
          <Ticks receipt={receipt} readClass={overlay ? "text-sky-300" : undefined} />
        ))}
    </span>
  );

  const interaction = {
    onClick: () => selectMode && onToggleSelect(id),
    onContextMenu: (e: React.MouseEvent) => onOpenMenu(e, id),
    onTouchStart: handleTouchStart,
    onTouchMove: handleTouchMove,
    onTouchEnd: handleTouchEnd,
    onTouchCancel: handleTouchEnd,
  };
  const state = [
        failed ? "ring-1 ring-destructive" : "",
    isSearchHit ? "ring-2 ring-primary" : "",
  ].join(" ");
  const bubble = [
    mine ? `bubble-out ${themeClass ?? ""}` : "bubble-in",
    state,
  ].join(" ");

  // Faint until it reaches them, solid once read.
  const solid = pending || failed ? "15%" : receipt?.read_at ? "100%" : receipt?.delivered_at ? "60%" : "35%";
  const bubbleStyle = mine ? ({ "--solid": solid } as React.CSSProperties) : undefined;

  const sender = senderName && !mine && !grouped && (
    <p className="mb-0.5 text-sm font-medium text-foreground/75">{senderName}</p>
  );

  const context = (
    <>
      {sender}
      {forwarded_from_id && (
        <p className="mb-1 flex items-center gap-1 text-xs italic text-foreground/60">
          <Forward className="h-3 w-3" /> Forwarded
        </p>
      )}
      {parent && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onScrollToParent?.(parent.id);
          }}
          className="mb-1.5 block w-full border-l-2 border-foreground/40 pl-2.5 pr-2 py-1.5 text-left text-sm"
        >
          {parent.sender_name && <span className="block truncate font-medium">{parent.sender_name}</span>}
          <span className="line-clamp-2 text-foreground/70">
            {messagePreview(parent.body)}
          </span>
        </button>
      )}
    </>
  );

  const words = body.split(LINK).map((part, i) =>
    i % 2 && URL.canParse(part) ? (
      <a
        key={i}
        href={part}
        target="_blank"
        rel="noopener noreferrer"
        onClick={(e) => (selectMode ? e.preventDefault() : e.stopPropagation())}
        className="text-primary underline decoration-primary/40 underline-offset-2 [overflow-wrap:anywhere] [-webkit-touch-callout:none]"
      >
        {part}
      </a>
    ) : (
      part
    ),
  );

  const text = (
    <div className="flow-root">
      {body && <span className={`whitespace-pre-wrap break-words ${locked ? "italic text-foreground/65" : ""}`}>{words}</span>}
      {urls.map((u) => (
        <LinkPreviewCard key={u} url={u} />
      ))}
      {status()}
    </div>
  );

  const cardButton =
    "mt-3 flex h-9 w-full items-center justify-center gap-1.5 rounded-full bg-foreground/5 text-sm font-semibold text-primary hover:bg-foreground/10";

  let content: React.ReactNode;
  if (sticker) {
    content = (
      <div {...interaction} className={`relative select-none rounded-2xl p-1 ${state}`}>
        <img src={sticker.url} alt={sticker.name} className="pointer-events-none h-32 w-32 object-contain" />
        {status(true)}
      </div>
    );
  } else if (gif) {
    content = (
      <div {...interaction} className={`relative max-w-[320px] select-none overflow-hidden rounded-xl shadow-sm ${state}`}>
        <img src={gif.url} alt={gif.title} loading="lazy" className="max-h-64 w-full object-cover" />
        {status(true)}
      </div>
    );
  } else if (contact) {
    content = (
      <div {...interaction} style={bubbleStyle} title={new Date(created_at).toLocaleString()} className={`flow-root w-64 max-w-full select-none p-3 ${bubble}`}>
        {sender}
        <div className="flex items-center gap-3">
          <UserAvatar name={contact.displayName} />
          <div className="min-w-0 flex-1">
            <p className="truncate text-base font-medium">{contact.displayName}</p>
            <p className="truncate text-sm text-foreground/60">@{contact.username}</p>
          </div>
        </div>
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onViewContact?.(contact.userId);
          }}
          className={cardButton}
        >
          View profile
        </button>
        {status()}
      </div>
    );
  } else if (location) {
    content = (
      <div {...interaction} style={bubbleStyle} title={new Date(created_at).toLocaleString()} className={`flow-root w-64 max-w-full select-none p-3 ${bubble}`}>
        {sender}
        <div className="flex items-center gap-3">
          <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-foreground/10">
            <MapPin className="h-5 w-5" />
          </span>
          <div className="min-w-0 flex-1">
            <p className="truncate text-base font-medium">{location.label || "Shared location"}</p>
            <p className="truncate text-sm tabular-nums text-foreground/60">
              {location.latitude.toFixed(4)}°, {location.longitude.toFixed(4)}°
            </p>
          </div>
        </div>
        <a
          href={`https://maps.google.com/?q=${location.latitude},${location.longitude}`}
          target="_blank"
          rel="noopener noreferrer"
          onClick={(e) => e.stopPropagation()}
          className={cardButton}
        >
          <ExternalLink className="h-4 w-4" /> Open in Maps
        </a>
        {status()}
      </div>
    );
  } else if (isPureImage) {
    content = (
      <div {...interaction} style={bubbleStyle} title={new Date(created_at).toLocaleString()} className={`select-none p-1 ${bubble}`}>
        {sender}
        <div className="relative overflow-hidden rounded-[13px]">
          <AttachmentRenderer attachments={attachments!} mine={mine} onImageClick={onImageClick} />
          {status(true)}
        </div>
      </div>
    );
  } else if (isPureAudio || isPureFile) {
    const Media = isPureAudio ? AudioAttachment : FileAttachment;
    content = (
      <div {...interaction} style={bubbleStyle} title={new Date(created_at).toLocaleString()} className={`flow-root select-none px-2 pb-2 pt-1 ${bubble}`}>
        {sender}
        <Media attachment={attachments![0]} mine={mine} />
        {status()}
      </div>
    );
  } else {
    content = (
      <div {...interaction} style={bubbleStyle} title={new Date(created_at).toLocaleString()} className={`max-w-full select-none p-1.5 text-base leading-[1.4] ${bubble}`}>
        {hasAttachments && (
          <div className="mb-1 overflow-hidden rounded-xl">
            <AttachmentRenderer attachments={attachments!} mine={mine} onImageClick={onImageClick} flush />
          </div>
        )}
        <div className="px-2 pb-0.5">
          {context}
          {text}
        </div>
      </div>
    );
  }

  return (
    <li
      ref={bubbleRef}
      className={[
        "relative flex px-2",
        // Held by the finger: no easing behind it.
        swipeOffset > 0 ? "" : "transition-[transform,scale,opacity,max-height] duration-200 ease-out",
        mine ? "justify-end" : "justify-start",
        grouped ? "mt-1" : "mt-4",
        removing ? "max-h-0 scale-95 overflow-hidden opacity-0" : "",
        isSelected ? "rounded-md bg-primary/20" : "",
      ].join(" ")}
      style={{ transform: swipeOffset > 0 ? `translateX(${swipeOffset}px)` : undefined }}
    >
      {swipeOffset > 8 && (
        <Reply
          aria-hidden
          className={`absolute left-0 top-1/2 h-5 w-5 -translate-x-full -translate-y-1/2 ${swipeOffset >= REPLY_AT - 10 ? "text-primary" : "text-muted-foreground"}`}
        />
      )}
      {avatar !== undefined && (
        <div className={["mr-2 w-7 shrink-0 self-end", reactions.length > 0 ? "mb-6" : ""].join(" ")}>
          {avatar && (
            <button type="button" aria-label={`View ${avatar.name}`} onClick={() => onViewContact?.(avatar.userId)} className="press tap block rounded-full">
              <UserAvatar name={avatar.name} avatarUrl={avatar.url} size="h-7 w-7 text-xs" />
            </button>
          )}
        </div>
      )}
      <div
        data-bubble
        className={["flex min-w-0 max-w-[85%] flex-col sm:max-w-[70%]", mine ? "items-end" : "items-start"].join(" ")}
      >
        {content}
        {onRetry && (
          <button type="button" onClick={onRetry} className="px-1 py-1 text-xs font-medium text-destructive hover:underline">
            Not sent. Tap to retry
          </button>
        )}
        {reactions.length > 0 && (
          <div className="relative z-10 -mt-1.5 mb-1 flex flex-wrap gap-1 px-2">
            {reactions.map((r) => (
              <button
                key={r.emoji}
                type="button"
                data-emoji={r.emoji}
                onClick={() => onReact(id, r.emoji)}
                aria-pressed={r.mine}
                className={[
                  "flex h-6 items-center gap-1 rounded-full border px-1.5 text-sm shadow-sm",
                  r.mine ? "border-primary bg-accent" : "border-border bg-card",
                ].join(" ")}
              >
                <span>{r.emoji}</span>
                {r.count > 1 && <span className="text-xs text-muted-foreground">{r.count}</span>}
              </button>
            ))}
          </div>
        )}
      </div>
    </li>
  );
});
