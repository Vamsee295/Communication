import { createFileRoute } from "@tanstack/react-router";
import { BellOff } from "lucide-react";
import { PageFrame } from "@/components/app-shell";
import { Choice, Group, Line, SaveStatus, Toggle } from "@/components/settings/controls";
import { WebPushToggle } from "@/components/settings/web-push-toggle";
import { Row } from "@/components/ui/row";
import { Switch } from "@/components/ui/switch";
import { choose, usePreferences } from "@/lib/my-preferences";

export const Route = createFileRoute("/_authenticated/_settings/notifications")({
  head: () => ({ meta: [{ title: "Notifications · Ghostline" }] }),
  component: NotificationsPage,
});

const asTime = (m: number) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;

function NotificationsPage() {
  const prefs = usePreferences();
  const example = { full: ["Alex", "Hey, are you coming tomorrow?"], sender: ["Alex", "New message in Ghostline"], none: ["Ghostline", "New message"] }[prefs.notify_preview];
  const time = (name: "quiet_from" | "quiet_to", label: string) => (
    <Line label={label} htmlFor={name}>
      <input
        id={name}
        type="time"
        value={asTime(prefs[name])}
        onChange={(e) => {
          const [h, m] = e.target.value.split(":").map(Number);
          if (e.target.value) void choose({ [name]: h * 60 + m, time_zone: Intl.DateTimeFormat().resolvedOptions().timeZone });
        }}
        className="h-10 rounded-full border border-border bg-background px-4 text-base"
      />
    </Line>
  );
  return (
    <PageFrame title="Notifications" back="/settings" actions={<SaveStatus />}>
      <Group>
        <WebPushToggle />
      </Group>
      <Group title="Tell me about">
        <Toggle name="notify_messages" label="Messages" />
        <Toggle name="notify_groups" label="Group messages" />
        <Toggle name="notify_requests" label="Friend requests" />
        <Toggle name="notify_reactions" label="Reactions to my messages" />
      </Group>
      <Group title="How they look and sound">
        <Choice
          name="notify_preview"
          label="Show"
          hint="Text from end-to-end encrypted chats is never included"
          options={[
            ["full", "Name and message"],
            ["sender", "Name only"],
            ["none", "Nothing"],
          ]}
        />
        <div aria-label="Example notification" role="img" className="py-4">
          <div className="flex max-w-sm items-center gap-3 rounded-2xl bg-foreground/5 px-4 py-3">
            <img src="/icon-192.png" alt="" className="h-9 w-9 rounded-lg" />
            <span className="min-w-0">
              <span className="block text-sm font-semibold">{example[0]}</span>
              <span className="block truncate text-sm text-muted-foreground">{example[1]}</span>
            </span>
          </div>
        </div>
        <Toggle name="notify_sound" label="Sound and vibration" hint="Your device's own settings come first" />
        <Toggle name="call_sound" label="Ringtone for calls" hint="While Ghostline is open" />
      </Group>
      <Group title="Quiet hours" hint="No notifications in this time. Messages still arrive, and calls still ring while the app is open.">
        <Line label="Quiet hours">
          <Switch label="Quiet hours" checked={prefs.quiet_hours} onChange={(on) => void choose({ quiet_hours: on, time_zone: Intl.DateTimeFormat().resolvedOptions().timeZone })} />
        </Line>
        {prefs.quiet_hours && time("quiet_from", "From")}
        {prefs.quiet_hours && time("quiet_to", "Until")}
      </Group>
      <div className="-mx-3 mt-6">
        <Row to="/muted" icon={BellOff} label="Muted chats" hint="Chats that never alert you" />
      </div>
    </PageFrame>
  );
}
