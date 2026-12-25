import { createFileRoute, Outlet, redirect, useRouterState } from "@tanstack/react-router";
import { useEffect } from "react";
import { AppShell } from "@/components/app-shell";
import { BootScreen } from "@/components/boot-screen";
import { useLiveInbox } from "@/hooks/use-live-inbox";
import { useThisDevice } from "@/hooks/use-this-device";
import { loadPreferences } from "@/lib/my-preferences";
import { authService } from "@/lib/auth/session";
import { getMyProfile } from "@/lib/profile.functions";
import { validateDeviceSession } from "@/lib/devices.functions";
import { getDeviceKey } from "@/lib/device-key";
import { handleSessionRevocation } from "@/lib/auth/session-revocation";

let cachedUser: { id: string; email: string | null } | null = null;
type CachedProfile = { id: string; username?: string | null } | null;
let cachedProfile: CachedProfile = null;
let lastValidationTime = 0;
const VALIDATION_THROTTLE_MS = 30_000;
/** How long opening the app waits for the profile before going on without it. Once, not on every page. */
const PROFILE_WAIT_MS = 4_000;
let profileRequest: Promise<CachedProfile> | null = null;
let profileDeadline: number | null = null;

// Reset cache on logout
if (typeof window !== "undefined") {
  authService.onAuthStateChange((event) => {
    if (event === "SIGNED_OUT") {
      cachedUser = null;
      cachedProfile = null;
      profileRequest = null;
      profileDeadline = null;
      lastValidationTime = 0;
    }
  });
}

export const Route = createFileRoute("/_authenticated")({
  ssr: false,
  beforeLoad: async ({ location }) => {
    // 1. Fast local session verification
    const { data: { session } } = await authService.getSession();
    if (!session?.user) {
      cachedUser = null;
      cachedProfile = null;
      // A full load: swapping pages while the first one is still hydrating draws it twice.
      throw redirect({ to: "/auth", reloadDocument: true });
    }

    const user = cachedUser && cachedUser.id === session.user.id
      ? cachedUser
      : { id: session.user.id, email: session.user.email ?? null };
    cachedUser = user;

    // 2. Throttled background device validation (non-blocking for UI transitions)
    const now = Date.now();
    if (now - lastValidationTime > VALIDATION_THROTTLE_MS) {
      lastValidationTime = now;
      const deviceKey = getDeviceKey(user.id);
      void validateDeviceSession({ data: { device_key: deviceKey } })
        .then(async (validation) => {
          if (validation && !validation.valid && validation.reason === "revoked") {
            await handleSessionRevocation();
          }
        })
        .catch(() => {});
    }

    // 3. Fast cached profile check
    let profile = cachedProfile;
    if (!profile || profile.id !== user.id) {
      try {
        profileDeadline ??= now + PROFILE_WAIT_MS;
        const wait = Math.max(0, profileDeadline - now);
        profileRequest ??= getMyProfile()
          .then((p) => (cachedProfile = p ?? null))
          .finally(() => (profileRequest = null));
        profile = await Promise.race([
          profileRequest,
          new Promise<never>((_, reject) => setTimeout(() => reject(new Error("Timed out")), wait)),
        ]);
      } catch (err) {
        // Only the username check below needs it, so a dropped request mustn't block the whole app.
        // Pages load the profile themselves and keep trying; the chat list does this check again.
        console.error("[Ghostline] Couldn't load the profile yet:", err);
        return { user, profile: null };
      }
    }

    const hasUsername = !!profile?.username;

    // Redirect to onboarding if they don't have a username and aren't already there
    if (!hasUsername && location.pathname !== "/onboarding") {
      throw redirect({ to: "/onboarding" });
    }

    // If they have a username but try to access onboarding, send them away
    if (hasUsername && location.pathname === "/onboarding") {
      throw redirect({ to: "/chats" });
    }

    return { user, profile };
  },
  pendingComponent: BootScreen,
  component: SignedIn,
});

function SignedIn() {
  const { user } = Route.useRouteContext();
  useLiveInbox(user.id);
  useThisDevice(user.id);
  useEffect(() => {
    loadPreferences().catch((err) => console.warn("[Ghostline] Couldn't load settings:", err));
  }, [user.id]);
  const settingUp = useRouterState({ select: (s) => s.location.pathname === "/onboarding" });
  if (settingUp) return <Outlet />;
  return (
    <AppShell>
      <Outlet />
    </AppShell>
  );
}
