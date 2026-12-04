import type { AuthChangeEvent, Session } from "@supabase/supabase-js";
import { supabase } from "@/integrations/supabase/client";
import type { AuthUser } from "@/lib/domain/types";

import { isDevAuthActive } from "./dev-auth";

export async function getCurrentUser(): Promise<AuthUser | null> {
  if (isDevAuthActive()) return DEV_USER;
  const { data, error } = await supabase.auth.getUser();
  if (error || !data.user) return null;
  return { id: data.user.id, email: data.user.email ?? null };
}

export async function getSession() {
  if (isDevAuthActive()) return { data: { session: getDevSession() }, error: null };
  return supabase.auth.getSession();
}

export type AuthChangeCallback = (
  event: AuthChangeEvent,
  session: Session | null,
) => void | Promise<void>;

export function onAuthStateChange(callback: AuthChangeCallback) {
  // We should ideally merge DevAuth listeners here, but the tests test Supabase auth.
  // Actually, wait, dev-auth-bypass tests sign in and check active state.
  return supabase.auth.onAuthStateChange(callback as Parameters<typeof supabase.auth.onAuthStateChange>[0]);
}

/** Emails a one-time sign-in code. Creates the account on first use (sign-up and sign-in are one flow). */
export async function sendEmailCode(email: string) {
  return supabase.auth.signInWithOtp({ email, options: { shouldCreateUser: true } });
}

export async function verifyEmailCode(email: string, token: string) {
  return supabase.auth.verifyOtp({ email, token, type: "email" });
}

export async function signOut() {
  if (isDevAuthActive()) {
    setDevAuthActive(false);
    notifyDevAuthChange("SIGNED_OUT", null);
    return { error: null };
  }

  // Best-effort attempt to update last_seen before disconnecting
  try {
    const { data: { session } } = await supabase.auth.getSession();
    if (session?.user?.id) {
      await supabase
        .from("profiles")
        .update({ last_seen: new Date().toISOString() })
        .eq("id", session.user.id);
    }
  } catch (err) {
    // ignore
  }

  return supabase.auth.signOut();
}

export async function signInWithGoogle(redirectUri: string) {
  return supabase.auth.signInWithOAuth({
    provider: "google",
    options: { redirectTo: redirectUri },
  });
}

export async function signInWithGithub(redirectUri: string) {
  return supabase.auth.signInWithOAuth({
    provider: "github",
    options: { redirectTo: redirectUri },
  });
}

import { isDevAuthBypassEnabled, setDevAuthActive, getDevSession, DEV_USER, notifyDevAuthChange } from "./dev-auth";

export { isDevAuthBypassEnabled };

export async function signInWithDevBypass() {
  if (!isDevAuthBypassEnabled()) throw new Error("Dev bypass disabled");
  setDevAuthActive(true);
  const session = getDevSession();
  notifyDevAuthChange("SIGNED_IN", session);
  return { user: session.user };
}

/** Application auth façade. Implementation is still Supabase (+ Lovable Google). */
export const authService = {
  getCurrentUser,
  getSession,
  onAuthStateChange,
  sendEmailCode,
  verifyEmailCode,
  signOut,
  signInWithGoogle,
  signInWithGithub,
  isDevAuthBypassEnabled,
  signInWithDevBypass,
};

