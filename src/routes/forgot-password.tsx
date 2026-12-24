import { LinkButton } from "@/components/ui/button";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useState } from "react";
import { AuthCard, AuthField, AuthSubmit } from "@/components/auth-card";
import { authService } from "@/lib/auth/session";

export const Route = createFileRoute("/forgot-password")({
  ssr: false,
  head: () => ({ meta: [{ title: "Forgot password · Ghostline" }] }),
  component: ForgotPasswordPage,
});

function ForgotPasswordPage() {
  const [email, setEmail] = useState("");
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    const address = email.trim().toLowerCase();
    try {
      const { error } = await authService.resetPasswordForEmail(
        address,
        `${window.location.origin}/reset-password`,
      );
      if (error) console.error("[forgot-password]", error);
      // status 0 = never reached the server. Anything else gets the same answer as success,
      // so this page can't be used to find out who has an account.
      if (error && !error.status) setError("Check your connection and try again.");
      else setSentTo(address);
    } catch (err) {
      console.error("[forgot-password]", err);
      setError("Check your connection and try again.");
    } finally {
      setLoading(false);
    }
  };

  const backLink = (
    <p className="mt-5 text-center text-sm">
      <Link to="/auth" search={{ mode: "signin" }} className="font-semibold text-primary hover:underline">
        Back to sign in
      </Link>
    </p>
  );

  if (sentTo) {
    return (
      <AuthCard
        title="Check your email"
        subtitle={`If ${sentTo} has an account, we've sent a link to choose a new password.`}
      >
        <p className="text-center text-sm text-muted-foreground">
          Nothing after a few minutes? Check your spam folder, or{" "}
          <LinkButton onClick={() => setSentTo(null)}>
            try again
          </LinkButton>
          .
        </p>
        {backLink}
      </AuthCard>
    );
  }

  return (
    <AuthCard title="Forgot your password?" subtitle="Enter your email and we'll send you a link to choose a new one.">
      <form onSubmit={handleSubmit} className="grid gap-4">
        <AuthField
          id="forgot-email"
          label="Email address"
          type="email"
          autoComplete="email"
          inputMode="email"
          placeholder="name@example.com"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
        />
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        <AuthSubmit loading={loading}>Send reset link</AuthSubmit>
      </form>
      {backLink}
    </AuthCard>
  );
}
