import { useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import {
  blockContact,
  clearConversationHistory,
  deleteConversation,
  leaveConversation,
  setConversationFlags,
} from "@/lib/chat.functions";

/** Actions on the chat as a whole: mute, archive, clear, delete, block, leave. */
export function useChatActions(conversationId: string, isGroup: boolean) {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const setFlags = useServerFn(setConversationFlags);
  const clear = useServerFn(clearConversationHistory);
  const remove = useServerFn(deleteConversation);
  const block = useServerFn(blockContact);
  const leave = useServerFn(leaveConversation);
  const noun = isGroup ? "Group" : "Chat";

  const run = async (action: () => Promise<unknown>, done: string, failed: string, exit = false) => {
    try {
      await action();
      qc.invalidateQueries({ queryKey: ["conversations"] });
      if (exit) navigate({ to: "/chats" });
      else qc.invalidateQueries({ queryKey: ["conversation", conversationId] });
      toast.success(done);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : failed);
    }
  };
  const data = { conversation_id: conversationId };

  return {
    mute: (muted: boolean) =>
      run(
        () => setFlags({ data: { ...data, muted } }),
        muted ? "Notifications muted" : "Notifications unmuted",
        "Failed to update notification settings",
      ),
    archive: (archived: boolean) =>
      run(
        () => setFlags({ data: { ...data, archived } }),
        `${noun} ${archived ? "archived" : "unarchived"}`,
        "Failed to update conversation",
        archived,
      ),
    clear: () =>
      run(
        async () => {
          await clear({ data });
          qc.setQueryData(["messages", conversationId], []);
          for (const key of ["messages", "pins", "stars-in-conv", "reactions"]) {
            qc.invalidateQueries({ queryKey: [key, conversationId] });
          }
        },
        "Chat history cleared",
        "Failed to clear chat history",
      ),
    delete: () => run(() => remove({ data }), "Chat deleted", "Failed to delete conversation", true),
    block: (userId: string | undefined) =>
      userId && run(() => block({ data: { user_id: userId } }), "Contact blocked", "Failed to block user", true),
    leave: () => run(() => leave({ data }), "Left group", "Failed to leave group", true),
  };
}
