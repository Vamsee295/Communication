import { createFileRoute, Link, useNavigate, type LinkProps } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import {
  BellOff,
  BellRing,
  ChevronRight,
  KeyRound,
  Loader2,
  Lock,
  LogOut,
  ShieldBan,
  Smartphone,
  Star,
  type LucideIcon,
} from "lucide-react";
import { ConfirmDialog } from "@/components/chat/conversation/conversation-dialogs";
import { UserAvatar } from "@/components/user-avatar";
import { getMyProfile } from "@/lib/profile.functions";
import { AppShell, PageFrame } from "@/components/app-shell";
import { authService } from "@/lib/auth/session";
import { rotateDeviceKey } from "@/lib/device-key";
import { clearMediaCache } from "@/lib/authenticated-media";
import { getVapidPublicKey, savePushSubscription, removePushSubscription } from "@/lib/chat.functions";
import { useTheme, type ThemeMode } from "@/hooks/use-theme";

export const Route = createFileRoute("/_authenticated/settings")({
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
  component: SettingsPage,
});

// ── Utilities ────────────────────────────────────────────────────────────────

function urlBase64ToUint8Array(base64String: string): Uint8Array {
  const clean = base64String.trim();
  const padding = "=".repeat((4 - (clean.length % 4)) % 4);
  const base64 = (clean + padding).replace(/-/g, "+").replace(/_/g, "/");
  const rawData = window.atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

function areKeyBuffersEqual(buf1: ArrayBuffer | null | undefined, arr2: Uint8Array): boolean {
  if (!buf1) return false;
  const arr1 = new Uint8Array(buf1);
  if (arr1.length !== arr2.length) return false;
  for (let i = 0; i < arr1.length; i++) {
    if (arr1[i] !== arr2[i]) return false;
  }
  return true;
}

// ── Shared layout primitives ─────────────────────────────────────────────────

function Section({ title, children }: { title?: string; children: React.ReactNode }) {
  return (
    <section className="mt-6">
      {title && <h2 className="mb-2 px-4 text-sm font-medium text-muted-foreground">{title}</h2>}
      <div className="glass relative divide-y divide-border overflow-hidden rounded-2xl border border-border">
        {children}
      </div>
    </section>
  );
}

function IconTile({ icon: Icon, danger = false }: { icon: LucideIcon; danger?: boolean }) {
  return (
    <span
      className={[
        "grid h-9 w-9 shrink-0 place-items-center rounded-xl",
        danger ? "bg-destructive/15 text-destructive" : "bg-foreground/10 text-foreground",
      ].join(" ")}
    >
      <Icon className="h-[18px] w-[18px]" />
    </span>
  );
}

function RowText({ label, hint }: { label: string; hint?: string }) {
  return (
    <span className="min-w-0 flex-1">
      <span className="block text-base text-foreground">{label}</span>
      {hint && <span className="mt-0.5 block text-sm text-muted-foreground">{hint}</span>}
    </span>
  );
}

function Row({ to, icon, label, hint }: { to: LinkProps["to"]; icon: LucideIcon; label: string; hint?: string }) {
  return (
    <Link to={to} className="flex items-center gap-4 px-4 py-3 hover:bg-foreground/5">
      <IconTile icon={icon} />
      <RowText label={label} hint={hint} />
      <ChevronRight className="h-5 w-5 shrink-0 text-muted-foreground" />
    </Link>
  );
}

/** Explains something; nothing to tap. */
function Info({ icon, label, hint }: { icon: LucideIcon; label: string; hint: string }) {
  return (
    <div className="flex items-start gap-4 px-4 py-3">
      <IconTile icon={icon} />
      <RowText label={label} hint={hint} />
    </div>
  );
}

const SHORTCUTS = [
  ["Ctrl K", "Search chats and commands"],
  ["Ctrl N", "Find people"],
  ["Ctrl Shift F", "Search in the open chat"],
  ["Shift Enter", "New line in a message"],
] as const;

// ── Notifications ─────────────────────────────────────────────────────────────

function WebPushToggle() {
  const fetchVapidKey = useServerFn(getVapidPublicKey);
  const saveSub = useServerFn(savePushSubscription);
  const removeSub = useServerFn(removePushSubscription);

  const [supported, setSupported] = useState(true);
  const [permission, setPermission] = useState<NotificationPermission>("default");
  const [subscribed, setSubscribed] = useState(false);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (typeof window === "undefined" || !("serviceWorker" in navigator) || !("PushManager" in window)) {
      setSupported(false);
      return;
    }
    setPermission(Notification.permission);
    navigator.serviceWorker.getRegistration("/ghostline-push-sw.js").then((reg) => {
      if (reg) {
        reg.pushManager.getSubscription().then((sub) => {
          setSubscribed(!!sub);
        });
      }
    });
  }, []);

  const enablePush = async () => {
    setLoading(true);
    try {
      if (!supported) throw new Error("Push notifications are not supported in this browser");
      if (window.isSecureContext === false) {
        throw new Error("Push notifications require a secure (HTTPS) connection");
      }
      
      const perm = await Notification.requestPermission();
      setPermission(perm);
      if (perm !== "granted") {
        throw new Error("Notifications are blocked for Ghostline. Allow notifications in your browser settings and try again.");
      }

      const reg = await navigator.serviceWorker.register("/ghostline-push-sw.js", { scope: "/" });
      await navigator.serviceWorker.ready;

      const { public_key } = await fetchVapidKey();
      if (!public_key) {
        throw new Error("Push notifications are temporarily unavailable.");
      }
      const applicationServerKey = urlBase64ToUint8Array(public_key);

      // Check existing subscription
      const existingSub = await reg.pushManager.getSubscription();
      let sub = existingSub;

      const isSameKey = existingSub && areKeyBuffersEqual(existingSub.options?.applicationServerKey, applicationServerKey);

      if (!existingSub || !isSameKey) {
        if (existingSub) {
          try {
            await existingSub.unsubscribe();
          } catch (unsubErr) {
            console.warn("[WebPush] Stale subscription unsubscribe ignored:", unsubErr);
          }
        }
        sub = await reg.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: applicationServerKey as unknown as BufferSource,
        });
      }

      if (!sub) {
        throw new Error("Ghostline couldn't register this device for notifications. Please try again.");
      }

      const json = sub.toJSON();
      if (!json.endpoint || !json.keys?.p256dh || !json.keys?.auth) {
        throw new Error("Invalid push subscription format from browser");
      }

      await saveSub({
        data: {
          endpoint: json.endpoint,
          p256dh: json.keys.p256dh,
          auth: json.keys.auth,
          user_agent: navigator.userAgent.slice(0, 500),
        },
      });

      setSubscribed(true);
      toast.success("Notifications turned on");
    } catch (err: unknown) {
      const error = err instanceof Error ? err : new Error(String(err));
      const errName = error.name;
      const errMsg = error.message.toLowerCase();

      console.error("[WebPush] Registration failed:", error);

      if (errName === "NotAllowedError" || errMsg.includes("permission") || errMsg.includes("blocked")) {
        toast.error("Notifications are blocked. Allow them in browser settings.");
      } else if (errMsg.includes("not configured") || errMsg.includes("unavailable") || errMsg.includes("vapid")) {
        toast.error("Push notifications are temporarily unavailable.");
      } else if (errName === "AbortError" || errMsg.includes("push service error")) {
        toast.error("Ghostline couldn't register this device for notifications. If using Brave, enable 'Google Services for push' in browser settings.");
      } else if (errName === "InvalidAccessError" || errName === "InvalidCharacterError") {
        toast.error("Ghostline encountered an invalid key format. Please try again.");
      } else if (errMsg.includes("network") || errMsg.includes("fetch") || errMsg.includes("connect")) {
        toast.error("Couldn't connect to the notification service. Please try again.");
      } else if (errMsg.includes("service worker") || errMsg.includes("serviceworker")) {
        toast.error("Ghostline couldn't start its notification service. Please reload and try again.");
      } else {
        toast.error(error.message || "Ghostline couldn't register this device for notifications. Please try again.");
      }
    } finally {
      setLoading(false);
    }
  };

  const disablePush = async () => {
    setLoading(true);
    try {
      const reg = await navigator.serviceWorker.getRegistration("/ghostline-push-sw.js");
      if (reg) {
        const sub = await reg.pushManager.getSubscription();
        if (sub) {
          const endpoint = sub.endpoint;
          await sub.unsubscribe().catch(() => {});
          await removeSub({ data: { endpoint } }).catch(() => {});
        }
      }
      setSubscribed(false);
      toast.success("Notifications turned off");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not disable push");
    } finally {
      setLoading(false);
    }
  };

  const blocked = permission === "denied";
  const hint = !supported
    ? "Not supported in this browser"
    : blocked
      ? "Blocked. Allow notifications for this site in your browser settings"
      : "Get alerts when Ghostline is closed";

  return (
    <button
      role="switch"
      aria-checked={subscribed}
      onClick={subscribed ? disablePush : enablePush}
      disabled={loading || !supported || blocked}
      className="flex w-full items-center gap-4 px-4 py-3 text-left enabled:hover:bg-foreground/5"
    >
      <IconTile icon={BellRing} />
      <RowText label="New message alerts" hint={hint} />
      {loading ? (
        <Loader2 className="h-5 w-5 shrink-0 animate-spin text-muted-foreground" />
      ) : (
        <span
          aria-hidden
          className={[
            "h-7 w-12 shrink-0 rounded-full p-0.5 transition-colors",
            subscribed ? "bg-primary" : "bg-foreground/20",
            !supported || blocked ? "opacity-40" : "",
          ].join(" ")}
        >
          <span className={`block h-6 w-6 rounded-full bg-white shadow-sm transition-transform ${subscribed ? "translate-x-5" : ""}`} />
        </span>
      )}
    </button>
  );
}

