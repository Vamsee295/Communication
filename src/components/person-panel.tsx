import type { ReactNode } from "react";
import { useNavigate } from "@tanstack/react-router";
import { useMutation } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { MessageCircle, Phone, Video } from "lucide-react";
import { toast } from "sonner";
import { useCalls } from "@/components/calls/call-provider";
import { usePresence } from "@/components/presence-provider";
import { Aura } from "@/components/aura";
import { Button } from "@/components/ui/button";
import { UserAvatar } from "@/components/user-avatar";
import { openDirectConversation } from "@/lib/chat.functions";

export type Person = { id: string; username: string | null; display_name: string | null; avatar_url?: string | null };

export const personName = (p: Omit<Person, "id"> | null | undefined) => p?.display_name ?? p?.username ?? "Ghost";

/** One person, on the right of a list: who they are, ways to reach them, and whatever the page adds. */
export function PersonPanel({
  person,
  canReach,
  conversationId,
  children,
}: {
  person: Person;
  /** Only friends, or people you already have a chat with. */
  canReach: boolean;
  /** Your chat with them, if known. Otherwise it's opened when needed. */
  conversationId?: string;
  children?: ReactNode;
}) {
  const navigate = useNavigate();
  const { startCall } = useCalls();
  const { isUserOnline } = usePresence();
  const openDirect = useServerFn(openDirectConversation);
  const name = personName(person);

  const reach = useMutation({
    mutationFn: async (how: "message" | "voice" | "video") => {
      const chat = conversationId ?? (await openDirect({ data: { friend_id: person.id } })).conversation_id;
      if (how === "message") {
        await navigate({ to: "/chats/$conversationId", params: { conversationId: chat } });
        return;
      }
      const peer = { ...person, avatar_url: person.avatar_url ?? null };
      await startCall({ conversationId: chat, peerId: person.id, peer, type: how });
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : `Couldn't reach ${name}`),
  });

  return (
    <>
    <Aura photo={person.avatar_url} />
    <section aria-label={name} className="relative mx-auto w-full max-w-lg px-6 pb-12 pt-20">
      <div className="flex flex-col items-center text-center">
        <UserAvatar avatarUrl={person.avatar_url} name={name} size="h-28 w-28 text-2xl" />
        <h2 className="mt-5 max-w-full truncate text-xl font-semibold tracking-tight">{name}</h2>
        {person.username && <p className="max-w-full truncate text-base text-muted-foreground">@{person.username}</p>}
        {isUserOnline(person.id) && <p className="mt-1 text-sm text-primary">Online</p>}
      </div>
      {canReach && (
        <div className="mt-7 flex justify-center gap-2">
          <Button disabled={reach.isPending} onClick={() => reach.mutate("message")}>
            <MessageCircle className="h-[18px] w-[18px]" aria-hidden /> Message
          </Button>
          <Button variant="secondary" disabled={reach.isPending} onClick={() => reach.mutate("voice")}>
            <Phone className="h-[18px] w-[18px]" aria-hidden /> Voice call
          </Button>
          <Button variant="secondary" disabled={reach.isPending} onClick={() => reach.mutate("video")}>
            <Video className="h-[18px] w-[18px]" aria-hidden /> Video call
          </Button>
        </div>
      )}
      {children}
    </section>
    </>
  );
}
