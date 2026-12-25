import { createFileRoute, Link, Outlet, useNavigate, useRouterState } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Bell, Database, Info, KeyRound, Lock, LogOut, MessageCircle, Palette, Shield, Smartphone, Star } from "lucide-react";
import { PageFrame, TwoPanels } from "@/components/app-shell";
import { ConfirmDialog } from "@/components/chat/conversation/conversation-dialogs";
import { Row } from "@/components/ui/row";
import { UserAvatar } from "@/components/user-avatar";
import { useMyEncryption } from "@/hooks/use-my-encryption";
import { authService } from "@/lib/auth/session";
import { clearMediaCache } from "@/lib/authenticated-media";
import { rotateDeviceKey } from "@/lib/device-key";
import { getMyProfile } from "@/lib/profile.functions";

export const Route = createFileRoute("/_authenticated/_settings")({
  head: () => ({
    meta: [
      { title: "Settings · Ghostline" },
      {
        name: "description",
        content: "Manage your Ghostline account, privacy, devices, blocked contacts and appearance.",
      },
      { property: "og:title", content: "Settings · Ghostline" },
      { property: "og:description", content: "Account, privacy and device settings for Ghostline." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: SettingsLayout,
});

/** The menu stays on the left while its pages open on the right. Phones show one at a time. */
function SettingsLayout() {
  const page = useRouterState({ select: (s) => s.location.pathname });
  return (
    <TwoPanels list={<SettingsMenu />} detail={<Outlet />} detailKey={page} detailOpen={page !== "/settings"} />
  );
}

function SettingsMenu() {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const fetchProfile = useServerFn(getMyProfile);
  const me = useQuery({ queryKey: ["me"], queryFn: () => fetchProfile() });
  const name = me.data?.display_name ?? me.data?.username ?? "Your profile";
  const { data: encryption } = useMyEncryption();
  const [confirmingLogout, setConfirmingLogout] = useState(false);

  const signOut = async () => {
    await qc.cancelQueries();
    qc.clear();
    clearMediaCache();
    rotateDeviceKey();
    await authService.signOut();
    toast.success("Logged out");
    navigate({ to: "/auth", replace: true });
  };

  return (
      <PageFrame title="Settings">
        <Link
          to="/profile"
          className="group -mx-3 mt-2 flex items-center gap-4 rounded-xl px-3 py-3 lg:data-[status=active]:bg-foreground/10"
        >
          <UserAvatar avatarUrl={me.data?.avatar_url} name={name} size="h-16 w-16 text-xl" />
          <span className="min-w-0 flex-1">
            <span className="block truncate text-lg font-semibold text-foreground">{name}</span>
            {me.data?.username && <span className="block truncate text-sm text-muted-foreground">@{me.data.username}</span>}
          </span>
          <span className="shrink-0 text-base text-muted-foreground group-hover:text-foreground">Edit</span>
        </Link>

        {/* Beside its pages the menu is a list of names; on its own, on a phone, it says what's inside. */}
        <nav aria-label="Settings" className="-mx-3 mt-4 lg:[&_a>span>span+span]:hidden lg:[&_a>svg:last-child]:hidden lg:[&_a]:py-2.5">
          <Row to="/account" icon={KeyRound} label="Account" hint="Email and password" />
          <Row to="/privacy" icon={Shield} label="Privacy" hint="Who can see and reach you" />
          <Row to="/notifications" icon={Bell} label="Notifications" hint="Alerts, previews, quiet hours" />
          <Row to="/appearance" icon={Palette} label="Appearance" hint="Theme, colour, text size" />
          <Row to="/chat-settings" icon={MessageCircle} label="Chats and media" hint="Typing, links, downloads" />
          <Row to="/devices" icon={Smartphone} label="Devices" hint="Where you're signed in" />
          {encryption?.on && <Row to="/encryption" icon={Lock} label="Encryption" hint={encryption.recovery ? "Recovery key and your devices" : "Save a recovery key"} />}
          <Row to="/starred" icon={Star} label="Starred messages" />
          <Row to="/your-data" icon={Database} label="Your data" hint="Download or delete it" />
          <Row to="/about" icon={Info} label="Help and about" />
        </nav>

        <div className="-mx-3 mt-4 border-t border-foreground/[0.07] pt-2">
          <Row danger icon={LogOut} label="Log out" onClick={() => setConfirmingLogout(true)} />
        </div>

        {confirmingLogout && (
          <ConfirmDialog
            title="Log out?"
            body={
              !encryption?.on || !encryption.self
                ? "You'll need your email and password to sign in again on this device."
                : encryption.recovery
                  ? "To read your messages here again, you'll need your recovery key as well as your password."
                  : "You have no recovery key. Unless another of your devices can open them, your encrypted messages will be lost for good. Create a key first, under Encryption."
            }
            action="Log out"
            onCancel={() => setConfirmingLogout(false)}
            onConfirm={() => {
              setConfirmingLogout(false);
              void signOut();
            }}
          />
        )}
      </PageFrame>
  );
}
