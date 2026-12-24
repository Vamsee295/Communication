import { createFileRoute, Link } from "@tanstack/react-router";
import { GhostMark } from "@/components/app-shell";

/** /chats with nothing open: the list (from the layout) plus this panel on desktop. */
export const Route = createFileRoute("/_authenticated/chats/")({
  head: () => ({ meta: [{ title: "Chats · Ghostline" }] }),
  component: NoChatSelected,
});

function NoChatSelected() {
  return (
    <section className="hidden flex-1 flex-col items-center justify-center gap-3 bg-background px-10 text-center lg:flex">
      <GhostMark className="h-20 w-20 text-muted-foreground/50" />
      <h2 className="mt-2 text-2xl font-normal text-foreground">Select a chat to start messaging</h2>
      <p className="text-[15px] text-muted-foreground">
        Or{" "}
        <Link to="/contacts" className="font-medium text-primary hover:underline">
          find a friend
        </Link>{" "}
        to start a new one.
      </p>
    </section>
  );
}
