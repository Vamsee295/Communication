import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useQuery, useQueryClient, useMutation } from "@tanstack/react-query";
import { Star, StarOff } from "lucide-react";
import { toast } from "sonner";
import { LoadState } from "@/components/load-state";
import { AppShell, PageFrame } from "@/components/app-shell";
import { listMyStarred, toggleStar } from "@/lib/chat.functions";

export const Route = createFileRoute("/_authenticated/starred")({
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
    <AppShell>
    <PageFrame title="Starred" back="/settings">
      <LoadState query={items}>
        {(items.data ?? []).length === 0 ? (
          <div className="bg-card mt-2 flex flex-col items-center gap-3 rounded-2xl px-6 py-14 text-center">
            <Star className="h-8 w-8 fill-amber-500 text-amber-500" />
            <h2 className="text-lg font-semibold">Nothing starred yet</h2>
            <p className="max-w-xs text-sm text-muted-foreground">
              Long-press a message and tap Star to keep it here.
            </p>
          </div>
        ) : (
          <ul className="grid gap-2">
            {(items.data ?? []).map((item) => {
              const name = item.other?.display_name ?? item.other?.username ?? "Ghost";
              return (
                <li key={item.message.id} className="rounded-xl bg-surface-2 px-4 py-3">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      <p className="text-[11px] text-muted-foreground">
                        {name} · {new Date(item.message.created_at).toLocaleString()}
                      </p>
                      <p className="mt-1 whitespace-pre-wrap break-words text-[15px]">
                        {item.message.body}
                      </p>
                    </div>
                    <div className="flex flex-col gap-1">
                      <button
                        onClick={() =>
                          navigate({
                            to: "/chats/$conversationId",
                            params: { conversationId: item.message.conversation_id },
                            search: { jumpToMsg: item.message.id },
                          })
                        }
                        className="rounded-full border border-border px-3 py-1 text-[11px] font-semibold hover:bg-secondary/70"
                      >
                        Open
                      </button>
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
    </AppShell>
  );
}
