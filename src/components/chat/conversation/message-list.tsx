import { Fragment, useEffect, useImperativeHandle, useLayoutEffect, useRef, useState, type Ref } from "react";
import { ChevronDown, Loader2, Moon } from "lucide-react";
import { TypingDot, type MenuState } from "@/components/chat/conversation/conversation-dialogs";
import type { Messages, ShownMessage } from "@/components/chat/conversation/use-messages";
import type { Say } from "@/components/chat/conversation/use-notice";
import { EphemeralMessageBubble } from "@/components/chat/ephemeral-message-bubble";
import { MessageBubble } from "@/components/chat/message-bubble";
import { LinkButton } from "@/components/ui/button";
import type { MessageRow } from "@/lib/chat.functions";
import { dayLabel } from "@/lib/chat-dates";

/** Messages closer together than this share one time. */
const RUN_GAP_MS = 5 * 60_000;
/** Height of the header the list scrolls beneath. */
const HEADER = 64;

export type MessageListHandle = {
  /** Goes to a message, fetching it first if it isn't loaded. */
  show: (id: string) => Promise<void>;
  toBottom: () => void;
};

function typingLabel(names: string[], isGroup: boolean) {
  if (!isGroup) return "typing...";
  if (names.length === 1) return `${names[0]} is typing...`;
  if (names.length === 2) return `${names[0]} and ${names[1]} are typing...`;
  return "Several people are typing...";
}

