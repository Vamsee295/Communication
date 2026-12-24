import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { AuthCard, AuthField, AuthSubmit, MIN_PASSWORD_LENGTH } from "@/components/auth-card";
import { getPasswordUpdateErrorMessage } from "@/lib/auth/auth-error";
import { authService } from "@/lib/auth/session";
import { rotateDeviceKey } from "@/lib/device-key";

export const Route = createFileRoute("/reset-password")({
  ssr: false,
  head: () => ({ meta: [{ title: "New password · Ghostline" }] }),
  component: ResetPasswordPage,
});

function ResetPasswordPage() {
  const navigate = useNavigate();
  const [state, setState] = useState<"checking" | "ready" | "invalid">("checking");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    // An ordinary signed-in session isn't enough: otherwise anyone at an unlocked
    // computer could change the password without knowing the old one.
    if (!authService.openedFromRecoveryLink()) {
      setState("invalid");
      return;
    }
    // getSession waits for Supabase to finish reading the link.
    authService
      .getSession()
      .then(({ data }) => setState(data.session ? "ready" : "invalid"))
      .catch(() => setState("invalid"));
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (password.length < MIN_PASSWORD_LENGTH) {
      setError(`Use at least ${MIN_PASSWORD_LENGTH} characters for your password.`);
      return;
    }
    if (password !== confirm) {
      setError("The passwords don't match.");
      return;
    }
    setLoading(true);
    try {
      const { error } = await authService.updateUserPassword(password);
      if (error) {
        setError(getPasswordUpdateErrorMessage(error));
        return;
      }
      // Signs out every device, so whoever knew the old password is locked out too.
      rotateDeviceKey();
      await authService.signOut().catch(() => {});
      toast.success("Password changed. Sign in with your new password.");
      navigate({ to: "/auth", search: { mode: "signin" }, replace: true });
    } catch (err) {
      setError(getPasswordUpdateErrorMessage(err));
    } finally {
      setLoading(false);
    }
  };

  if (state === "checking") return <AuthCard title="Checking your link" subtitle="One moment." />;

  if (state === "invalid") {
    return (
      <AuthCard
        title="This link doesn't work"
        subtitle="Reset links can be used once and expire after a while. Request a new one to continue."
      >
        <Link
          to="/forgot-password"
          className="press flex h-12 items-center justify-center rounded-full bg-primary text-base font-semibold text-primary-foreground"
        >
          Send a new link
        </Link>
        <p className="mt-5 text-center text-sm">
          <Link to="/auth" search={{ mode: "signin" }} className="font-semibold text-primary hover:underline">
            Back to sign in
          </Link>
        </p>
      </AuthCard>
    );
  }

  return (
    <AuthCard title="Choose a new password" subtitle="You'll be signed out on all your devices.">
      <form onSubmit={handleSubmit} className="grid gap-4">
        <AuthField
          id="new-password"
          label="New password"
          type="password"
          autoComplete="new-password"
          placeholder={`At least ${MIN_PASSWORD_LENGTH} characters`}
          value={password}
          onChange={(e) => setPassword(e.target.value)}
        />
        <AuthField
          id="confirm-password"
          label="Confirm new password"
          type="password"
          autoComplete="new-password"
          value={confirm}
          onChange={(e) => setConfirm(e.target.value)}
        />
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        <AuthSubmit loading={loading}>Change password</AuthSubmit>
      </form>
    </AuthCard>
  );
}