// ── Appearance ─────────────────────────────────────────────────────────────────

const THEME_OPTIONS: { value: ThemeMode; label: string; previews: ("light" | "dark")[] }[] = [
  { value: "light", label: "White", previews: ["light"] },
  { value: "dark", label: "Black", previews: ["dark"] },
  { value: "system", label: "Match device", previews: ["light", "dark"] },
];

/** Each option previews itself: a small chat drawn in that theme's own colours. */
function ThemePicker() {
  const { theme, setTheme } = useTheme();
  return (
    <div role="radiogroup" aria-label="Theme" className="grid grid-cols-3 gap-3 p-4">
      {THEME_OPTIONS.map((opt) => {
        const active = theme === opt.value;
        return (
          <button
            key={opt.value}
            id={`theme-${opt.value}`}
            role="radio"
            aria-checked={active}
            onClick={() => setTheme(opt.value)}
            className="group text-center text-sm"
          >
            <span
              className={[
                "flex h-24 overflow-hidden rounded-xl border-2 transition-colors",
                active ? "border-primary" : "border-border group-hover:border-border-strong",
              ].join(" ")}
            >
              {opt.previews.map((p) => (
                <span key={p} className={`${p} flex flex-1 flex-col justify-center gap-1.5 bg-background px-2`}>
                  <span className="h-3.5 w-3/5 rounded-md bg-[var(--bubble-in)]" />
                  <span className="h-3.5 w-3/5 self-end rounded-md bg-[var(--bubble-out)]" />
                  <span className="h-3.5 w-2/5 rounded-md bg-[var(--bubble-in)]" />
                </span>
              ))}
            </span>
            <span className={`mt-2 block ${active ? "font-semibold text-foreground" : "text-muted-foreground"}`}>
              {opt.label}
            </span>
          </button>
        );
      })}
    </div>
  );
}