/** The scrolling conversation. Owns the scroll position; everything that happens to a message is a callback. */
export function MessageList({
  ref,
  messages,
  meId,
  isGroup,
  nameOf,
  typingNames,
  themeClass,
  initialId,
  selected,
  highlightedId,
  holdStill,
  say,
  onToggleSelect,
  onMenu,
  onReply,
  onRetry,
  onReact,
  onOpenAttachment,
  onViewContact,
}: {
  ref: Ref<MessageListHandle>;
  messages: Messages;
  meId: string | undefined;
  isGroup: boolean;
  nameOf: (userId: string) => string | null;
  typingNames: string[];
  themeClass?: string;
  /** Message to open at, instead of the newest. */
  initialId?: string;
  selected: Set<string>;
  /** Current search result. */
  highlightedId?: string;
  /** Don't follow new messages, e.g. while searching. */
  holdStill: boolean;
  say: Say;
  onToggleSelect: (id: string) => void;
  onMenu: (menu: NonNullable<MenuState>) => void;
  onReply: (m: MessageRow) => void;
  onRetry: (m: MessageRow) => void;
  onReact: (id: string, emoji: string) => void;
  onOpenAttachment: (m: MessageRow, attachmentId: string) => void;
  onViewContact: (userId: string) => void;
}) {
  const { list, byId, status, fetchOne } = messages;
  const scroller = useRef<HTMLDivElement>(null);
  const bubbles = useRef(new Map<string, HTMLLIElement>());
  const selecting = selected.size > 0;

  // ── Following the newest message ───────────────────────────────────────────
  // The ref is for effects: reacting to the state would drag the view down mid-jump.
  const [scrolledUp, setScrolledUp] = useState(false);
  const scrolledUpRef = useRef(false);
  const [newBelow, setNewBelow] = useState(0);

  useEffect(() => {
    const el = scroller.current;
    if (el && !holdStill && !scrolledUpRef.current) el.scrollTop = el.scrollHeight;
  }, [list.length, holdStill]);

  // Count what arrives after the last message seen; older pages loading above don't count.
  const lastSeenId = useRef<string | undefined>(undefined);
  useEffect(() => {
    const seenAt = list.findIndex((m) => m.id === lastSeenId.current);
    if (scrolledUpRef.current && seenAt >= 0) {
      const added = list.slice(seenAt + 1).filter((m) => m.sender_id !== meId).length;
      if (added > 0) setNewBelow((n) => n + added);
    }
    lastSeenId.current = list.at(-1)?.id;
  }, [list, meId]);

  // ── Keeping your place while history loads ─────────────────────────────────
  // Older messages can land above or below the one being read (after a jump), so hold on to
  // that message rather than to the scroll height.
  const held = useRef<{ id: string; top: number } | null>(null);
  const holdPlace = useRef(() => {});
  holdPlace.current = () => {
    const edge = (scroller.current?.getBoundingClientRect().top ?? 0) + HEADER;
    for (const m of list) {
      const rect = bubbles.current.get(m.id)?.getBoundingClientRect();
      if (rect && rect.bottom > edge) {
        held.current = { id: m.id, top: rect.top };
        return;
      }
    }
  };
  useLayoutEffect(() => {
    const el = held.current && bubbles.current.get(held.current.id);
    if (!held.current || !el || !scroller.current) return;
    scroller.current.scrollTop += el.getBoundingClientRect().top - held.current.top;
    held.current = null;
  }, [list]);

  const onScroll = () => {
    const el = scroller.current;
    if (!el) return;
    const up = el.scrollHeight - el.scrollTop - el.clientHeight > 240;
    scrolledUpRef.current = up;
    setScrolledUp(up);
    if (!up) setNewBelow(0);
    if (el.scrollTop < 100) void messages.loadOlder(() => holdPlace.current());
  };

  // ── Going to a message ─────────────────────────────────────────────────────
  const point = (el: HTMLLIElement) => {
    // Smooth only when close: a long glide passes the top and starts loading history mid-way.
    const far = Math.abs(el.getBoundingClientRect().top) > window.innerHeight * 2;
    el.scrollIntoView({ behavior: far ? "auto" : "smooth", block: "center" });
    el.animate([{ boxShadow: "0 0 0 4px var(--primary)" }, { boxShadow: "0 0 0 0 transparent" }], {
      duration: 1600,
      easing: "ease-out",
    });
  };

  const show = async (id: string) => {
    const el = bubbles.current.get(id);
    if (el) return point(el);
    try {
      if (!(await fetchOne(id))) return say("Message not found");
      // Wait for React to put it on the page.
      setTimeout(() => {
        const added = bubbles.current.get(id);
        if (added) point(added);
        else say("Scroll up to see message");
      }, 150);
    } catch {
      say("Message not in view — scroll up");
    }
  };

  const toBottom = (behavior: ScrollBehavior = "auto") =>
    scroller.current?.scrollTo({ top: scroller.current.scrollHeight, behavior });
  useImperativeHandle(ref, () => ({ show, toBottom }));

  const opening = useRef(initialId);
  useEffect(() => {
    if (!status.ready || !opening.current) return;
    const id = opening.current;
    opening.current = undefined;
    requestAnimationFrame(() => void show(id));
    // Only once, when the chat first loads.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status.ready]);

  // ── Pressing and holding ───────────────────────────────────────────────────
  const openMenu = (m: MessageRow, x: number, y: number) =>
    selecting ? onToggleSelect(m.id) : onMenu({ id: m.id, mine: m.sender_id === meId, x, y, msg: m });

  const press = useRef<ReturnType<typeof setTimeout>>(undefined);
  const cancelPress = () => clearTimeout(press.current);
  const longPress = (m: MessageRow) => ({
    onTouchStart: (e: React.TouchEvent) => {
      const { clientX, clientY } = e.touches[0];
      cancelPress();
      press.current = setTimeout(() => openMenu(m, clientX, clientY), 450);
    },
    onTouchEnd: cancelPress,
    onTouchMove: cancelPress,
  });

  const renderMessage = (m: ShownMessage, i: number) => {
    const prev = list[i - 1];
    const next = list[i + 1];
    const mine = m.sender_id === meId;
    const day = dayLabel(m.created_at);
    const newDay = !prev || dayLabel(prev.created_at) !== day;
    const endsRun =
      !next ||
      next.sender_id !== m.sender_id ||
      Date.parse(next.created_at) - Date.parse(m.created_at) > RUN_GAP_MS ||
      dayLabel(next.created_at) !== day;
    const parent = m.reply_to_id ? byId.get(m.reply_to_id) : undefined;

    return (
      <Fragment key={m.id}>
        {newDay && <li className="my-3 text-center text-[13px] text-muted-foreground">{day}</li>}
        {m.is_vanish && !prev?.is_vanish && (
          <li className="my-3 flex select-none items-center justify-center gap-1.5 text-xs text-muted-foreground">
            <Moon className="h-3 w-3" /> Vanish mode on
          </li>
        )}
        {m.is_vanish ? (
          <EphemeralMessageBubble
            message={{ ...m, sender_name: nameOf(m.sender_id) ?? "User" }}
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
            attachments={m.attachments}
            mine={mine}
            grouped={!newDay && prev.sender_id === m.sender_id}
            endsRun={endsRun}
            senderName={isGroup ? nameOf(m.sender_id) : undefined}
            themeClass={mine ? themeClass : undefined}
            parent={
              parent
                ? {
                    id: parent.id,
                    body: parent.body,
                    sender_name: parent.sender_id === meId ? "You" : (nameOf(parent.sender_id) ?? undefined),
                  }
                : null
            }
            pending={m.pending}
            failed={m.failed}
            onRetry={m.failed ? () => onRetry(m) : undefined}
            receipt={mine ? messages.receiptOf.get(m.id) : undefined}
            reactions={messages.reactionsOf.get(m.id) ?? []}
            isStarred={messages.starredIds.has(m.id)}
            removing={messages.leavingIds.has(m.id)}
            isSelected={selected.has(m.id)}
            selectMode={selecting}
            isSearchHit={highlightedId === m.id}
            onToggleSelect={onToggleSelect}
            onOpenMenu={(e) => {
              e.preventDefault();
              const { clientX, clientY } = e as React.MouseEvent;
              openMenu(m, clientX, clientY);
            }}
            onSwipeReply={() => onReply(m)}
            onScrollToParent={(id) => void show(id)}
            onReact={onReact}
            onImageClick={(attachmentId) => onOpenAttachment(m, attachmentId)}
            onViewContact={onViewContact}
            bubbleRef={(el) => {
              if (el) bubbles.current.set(m.id, el);
              else bubbles.current.delete(m.id);
            }}
            longPressProps={longPress(m)}
          />
        )}
      </Fragment>
    );
  };

  return (
    <>
      {/* The margins let messages pass beneath the header and the message box. */}
      <div
        ref={scroller}
        onScroll={onScroll}
        className="relative z-10 -mb-16 -mt-16 flex-1 overflow-y-auto px-2 pb-[5.25rem] pt-[5.5rem] sm:px-6"
      >
        <ul className="mx-auto flex min-h-full max-w-4xl flex-col">
          {status.loading && (
            <li className="flex flex-1 items-center justify-center" aria-label="Loading messages">
              <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
            </li>
          )}
          {status.failed && list.length === 0 && (
            <li className="flex flex-1 flex-col items-center justify-center gap-2 text-sm text-muted-foreground">
              Couldn't load this chat.
              <LinkButton onClick={() => status.retry()}>Try again</LinkButton>
            </li>
          )}
          {status.ready && list.length === 0 && (
            <li className="flex flex-1 items-center justify-center py-16 text-center">
              <p className="max-w-xs text-[15px] text-muted-foreground">
                {isGroup
                  ? "Be the first to break the silence in this group."
                  : "Send the first message to start this conversation."}
              </p>
            </li>
          )}
          {messages.loadingOlder && (
            <li className="flex justify-center py-2" aria-label="Loading older messages">
              <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
            </li>
          )}
          {list.map(renderMessage)}
          {typingNames.length > 0 && (
            <li className="bubble-in ml-2 mt-2 flex items-center gap-1 self-start px-3 py-2.5">
              <TypingDot delay="0ms" />
              <TypingDot delay="150ms" />
              <TypingDot delay="300ms" />
              <span className="ml-1.5 text-xs text-muted-foreground">{typingLabel(typingNames, isGroup)}</span>
            </li>
          )}
        </ul>
      </div>

      {scrolledUp && (
        <div className="relative z-20 h-0">
          <button
            type="button"
            onClick={() => {
              setNewBelow(0);
              toBottom("smooth");
            }}
            aria-label={newBelow > 0 ? `${newBelow} new messages, scroll to latest` : "Scroll to latest"}
            className="glass absolute bottom-20 right-4 grid h-11 w-11 place-items-center rounded-full border border-border"
          >
            <ChevronDown className="h-5 w-5" />
            {newBelow > 0 && (
              <span className="absolute -top-1.5 right-0 grid h-5 min-w-5 place-items-center rounded-full bg-primary px-1 text-xs font-semibold text-primary-foreground">
                {newBelow > 99 ? "99+" : newBelow}
              </span>
            )}
          </button>
        </div>
      )}
    </>
  );
}
