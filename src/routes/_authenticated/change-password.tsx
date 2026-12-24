import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { toast } from "sonner";
import { AppShell, PageFrame } from "@/components/app-shell";
import { AuthField, AuthSubmit, MIN_PASSWORD_LENGTH } from "@/components/auth-card";
import { getPasswordUpdateErrorMessage } from "@/lib/auth/auth-error";
import { authService } from "@/lib/auth/session";

export const Route = createFileRoute("/_authenticated/change-password")({
  head: () => ({ meta: [{ title: "Change password · Ghostline" }] }),
  component: ChangePasswordPage,
});

function ChangePasswordPage() {
  const navigate = useNavigate();
  const [current, setCurrent] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (password.length < MIN_PASSWORD_LENGTH) {
      setError(`Use at least ${MIN_PASSWORD_LENGTH} characters for your new password.`);
      return;
    }
    if (password !== confirm) {
      setError("The new passwords don't match.");
      return;
    }
    setLoading(true);
    try {
      const { error, wrongPassword } = await authService.changePassword(current, password);
      if (error) {
        setError(wrongPassword ? "Your current password is wrong." : getPasswordUpdateErrorMessage(error));
        return;
      }
      toast.success("Password changed");
      navigate({ to: "/settings" });
    } catch (err) {
      setError(getPasswordUpdateErrorMessage(err));
    } finally {
      setLoading(false);
    }
  };

  return (
    <AppShell>
      <PageFrame title="Change password" back="/settings">
        <form onSubmit={handleSubmit} className="glass relative mt-2 grid gap-4 rounded-2xl border border-border p-5">
          <AuthField
            id="current-password"
            label="Current password"
            type="password"
            autoComplete="current-password"
            value={current}
            onChange={(e) => setCurrent(e.target.value)}
          />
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
          <p className="text-center text-sm text-muted-foreground">
            Forgot it, or signed up with a code?{" "}
            <Link to="/forgot-password" className="font-semibold text-primary hover:underline">
              Get a reset link
            </Link>
          </p>
        </form>
      </PageFrame>
    </AppShell>
  );
}
