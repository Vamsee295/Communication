import { useDragToClose } from "@/hooks/use-drag-to-close";
import { LinkButton } from "@/components/ui/button";
import React,{ useRef } from "react";
import { Camera, Image, Paperclip, Mic, UserPlus, MapPin, Palette } from "lucide-react";

interface AttachmentActionMenuProps {
  onClose: () => void;
  onSelectImages: (files: File[]) => void;
  onSelectFile: (file: File) => void;
  onOpenCamera: () => void;
  onStartVoice: () => void;
  onShareContact?: () => void;
  onShareLocation?: () => void;
  onOpenAppearance?: () => void;
}

export function AttachmentActionMenu({
  onClose,
  onSelectImages,
  onSelectFile,
  onOpenCamera,
  onStartVoice,
  onShareContact,
  onShareLocation,
  onOpenAppearance,
}: AttachmentActionMenuProps) {
  const imageInputRef = useRef<HTMLInputElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const handleImageChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []);
    if (files.length > 0) {
      onSelectImages(files);
      onClose();
    }
    e.target.value = "";
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      onSelectFile(file);
      onClose();
    }
    e.target.value = "";
  };

  const actions = [
    {
      id: "camera",
      icon: Camera,
      label: "Camera",
      color: "text-foreground/80",
      bg: "bg-foreground/10",
      onClick: () => {
        onOpenCamera();
        onClose();
      },
    },
    {
      id: "photos",
      icon: Image,
      label: "Photos",
      color: "text-foreground/80",
      bg: "bg-foreground/10",
      onClick: () => imageInputRef.current?.click(),
    },
    {
      id: "file",
      icon: Paperclip,
      label: "Document",
      color: "text-foreground/80",
      bg: "bg-foreground/10",
      onClick: () => fileInputRef.current?.click(),
    },
    {
      id: "voice",
      icon: Mic,
      label: "Voice note",
      color: "text-foreground/80",
      bg: "bg-foreground/10",
      onClick: () => {
        onStartVoice();
        onClose();
      },
    },
    ...(onShareContact
      ? [
          {
            id: "contact",
            icon: UserPlus,
            label: "Contact",
            color: "text-foreground/80",
            bg: "bg-foreground/10",
            onClick: () => {
              onShareContact();
              onClose();
            },
          },
        ]
      : []),
    ...(onShareLocation
      ? [
          {
            id: "location",
            icon: MapPin,
            label: "Location",
            color: "text-foreground/80",
            bg: "bg-foreground/10",
            onClick: () => {
              onShareLocation();
              onClose();
            },
          },
        ]
      : []),
    ...(onOpenAppearance
      ? [
          {
            id: "appearance",
            icon: Palette,
            label: "Chat theme",
            color: "text-foreground/80",
            bg: "bg-foreground/10",
            onClick: () => {
              onOpenAppearance();
              onClose();
            },
          },
        ]
      : []),
  ];

  const drag = useDragToClose("down", onClose);

  return (
    <>
      {/* Backdrop */}
      <div
        className="fixed inset-0 z-40 bg-black/40 sm:bg-transparent"
        onClick={onClose}
        aria-hidden
      />

      {/* Menu — bottom sheet on mobile, popover above composer on desktop */}
      <div
        ref={drag}
        role="menu"
        aria-label="Attachment options"
        className="fixed inset-x-0 bottom-0 z-50 rounded-t-3xl border-t border-border glass p-4 shadow-lg pb-[max(1.25rem,env(safe-area-inset-bottom))] animate-slide-up sm:absolute sm:inset-x-auto sm:bottom-full sm:left-0 sm:mb-2 sm:w-52 sm:rounded-xl sm:border sm:p-2 sm:shadow-lg sm:animate-scale-in"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Mobile handle indicator */}
        <div className="mx-auto mb-3 h-1 w-10 rounded-full bg-muted-foreground/30 sm:hidden" />

        <div className="mb-2.5 px-1 flex items-center justify-between sm:hidden">
          <span className="text-sm font-semibold text-muted-foreground">Attach</span>
          <LinkButton
            onClick={onClose}
            className="text-sm"
          >
            Cancel
          </LinkButton>
        </div>

        <ul className="grid grid-cols-4 gap-y-3 sm:flex sm:flex-col sm:gap-0">
          {actions.map((action) => {
            const Icon = action.icon;
            return (
              <li key={action.id} className="w-full">
                <button
                  role="menuitem"
                  type="button"
                  onClick={action.onClick}
                  className="flex w-full flex-col items-center gap-1.5 rounded-lg py-1 text-sm text-foreground hover:bg-surface-2 sm:flex-row sm:gap-3 sm:px-3 sm:py-2.5 sm:text-sm"
                >
                  <span className={["grid h-13 w-13 shrink-0 place-items-center rounded-full sm:h-5 sm:w-5 sm:bg-transparent", action.bg].join(" ")}>
                    <Icon className={["h-6 w-6 sm:h-5 sm:w-5", action.color].join(" ")} />
                  </span>
                  <span className="truncate text-left">{action.label}</span>
                </button>
              </li>
            );
          })}
        </ul>
      </div>

      {/* Hidden file inputs */}
      <input
        ref={imageInputRef}
        type="file"
        accept="image/*,video/*"
        multiple
        className="sr-only"
        onChange={handleImageChange}
        aria-hidden
      />
      <input
        ref={fileInputRef}
        type="file"
        accept=".pdf,.doc,.docx,.xls,.xlsx,.txt,.zip,.ppt,.pptx"
        className="sr-only"
        onChange={handleFileChange}
        aria-hidden
      />
    </>
  );
}
