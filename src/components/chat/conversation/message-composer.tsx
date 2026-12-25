import { messagePreview } from "@/lib/message-preview";
import type { MessageBox } from "@/components/chat/conversation/use-message-box";
import type { Say } from "@/components/chat/conversation/use-notice";
import type { Uploads } from "@/components/chat/conversation/use-uploads";
import { Button, IconButton } from "@/components/ui/button";
import { useEffect, useState } from "react";
import { usePreference } from "@/lib/my-preferences";
import { Loader2, Mic, Moon, Pencil, Plus, Reply, Send, Smile, X } from "lucide-react";
import { AttachmentActionMenu } from "@/components/chat/attachment-action-menu";
import { EmojiPickerPopover } from "@/components/chat/emoji-picker-popover";
import { MediaPreviewBar } from "@/components/chat/media-preview-bar";
import { VoiceRecorder } from "@/components/chat/voice-recorder";
import { formatGifPayload } from "@/components/chat/gif-picker";
import { formatStickerPayload } from "@/lib/stickers";

/** The box at the bottom: writing, attaching, recording. State lives in useMessageBox and useUploads. */
export function MessageComposer({
  box,
  uploads,
  vanishActive,
  say,
  onTyping,
  onOpen,
}: {
  box: MessageBox;
  uploads: Uploads;
  vanishActive: boolean;
  say: Say;
  onTyping: () => void;
  onOpen: (panel: "camera" | "contact-picker" | "location-picker" | "theme") => void;
}) {
  const { text, setText, replyTo, editing } = box;
  const enterSends = usePreference("enter_sends");
  const [recording, setRecording] = useState(false);
  const [showAttachMenu, setShowAttachMenu] = useState(false);
  const [showEmojiPicker, setShowEmojiPicker] = useState(false);
  const [isDraggingOver, setIsDraggingOver] = useState(false);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setShowAttachMenu(false);
        setShowEmojiPicker(false);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  return (
    <form
      onSubmit={(e) => { e.preventDefault(); if (uploads.files.length > 0) void uploads.send(); else box.submit(); }}
      onDragOver={(e) => {
        e.preventDefault();
        e.stopPropagation();
        if (e.dataTransfer.types.includes("Files")) setIsDraggingOver(true);
      }}
      onDragLeave={(e) => {
        e.preventDefault();
        e.stopPropagation();
        setIsDraggingOver(false);
      }}
      onDrop={(e) => {
        e.preventDefault();
        e.stopPropagation();
        setIsDraggingOver(false);
        const files = Array.from(e.dataTransfer.files);
        if (files.length > 0) {
          void uploads.add(files);
          say(`${files.length} file${files.length > 1 ? "s" : ""} added`);
        }
      }}
      className="sticky bottom-0 z-20 px-2 pb-[max(0.5rem,var(--safe-bottom,0px))] pt-1 sm:px-4"
    >
      {isDraggingOver && (
        <div className="pointer-events-none absolute inset-x-3 bottom-[max(0.75rem,env(safe-area-inset-bottom))] top-2 z-30 flex items-center justify-center rounded-2xl bg-accent/90 backdrop-blur-sm border-2 border-dashed border-primary animate-fade-in">
          <p className="text-sm font-medium">Drop files to send</p>
        </div>
      )}
      <div className="mx-auto max-w-3xl">
        {!vanishActive && (replyTo || editing) && (
          <div className="mb-1.5 flex items-center gap-3 rounded-xl glass relative border-l-2 border-l-foreground/40 px-3 py-2">
            {editing ? <Pencil className="h-3.5 w-3.5 text-primary" /> : <Reply className="h-3.5 w-3.5 text-primary" />}
            <div className="min-w-0 flex-1">
              <p className="text-sm font-medium text-primary">
                {editing ? "Editing" : "Replying to"}
              </p>
              <p className="truncate text-sm text-muted-foreground">{messagePreview((editing ?? replyTo)?.body ?? "")}</p>
            </div>
            <IconButton size="sm"
              onClick={() => { box.setReplyTo(null); if (editing) box.stopEditing(); }}
              label="Cancel"
            >
              <X className="h-3.5 w-3.5" />
            </IconButton>
          </div>
        )}
        {/* Staged media preview bar */}
        {uploads.files.length > 0 && (
          <MediaPreviewBar
            stagedFiles={uploads.files}
            caption={uploads.caption}
            onCaptionChange={uploads.setCaption}
            onRemove={uploads.remove}
            onCancel={uploads.clear}
            onSend={uploads.send}
            onAddFiles={(files) => void uploads.add(files)}
            isSending={uploads.sending}
          />
        )}

        {/* Voice recorder mode */}
        {recording ? (
          <VoiceRecorder
            onSend={async (blob, mimeType) => {
              const ext = mimeType.split(";")[0].split("/")[1] ?? "webm";
              const file = new File([blob], `voice_${Date.now()}.${ext}`, { type: mimeType.split(";")[0] });
              uploads.addVoice(file);
              setRecording(false);
            }}
            onCancel={() => setRecording(false)}
          />
        ) : (
          <div className="relative flex items-end gap-2">
            {/* z-10: the sheets opened from in here must cover the button beside it. */}
            <div className="flex min-w-0 flex-1 items-end rounded-3xl glass relative z-10">
            {!editing && (
              <div className="relative shrink-0 self-end pb-1 pl-1">
                <IconButton
                  onClick={() => { setShowAttachMenu((v) => !v); setShowEmojiPicker(false); }}
                  label="Attach file"
                >
                  <Plus className="h-6 w-6" />
                </IconButton>
                {showAttachMenu && (
                  <AttachmentActionMenu
                    onClose={() => setShowAttachMenu(false)}
                    onSelectImages={(files) => { void uploads.add(files); setShowAttachMenu(false); }}
                    onSelectFile={(file) => { void uploads.add([file]); setShowAttachMenu(false); }}
                    onOpenCamera={() => { onOpen("camera"); setShowAttachMenu(false); }}
                    onStartVoice={() => { setRecording(true); setShowAttachMenu(false); }}
                    onShareContact={() => onOpen("contact-picker")}
                    onShareLocation={() => onOpen("location-picker")}
                    onOpenAppearance={() => onOpen("theme")}
                  />
                )}
              </div>
            )}
              <textarea
                ref={box.inputRef}
                value={text}
                onChange={(e) => {
                  setText(e.target.value);
                  if (!vanishActive) onTyping();
                  const el = e.currentTarget;
                  el.style.height = "auto";
                  el.style.height = `${Math.min(el.scrollHeight, 128)}px`;
                }}
                onPaste={(e) => {
                  const items = e.clipboardData?.items;
                  if (!items) return;
                  const files: File[] = [];
                  for (let i = 0; i < items.length; i++) {
                    const item = items[i];
                    if (item.kind === "file") {
                      const file = item.getAsFile();
                      if (file) files.push(file);
                    }
                  }
                  if (files.length > 0) {
                    e.preventDefault();
                    void uploads.add(files);
                    say(`${files.length} item${files.length > 1 ? "s" : ""} pasted from clipboard`);
                  }
                }}
                onFocus={() => {
                  setShowAttachMenu(false);
                  setShowEmojiPicker(false);
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.nativeEvent.isComposing && (enterSends ? !e.shiftKey : e.ctrlKey || e.metaKey)) { e.preventDefault(); box.submit(); }
                }}
                rows={1}
                enterKeyHint={!enterSends ? "enter" : editing ? "done" : "send"}
                placeholder={vanishActive ? "Vanish message..." : editing ? "Edit message" : "Message"}
                className="max-h-32 min-h-12 min-w-0 flex-1 resize-none bg-transparent px-2 py-3 text-base leading-6 outline-none placeholder:text-muted-foreground"
                aria-label={vanishActive ? "Type a vanish message" : "Type a message"}
              />
              {!vanishActive && (
                <div className="relative shrink-0 self-end pb-1 pr-1">
                  <IconButton
                    onClick={() => { setShowEmojiPicker((v) => !v); setShowAttachMenu(false); }}
                    label="Emoji"
                  >
                    <Smile className="h-[22px] w-[22px]" />
                  </IconButton>
                  {showEmojiPicker && (
                    <EmojiPickerPopover
                      onSelectEmoji={(emoji) => {
                        setText((prev) => prev + emoji);
                        box.inputRef.current?.focus();
                      }}
                      onSelectSticker={async (sticker) => {
                        await box.sendReady(formatStickerPayload(sticker), "Couldn't send that");
                      }}
                      onSelectGif={async (gif) => {
                        await box.sendReady(formatGifPayload(gif), "Couldn't send that");
                      }}
                      onClose={() => setShowEmojiPicker(false)}
                    />
                  )}
                </div>
              )}
            </div>
            {(text.trim() || uploads.files.length > 0 || editing) ? (
              <Button size="lg"
                type="submit"
                disabled={uploads.sending || (!text.trim() && uploads.files.length === 0 && !editing) || (!vanishActive && box.busy)}
                aria-label={editing ? "Save" : vanishActive ? "Send vanish message" : "Send"}
              >
                {uploads.sending ? <Loader2 className="h-4 w-4 animate-spin" /> : vanishActive ? <Moon className="h-4 w-4" /> : <Send className="h-5 w-5" />}
              </Button>
            ) : (
              <IconButton size="lg" className="glass relative"
                onClick={() => { setRecording(true); setShowAttachMenu(false); setShowEmojiPicker(false); }}
                label="Voice message"
              >
                <Mic className="h-5 w-5" />
              </IconButton>
            )}
          </div>
        )}
      </div>
    </form>
  );
}
