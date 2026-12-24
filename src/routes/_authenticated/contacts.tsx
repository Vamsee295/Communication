import { Button, IconButton } from "@/components/ui/button";
import { SearchField } from "@/components/ui/field";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { MessageCircle } from "lucide-react";
import { toast } from "sonner";
import { Empty } from "@/components/empty";
import { LoadState } from "@/components/load-state";
import { AppShell, NothingSelected, PageFrame, TwoPanels } from "@/components/app-shell";
import { PersonPanel, personName, type Person } from "@/components/person-panel";
import { UserAvatar } from "@/components/user-avatar";
import { useIsDesktop } from "@/hooks/use-is-desktop";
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
  const [open, setOpen] = useState<Person | null>(null);
  const desktop = useIsDesktop();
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

  /** Desktop opens people beside the list; phones have no room, so rows keep all their buttons. */
  const opens = (p: Person | undefined) =>
    desktop && p ? { onOpen: () => setOpen(p), current: open?.id === p.id } : {};

  const list = (
      <PageFrame title="People">

        <div role="tablist" className="flex border-b border-border">
          {(["friends", "requests", "find"] as Tab[]).map((t) => (
            <button
              key={t}
              role="tab"
              aria-selected={tab === t}
              onClick={() => setTab(t)}
              className={[
                "h-12 flex-1 border-b-[3px] text-base font-medium capitalize transition-colors",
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
                <Empty title="No friends yet" action={<Button onClick={() => setTab("find")}>Find people</Button>} />
              ) : (
                <ul>
                  {accepted.map((f) => {
                    const otherId = f.requester_id === meId ? f.addressee_id : f.requester_id;
                    const other = profiles[otherId];
                    return (
                      <Row key={f.id} {...opens(other)} avatarUrl={other?.avatar_url} name={other?.display_name ?? other?.username ?? "Ghost"} sub={other?.username ? "@" + other.username : ""}>
                        <IconButton tone="accent"
                          onClick={() => openChat.mutate(otherId)}
                          label={`Message ${other?.display_name ?? other?.username ?? "friend"}`}
                        >
                          <MessageCircle className="h-5 w-5" />
                        </IconButton>
                        <Button size="sm" variant="quiet" className="lg:hidden"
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
                {incoming.length === 0 ? <Empty title="No new requests" /> : (
                  <ul>
                    {incoming.map((f) => {
                      const other = profiles[f.requester_id];
                      return (
                        <Row key={f.id} {...opens(other)} avatarUrl={other?.avatar_url} name={other?.display_name ?? other?.username ?? "Ghost"} sub={other?.username ? "@" + other.username : ""}>
                          <Button size="sm"
                            onClick={() => respond.mutate({ friendship_id: f.id, action: "accept" })}
                          >
                            Accept
                          </Button>
                          <Button size="sm" variant="quiet" className="lg:hidden"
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
                {outgoing.length === 0 ? <Empty title="No requests waiting for an answer" /> : (
                  <ul>
                    {outgoing.map((f) => {
                      const other = profiles[f.addressee_id];
                      return (
                        <Row key={f.id} {...opens(other)} avatarUrl={other?.avatar_url} name={other?.display_name ?? other?.username ?? "Ghost"} sub={other?.username ? "@" + other.username : ""}>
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
                  <Row key={u.id} {...opens(u)} avatarUrl={u.avatar_url} name={u.display_name ?? u.username ?? "Ghost"} sub={u.username ? "@" + u.username : ""}>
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
                  <Empty title={`No one matches "${q.trim()}"`} />
                )}
              </ul>
            </div>
          )}
        </div>
      </PageFrame>
  );

  const link = open && all.find((f) => f.requester_id === open.id || f.addressee_id === open.id);
  const detail = open ? (
    <PersonPanel person={open} canReach={link?.status === "accepted"}>
      <div className="mt-8 flex flex-col items-center gap-2">
        {link?.status === "accepted" ? (
          <Button variant="quiet-danger" onClick={() => setRemoving({ id: link.id, name: personName(open) })}>
            Remove friend
          </Button>
        ) : link?.status === "pending" && link.addressee_id === meId ? (
          <>
            <p className="mb-2 text-base text-muted-foreground">Wants to be your friend</p>
            <div className="flex gap-2">
              <Button onClick={() => respond.mutate({ friendship_id: link.id, action: "accept" })}>Accept</Button>
              <Button variant="secondary" onClick={() => respond.mutate({ friendship_id: link.id, action: "decline" })}>
                Decline
              </Button>
            </div>
          </>
        ) : link?.status === "pending" ? (
          <>
            <p className="mb-2 text-base text-muted-foreground">Friend request sent</p>
            <Button variant="secondary" onClick={() => remove.mutate(link.id)}>
              Cancel request
            </Button>
          </>
        ) : !link ? (
          <Button onClick={() => send.mutate(open.id)} disabled={send.isPending}>
            Add friend
          </Button>
        ) : null}
      </div>
    </PersonPanel>
  ) : (
    <NothingSelected title={all.length > 0 ? "Select someone to see their profile" : "Your friends will show up here"} />
  );

  return (
    <AppShell>
      <TwoPanels list={list} detail={detail} detailKey={open?.id} />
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
  onOpen,
  current = false,
  children,
}: {
  name: string;
  sub?: string;
  avatarUrl?: string | null;
  onOpen?: () => void;
  /** Open beside the list. */
  current?: boolean;
  children?: React.ReactNode;
}) {
  const who = (
    <>
      <UserAvatar avatarUrl={avatarUrl} name={name} size="h-12 w-12" />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-base font-medium">{name}</span>
        {sub && <span className="block truncate text-sm text-muted-foreground">{sub}</span>}
      </span>
    </>
  );
  const inside = "flex min-w-0 flex-1 items-center gap-3 py-2.5 pl-3 text-left";
  return (
    <li className={`flex items-center gap-3 rounded-xl pr-3 ${current ? "bg-foreground/10" : "hover:bg-foreground/5"}`}>
      {onOpen ? (
        <button type="button" onClick={onOpen} aria-current={current || undefined} className={inside}>
          {who}
        </button>
      ) : (
        <div className={inside}>{who}</div>
      )}
      <div className="flex items-center gap-1">{children}</div>
    </li>
  );
}
