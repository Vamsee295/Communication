import { useRef, useState, type ReactNode } from "react";
import { Camera, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { ConfirmDialog } from "@/components/chat/conversation/conversation-dialogs";
import { UserAvatar } from "@/components/user-avatar";
import { makeAvatar } from "@/lib/avatar";

/** Round photo with add, change and remove. Used for people and groups. */
export function PhotoPicker({
  avatarUrl,
  name,
  fallback,
  removeHint,
  disabled = false,
  onSave,
}: {
  avatarUrl?: string | null;
  name: string;
  fallback?: ReactNode;
  removeHint: string;
  disabled?: boolean;
  /** Receives a small JPEG data URL, or null to remove. */
  onSave: (photo: string | null) => Promise<unknown>;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState(false);

  const save = async (file: File | null) => {
    setBusy(true);
    try {
      let photo: string | null = null;
      if (file) {
        try {
          photo = await makeAvatar(file);
        } catch {
          throw new Error("That file can't be opened as a photo. Try a JPG or PNG.");
        }
      }
      await onSave(photo);
      toast.success(photo ? "Photo updated" : "Photo removed");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Couldn't save the photo");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-col items-center">
      <button
        type="button"
        onClick={() => input.current?.click()}
        disabled={disabled || busy}
        aria-label={avatarUrl ? "Change photo" : "Add photo"}
        className="press relative rounded-full"
      >
        <UserAvatar avatarUrl={avatarUrl} name={name} size="h-28 w-28 text-4xl" fallback={fallback} />
        {busy && (
          <span className="absolute inset-0 grid place-items-center rounded-full bg-black/50 text-white">
            <Loader2 className="h-7 w-7 animate-spin" />
          </span>
        )}
        <span className="absolute bottom-0 right-0 grid h-9 w-9 place-items-center rounded-full border-2 border-background bg-primary text-primary-foreground">
          <Camera className="h-4 w-4" />
        </span>
      </button>
      <input
        ref={input}
        type="file"
        accept="image/*"
        className="hidden"
        aria-label="Choose a photo"
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = "";
          if (file) void save(file);
        }}
      />
      {avatarUrl && (
        <button
          type="button"
          onClick={() => setConfirming(true)}
          disabled={disabled || busy}
          className="mt-2 px-3 py-1 text-sm font-medium text-destructive hover:underline"
        >
          Remove photo
        </button>
      )}
      {confirming && (
        <ConfirmDialog
          title="Remove photo?"
          body={removeHint}
          action="Remove"
          onCancel={() => setConfirming(false)}
          onConfirm={() => {
            setConfirming(false);
            void save(null);
          }}
        />
      )}
    </div>
  );
}
