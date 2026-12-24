import { Button } from "@/components/ui/button";
import { createFileRoute } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { UserAvatar } from "@/components/user-avatar";
import { Empty } from "@/components/empty";
import { LoadState } from "@/components/load-state";
import { PageFrame } from "@/components/app-shell";
import { listBlockedContacts, unblockContact } from "@/lib/chat.functions";

export const Route = createFileRoute("/_authenticated/_settings/blocked")({
  head: () => ({
    meta: [
      { title: "Blocked contacts · Ghostline" },
      { name: "description", content: "Review and unblock contacts you've blocked on Ghostline." },
      { property: "og:title", content: "Blocked contacts · Ghostline" },
      { property: "og:description", content: "Review and unblock contacts on Ghostline." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: BlockedPage,
});

function BlockedPage() {
  const fetchBlocked = useServerFn(listBlockedContacts);
  const doUnblock = useServerFn(unblockContact);
  const qc = useQueryClient();

  const blocked = useQuery({ queryKey: ["blocked"], queryFn: () => fetchBlocked() });

  const unblock = useMutation({
    mutationFn: (userId: string) => doUnblock({ data: { user_id: userId } }),
    onSuccess: () => {
      toast.success("Contact unblocked");
      qc.invalidateQueries({ queryKey: ["blocked"] });
      qc.invalidateQueries({ queryKey: ["friendships"] });
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Could not unblock"),
  });

  const items = blocked.data ?? [];

  return (
      <PageFrame title="Blocked contacts" back="/settings">

        <LoadState query={blocked}>
        {items.length === 0 ? (
          <Empty title="Nobody is blocked">
            Blocked people can't message or call you. You can block someone from their chat's menu.
          </Empty>
        ) : (
          <ul className="-mx-3">
            {items.map((p) => {
              const name = p.display_name ?? p.username ?? "Ghost";
              return (
                <li key={p.id} className="flex items-center gap-3 rounded-xl px-3 py-3 hover:bg-surface-2/70">
                  <UserAvatar avatarUrl={p.avatar_url} name={name} size="h-12 w-12" />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-base font-medium">{name}</p>
                    {p.username && (
                      <p className="truncate text-sm text-muted-foreground">@{p.username}</p>
                    )}
                  </div>
                  <Button variant="secondary" size="sm"
                    onClick={() => unblock.mutate(p.id)}
                    disabled={unblock.isPending}
                  >
                    Unblock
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
