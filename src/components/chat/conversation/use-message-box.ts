import { useEffect, useRef, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import type { Messages, ShownMessage } from "@/components/chat/conversation/use-messages";
import type { Attempt, Say } from "@/components/chat/conversation/use-notice";
import { type MessageRow } from "@/lib/chat.functions";
import { editMessage, sendMessage } from "@/lib/sealed-messages";
import { readDraft, saveDraft } from "@/lib/drafts";

/** What's being written: the text and its draft, replying, editing, and sending. */
export function useMessageBox({
  conversationId,
  meId,
  vanishActive,
  sendVanishing,
  tellTyping,
  setOutbox,
  say,
  attempt,
}: {
  conversationId: string;
  meId: string | undefined;
  vanishActive: boolean;
  sendVanishing: (m: MessageRow) => Promise<void>;
  tellTyping: (active?: boolean) => void;
  setOutbox: Messages["setOutbox"];
  say: Say;
  attempt: Attempt;
}) {
  const qc = useQueryClient();
  const doSend = useServerFn(sendMessage);
  const doEdit = useServerFn(editMessage);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const [text, setText] = useState(() => readDraft(conversationId));
  const [replyTo, setReplyTo] = useState<MessageRow | null>(null);
  const [editing, setEditingMessage] = useState<MessageRow | null>(null);
  const refresh = () => qc.invalidateQueries({ queryKey: ["messages", conversationId] });

  useEffect(() => {
    if (!vanishActive && !editing) saveDraft(conversationId, text);
  }, [text, conversationId, vanishActive, editing]);

  // The box grows as you type; start small again once it's empty.
  useEffect(() => {
    if (text === "" && inputRef.current) inputRef.current.style.height = "";
  }, [text]);

  useEffect(() => {
    if (replyTo || editing) inputRef.current?.focus();
  }, [replyTo, editing]);

  const startEditing = (m: MessageRow) => {
    setEditingMessage(m);
    setText(m.body);
  };
  /** Back to whatever was being written before. */
  const stopEditing = () => {
    setEditingMessage(null);
    setText(readDraft(conversationId));
  };

  const send = useMutation({
    mutationFn: async ({ body, parentId }: { body: string; parentId: string | null }) => {
      const id = crypto.randomUUID();
      const message: ShownMessage = {
        id,
        conversation_id: conversationId,
        sender_id: meId!,
        body,
        client_id: id,
        created_at: new Date().toISOString(),
        edited_at: null,
        deleted_at: null,
        reply_to_id: parentId,
        forwarded_from_id: null,
        is_vanish: vanishActive,
      };
      if (vanishActive) {
        await sendVanishing(message).catch((err) => {
          say("Couldn't send that");
          setText((now) => now || body); // it's shown nowhere else
          throw err;
        });
        return;
      }
      // Shown at once, then replaced by the server's copy.
      setOutbox((prev) => [...prev, { ...message, pending: true }]);
      try {
        await doSend({
          data: { conversation_id: conversationId, body, client_id: id, reply_to_id: parentId, is_vanish: false },
        });
        // Only once the server's copy is here, or the message would blink out in between.
        void refresh().then(() => setOutbox((prev) => prev.filter((m) => m.id !== id)));
      } catch (err) {
        setOutbox((prev) => prev.map((m) => (m.id === id ? { ...m, pending: false, failed: true } : m)));
        throw err;
      }
    },
  });

  const saveEdit = useMutation({
    mutationFn: ({ id, body }: { id: string; body: string }) => doEdit({ data: { message_id: id, body } }),
    onSuccess: () => {
      void refresh();
      stopEditing();
    },
    onError: () => say("Couldn't save edit"),
  });

  const submit = () => {
    const body = text.trim();
    if (!body) return;
    if (editing) {
      saveEdit.mutate({ id: editing.id, body });
      return;
    }
    setText("");
    setReplyTo(null);
    tellTyping(false);
    send.mutate({ body, parentId: replyTo?.id ?? null });
  };

  return {
    inputRef,
    text,
    setText,
    replyTo,
    setReplyTo,
    editing,
    startEditing,
    stopEditing,
    busy: send.isPending || saveEdit.isPending,
    submit,
    retry: (m: MessageRow) => {
      setOutbox((prev) => prev.filter((x) => x.id !== m.id));
      send.mutate({ body: m.body, parentId: m.reply_to_id });
    },
    /** Stickers, GIFs, contacts and places: ready-made messages. */
    sendReady: async (body: string, failed: string, done?: string) => {
      await attempt(async () => {
        await doSend({ data: { conversation_id: conversationId, body } });
        if (done) say(done);
      }, failed);
      void refresh();
    },
  };
}

export type MessageBox = ReturnType<typeof useMessageBox>;
