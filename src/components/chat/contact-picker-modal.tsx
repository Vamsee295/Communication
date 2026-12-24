import { DialogHeader } from "@/components/ui/dialog";
import { SearchField } from "@/components/ui/field";
import { UserAvatar } from "@/components/user-avatar";
import { Dialog } from "@/components/ui/dialog";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { User, Loader2 } from "lucide-react";
import { listFriendships } from "@/lib/friendships.functions";
import { getMyProfile } from "@/lib/profile.functions";

interface ContactPickerModalProps {
  onClose: () => void;
  onSendContact: (contact: { userId: string; displayName: string; username: string }) => void;
}

export function ContactPickerModal({ onClose, onSendContact }: ContactPickerModalProps) {
  const fetchFriends = useServerFn(listFriendships);
  const fetchMe = useServerFn(getMyProfile);
  const [search, setSearch] = useState("");

  const me = useQuery({
    queryKey: ["me"],
    queryFn: () => fetchMe(),
  });

  const friends = useQuery({
    queryKey: ["friendships"],
    queryFn: () => fetchFriends(),
  });

  const meId = me.data?.id;
  const allFriendships = friends.data?.friendships ?? [];
  const profiles = friends.data?.profiles ?? {};

  const acceptedContacts = allFriendships
    .filter((f) => f.status === "accepted")
    .map((f) => {
      const friendId = f.requester_id === meId ? f.addressee_id : f.requester_id;
      const p = profiles[friendId];
      return {
        userId: friendId,
        displayName: p?.display_name || p?.username || "Friend",
        username: p?.username || "user",
      };
    });

  const filteredContacts = acceptedContacts.filter((c) => {
    const q = search.toLowerCase();
    return (
      c.displayName.toLowerCase().includes(q) ||
      c.username.toLowerCase().includes(q)
    );
  });

  return (
    <Dialog onClose={onClose} layout="sheet">
        <DialogHeader title="Share a contact" onClose={onClose} />
        <SearchField className="mx-5 mb-2" value={search} onChange={setSearch} placeholder="Search friends" />

        {/* Contact List */}
        <div className="max-h-72 overflow-y-auto p-2">
          {friends.isLoading || me.isLoading ? (
            <div className="flex h-32 items-center justify-center">
              <Loader2 className="h-5 w-5 animate-spin text-primary" />
            </div>
          ) : filteredContacts.length === 0 ? (
            <div className="flex h-32 flex-col items-center justify-center text-center p-4 text-xs text-muted-foreground">
              <User className="h-8 w-8 text-muted-foreground/40 mb-1" />
              <p>No contacts found</p>
            </div>
          ) : (
            <div className="flex flex-col gap-1">
              {filteredContacts.map((c) => {
                return (
                  <button
                    key={c.userId}
                    type="button"
                    onClick={() => {
                      onSendContact({
                        userId: c.userId,
                        displayName: c.displayName,
                        username: c.username,
                      });
                      onClose();
                    }}
                    className="flex items-center justify-between gap-3 rounded-2xl p-2.5 text-left transition hover:bg-muted/60 active:scale-[0.99] cursor-pointer"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <UserAvatar name={c.displayName} />
                      <div className="flex flex-col min-w-0">
                        <span className="truncate text-[15px] font-medium">
                          {c.displayName}
                        </span>
                        <span className="truncate text-sm text-muted-foreground">
                          @{c.username}
                        </span>
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </Dialog>
  );
}

export function parseContactMessage(body: string): { userId: string; displayName: string; username: string } | null {
  if (!body.startsWith("ghostline:contact:")) return null;
  const parts = body.split(":");
  if (parts.length < 5) return null;
  return {
    userId: parts[2],
    displayName: parts[3],
    username: parts[4],
  };
}

export function formatContactPayload(contact: { userId: string; displayName: string; username: string }): string {
  return `ghostline:contact:${contact.userId}:${contact.displayName}:${contact.username}`;
}
