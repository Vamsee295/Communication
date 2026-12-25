import { useEffect, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import type { StagedFile } from "@/components/chat/media-preview-bar";
import type { Say } from "@/components/chat/conversation/use-notice";
import { supabase } from "@/integrations/supabase/client";
import { confirmAttachmentUpload, startAttachmentUpload } from "@/lib/chat.functions";
import { readyToUpload, sendAttachmentMessage } from "@/lib/sealed-messages";
import { myPreferences } from "@/lib/my-preferences";
import { PIECE_BYTES } from "@/lib/file-pieces";
import { optimizeImageBeforeUpload } from "@/lib/image-optimizer";

const MAX_BYTES = 10 * 1024 * 1024;

/** Files waiting to be sent, and sending them. */
export function useUploads({ conversationId, say }: { conversationId: string; say: Say }) {
  const qc = useQueryClient();
  const start = useServerFn(startAttachmentUpload);
  const confirm = useServerFn(confirmAttachmentUpload);
  const sendMessage = useServerFn(sendAttachmentMessage);
  const [files, setFiles] = useState<StagedFile[]>([]);
  const [caption, setCaption] = useState("");
  const [sending, setSending] = useState(false);

  const add = async (chosen: File[]) => {
    const ready: StagedFile[] = [];
    for (const f of chosen) {
      if (f.size > MAX_BYTES) {
        say(`File too large: ${f.name} (Max 10 MB)`);
        continue;
      }
      const file = f.type.startsWith("image/") && !myPreferences().original_photos ? await optimizeImageBeforeUpload(f) : f;
      ready.push({ id: crypto.randomUUID(), file, progress: 0 });
    }
    setFiles((prev) => [...prev, ...ready]);
  };

  const update = (id: string, patch: Partial<StagedFile>) =>
    setFiles((prev) => prev.map((f) => (f.id === id ? { ...f, ...patch } : f)));

  const upload = async ({ id, file: chosen }: StagedFile): Promise<string> => {
    const { file, kind, keep } = await readyToUpload(conversationId, chosen);
    const type = file.type || "application/octet-stream";
    const { attachment, upload_url } = await start({
      data: { conversation_id: conversationId, filename: file.name, mime_type: type, file_size: file.size, kind },
    });
    keep(attachment.id);
    update(id, { progress: 0.1 });

    // "neon": our own server keeps the file. Otherwise it's a one-time link to object storage.
    const ours = upload_url === "neon";
    const put = async (url: string, body: Blob, headers: Record<string, string>) => {
      const res = await fetch(url, { method: "PUT", body, headers });
      if (!res.ok) throw new Error(`Upload failed: ${res.status}`);
    };
    if (ours) {
      const token = (await supabase.auth.getSession()).data.session?.access_token;
      for (let from = 0; from < file.size; from += PIECE_BYTES) {
        const piece = file.slice(from, from + PIECE_BYTES);
        await put(`/api/attachments/${attachment.id}?from=${from}`, piece, token ? { Authorization: `Bearer ${token}` } : {});
        update(id, { progress: 0.1 + 0.8 * ((from + piece.size) / file.size) });
      }
    } else {
      await put(upload_url, file, { "Content-Type": type });
    }
    update(id, { progress: 0.9 });

    await confirm({ data: { attachment_id: attachment.id } });
    update(id, { progress: 1, attachmentId: attachment.id });
    return attachment.id;
  };

  const send = async () => {
    if (files.length === 0 || sending) return;
    setSending(true);
    try {
      const sent: string[] = [];
      for (const f of files) {
        try {
          sent.push(await upload(f));
        } catch (err) {
          update(f.id, { error: "Upload failed" });
          console.error("[Ghostline] Attachment upload error:", err);
        }
      }
      if (sent.length === 0) {
        say("Upload failed — please try again");
        return;
      }
      await sendMessage({ data: { conversation_id: conversationId, body: caption.trim(), attachment_ids: sent } });
      qc.invalidateQueries({ queryKey: ["messages", conversationId] });
      // Whatever failed stays, ready to send again.
      setFiles((prev) => prev.filter((f) => f.error));
      setCaption("");
      if (sent.length < files.length) say(`${files.length - sent.length} not sent. Try again.`);
    } catch (err) {
      console.error("[Ghostline] sendAttachmentMessage error:", err);
      say("Failed to send — please try again");
    } finally {
      setSending(false);
    }
  };

  // A finished voice note goes out by itself.
  useEffect(() => {
    const [only] = files;
    if (files.length === 1 && only.file.name.startsWith("voice_") && only.progress === 0 && !sending) void send();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [files]);

  return {
    files,
    add,
    remove: (id: string) => setFiles((prev) => prev.filter((f) => f.id !== id)),
    clear: () => {
      setFiles([]);
      setCaption("");
    },
    addVoice: (file: File) => setFiles([{ id: crypto.randomUUID(), file, progress: 0 }]),
    caption,
    setCaption,
    sending,
    send,
  };
}

export type Uploads = ReturnType<typeof useUploads>;
