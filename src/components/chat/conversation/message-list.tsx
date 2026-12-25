import { encryptedSince } from "@/lib/sealed-messages";
import {
  Fragment,
  memo,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type Ref,
} from "react";
import { flushSync } from "react-dom";
import { Lock, ChevronDown, Loader2, Moon } from "lucide-react";
import { TypingDot, type MenuState } from "@/components/chat/conversation/conversation-dialogs";
import type { Messages, ShownMessage } from "@/components/chat/conversation/use-messages";
import type { Say } from "@/components/chat/conversation/use-notice";
import { EphemeralMessageBubble } from "@/components/chat/ephemeral-message-bubble";
import { MessageBubble } from "@/components/chat/message-bubble";
import { LinkButton } from "@/components/ui/button";
import type { MessageRow } from "@/lib/chat.functions";
import { prefersReducedMotion } from "@/hooks/use-drag-to-close";
import { useEvent } from "@/hooks/use-event";
import { dayLabel } from "@/lib/chat-dates";
import { firstUnreadId } from "@/lib/first-unread";
import { groupMessages, type MessageGroup } from "@/lib/message-groups";

/** Messages closer together than this share one time. */
const RUN_GAP_MS = 5 * 60_000;
/** Height of the header the list scrolls beneath. */
const HEADER = 64;
/** Groups within this distance of the screen are drawn. */
const NEAR_PX = 1200;
/** Drawn straight away on opening, before the browser reports what's near. */
const FIRST_GROUPS = 3;
/** Height per message for a group not drawn yet. */
const GUESS_PX = 48;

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
export const MessageList = memo(function MessageList({
  ref,
  messages,
  meId,
  isGroup,
  nameOf,
  photoOf,
  readUpTo,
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
  photoOf: (userId: string) => string | null | undefined;
  /** When I'd last read this chat, as it was on opening it. */
  readUpTo: string | null | undefined;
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
  const content = useRef<HTMLDivElement>(null);
  const bubbles = useRef(new Map<string, HTMLLIElement>());
  const selecting = selected.size > 0;

  // ── Which messages are on the page ─────────────────────────────────────────
  // Only groups near the screen are drawn. The rest are empty boxes of the same height, so the
  // scrollbar and your place don't notice. A group never drawn yet gets a guess, corrected on arrival.
  const starts = useRef(new Set<string>());
  const groups = useMemo(() => groupMessages(list, starts.current), [list]);
  const groupEls = useRef(new Map<string, HTMLElement>());
  const heights = useRef(new Map<string, number>());
  const [near, setNear] = useState<Map<string, boolean>>(new Map());
  const observer = useRef<IntersectionObserver | null>(null);

  useEffect(() => {
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          const key = (e.target as HTMLElement).dataset.group!;
          // Leaving: remember its real height for the box that takes its place.
          if (!e.isIntersecting && e.target.childElementCount > 0) heights.current.set(key, e.boundingClientRect.height);
        }
        setNear((prev) => {
          const changed = entries.filter((e) => prev.get((e.target as HTMLElement).dataset.group!) !== e.isIntersecting);
          if (changed.length === 0) return prev;
          const next = new Map(prev);
          for (const e of changed) next.set((e.target as HTMLElement).dataset.group!, e.isIntersecting);
          return next;
        });
      },
      { root: scroller.current, rootMargin: `${NEAR_PX}px 0px` },
    );
    observer.current = io;
    groupEls.current.forEach((el) => io.observe(el));
    return () => io.disconnect();
  }, []);

  // One ref callback per group, kept: a new one each time would unwatch and rewatch every group.
  const groupRefs = useRef(new Map<string, (el: HTMLElement | null) => void>());
  const groupRef = (key: string) => {
    let ref = groupRefs.current.get(key);
    if (!ref) {
      ref = (el) => {
        const before = groupEls.current.get(key);
        if (before) observer.current?.unobserve(before);
        if (el) {
          groupEls.current.set(key, el);
          observer.current?.observe(el);
        } else {
          groupEls.current.delete(key);
        }
      };
      groupRefs.current.set(key, ref);
    }
    return ref;
  };

  // ── Keeping your place ─────────────────────────────────────────────────────
  // At the bottom, stay at the bottom. Anywhere else, whatever changes above (history loading,
  // groups being drawn, photos arriving), the message being read must not move.
  const [scrolledUp, setScrolledUp] = useState(false);
  const scrolledUpRef = useRef(false);
  const reading = useRef<{ id: string; top: number; scrollTop: number } | null>(null);

  const noteReading = () => {
    const el = scroller.current;
    if (!el) return;
    const edge = el.getBoundingClientRect().top + HEADER;
    let best: { id: string; top: number } | null = null;
    bubbles.current.forEach((li, id) => {
      const rect = li.getBoundingClientRect();
      if (rect.bottom > edge && (!best || rect.top < best.top)) best = { id, top: rect.top };
    });
    reading.current = best && { ...(best as { id: string; top: number }), scrollTop: el.scrollTop };
  };

  /** The very bottom. Not scrollHeight: messages gliding in stick out below for a moment. */
  const end = () => {
    const [el, inner] = [scroller.current!, content.current!];
    return inner.offsetTop + inner.offsetHeight + parseFloat(getComputedStyle(el).paddingBottom) - el.clientHeight;
  };

  /**
   * Where we're heading, or have just jumped to. Setting scrollTop cancels a smooth scroll, and pages loading
   * around the target push it away, so whatever moves things must aim again. Ends when the person takes over.
   */
  const glide = useRef<{ aim: () => void; until: number } | null>(null);
  const glideTo = (aim: () => void) => {
    glide.current = { aim, until: performance.now() + 5000 };
    aim();
  };
  const stopGlide = () => {
    glide.current = null;
  };

  /** The list's height when its place was last set. */
  const height = useRef(0);
  const keepPlace = useEvent(() => {
    const el = scroller.current;
    if (!el) return;
    height.current = el.clientHeight;
    const gliding = glide.current && performance.now() < glide.current.until ? glide.current : null;
    if (!gliding && !scrolledUpRef.current && !holdStill) {
      el.scrollTop = end();
      return;
    }
    const was = reading.current;
    const now = was && bubbles.current.get(was.id)?.getBoundingClientRect().top;
    if (was && now != null) {
      // Scrolling since it was noted is the person's own doing; anything beyond that is a shift.
      const shift = now - (was.top - (el.scrollTop - was.scrollTop));
      if (Math.abs(shift) >= 1) el.scrollTop += shift;
      noteReading();
    }
    if (gliding) gliding.aim();
  });

  // The loading row counts too: left to the observer below, a scroll could slip in first.
  useLayoutEffect(keepPlace, [list, near, messages.loadingOlder, keepPlace]);
  useEffect(() => {
    const watch = new ResizeObserver(keepPlace);
    watch.observe(content.current!);
    watch.observe(scroller.current!); // the keyboard opening or closing
    return () => watch.disconnect();
  }, [keepPlace]);

  const onScroll = () => {
    const el = scroller.current;
    if (!el) return;
    // The keyboard changed the list's height: that isn't someone scrolling up.
    if (el.clientHeight !== height.current) {
      height.current = el.clientHeight;
      if (!scrolledUpRef.current && !holdStill) {
        el.scrollTop = end();
        return;
      }
    }
    const up = el.scrollHeight - el.scrollTop - el.clientHeight > 240;
    scrolledUpRef.current = up;
    setScrolledUp(up);
    if (!up) setNewBelow(0);
    noteReading();
    if (el.scrollTop < 100) void messages.loadOlder();
  };

  // ── Motion ─────────────────────────────────────────────────────────────────
  // A new message rises from the message box, taking the conversation up with it. Only when it's
  // really new and you're at the bottom: not on opening, loading history, or when the server's copy
  // replaces the one just sent.
  const known = useRef<Set<string> | null>(null);
  useLayoutEffect(() => {
    const before = known.current;
    if (!status.ready) return;
    known.current = new Set(list.flatMap((m) => (m.client_id ? [m.id, m.client_id] : [m.id])));
    if (!before || scrolledUpRef.current || holdStill) return;
    let first = list.length;
    while (first > 0 && !before.has(list[first - 1].id) && !before.has(list[first - 1].client_id ?? "")) first--;
    const el = first > 0 && first < list.length ? bubbles.current.get(list[first].id) : undefined;
    const inner = content.current;
    if (!el || !inner) return;
    if (prefersReducedMotion()) {
      el.animate({ opacity: [0, 1] }, 150);
      return;
    }
    const height = inner.getBoundingClientRect().bottom - el.getBoundingClientRect().top;
    // Carry on from wherever the last one had got to.
    const still = new DOMMatrixReadOnly(getComputedStyle(inner).transform).m42;
    inner.getAnimations().forEach((a) => a.cancel());
    inner.animate(
      { transform: [`translateY(${Math.min(height + still, 160)}px)`, "translateY(0)"] },
      { duration: 200, easing: "cubic-bezier(0.23, 1, 0.32, 1)" },
    );
  }, [list, status.ready, holdStill]);

  // A reaction pops when someone adds it, not when it's loaded or scrolled into view.
  const reacted = useRef<Messages["reactionsOf"] | null>(null);
  useLayoutEffect(() => {
    const before = reacted.current;
    if (!messages.reactionsLoaded) return;
    reacted.current = messages.reactionsOf;
    if (!before || before === messages.reactionsOf || prefersReducedMotion()) return;
    for (const [id, all] of messages.reactionsOf) {
      for (const r of all) {
        if ((before.get(id)?.find((x) => x.emoji === r.emoji)?.count ?? 0) >= r.count) continue;
        const pill = [...(bubbles.current.get(id)?.querySelectorAll<HTMLElement>("[data-emoji]") ?? [])].find((p) => p.dataset.emoji === r.emoji);
        pill?.animate(
          { transform: ["scale(0.6)", "scale(1.18)", "scale(1)"], offset: [0, 0.55, 1] },
          { duration: 280, easing: "cubic-bezier(0.23, 1, 0.32, 1)" },
        );
      }
    }
  }, [messages.reactionsOf, messages.reactionsLoaded]);

  // Count what arrives after the last message seen; older pages loading above don't count.
  const [newBelow, setNewBelow] = useState(0);
  const lastSeenId = useRef<string | undefined>(undefined);
  useEffect(() => {
    const seenAt = list.findIndex((m) => m.id === lastSeenId.current);
    if (scrolledUpRef.current && seenAt >= 0) {
      const added = list.slice(seenAt + 1).filter((m) => m.sender_id !== meId).length;
      if (added > 0) setNewBelow((n) => n + added);
    }
    // Sending takes you to what you sent, wherever you were reading.
    const newest = list.at(-1);
    if (seenAt >= 0 && newest && newest.id !== lastSeenId.current && newest.sender_id === meId) toBottom();
    lastSeenId.current = newest?.id;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [list, meId]);

  /** After moving in one step: the scroll event comes a frame later, and until then we'd still be pinned to the bottom. */
  const jumped = () => {
    const el = scroller.current;
    if (!el) return;
    scrolledUpRef.current = el.scrollHeight - el.scrollTop - el.clientHeight > 240;
    noteReading();
  };

  // ── Going to a message ─────────────────────────────────────────────────────
  const point = (id: string, el: HTMLLIElement) => {
    // Smooth only when close: a long glide passes the top and starts loading history mid-way.
    const far = Math.abs(el.getBoundingClientRect().top) > window.innerHeight * 2;
    glideTo(() => {
      // Looked up each time: it's drawn anew when messages around it load.
      const target = bubbles.current.get(id);
      target?.scrollIntoView({ behavior: far ? "auto" : "smooth", block: "center" });
      if (far) jumped();
    });
    el.animate([{ boxShadow: "0 0 0 4px var(--primary)" }, { boxShadow: "0 0 0 0 transparent" }], {
      duration: 1600,
      easing: "ease-out",
    });
  };

  /** Fetched, and shown as soon as it's in the list, however long a slow phone takes. */
  const wanted = useRef<string | null>(null);

  const show = async (id: string): Promise<void> => {
    const drawn = () => {
      const at = list.findIndex((m) => m.id === id);
      const group = groups.find((g) => at >= g.start && at < g.start + g.size);
      // Loaded but off the page: draw its group now, so there's something to go to.
      if (group && !bubbles.current.has(id)) flushSync(() => setNear((prev) => new Map(prev).set(group.key, true)));
      return bubbles.current.get(id);
    };
    const el = drawn();
    if (el) return point(id, el);
    try {
      wanted.current = id;
      if (await fetchOne(id)) return;
      wanted.current = null;
      say("Message not found");
    } catch {
      wanted.current = null;
      say("Message not in view — scroll up");
    }
  };

  useEffect(() => {
    const id = wanted.current;
    if (!id || !list.some((m) => m.id === id)) return;
    wanted.current = null;
    setTimeout(() => void show(id)); // after this update: it may have to draw at once, which effects can't
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [list]);

  const toBottom = (behavior: ScrollBehavior = "auto") => {
    const el = scroller.current;
    if (!el) return;
    // Glide only when close: from far away the end moves as groups on the way are drawn.
    const far = el.scrollHeight - el.scrollTop - el.clientHeight > el.clientHeight * 2;
    if (behavior === "smooth" && !far) return glideTo(() => el.scrollTo({ top: el.scrollHeight, behavior }));
    stopGlide();
    scrolledUpRef.current = false;
    el.scrollTop = end();
  };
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

  // ── Where I'd stopped reading ──────────────────────────────────────────────
  const [openedAt] = useState(() => Date.now());
  const newFrom = useMemo(() => firstUnreadId(list, readUpTo, openedAt, meId), [list, readUpTo, openedAt, meId]);
  useEffect(() => {
    // Start there when it's above the screen, unless I'm already somewhere else.
    const el = newFrom && !initialId && !scrolledUpRef.current && bubbles.current.get(newFrom);
    if (!el || el.getBoundingClientRect().top >= HEADER * 2) return;
    el.scrollIntoView({ block: "center" });
    jumped();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [newFrom, initialId]);

  // ── Pressing and holding ───────────────────────────────────────────────────
  const openMenu = (m: MessageRow, x: number, y: number) =>
    selecting ? onToggleSelect(m.id) : onMenu({
          id: m.id,
          mine: m.sender_id === meId,
          x,
          y,
          el: bubbles.current.get(m.id)?.querySelector<HTMLElement>("[data-bubble]") ?? null,
          msg: m,
        });

  const press = useRef<ReturnType<typeof setTimeout>>(undefined);
  const cancelPress = () => clearTimeout(press.current);
  const longPress = (m: MessageRow) => ({
    onTouchStart: (e: React.TouchEvent) => {
      const { clientX, clientY } = e.touches[0];
      cancelPress();
      press.current = setTimeout(() => {
        navigator.vibrate?.(10);
        openMenu(m, clientX, clientY);
      }, 450);
    },
    onTouchEnd: cancelPress,
    onTouchMove: cancelPress,
  });

  // Once a chat is encrypted, anything that isn't stands out: the server could have added it.
  const since = list.length > 0 ? encryptedSince(list[0].conversation_id) : NaN;

  const renderMessage = (m: ShownMessage, i: number) => {
    const startsHere = !!m.sealed && Date.parse(m.created_at) === since;
    const readable = Date.parse(m.created_at) > since && !m.pending && !m.failed && !m.is_vanish && !m.locked && (!m.sealed || !!m.attachments?.length);
    const prev = list[i - 1];
    const next = list[i + 1];
    const mine = m.sender_id === meId;
    const day = dayLabel(m.created_at);
    const newDay = !prev || dayLabel(prev.created_at) !== day;
    const firstNew = m.id === newFrom;
    const endsRun =
      !next ||
      next.sender_id !== m.sender_id ||
      Date.parse(next.created_at) - Date.parse(m.created_at) > RUN_GAP_MS ||
      dayLabel(next.created_at) !== day;
    // One photo per person speaking, beside their last message in a row.
    const lastInRow = !next || next.sender_id !== m.sender_id || dayLabel(next.created_at) !== day || next.id === newFrom;
    const parent = m.reply_to_id ? byId.get(m.reply_to_id) : undefined;

    return (
      <Fragment key={m.id}>
        {newDay && <li className="my-3 text-center text-sm text-muted-foreground">{day}</li>}
        {startsHere && (
          <li className="mx-auto my-4 flex max-w-xs items-center justify-center gap-1.5 text-center text-sm text-muted-foreground">
            <Lock className="h-3.5 w-3.5 shrink-0" aria-hidden /> Messages from here on can only be read in this chat
          </li>
        )}
        {firstNew && (
          <li className="my-4 flex items-center gap-3 text-sm font-medium text-primary before:h-px before:flex-1 before:bg-primary/30 after:h-px after:flex-1 after:bg-primary/30">
            New messages
          </li>
        )}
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
            sealed={m.sealed}
            locked={m.locked}
            notEncrypted={readable ? (m.attachments?.length ? "File not encrypted" : "Not encrypted") : undefined}
            forwarded_from_id={m.forwarded_from_id}
            reply_to_id={m.reply_to_id}
            attachments={m.attachments}
            mine={mine}
            grouped={!newDay && !firstNew && prev.sender_id === m.sender_id}
            endsRun={endsRun}
            senderName={isGroup ? nameOf(m.sender_id) : undefined}
            avatar={
              !isGroup || mine
                ? undefined
                : lastInRow
                  ? { userId: m.sender_id, name: nameOf(m.sender_id) ?? "?", url: photoOf(m.sender_id) }
                  : null
            }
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

  // Drawn groups are reused until something in them could have changed, so scrolling only draws
  // the group coming into view.
  const drawnGroups = useMemo(
    () => new Map<string, React.ReactNode>(),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [messages, meId, isGroup, nameOf, photoOf, newFrom, themeClass, selected, highlightedId, since],
  );
  const drawGroup = (g: MessageGroup) => {
    let nodes = drawnGroups.get(g.key);
    if (!nodes) {
      nodes = list.slice(g.start, g.start + g.size).map((m, j) => renderMessage(m, g.start + j));
      drawnGroups.set(g.key, nodes);
    }
    return nodes;
  };

  return (
    <>
      {/* The margins let messages pass beneath the header and the message box. */}
      <div
        ref={scroller}
        onScroll={onScroll}
        // Taking over by hand ends a glide.
        onWheel={stopGlide}
        onPointerDown={stopGlide}
        onKeyDown={stopGlide}
        tabIndex={0} // so arrow keys can scroll it
        role="region"
        aria-label="Messages"
        className="relative z-10 -mb-16 -mt-16 flex-1 overflow-y-auto outline-none [overflow-anchor:none] px-2 pb-[5.25rem] pt-[5.5rem] sm:px-6"
      >
        <div ref={content} className="mx-auto flex min-h-full max-w-4xl flex-col">
          {status.loading && (
            <div className="flex flex-1 items-center justify-center" aria-label="Loading messages">
              <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
            </div>
          )}
          {status.failed && list.length === 0 && (
            <div className="flex flex-1 flex-col items-center justify-center gap-2 text-sm text-muted-foreground">
              Couldn't load this chat.
              <LinkButton onClick={() => status.retry()}>Try again</LinkButton>
            </div>
          )}
          {status.ready && list.length === 0 && (
            <div className="flex flex-1 items-center justify-center py-16 text-center">
              <p className="max-w-xs text-base text-muted-foreground">
                {isGroup
                  ? "Be the first to break the silence in this group."
                  : "Send the first message to start this conversation."}
              </p>
            </div>
          )}
          {messages.loadingOlder && (
            <div className="flex justify-center py-2" aria-label="Loading older messages">
              <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
            </div>
          )}
          {groups.map((g, i) => {
            const draw = near.get(g.key) ?? i >= groups.length - FIRST_GROUPS;
            return (
              <ul
                key={g.key}
                ref={groupRef(g.key)}
                data-group={g.key}
                style={draw ? undefined : { height: heights.current.get(g.key) ?? g.size * GUESS_PX }}
              >
                {draw && drawGroup(g)}
              </ul>
            );
          })}
          {typingNames.length > 0 && (
            <div className="bubble-in ml-2 mt-2 flex items-center gap-1 self-start px-3 py-2.5">
              <TypingDot delay="0ms" />
              <TypingDot delay="150ms" />
              <TypingDot delay="300ms" />
              <span className="ml-1.5 text-xs text-muted-foreground">{typingLabel(typingNames, isGroup)}</span>
            </div>
          )}
        </div>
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
});
