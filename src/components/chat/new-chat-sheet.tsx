import { useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { ArrowLeft, Check, UserPlus, UsersRound } from "lucide-react";
import { toast } from "sonner";
import { Empty } from "@/components/empty";
import { LoadState } from "@/components/load-state";
import { Button, IconButton } from "@/components/ui/button";
import { Dialog, DialogHeader } from "@/components/ui/dialog";
import { Field, SearchField } from "@/components/ui/field";
import { Row } from "@/components/ui/row";
import { UserAvatar } from "@/components/user-avatar";
import { createGroupConversation, openDirectConversation } from "@/lib/chat.functions";
import { listFriendships } from "@/lib/friendships.functions";
import { getMyProfile } from "@/lib/profile.functions";

/** Start a chat: pick a friend, make a group, or go and find someone. */
export function NewChatSheet({ onClose }: { onClose: () => void }) {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const fetchProfile = useServerFn(getMyProfile);
  const fetchFriendships = useServerFn(listFriendships);
  const openDirect = useServerFn(openDirectConversation);
  const createGroup = useServerFn(createGroupConversation);

  const [group, setGroup] = useState(false);
  const [title, setTitle] = useState("");
  const [q, setQ] = useState("");
  const [picked, setPicked] = useState<Set<string>>(new Set());

  const me = useQuery({ queryKey: ["me"], queryFn: () => fetchProfile() });
  const friendships = useQuery({ queryKey: ["friendships"], queryFn: () => fetchFriendships() });
  const meId = me.data?.id;
  const friends = (friendships.data?.friendships ?? [])
    .filter((f) => f.status === "accepted")
    .map((f) => {
      const id = f.requester_id === meId ? f.addressee_id : f.requester_id;
      const p = friendships.data?.profiles[id];
      return { id, name: p?.display_name ?? p?.username ?? "Ghost", username: p?.username, photo: p?.avatar_url };
    })
    .sort((a, b) => a.name.localeCompare(b.name));
  const needle = q.trim().toLowerCase();
  const shown = friends.filter((f) => f.name.toLowerCase().includes(needle) || f.username?.toLowerCase().includes(needle));

  const start = useMutation({
    mutationFn: (friendId?: string) =>
      friendId
        ? openDirect({ data: { friend_id: friendId } })
        : createGroup({ data: { title: title.trim(), member_ids: [...picked] } }),
    onSuccess: ({ conversation_id }) => {
      qc.invalidateQueries({ queryKey: ["conversations"] });
      onClose();
      void navigate({ to: "/chats/$conversationId", params: { conversationId: conversation_id } });
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Couldn't start that chat"),
  });

  const toggle = (id: string) =>
    setPicked((prev) => {
      const next = new Set(prev);
      if (!next.delete(id)) next.add(id);
      return next;
    });

  return (
    <Dialog onClose={onClose} className="h-[85dvh] sm:h-[600px]">
      <div className="flex shrink-0 items-center">
        {group && (
          <IconButton label="Back" className="-mr-4 ml-2 mt-2" onClick={() => setGroup(false)}>
            <ArrowLeft className="h-5 w-5" />
          </IconButton>
        )}
        <div className="min-w-0 flex-1">
          <DialogHeader title={group ? "New group" : "New chat"} onClose={onClose} />
        </div>
      </div>

      <div className="shrink-0 px-4 pb-2">
        {group && (
          <div className="mb-3">
            <Field id="group-name" label="Group name" value={title} maxLength={100} onChange={(e) => setTitle(e.target.value)} />
          </div>
        )}
        {friends.length > 0 && <SearchField value={q} onChange={setQ} placeholder="Search friends" />}
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-2 pb-3">
        {!group && !needle && (
          <>
            <Row icon={UsersRound} label="New group" onClick={() => setGroup(true)} />
            <Row
              icon={UserPlus}
              label="Find people"
              hint="Add someone by their username"
              onClick={() => {
                onClose();
                void navigate({ to: "/contacts", search: { tab: "find" } });
              }}
            />
          </>
        )}
        <LoadState query={me.data ? friendships : me}>
          {shown.length === 0 ? (
            needle ? (
              <Empty title={`No friends match "${q.trim()}"`} />
            ) : (
              <Empty title="No friends yet">Find people to add your first.</Empty>
            )
          ) : (
            <ul aria-label="Friends">
              {shown.map((f) => {
                const on = picked.has(f.id);
                return (
                  <li key={f.id}>
                    <button
                      type="button"
                      aria-pressed={group ? on : undefined}
                      disabled={start.isPending}
                      onClick={() => (group ? toggle(f.id) : start.mutate(f.id))}
                      className="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left hover:bg-foreground/5"
                    >
                      <UserAvatar avatarUrl={f.photo} name={f.name} />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-base">{f.name}</span>
                        {f.username && <span className="block truncate text-sm text-muted-foreground">@{f.username}</span>}
                      </span>
                      {group && (
                        <span
                          className={`grid h-6 w-6 shrink-0 place-items-center rounded-full border ${
                            on ? "border-primary bg-primary text-primary-foreground" : "border-input"
                          }`}
                        >
                          {on && <Check className="h-4 w-4" aria-hidden />}
                        </span>
                      )}
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </LoadState>
      </div>

      {group && (
        <div className="shrink-0 px-4 pb-4 pt-2">
          <Button
            size="lg"
            className="w-full"
            disabled={!title.trim() || picked.size === 0 || start.isPending}
            onClick={() => start.mutate(undefined)}
          >
            {start.isPending ? "Creating…" : picked.size > 0 ? `Create group with ${picked.size}` : "Create group"}
          </Button>
        </div>
      )}
    </Dialog>
  );
}
