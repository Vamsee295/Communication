import { createFileRoute, Outlet, useRouterState } from "@tanstack/react-router";
import { AppShell } from "@/components/app-shell";
import { ChatListPane } from "@/components/chat/chat-list-pane";

/**
 * Chats layout: the list stays mounted and the open conversation renders beside it.
 * Desktop (≥1024px): rail │ list │ conversation.
 * Mobile: the list at /chats, the conversation full-screen at /chats/$id.
 */
export const Route = createFileRoute("/_authenticated/chats")({
  component: ChatsLayout,
});

function ChatsLayout() {
  const inConversation = useRouterState({
    select: (s) => /^\/chats\/[^/]+/.test(s.location.pathname),
  });

  return (
    <AppShell>
      <div className="flex w-full lg:h-dvh lg:overflow-hidden">
        <ChatListPane className={inConversation ? "hidden lg:flex" : "flex"} />
        <Outlet />
      </div>
    </AppShell>
  );
}
