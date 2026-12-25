import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { UsersRound } from "lucide-react";
import { toast } from "sonner";
import { PageFrame } from "@/components/app-shell";
import { Empty } from "@/components/empty";
import { LoadState } from "@/components/load-state";
import { personName } from "@/components/person-panel";
import { Button } from "@/components/ui/button";
import { UserAvatar } from "@/components/user-avatar";
import { setConversationFlags, type ConversationSummary } from "@/lib/chat.functions";
import { listConversations } from "@/lib/sealed-messages";

export const Route = createFileRoute("/_authenticated/_settings/muted")({
  head: () => ({ meta: [{ title: "Muted chats · Ghostline" }] }),
  component: MutedPage,
});

function MutedPage() {
  const qc = useQueryClient();
  const fetchChats = useServerFn(listConversations);
  const doFlags = useServerFn(setConversationFlags);
  const chats = useQuery({ queryKey: ["conversations"], queryFn: () => fetchChats() });
  const muted = (chats.data ?? []).filter((c) => c.muted);

  const unmute = useMutation({
    mutationFn: (c: ConversationSummary) => doFlags({ data: { conversation_id: c.id, muted: false } }),
    onSuccess: (_, c) => {
      // Goes from the list at once; the refresh confirms it.
      qc.setQueryData<ConversationSummary[]>(["conversations"], (old) =>
        old?.map((x) => (x.id === c.id ? { ...x, muted: false } : x)),
      );
      qc.invalidateQueries({ queryKey: ["conversations"] });
      qc.invalidateQueries({ queryKey: ["conversation", c.id] });
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Couldn't unmute that chat"),
  });

  return (
    <PageFrame title="Muted chats" back="/notifications">
      <LoadState query={chats}>
        {muted.length === 0 ? (
          <Empty title="No muted chats">Open a chat, tap its menu and choose Mute to stop its alerts.</Empty>
        ) : (
          <ul className="-mx-3">
            {muted.map((c) => {
              const group = c.kind === "group";
              const name = group ? (c.title ?? "Group chat") : personName(c.other);
              return (
                <li key={c.id} className="flex items-center gap-3 rounded-xl px-3 py-2.5">
                  <UserAvatar
                    avatarUrl={group ? c.avatar_url : c.other?.avatar_url}
                    name={name}
                    size="h-12 w-12"
                    fallback={group ? <UsersRound className="h-6 w-6" aria-hidden /> : undefined}
                  />
                  <span className="min-w-0 flex-1 truncate text-base font-medium">{name}</span>
                  <Button
                    size="sm"
                    variant="secondary"
                    aria-label={`Unmute ${name}`}
                    disabled={unmute.isPending}
                    onClick={() => unmute.mutate(c)}
                  >
                    Unmute
                  </Button>
                </li>
              );
            })}
          </ul>
        )}
      </LoadState>
    </PageFrame>
  );
}
