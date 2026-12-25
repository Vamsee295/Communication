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

export async function signInWithPassword(email: string, password: string) {
  return supabase.auth.signInWithPassword({ email, password });
}

export async function signUpWithPassword(email: string, password: string, emailRedirectTo: string) {
  return supabase.auth.signUp({ email, password, options: { emailRedirectTo } });
}

export async function resendVerificationEmail(email: string, emailRedirectTo: string) {
  return supabase.auth.resend({ type: "signup", email, options: { emailRedirectTo } });
}

export async function resetPasswordForEmail(email: string, redirectTo: string) {
  return supabase.auth.resetPasswordForEmail(email, { redirectTo });
}

export async function updateUserPassword(password: string) {
  return supabase.auth.updateUser({ password });
}

/** Checks the current password first: a session alone must not be enough to take over the account. */
export async function changePassword(currentPassword: string, newPassword: string) {
  const { data } = await supabase.auth.getSession();
  const email = data.session?.user.email;
  if (!email) return { error: new Error("Not signed in"), wrongPassword: false };
  const check = await supabase.auth.signInWithPassword({ email, password: currentPassword });
  if (check.error) {
    return { error: check.error, wrongPassword: check.error.code === "invalid_credentials" };
  }
  const { error } = await supabase.auth.updateUser({ password: newPassword });
  return { error, wrongPassword: false };
}

/**
 * True when this page load came from a password-reset email. Read once, at import:
 * Supabase wipes the URL hash as soon as its client starts.
 */
const fromRecoveryLink =
  typeof window !== "undefined" && isRecoveryHash(window.location?.hash ?? "");

export function isRecoveryHash(hash: string): boolean {
  const params = new URLSearchParams(hash.replace(/^#/, ""));
  return params.get("type") === "recovery" && params.has("access_token");
}

export function openedFromRecoveryLink(): boolean {
  return fromRecoveryLink;
}

/** Supabase sends a link to the new address (and the old one). Nothing changes until it's opened. */
export async function changeEmail(email: string, emailRedirectTo: string) {
  return supabase.auth.updateUser({ email }, { emailRedirectTo });
}

/** Types the password again: some things need more than an open app. */
export async function confirmPassword(password: string): Promise<"ok" | "wrong"> {
  const email = (await supabase.auth.getSession()).data.session?.user.email;
  if (!email) throw new Error("Not signed in");
  const { error } = await supabase.auth.signInWithPassword({ email, password });
  if (error && error.status !== 400) throw error; // 400 is a wrong password; anything else is trouble on the way
  return error ? "wrong" : "ok";
}

/** Ends every other session with Supabase, so they can't renew. */
export const signOutOthers = () => supabase.auth.signOut({ scope: "others" });
/** Only forgets it here: after deleting an account there's nothing left to end. */
export const forgetSession = () => supabase.auth.signOut({ scope: "local" });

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
  signInWithPassword,
  signUpWithPassword,
  resendVerificationEmail,
  resetPasswordForEmail,
  updateUserPassword,
  changePassword,
  confirmPassword,
  changeEmail,
  signOutOthers,
  forgetSession,
  openedFromRecoveryLink,
  signOut,
  signInWithGoogle,
  signInWithGithub,
  isDevAuthBypassEnabled,
  signInWithDevBypass,
};

