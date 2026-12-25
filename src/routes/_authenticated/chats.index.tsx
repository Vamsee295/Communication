import { createFileRoute, Link } from "@tanstack/react-router";
import { NothingSelected } from "@/components/app-shell";

/** /chats with nothing open: the list (from the layout) plus this panel on desktop. */
export const Route = createFileRoute("/_authenticated/chats/")({
  head: () => ({ meta: [{ title: "Chats · Ghostline" }] }),
  component: NoChatSelected,
});

function NoChatSelected() {
  return (
    <NothingSelected framed title="Select a chat to start messaging">
      Or{" "}
      <Link to="/contacts" search={{ tab: "find" }} className="font-medium text-primary hover:underline">
        find a friend
      </Link>{" "}
      to start a new one.
    </NothingSelected>
  );
}
