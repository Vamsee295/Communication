import { Button } from "@/components/ui/button";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useQuery, useQueryClient, useMutation } from "@tanstack/react-query";
import { StarOff } from "lucide-react";
import { toast } from "sonner";
import { Empty } from "@/components/empty";
import { messagePreview } from "@/lib/message-preview";
import { LoadState } from "@/components/load-state";
import { PageFrame } from "@/components/app-shell";
import { listMyStarred, toggleStar } from "@/lib/chat.functions";

export const Route = createFileRoute("/_authenticated/_settings/starred")({
  head: () => ({ meta: [{ title: "Starred · Ghostline" }] }),
  component: StarredPage,
});

function StarredPage() {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const fetchStars = useServerFn(listMyStarred);
  const doToggle = useServerFn(toggleStar);
  const items = useQuery({ queryKey: ["starred"], queryFn: () => fetchStars() });

  const unstar = useMutation({
    mutationFn: (id: string) => doToggle({ data: { message_id: id } }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["starred"] }),
    onError: (e) => toast.error(e instanceof Error ? e.message : "Could not unstar"),
  });

  return (
      <PageFrame title="Starred messages" back="/settings">
      <LoadState query={items}>
        {(items.data ?? []).length === 0 ? (
          <Empty title="Nothing starred yet">Press and hold a message, then choose Star, to keep it here.</Empty>
        ) : (
          <ul className="grid gap-2">
            {(items.data ?? []).map((item) => {
              const name = item.other?.display_name ?? item.other?.username ?? "Ghost";
              return (
                <li key={item.message.id} className="rounded-xl bg-surface-2 px-4 py-3">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      <p className="text-sm text-muted-foreground">
                        {name} · {new Date(item.message.created_at).toLocaleString()}
                      </p>
                      <p className="mt-1 whitespace-pre-wrap break-words text-base">
                        {messagePreview(item.message.body)}
                      </p>
                    </div>
                    <div className="flex flex-col gap-1">
                      <Button variant="secondary" size="sm"
                        onClick={() =>
                          navigate({
                            to: "/chats/$conversationId",
                            params: { conversationId: item.message.conversation_id },
                            search: { jumpToMsg: item.message.id },
                          })
                        }
                      >
                        Open
                      </Button>
                      <button
                        onClick={() => unstar.mutate(item.message.id)}
                        className="grid h-7 w-full place-items-center rounded-full text-muted-foreground hover:text-destructive"
                        aria-label="Unstar"
                      >
                        <StarOff className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </LoadState>
    </PageFrame>
  );
}
