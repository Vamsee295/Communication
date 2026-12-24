import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { z } from "zod";
import { authService } from "@/lib/auth/session";
import { getSigninErrorMessage, getSignupErrorMessage, isEmailNotConfirmed } from "@/lib/auth/auth-error";
import { AuthCard, AuthField, AuthSubmit, MIN_PASSWORD_LENGTH } from "@/components/auth-card";
import { popRevocationReason } from "@/lib/auth/session-revocation";
import { rotateDeviceKey } from "@/lib/device-key";

const searchSchema = z.object({
  mode: z.enum(["signin", "signup"]).optional(),
});

export const Route = createFileRoute("/auth")({
  // Client-only: the page depends on the browser session, and server-rendering it
  // produced a hydration mismatch (server streamed a pending Suspense boundary).
  ssr: false,
  head: () => ({ meta: [{ title: "Sign in · Ghostline" }] }),
  validateSearch: searchSchema,
  component: AuthPage,
});

function AuthPage() {
  const { mode = "signin" } = Route.useSearch();
  const navigate = useNavigate();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState<string | null>(null);
  /** Address waiting for confirmation: swaps the form for "check your email". */
  const [unconfirmed, setUnconfirmed] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [googleLoading, setGoogleLoading] = useState(false);
  const [githubLoading, setGithubLoading] = useState(false);

  const signup = mode === "signup";
  const confirmUrl = () => `${window.location.origin}/auth`;

  useEffect(() => {
    const reason = popRevocationReason();
    if (reason) toast.warning(reason);

    // Covers a session that already exists and one arriving from a confirmation or OAuth link.
    authService.getSession().then(({ data }) => {
      if (data.session && !reason) navigate({ to: "/chats", replace: true });
    });
  }, [navigate]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const address = email.trim().toLowerCase();

    if (signup && password.length < MIN_PASSWORD_LENGTH) {
      setError(`Use at least ${MIN_PASSWORD_LENGTH} characters for your password.`);
      return;
    }
    if (signup && password !== confirm) {
      setError("The passwords don't match.");
      return;
    }

    setLoading(true);
    try {
      // Before signing in: a key revoked earlier would get the new session signed out again.
      rotateDeviceKey();
      if (signup) {
        const { data, error } = await authService.signUpWithPassword(address, password, confirmUrl());
        if (error) {
          setError(getSignupErrorMessage(error).message);
          return;
        }
        // Supabase answers the same way for an address that already has an account, and so do we:
        // saying otherwise would let anyone check who uses Ghostline.
        if (!data.session) {
          setUnconfirmed(address);
          return;
        }
      } else {
        const { error } = await authService.signInWithPassword(address, password);
        if (error) {
          if (isEmailNotConfirmed(error)) setUnconfirmed(address);
          else setError(getSigninErrorMessage(error));
          return;
        }
      }
      // The /_authenticated guard sends accounts without a username to onboarding.
      navigate({ to: "/chats", replace: true });
    } catch (err) {
      setError(getSignupErrorMessage(err).message);
    } finally {
      setLoading(false);
    }
  };

  const resend = async () => {
    if (!unconfirmed) return;
    setLoading(true);
    try {
      const { error } = await authService.resendVerificationEmail(unconfirmed, confirmUrl());
      if (error) toast.error(getSignupErrorMessage(error).message);
      else toast.success("Confirmation email sent");
    } catch (err) {
      toast.error(getSignupErrorMessage(err).message);
    } finally {
      setLoading(false);
    }
  };

  const handleGoogle = async () => {
    rotateDeviceKey();
    setGoogleLoading(true);
    try {
      const { error } = await authService.signInWithGoogle(`${window.location.origin}/auth`);
      if (error) throw error;
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Google sign-in failed");
      setGoogleLoading(false);
    }
  };

  const handleGithub = async () => {
    rotateDeviceKey();
    setGithubLoading(true);
    try {
      const { error } = await authService.signInWithGithub(`${window.location.origin}/auth`);
      if (error) throw error;
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "GitHub sign-in failed");
      setGithubLoading(false);
    }
  };

  if (unconfirmed) {
    return (
      <AuthCard
        title="Check your email"
        subtitle={`If ${unconfirmed} is new to Ghostline, we've sent a link to confirm it. Open the link to finish.`}
      >
        <AuthSubmit type="button" onClick={resend} loading={loading}>
          Resend email
        </AuthSubmit>
        <p className="mt-5 text-center text-sm text-muted-foreground">
          Already have an account?{" "}
          <Link
            to="/auth"
            search={{ mode: "signin" }}
            onClick={() => setUnconfirmed(null)}
            className="font-semibold text-primary hover:underline"
          >
            Sign in
          </Link>{" "}
          or{" "}
          <Link to="/forgot-password" className="font-semibold text-primary hover:underline">
            reset your password
          </Link>
        </p>
      </AuthCard>
    );
  }

  return (
    <AuthCard
      title={signup ? "Create your account" : "Sign in to Ghostline"}
      subtitle={signup ? "Private messages and calls with your friends." : "Welcome back."}
    >
      <form onSubmit={handleSubmit} className="grid gap-4">
        <AuthField
          id="auth-email"
          label="Email address"
          type="email"
          autoComplete="email"
          inputMode="email"
          placeholder="name@example.com"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
        />
        <AuthField
          id="auth-password"
          label="Password"
          type="password"
          autoComplete={signup ? "new-password" : "current-password"}
          placeholder={signup ? `At least ${MIN_PASSWORD_LENGTH} characters` : undefined}
          value={password}
          onChange={(e) => setPassword(e.target.value)}
        />
        {signup ? (
          <AuthField
            id="auth-confirm"
            label="Confirm password"
            type="password"
            autoComplete="new-password"
            value={confirm}
            onChange={(e) => setConfirm(e.target.value)}
          />
        ) : (
          <Link
            to="/forgot-password"
            className="-mt-1 justify-self-end text-sm font-medium text-primary hover:underline"
          >
            Forgot password?
          </Link>
        )}
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        <AuthSubmit loading={loading}>{signup ? "Create account" : "Sign in"}</AuthSubmit>
      </form>

      <p className="mt-5 text-center text-sm text-muted-foreground">
        {signup ? "Already have an account?" : "New to Ghostline?"}{" "}
        <Link
          to="/auth"
          search={{ mode: signup ? "signin" : "signup" }}
          onClick={() => {
            setError(null);
            setConfirm("");
          }}
          className="font-semibold text-primary hover:underline"
        >
          {signup ? "Sign in" : "Create an account"}
        </Link>
      </p>

      {/* OAuth Divider */}
      <div className="mt-7 flex items-center gap-4">
        <div className="h-px flex-1 bg-border" />
        <span className="text-[13px] text-muted-foreground">Or continue with</span>
        <div className="h-px flex-1 bg-border" />
      </div>

      {/* OAuth Actions */}
      <div className="mt-6 grid grid-cols-2 gap-3">
        <button
          type="button"
          onClick={handleGoogle}
          disabled={googleLoading || githubLoading || loading}
          className="rounded-full transition active:scale-95 flex h-12 w-full items-center justify-center gap-2 bg-surface-2 disabled:opacity-60"
          aria-label="Continue with Google"
        >
          {googleLoading ? (
            <>
              <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
              <span className="text-[14px] font-medium text-foreground">Connecting...</span>
            </>
          ) : (
            <>
              <GoogleIcon />
              <span className="text-[14px] font-semibold text-foreground">Google</span>
            </>
          )}
        </button>
        
        <button
          type="button"
          onClick={handleGithub}
          disabled={googleLoading || githubLoading || loading}
          className="rounded-full transition active:scale-95 flex h-12 w-full items-center justify-center gap-2 bg-surface-2 disabled:opacity-60"
          aria-label="Continue with GitHub"
        >
          {githubLoading ? (
            <>
              <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
              <span className="text-[14px] font-medium text-foreground">Connecting...</span>
            </>
          ) : (
            <>
              <GithubIcon />
              <span className="text-[14px] font-semibold text-foreground">GitHub</span>
            </>
          )}
        </button>
      </div>
    </AuthCard>
  );
}

function GoogleIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden>
      <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" />
      <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.99.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" />
      <path fill="#FBBC05" d="M5.84 14.09A6.995 6.995 0 0 1 5.47 12c0-.73.13-1.43.36-2.09V7.07H2.18a11 11 0 0 0 0 9.86l3.66-2.84z" />
      <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84C6.71 7.31 9.14 5.38 12 5.38z" />
    </svg>
  );
}

function GithubIcon() {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" aria-hidden>
      <path fillRule="evenodd" clipRule="evenodd" fill="currentColor" d="M12 2C6.477 2 2 6.477 2 12c0 4.42 2.865 8.166 6.839 9.489.5.092.682-.217.682-.482 0-.237-.008-.866-.013-1.7-2.782.603-3.369-1.34-3.369-1.34-.454-1.156-1.11-1.462-1.11-1.462-.908-.62.069-.608.069-.608 1.003.07 1.531 1.03 1.531 1.03.892 1.529 2.341 1.087 2.91.831.092-.646.35-1.086.636-1.336-2.22-.253-4.555-1.11-4.555-4.943 0-1.091.39-1.984 1.029-2.683-.103-.253-.446-1.27.098-2.647 0 0 .84-.269 2.75 1.025A9.578 9.578 0 0112 6.836c.85.004 1.705.114 2.504.336 1.909-1.294 2.747-1.025 2.747-1.025.546 1.379.203 2.394.1 2.647.64.699 1.028 1.592 1.028 2.683 0 3.842-2.339 4.687-4.566 4.935.359.309.678.919.678 1.852 0 1.336-.012 2.415-.012 2.743 0 .267.18.578.688.48C19.138 20.161 22 16.418 22 12c0-5.523-4.477-10-10-10z" />
    </svg>
  );
}


