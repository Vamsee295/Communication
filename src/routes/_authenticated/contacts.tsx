import { Button, IconButton } from "@/components/ui/button";
import { SearchField } from "@/components/ui/field";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { MessageCircle } from "lucide-react";
import { toast } from "sonner";
import { LoadState } from "@/components/load-state";
import { AppShell, PageFrame } from "@/components/app-shell";
import { UserAvatar } from "@/components/user-avatar";
import { ConfirmDialog } from "@/components/chat/conversation/conversation-dialogs";
import { getMyProfile, searchUsers } from "@/lib/profile.functions";
import {
  listFriendships,
  respondToFriendRequest,
  sendFriendRequest,
  removeFriendship,
} from "@/lib/friendships.functions";
import { openDirectConversation } from "@/lib/chat.functions";

export const Route = createFileRoute("/_authenticated/contacts")({
  head: () => ({ meta: [{ title: "People · Ghostline" }] }),
  validateSearch: (search: Record<string, unknown>): { tab?: Tab } => ({
    tab: search.tab === "requests" || search.tab === "find" ? search.tab : undefined,
  }),
  component: ContactsPage,
});

type Tab = "friends" | "requests" | "find";

function ContactsPage() {
  const [tab, setTab] = useState<Tab>(Route.useSearch().tab ?? "friends");
  const [removing, setRemoving] = useState<{ id: string; name: string } | null>(null);
  const qc = useQueryClient();
  const navigate = useNavigate();

  const fetchProfile = useServerFn(getMyProfile);
  const fetchFriendships = useServerFn(listFriendships);
  const doSend = useServerFn(sendFriendRequest);
  const doRespond = useServerFn(respondToFriendRequest);
  const doRemove = useServerFn(removeFriendship);
  const doSearch = useServerFn(searchUsers);
  const doOpenConv = useServerFn(openDirectConversation);

  const openChat = useMutation({
    mutationFn: (friend_id: string) => doOpenConv({ data: { friend_id } }),
    onSuccess: ({ conversation_id }) =>
      navigate({ to: "/chats/$conversationId", params: { conversationId: conversation_id } }),
    onError: (e) => toast.error(e instanceof Error ? e.message : "Failed to open chat"),
  });

  const me = useQuery({ queryKey: ["me"], queryFn: () => fetchProfile() });
  const friends = useQuery({ queryKey: ["friendships"], queryFn: () => fetchFriendships() });

  const [q, setQ] = useState("");
  const [results, setResults] = useState<Array<{ id: string; username: string | null; display_name: string | null; avatar_url?: string | null }>>([]);
  const [searching, setSearching] = useState(false);

  useEffect(() => {
    if (tab !== "find") return;
    if (q.trim().length < 2) { setResults([]); return; }
    const t = setTimeout(async () => {
      setSearching(true);
      try {
        const rows = await doSearch({ data: { query: q.trim() } });
        setResults(rows);
      } catch {
        setResults([]);
      } finally {
        setSearching(false);
      }
    }, 250);
    return () => clearTimeout(t);
  }, [q, tab, doSearch]);

  const send = useMutation({
    mutationFn: (addressee_id: string) => doSend({ data: { addressee_id } }),
    onSuccess: () => {
      toast.success("Request sent");
      qc.invalidateQueries({ queryKey: ["friendships"] });
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Failed"),
  });

  const respond = useMutation({
    mutationFn: (vars: { friendship_id: string; action: "accept" | "decline" | "block" }) =>
      doRespond({ data: vars }),
    onSuccess: (_d, vars) => {
      toast.success(vars.action === "accept" ? "You're friends" : "Request declined");
      qc.invalidateQueries({ queryKey: ["friendships"] });
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Could not answer that request"),
  });

  const remove = useMutation({
    mutationFn: (friendship_id: string) => doRemove({ data: { friendship_id } }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["friendships"] }),
    onError: (e) => toast.error(e instanceof Error ? e.message : "Could not remove"),
  });

  const meId = me.data?.id;
  const all = friends.data?.friendships ?? [];
  const profiles = friends.data?.profiles ?? {};
  const friendshipWith = new Map(
    all.map((f) => [f.requester_id === meId ? f.addressee_id : f.requester_id, f.status] as const),
  );

  const accepted = all.filter((f) => f.status === "accepted");
  const incoming = all.filter((f) => f.status === "pending" && f.addressee_id === meId);
  const outgoing = all.filter((f) => f.status === "pending" && f.requester_id === meId);

  return (
    <AppShell>
      <PageFrame title="People">

        <div role="tablist" className="flex border-b border-border">
          {(["friends", "requests", "find"] as Tab[]).map((t) => (
            <button
              key={t}
              role="tab"
              aria-selected={tab === t}
              onClick={() => setTab(t)}
              className={[
                "h-12 flex-1 border-b-[3px] text-[15px] font-medium capitalize transition-colors",
                tab === t ? "border-primary text-primary" : "border-transparent text-muted-foreground hover:text-foreground",
              ].join(" ")}
            >
              {t}
              {t === "requests" && incoming.length > 0 && (
                <span className="ml-2 inline-grid h-5 min-w-5 place-items-center rounded-full bg-primary px-1.5 text-xs text-primary-foreground">
                  {incoming.length}
                </span>
              )}
            </button>
          ))}
        </div>

        <div className="mt-3">
          {tab === "friends" && (
            <LoadState query={friends}>
              {accepted.length === 0 ? (
                <Empty text="No friends yet. Head to Find to add someone." />
              ) : (
                <ul>
                  {accepted.map((f) => {
                    const otherId = f.requester_id === meId ? f.addressee_id : f.requester_id;
                    const other = profiles[otherId];
                    return (
                      <Row key={f.id} avatarUrl={other?.avatar_url} name={other?.display_name ?? other?.username ?? "Ghost"} sub={other?.username ? "@" + other.username : ""}>
                        <IconButton tone="accent"
                          onClick={() => openChat.mutate(otherId)}
                          label={`Message ${other?.display_name ?? other?.username ?? "friend"}`}
                        >
                          <MessageCircle className="h-5 w-5" />
                        </IconButton>
                        <Button size="sm" variant="quiet"
                          onClick={() => setRemoving({ id: f.id, name: other?.display_name ?? other?.username ?? "this friend" })}
                          >
                          Remove
                        </Button>
                      </Row>
                    );
                  })}
                </ul>
              )}
            </LoadState>
          )}

          {tab === "requests" && (
            <LoadState query={friends}>
            <div className="grid gap-4">
              <section>
                <h2 className="mb-1 px-3 text-sm font-medium text-muted-foreground">Incoming</h2>
                {incoming.length === 0 ? <Empty text="No incoming requests." /> : (
                  <ul>
                    {incoming.map((f) => {
                      const other = profiles[f.requester_id];
                      return (
                        <Row key={f.id} avatarUrl={other?.avatar_url} name={other?.display_name ?? other?.username ?? "Ghost"} sub={other?.username ? "@" + other.username : ""}>
                          <Button size="sm"
                            onClick={() => respond.mutate({ friendship_id: f.id, action: "accept" })}
                          >
                            Accept
                          </Button>
                          <Button size="sm" variant="quiet"
                            onClick={() => respond.mutate({ friendship_id: f.id, action: "decline" })}
                          >
                            Decline
                          </Button>
                        </Row>
                      );
                    })}
                  </ul>
                )}
              </section>
              <section>
                <h2 className="mb-1 px-3 text-sm font-medium text-muted-foreground">Sent</h2>
                {outgoing.length === 0 ? <Empty text="No pending sent requests." /> : (
                  <ul>
                    {outgoing.map((f) => {
                      const other = profiles[f.addressee_id];
                      return (
                        <Row key={f.id} avatarUrl={other?.avatar_url} name={other?.display_name ?? other?.username ?? "Ghost"} sub={other?.username ? "@" + other.username : ""}>
                          <Button size="sm" variant="quiet"
                            onClick={() => remove.mutate(f.id)}
                          >
                            Cancel
                          </Button>
                        </Row>
                      );
                    })}
                  </ul>
                )}
              </section>
            </div>
            </LoadState>
          )}

          {tab === "find" && (
            <div>
              <SearchField autoFocus value={q} onChange={setQ} placeholder="Search by name or username" hint={searching ? "Searching" : undefined} />

              <ul className="mt-4 grid gap-2">
                {results.map((u) => (
                  <Row key={u.id} avatarUrl={u.avatar_url} name={u.display_name ?? u.username ?? "Ghost"} sub={u.username ? "@" + u.username : ""}>
                    {["accepted", "pending"].includes(friendshipWith.get(u.id) ?? "") ? (
                      <span className="text-sm text-muted-foreground">
                        {friendshipWith.get(u.id) === "accepted" ? "Friends" : "Pending"}
                      </span>
                    ) : (
                      <Button size="sm"
                        onClick={() => send.mutate(u.id)}
                          >
                        Add
                      </Button>
                    )}
                  </Row>
                ))}
                {q.trim().length >= 2 && !searching && results.length === 0 && (
                  <Empty text="No one matched that." />
                )}
              </ul>
            </div>
          )}
        </div>
      </PageFrame>
      {removing && (
        <ConfirmDialog
          title={`Remove ${removing.name}?`}
          body="You'll need to send a new friend request to chat again."
          action="Remove"
          onCancel={() => setRemoving(null)}
          onConfirm={() => {
            remove.mutate(removing.id);
            setRemoving(null);
          }}
        />
      )}
    </AppShell>
  );
}

function Row({
  name,
  sub,
  avatarUrl,
  children,
}: {
  name: string;
  sub?: string;
  avatarUrl?: string | null;
  children?: React.ReactNode;
}) {
  return (
    <li className="flex items-center gap-3 rounded-xl px-3 py-2.5 hover:bg-surface-2/60">
      <UserAvatar avatarUrl={avatarUrl} name={name} size="h-12 w-12" />
      <div className="min-w-0 flex-1">
        <p className="truncate text-base font-medium">{name}</p>
        {sub && <p className="truncate text-sm text-muted-foreground">{sub}</p>}
      </div>
      <div className="flex items-center gap-1">{children}</div>
    </li>
  );
}

function Empty({ text }: { text: string }) {
  return <p className="px-4 py-10 text-center text-sm text-muted-foreground">{text}</p>;
}
