import { Aura } from "@/components/aura";
import { Row } from "@/components/ui/row";
import { Button, IconButton } from "@/components/ui/button";
import { SafetyCodeDialog } from "@/components/chat/safety-code";
import { personOf } from "@/lib/e2ee/people";
import { Dialog, DialogTitle } from "@/components/ui/dialog";
import { useState } from "react";
import { X, Phone, Video, Search, Bell, BellOff, ShieldBan, Trash2, Lock, Copy, Check } from "lucide-react";
import { UserAvatar } from "@/components/user-avatar";
import type { ChatProfile, Attachment } from "@/lib/domain/types";
import { toast } from "sonner";
import { SharedMediaGallery } from "./shared-media-gallery";

export interface UserProfileSheetProps {
  user: ChatProfile;
  meId?: string;
  /** This chat has encrypted messages. */
  encrypted?: boolean;
  conversationId?: string;
  isOnline: boolean;
  statusLabel: string;
  isMuted: boolean;
  onClose: () => void;
  onVoiceCall: () => void;
  onVideoCall: () => void;
  onSearch: () => void;
  onToggleMute: () => void;
  onClearChat: () => void;
  onBlock: () => void;
  onOpenMedia?: (attachmentId: string, allMedia: Attachment[]) => void;
}

export function UserProfileSheet({
  user,
  meId,
  encrypted = false,
  conversationId,
  isOnline,
  statusLabel,
  isMuted,
  onClose,
  onVoiceCall,
  onVideoCall,
  onSearch,
  onToggleMute,
  onClearChat,
  onBlock,
  onOpenMedia,
}: UserProfileSheetProps) {
  const [copied, setCopied] = useState(false);
  const [comparing, setComparing] = useState(false);
  const name = user.display_name ?? user.username ?? "Ghost";

  const copyId = () => {
    navigator.clipboard.writeText(user.id);
    setCopied(true);
    toast.success("User ID copied to clipboard");
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <Dialog onClose={onClose} layout="side">
      <Aura photo={user.avatar_url} />
      <div className="relative overflow-y-auto px-5 pb-8 pt-4">
        {/* Header bar */}
        <div className="flex items-center justify-between pb-3 border-b border-border/50">
          <DialogTitle>Contact info</DialogTitle>
          <IconButton size="sm"
            onClick={onClose}
            label="Close"
          >
            <X className="h-4 w-4" />
          </IconButton>
        </div>

        {/* Profile Header */}
        <div className="flex flex-col items-center text-center pt-6 pb-4">
          <div className="relative mb-3">
            <UserAvatar
              avatarUrl={user.avatar_url}
              name={name}
              size="h-28 w-28 text-2xl"
              online={isOnline}
            />
          </div>
          <h2 className="text-xl font-semibold text-foreground tracking-tight">{name}</h2>
          {user.username && (
            <p className="mt-0.5 text-base text-muted-foreground">@{user.username}</p>
          )}

          <div className="mt-2.5 inline-flex items-center gap-1.5 text-sm">
            <span
              className={`h-2 w-2 rounded-full ${
                isOnline ? "bg-success animate-pulse" : "bg-muted-foreground/40"
              }`}
            />
            <span className={isOnline ? "text-success font-semibold" : "text-muted-foreground"}>
              {statusLabel || (isOnline ? "Online" : "Offline")}
            </span>
          </div>
        </div>

        {/* Quick action buttons */}
        <div className="grid grid-cols-4 gap-2.5 py-3 border-y border-border/50">
          <button
            onClick={() => {
              onClose();
              onVoiceCall();
            }}
            className="flex flex-col items-center justify-center gap-1 rounded-xl p-2.5 hover:bg-surface-2 transition group"
            title="Voice call"
          >
            <div className="grid h-10 w-10 place-items-center rounded-full bg-foreground/10 text-foreground group-hover:bg-foreground/15 transition">
              <Phone className="h-4 w-4" />
            </div>
            <span className="text-sm font-medium text-foreground">Call</span>
          </button>

          <button
            onClick={() => {
              onClose();
              onVideoCall();
            }}
            className="flex flex-col items-center justify-center gap-1 rounded-xl p-2.5 hover:bg-surface-2 transition group"
            title="Video call"
          >
            <div className="grid h-10 w-10 place-items-center rounded-full bg-foreground/10 text-foreground group-hover:bg-foreground/15 transition">
              <Video className="h-4 w-4" />
            </div>
            <span className="text-sm font-medium text-foreground">Video</span>
          </button>

          <button
            onClick={() => {
              onClose();
              onSearch();
            }}
            className="flex flex-col items-center justify-center gap-1 rounded-xl p-2.5 hover:bg-surface-2 transition group"
            title="Search in chat"
          >
            <div className="grid h-10 w-10 place-items-center rounded-full bg-foreground/10 text-foreground group-hover:bg-foreground/15 transition">
              <Search className="h-4 w-4" />
            </div>
            <span className="text-sm font-medium text-foreground">Search</span>
          </button>

          <button
            onClick={onToggleMute}
            className="flex flex-col items-center justify-center gap-1 rounded-xl p-2.5 hover:bg-surface-2 transition group"
            title={isMuted ? "Unmute notifications" : "Mute notifications"}
          >
            <div
              className={`grid h-10 w-10 place-items-center rounded-full transition ${
                isMuted
                  ? "bg-foreground text-background"
                  : "bg-foreground/10 text-foreground group-hover:bg-foreground/15"
              }`}
            >
              {isMuted ? <BellOff className="h-4 w-4" /> : <Bell className="h-4 w-4" />}
            </div>
            <span className="text-sm font-medium text-foreground">
              {isMuted ? "Muted" : "Mute"}
            </span>
          </button>
        </div>

        {/* Shared media Section */}
        {conversationId && (
          <div className="py-4 border-b border-border/50">
            <h4 className="text-sm font-medium text-muted-foreground mb-3">
              Shared media
            </h4>
            <SharedMediaGallery
              conversationId={conversationId}
              onOpenMedia={(id, allMedia) => {
                onClose();
                onOpenMedia?.(id, allMedia);
              }}
            />
          </div>
        )}

        {/* Details section */}
        <div className="space-y-4 py-4">
          <div className="border-t border-foreground/10 pt-4 space-y-3">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-sm font-medium text-muted-foreground">
                  User ID
                </p>
                <p className="font-mono text-sm text-foreground truncate max-w-[240px]">
                  {user.id}
                </p>
              </div>
              <IconButton size="sm"
                onClick={copyId}
                label="Copy ID"
              >
                {copied ? <Check className="h-3.5 w-3.5 text-success" /> : <Copy className="h-3.5 w-3.5" />}
              </IconButton>
            </div>
          </div>

          <div className="border-t border-foreground/10 pt-4 flex items-start gap-3">
            <div className="mt-0.5 shrink-0 text-muted-foreground">
              <Lock className="h-4 w-4" />
            </div>
            <div>
              <p className="text-sm font-semibold text-foreground">How this chat is protected</p>
              <p className="mt-0.5 text-sm leading-relaxed text-muted-foreground">
                {encrypted
                  ? "Messages, files and calls are locked on your devices. Only the people in this chat can open them."
                  : "Voice and video calls connect peer-to-peer and are encrypted in transit (DTLS-SRTP). Messages are encrypted in transit; end-to-end encryption for messages is not enabled yet."}
              </p>
              {encrypted && meId && conversationId && (
                <Button size="sm" variant="secondary" className="mt-3" onClick={() => setComparing(true)}>
                  {personOf(meId, user.id)?.checked ? "Safety code: checked" : "Compare safety code"}
                </Button>
              )}
            </div>
          </div>
        </div>

        {comparing && meId && conversationId && (
          <SafetyCodeDialog conversationId={conversationId} meId={meId} person={{ id: user.id, name }} onClose={() => setComparing(false)} />
        )}

        {/* Danger actions */}
        <div className="pt-2 border-t border-border/50 space-y-2">
          <Row danger icon={Trash2} label="Clear chat history" onClick={() => { onClose(); onClearChat(); }} />
          <Row danger icon={ShieldBan} label={`Block ${name}`} onClick={() => { onClose(); onBlock(); }} />
        </div>
      </div>
    </Dialog>
  );
}
