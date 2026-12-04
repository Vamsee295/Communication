import { createFileRoute, Link } from "@tanstack/react-router";

/** /chats with nothing open: the list (from the layout) plus this panel on desktop. */
export const Route = createFileRoute("/_authenticated/chats/")({
  head: () => ({ meta: [{ title: "Chats · Ghostline" }] }),
  component: NoChatSelected,
});

function NoChatSelected() {
  return (
    <section className="hidden flex-1 flex-col items-center justify-center px-10 lg:flex">
      <div className="max-w-sm animate-rise-in text-center">
        <p className="font-hand text-2xl text-muted-foreground">pick someone on the left ←</p>
        <h2 className="font-display-title mt-2 text-6xl text-foreground">
          Your chats,
          <br />
          <span className="clay-block">private.</span>
        </h2>
        <p className="mt-5 text-[14px] leading-relaxed text-muted-foreground">
          Choose a conversation, or find a friend to start a new one.
        </p>
        <Link
          to="/contacts"
          className="ink-btn label-caps mt-7 inline-flex h-11 items-center justify-center bg-primary px-6 text-base text-primary-foreground"
        >
          Start a conversation
        </Link>
      </div>
    </section>
  );
}
