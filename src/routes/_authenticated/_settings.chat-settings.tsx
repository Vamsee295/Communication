import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { toast } from "sonner";
import { PageFrame } from "@/components/app-shell";
import { formatBytes } from "@/components/chat/attachment-renderer";
import { ConfirmDialog } from "@/components/chat/conversation/conversation-dialogs";
import { Choice, Group, Line, SaveStatus, Toggle } from "@/components/settings/controls";
import { Button } from "@/components/ui/button";
import { clearMediaCache, mediaCacheSize } from "@/lib/authenticated-media";

export const Route = createFileRoute("/_authenticated/_settings/chat-settings")({
  head: () => ({ meta: [{ title: "Chats and media · Ghostline" }] }),
  component: ChatSettingsPage,
});

function ChatSettingsPage() {
  const [held, setHeld] = useState(mediaCacheSize);
  const [asking, setAsking] = useState(false);
  return (
    <PageFrame title="Chats and media" back="/settings" actions={<SaveStatus />}>
      <Group title="Chats">
        <Toggle name="enter_sends" label="Enter sends the message" hint="Off: Enter starts a new line, and Ctrl Enter or the button sends" />
        <Toggle name="link_previews" label="Link previews" hint="Off: links stay plain text, and nothing is fetched for them" />
        <Toggle name="list_previews" label="Message text in the chat list" hint="Off: only who wrote, not what" />
        <Toggle name="unread_first" label="Unread chats first" />
      </Group>
      <Group title="Media">
        <Choice
          name="auto_media"
          label="Load by itself"
          hint="The rest waits for a tap. Voice messages always load."
          options={[
            ["all", "Photos and videos"],
            ["photos", "Photos only"],
            ["none", "Nothing"],
          ]}
        />
        <Toggle name="original_photos" label="Send photos in full quality" hint="Slower. The original can also say where and when it was taken." />
        <Line label="Largest file" hint="For everything you send">
          <span className="shrink-0 text-base text-muted-foreground">10 MB</span>
        </Line>
        <Line label="Kept in memory" hint="Photos and files you've opened since starting Ghostline. They're never saved to this device.">
          <span className="flex shrink-0 items-center gap-3 text-base text-muted-foreground">
            {formatBytes(held)}
            <Button size="sm" variant="secondary" disabled={held === 0} onClick={() => setAsking(true)}>
              Clear
            </Button>
          </span>
        </Line>
      </Group>
      {asking && (
        <ConfirmDialog
          title="Clear loaded media?"
          body="This clears photos and files held on this device. Your messages and chats stay as they are, and media loads again when you open it."
          action="Clear"
          danger={false}
          onCancel={() => setAsking(false)}
          onConfirm={() => {
            clearMediaCache();
            setHeld(0);
            setAsking(false);
            toast.success("Cleared");
          }}
        />
      )}
    </PageFrame>
  );
}