// ── Page ─────────────────────────────────────────────────────────────────────

function SettingsPage() {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const fetchProfile = useServerFn(getMyProfile);
  const me = useQuery({ queryKey: ["me"], queryFn: () => fetchProfile() });
  const name = me.data?.display_name ?? me.data?.username ?? "Your profile";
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
    <AppShell>
      <PageFrame title="Settings">
        <Link
          to="/profile"
          className="glass press relative flex items-center gap-4 rounded-2xl border border-border p-4"
        >
          <UserAvatar avatarUrl={me.data?.avatar_url} name={name} size="h-16 w-16 text-2xl" />
          <span className="min-w-0 flex-1">
            <span className="block truncate text-xl font-semibold text-foreground">{name}</span>
            {me.data?.username && (
              <span className="block truncate text-sm text-muted-foreground">@{me.data.username}</span>
            )}
            {me.data?.bio && <span className="mt-1 line-clamp-2 text-sm text-foreground/80">{me.data.bio}</span>}
          </span>
          <span className="shrink-0 rounded-full bg-foreground/10 px-4 py-2 text-sm font-semibold">Edit</span>
        </Link>

        <Section title="Appearance">
          <ThemePicker />
        </Section>

        <Section title="Notifications">
          <WebPushToggle />
          <Info icon={BellOff} label="Mute one chat" hint="Open the chat, tap the menu, then Mute notifications" />
        </Section>

        <Section title="Chats">
          <Row to="/starred" icon={Star} label="Starred messages" hint="Messages you saved" />
          <Row to="/blocked" icon={ShieldBan} label="Blocked contacts" hint="People who can't reach you" />
        </Section>

        <Section title="Account and security">
          <Row to="/change-password" icon={KeyRound} label="Change password" />
          <Row to="/devices" icon={Smartphone} label="Devices" hint="See and sign out other devices" />
          <Info
            icon={Lock}
            label="How your chats are protected"
            hint="Messages are encrypted on the way to our server, and only people in the chat can open them. End-to-end encryption for messages isn't available yet. Calls go directly between devices when possible, and are never recorded."
          />
        </Section>

        <div className="hidden lg:block">
          <Section title="Keyboard shortcuts">
            {SHORTCUTS.map(([keys, what]) => (
              <div key={keys} className="flex items-center justify-between gap-4 px-4 py-3 text-[15px]">
                <span>{what}</span>
                <kbd className="rounded-md border border-border bg-foreground/5 px-2 py-0.5 font-sans text-[13px] text-muted-foreground">
                  {keys}
                </kbd>
              </div>
            ))}
          </Section>
        </div>

        <Section>
          <button
            onClick={() => setConfirmingLogout(true)}
            className="flex w-full items-center gap-4 px-4 py-3.5 text-base text-destructive hover:bg-destructive/10"
          >
            <IconTile icon={LogOut} danger /> Log out
          </button>
        </Section>
        <p className="mt-6 text-center text-xs text-muted-foreground">Ghostline 1.0</p>

        {confirmingLogout && (
          <ConfirmDialog
            title="Log out?"
            body="You'll need your email and password to sign in again on this device."
            action="Log out"
            onCancel={() => setConfirmingLogout(false)}
            onConfirm={() => {
              setConfirmingLogout(false);
              void signOut();
            }}
          />
        )}
      </PageFrame>
    </AppShell>
  );
}
