import { useEffect, useState, type Dispatch, type RefObject, type SetStateAction } from "react";
import { Loader2, Mic, Moon, Pencil, Plus, Reply, Send, Smile, X } from "lucide-react";
import { AttachmentActionMenu } from "@/components/chat/attachment-action-menu";
import { EmojiPickerPopover } from "@/components/chat/emoji-picker-popover";
import { MediaPreviewBar, type StagedFile } from "@/components/chat/media-preview-bar";
import { VoiceRecorder } from "@/components/chat/voice-recorder";
import { formatGifPayload } from "@/components/chat/gif-picker";
import { formatStickerPayload } from "@/lib/stickers";
import type { MessageRow } from "@/lib/chat.functions";

type Setter<T> = Dispatch<SetStateAction<T>>;

/**
 * Message composer: reply/edit strip, staged media, voice recorder, attach + emoji menus.
 * State other parts of the room read (text, reply/edit, staged files) stays in the route;
 * the purely local menus live here.
 */
export function MessageComposer({
  text,
  setText,
  vanishActive,
  notifyTyping,
  replyTo,
  setReplyTo,
  editing,
  setEditing,
  stagedFiles,
  setStagedFiles,
  attachCaption,
  setAttachCaption,
  stageFiles,
  uploadAndSendAttachments,
  isSendingAttachment,
  isBusy,
  showVoiceRecorder,
  setShowVoiceRecorder,
  setShowCamera,
  setShowContactPicker,
  setShowLocationPicker,
  setShowAppearanceModal,
  composerRef,
  scrollerRef,
  submit,
  showToast,
  onSendRaw,
}: {
  text: string;
  setText: Setter<string>;
  vanishActive: boolean;
  notifyTyping: () => void;
  replyTo: MessageRow | null;
  setReplyTo: Setter<MessageRow | null>;
  editing: MessageRow | null;
  setEditing: Setter<MessageRow | null>;
  stagedFiles: StagedFile[];
  setStagedFiles: Setter<StagedFile[]>;
  attachCaption: string;
  setAttachCaption: Setter<string>;
  stageFiles: (files: File[]) => void | Promise<void>;
  uploadAndSendAttachments: () => void | Promise<void>;
  isSendingAttachment: boolean;
  isBusy: boolean;
  showVoiceRecorder: boolean;
  setShowVoiceRecorder: Setter<boolean>;
  setShowCamera: Setter<boolean>;
  setShowContactPicker: Setter<boolean>;
  setShowLocationPicker: Setter<boolean>;
  setShowAppearanceModal: Setter<boolean>;
  composerRef: RefObject<HTMLTextAreaElement | null>;
  scrollerRef: RefObject<HTMLDivElement | null>;
  submit: () => void;
  showToast: (msg: string) => void;
  /** Sends a pre-formatted body (sticker / GIF payloads). */
  onSendRaw: (body: string) => Promise<void>;
}) {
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
      onSubmit={(e) => { e.preventDefault(); stagedFiles.length > 0 ? uploadAndSendAttachments() : submit(); }}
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
          stageFiles(files);
          showToast(`${files.length} file${files.length > 1 ? "s" : ""} added`);
        }
      }}
      className="relative sticky bottom-0 z-20 border-t-2 border-ink-line bg-background/90 px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-2.5 backdrop-blur-md"
    >
      {isDraggingOver && (
        <div className="pointer-events-none absolute inset-x-3 bottom-[max(0.75rem,env(safe-area-inset-bottom))] top-2 z-30 flex items-center justify-center rounded-2xl bg-accent/90 backdrop-blur-sm border-2 border-dashed border-primary animate-fade-in">
          <p className="label-caps text-base text-primary">Drop files to send</p>
        </div>
      )}
      <div className="mx-auto max-w-3xl">
        {!vanishActive && (replyTo || editing) && (
          <div className="mb-2 flex items-center gap-2 rounded-xl border-2 border-ink-line border-l-[6px] border-l-primary bg-card px-3 py-2">
            {editing ? <Pencil className="h-3.5 w-3.5 text-primary" /> : <Reply className="h-3.5 w-3.5 text-primary" />}
            <div className="min-w-0 flex-1">
              <p className="mono-caps text-[10px] text-primary">
                {editing ? "Editing" : "Replying to"}
              </p>
              <p className="truncate text-xs">{(editing ?? replyTo)?.body}</p>
            </div>
            <button
              type="button"
              onClick={() => { setReplyTo(null); setEditing(null); setText(""); }}
              className="grid h-7 w-7 place-items-center rounded-full hover:bg-foreground/10"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}
        {/* Staged media preview bar */}
        {stagedFiles.length > 0 && (
          <MediaPreviewBar
            stagedFiles={stagedFiles}
            caption={attachCaption}
            onCaptionChange={setAttachCaption}
            onRemove={(id) => setStagedFiles((prev) => prev.filter((s) => s.id !== id))}
            onCancel={() => {
              setStagedFiles([]);
              setAttachCaption("");
            }}
            onSend={uploadAndSendAttachments}
            onAddFiles={(files) => stageFiles(files)}
            isSending={isSendingAttachment}
          />
        )}

        {/* Voice recorder mode */}
        {showVoiceRecorder ? (
          <VoiceRecorder
            onSend={async (blob, mimeType) => {
              const ext = mimeType.split(";")[0].split("/")[1] ?? "webm";
              const file = new File([blob], `voice_${Date.now()}.${ext}`, { type: mimeType.split(";")[0] });
              setStagedFiles([{ id: crypto.randomUUID(), file, progress: 0 }]);
              setShowVoiceRecorder(false);
            }}
            onCancel={() => setShowVoiceRecorder(false)}
          />
        ) : (
          <div className="relative flex items-end gap-2">
            {!editing && (
              <div className="relative flex shrink-0 items-center">
                <button
                  type="button"
                  onClick={() => { setShowAttachMenu((v) => !v); setShowEmojiPicker(false); }}
                  className="ink-btn grid h-11 w-11 place-items-center bg-card text-foreground"
                  aria-label="Attach file"
                >
                  <Plus className="h-5 w-5" />
                </button>
                {showAttachMenu && (
                  <AttachmentActionMenu
                    onClose={() => setShowAttachMenu(false)}
                    onSelectImages={(files) => { stageFiles(files); setShowAttachMenu(false); }}
                    onSelectFile={(file) => { stageFiles([file]); setShowAttachMenu(false); }}
                    onOpenCamera={() => { setShowCamera(true); setShowAttachMenu(false); }}
                    onStartVoice={() => { setShowVoiceRecorder(true); setShowAttachMenu(false); }}
                    onShareContact={() => setShowContactPicker(true)}
                    onShareLocation={() => setShowLocationPicker(true)}
                    onOpenAppearance={() => setShowAppearanceModal(true)}
                  />
                )}
              </div>
            )}
            <div className="relative flex min-w-0 flex-1 items-end rounded-2xl border-2 border-ink-line bg-card transition-shadow focus-within:shadow-ink-sm">
              <textarea
                ref={composerRef}
                value={text}
                onChange={(e) => {
                  setText(e.target.value);
                  if (!vanishActive) notifyTyping();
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
                    stageFiles(files);
                    showToast(`${files.length} item${files.length > 1 ? "s" : ""} pasted from clipboard`);
                  }
                }}
                onFocus={() => {
                  setShowAttachMenu(false);
                  setShowEmojiPicker(false);
                  setTimeout(() => {
                    scrollerRef.current?.scrollTo({ top: scrollerRef.current.scrollHeight });
                  }, 250);
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); submit(); }
                }}
                rows={1}
                placeholder={vanishActive ? "Vanish message..." : editing ? "Edit message" : "Message"}
                className="max-h-32 min-h-10 flex-1 resize-none bg-transparent px-3.5 py-2.5 text-[15px] outline-none placeholder:text-muted-foreground"
                aria-label={vanishActive ? "Type a vanish message" : "Type a message"}
              />
              {!vanishActive && (
                <div className="relative shrink-0 self-end pb-1 pr-1">
                  <button
                    type="button"
                    onClick={() => { setShowEmojiPicker((v) => !v); setShowAttachMenu(false); }}
                    className="grid h-8 w-8 sm:h-9 sm:w-9 place-items-center rounded-full text-muted-foreground hover:text-foreground hover:bg-foreground/5 transition-colors"
                    aria-label="Emoji"
                  >
                    <Smile className="h-[1.125rem] w-[1.125rem]" />
                  </button>
                  {showEmojiPicker && (
                    <EmojiPickerPopover
                      onSelectEmoji={(emoji) => {
                        setText((prev) => prev + emoji);
                        composerRef.current?.focus();
                      }}
                      onSelectSticker={async (sticker) => {
                        await onSendRaw(formatStickerPayload(sticker));
                      }}
                      onSelectGif={async (gif) => {
                        await onSendRaw(formatGifPayload(gif));
                      }}
                      onClose={() => setShowEmojiPicker(false)}
                    />
                  )}
                </div>
              )}
            </div>
            {(text.trim() || stagedFiles.length > 0 || editing) ? (
              <button
                type="submit"
                disabled={isSendingAttachment || (!text.trim() && stagedFiles.length === 0 && !editing) || (!vanishActive && isBusy)}
                className="ink-btn grid h-11 w-11 shrink-0 place-items-center bg-primary text-primary-foreground disabled:opacity-40"
                aria-label={editing ? "Save" : vanishActive ? "Send vanish message" : "Send"}
              >
                {isSendingAttachment ? <Loader2 className="h-4 w-4 animate-spin" /> : vanishActive ? <Moon className="h-4 w-4" /> : <Send className="h-4 w-4" />}
              </button>
            ) : (
              <button
                type="button"
                onClick={() => { setShowVoiceRecorder(true); setShowAttachMenu(false); setShowEmojiPicker(false); }}
                className="ink-btn grid h-11 w-11 shrink-0 place-items-center bg-card text-foreground"
                aria-label="Voice message"
              >
                <Mic className="h-5 w-5" />
              </button>
            )}
          </div>
        )}
      </div>
    </form>
  );
}
