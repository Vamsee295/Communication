import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { useServerFn } from "@tanstack/react-start";
import { useEvent } from "@/hooks/use-event";
import { onPresence } from "@/hooks/use-live-inbox";
import { authService } from "@/lib/auth/session";
import { shareMyPresence } from "@/lib/profile.functions";

/** How often I say I'm here, and how long without word before a friend counts as gone. */
const BEAT_MS = 40_000;
const GONE_MS = 75_000;

/** When a friend was last heard from, and the chat they have open if I'm in it too. */
export type Presence = { at: number; chat: string | null };

type PresenceContextType = {
  setActiveConversationId: (convId: string | null) => void;
  /** Only ever true for friends. */
  isUserOnline: (userId: string | null | undefined) => boolean;
  getUserStatusLabel: (
    userId: string | null | undefined,
    convId: string | null | undefined,
    lastSeenAt: string | null | undefined,
  ) => string;
};

const PresenceContext = createContext<PresenceContextType>({
  setActiveConversationId: () => {},
  isUserOnline: () => false,
  getUserStatusLabel: () => "",
});

export function usePresence() {
  return useContext(PresenceContext);
}

const isHere = (p: Presence | undefined, now: number) => !!p && now - p.at < GONE_MS;

/** Empty when there's nothing to say: the server only shares "last seen" between friends. */
export function statusLabel(p: Presence | undefined, convId: string | null | undefined, lastSeenAt: string | null | undefined, now = Date.now()) {
  if (isHere(p, now)) return convId && p!.chat === convId ? "Active now" : "Online";
  return lastSeenAt ? formatLastSeen(lastSeenAt) : "";
}

export function formatLastSeen(lastSeenAt: string | null | undefined): string {
  if (!lastSeenAt) return "Offline";
  const targetDate = new Date(lastSeenAt);
  if (isNaN(targetDate.getTime())) return "Offline";

  const now = new Date();
  const diffMs = now.getTime() - targetDate.getTime();
  
  if (diffMs < 60 * 1000) return "Last seen just now";

  const isToday = targetDate.toDateString() === now.toDateString();
  
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  const isYesterday = targetDate.toDateString() === yesterday.toDateString();

  const timeStr = targetDate.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });

  if (isToday) return `Last seen today at ${timeStr}`;
  if (isYesterday) return `Last seen yesterday at ${timeStr}`;

  if (targetDate.getFullYear() === now.getFullYear()) {
    const monthDayStr = targetDate.toLocaleDateString([], { month: 'short', day: 'numeric' });
    return `Last seen ${monthDayStr} at ${timeStr}`;
  }

  const dateStr = targetDate.toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' });
  return `Last seen ${dateStr}`;
}

export function PresenceProvider({ children }: { children: ReactNode }) {
  const [myId, setMyId] = useState<string | null>(null);
  const [friends, setFriends] = useState<Map<string, Presence>>(new Map());
  const [chat, setActiveConversationId] = useState<string | null>(null);
  const share = useServerFn(shareMyPresence);

  useEffect(() => {
    let active = true;
    authService.getSession().then(({ data }) => {
      if (active) setMyId(data.session?.user.id ?? null);
    });
    const { data: sub } = authService.onAuthStateChange((_e, session) => setMyId(session?.user.id ?? null));
    return () => {
      active = false;
      sub.subscription.unsubscribe();
    };
  }, []);

  const beat = useEvent(async (online: boolean) => {
    try {
      const { online: here } = await share({ data: { online, conversation_id: chat } });
      if (!online) return;
      const at = Date.now();
      setFriends((prev) => new Map(here.map((id) => [id, { at, chat: prev.get(id)?.chat ?? null }])));
    } catch {
      // The next beat tries again.
    }
  });

  useEffect(() => {
    if (!myId) {
      setFriends(new Map());
      return;
    }
    const onVisibility = () => void beat(!document.hidden);
    const onOnline = () => void beat(!document.hidden);
    const onLeave = () => void beat(false);
    const timer = setInterval(() => {
      if (!document.hidden) void beat(true);
    }, BEAT_MS);
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("online", onOnline);
    window.addEventListener("pagehide", onLeave);
    const stopListening = onPresence(({ user_id, online, conversation_id }) => {
      if (!user_id) return;
      setFriends((prev) => {
        const next = new Map(prev);
        if (online) next.set(user_id, { at: Date.now(), chat: conversation_id ?? null });
        else next.delete(user_id);
        return next;
      });
    });
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("online", onOnline);
      window.removeEventListener("pagehide", onLeave);
      stopListening();
    };
  }, [myId, beat]);

  // On arriving, and whenever I open another chat. The wait skips chats I only pass through.
  useEffect(() => {
    if (!myId) return;
    const wait = setTimeout(() => {
      if (!document.hidden) void beat(true);
    }, 300);
    return () => clearTimeout(wait);
  }, [myId, chat, beat]);

  // Redraws once a minute, so "last seen" and people who went quiet stay right.
  const [tick, setTick] = useState(0);
  useEffect(() => {
    const timer = setInterval(() => setTick((t) => t + 1), 60_000);
    return () => clearInterval(timer);
  }, []);

  const isUserOnline = useCallback((id: string | null | undefined) => !!id && isHere(friends.get(id), Date.now()), [friends]);
  const value = useMemo<PresenceContextType>(
    () => ({
      setActiveConversationId,
      isUserOnline,
      getUserStatusLabel: (id, convId, lastSeenAt) => (id ? statusLabel(friends.get(id), convId, lastSeenAt) : ""),
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [friends, isUserOnline, tick],
  );

  return <PresenceContext.Provider value={value}>{children}</PresenceContext.Provider>;
}
