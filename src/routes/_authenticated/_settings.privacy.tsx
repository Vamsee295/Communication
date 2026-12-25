import { createFileRoute } from "@tanstack/react-router";
import { ShieldBan } from "lucide-react";
import { PageFrame } from "@/components/app-shell";
import { Choice, Group, SaveStatus, Toggle } from "@/components/settings/controls";
import { Row } from "@/components/ui/row";

export const Route = createFileRoute("/_authenticated/_settings/privacy")({
  head: () => ({ meta: [{ title: "Privacy · Ghostline" }] }),
  component: PrivacyPage,
});

const AUDIENCE = [
  ["everyone", "People I chat with"],
  ["friends", "Friends"],
  ["nobody", "Nobody"],
] as const;

function PrivacyPage() {
  return (
    <PageFrame title="Privacy" back="/settings" actions={<SaveStatus />}>
      <Group title="What people see" hint="Blocked people never see any of this.">
        <Choice name="online_visibility" label="Online status" hint="Hiding it hides your last seen too" options={AUDIENCE} />
        <Choice name="last_seen_visibility" label="Last seen" options={AUDIENCE} />
        <Toggle name="read_receipts" label="Read receipts" hint="Off: nobody learns that you've read their messages. They still see them arrive." />
        <Toggle name="typing_indicator" label="Typing" hint="Show others when you're writing" />
      </Group>
      <Group title="Who can reach you">
        <Toggle name="searchable" label="Show me in search" hint="Off: only friends can find you" />
        <Choice
          name="requests_from"
          label="Friend requests"
          options={[
            ["everyone", "Everyone"],
            ["friends_of_friends", "Friends of friends"],
            ["nobody", "Nobody"],
          ]}
        />
        <Choice
          name="messages_from"
          label="Messages"
          hint="A new chat always needs a friendship. This is about chats you already have."
          options={[
            ["everyone", "Anyone I have a chat with"],
            ["friends", "Friends only"],
          ]}
        />
        <Choice name="calls_from" label="Calls" options={AUDIENCE} />
      </Group>
      <div className="-mx-3 mt-6">
        <Row to="/blocked" icon={ShieldBan} label="Blocked contacts" hint="See and unblock them" />
      </div>
    </PageFrame>
  );
}
