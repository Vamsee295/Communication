import { createFileRoute } from "@tanstack/react-router";
import { GhostMark, PageFrame } from "@/components/app-shell";
import { Group, Line } from "@/components/settings/controls";
import { useMyEncryption } from "@/hooks/use-my-encryption";
import { usePreference } from "@/lib/my-preferences";

export const Route = createFileRoute("/_authenticated/_settings/about")({
  head: () => ({ meta: [{ title: "Help and about · Ghostline" }] }),
  component: AboutPage,
});

function AboutPage() {
  const enterSends = usePreference("enter_sends");
  const { data: encryption } = useMyEncryption();
  const shortcuts = [
    ["Ctrl K", "Search chats and commands"],
    ["Ctrl N", "Find people"],
    ["Ctrl Shift F", "Search in the open chat"],
    [enterSends ? "Enter" : "Ctrl Enter", "Send a message"],
    [enterSends ? "Shift Enter" : "Enter", "New line in a message"],
  ];
  return (
    <PageFrame title="Help and about" back="/settings">
      <div className="mt-4 flex items-center gap-4">
        <GhostMark className="h-12 w-12" />
        <div>
          <p className="text-lg font-semibold">Ghostline</p>
          <p className="text-sm text-muted-foreground">Version 1.0, in English</p>
        </div>
      </div>
      <Group title="How your chats are protected">
        <Line
          label="Messages and files"
          hint={
            encryption?.on
              ? "End-to-end encrypted once everyone in a chat has an up-to-date device. Our server can't read them, but it sees who writes to whom, and when."
              : "Encrypted on the way to our server, and only people in the chat can open them. The server itself could read them: end-to-end encryption isn't switched on yet."
          }
        />
        <Line label="Calls" hint="Encrypted, directly between devices when possible, and never recorded." />
      </Group>
      <div className="hidden lg:block">
        <Group title="Keyboard shortcuts">
          {shortcuts.map(([keys, what]) => (
            <Line key={what} label={what}>
              <kbd className="shrink-0 rounded-md border border-border bg-foreground/5 px-2 py-0.5 font-sans text-sm text-muted-foreground">{keys}</kbd>
            </Line>
          ))}
        </Group>
      </div>
    </PageFrame>
  );
}
