import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useState } from "react";
import { KeyRound } from "lucide-react";
import { toast } from "sonner";
import { PageFrame } from "@/components/app-shell";
import { Group, Line } from "@/components/settings/controls";
import { Button } from "@/components/ui/button";
import { Dialog, DialogHeader } from "@/components/ui/dialog";
import { Field } from "@/components/ui/field";
import { Row } from "@/components/ui/row";
import { authService } from "@/lib/auth/session";
import { getMyProfile } from "@/lib/profile.functions";

export const Route = createFileRoute("/_authenticated/_settings/account")({
  head: () => ({ meta: [{ title: "Account · Ghostline" }] }),
  component: AccountPage,
});

function AccountPage() {
  const { user } = Route.useRouteContext();
  const fetchProfile = useServerFn(getMyProfile);
  const me = useQuery({ queryKey: ["me"], queryFn: () => fetchProfile() });
  const [changing, setChanging] = useState(false);
  const joined = me.data?.created_at;
  return (
    <PageFrame title="Account" back="/settings">
      <Group>
        <Line label="Email" hint={user.email ?? "None"}>
          <Button size="sm" variant="secondary" onClick={() => setChanging(true)}>
            Change
          </Button>
        </Line>
        {joined && (
          <Line label="Joined">
            <span className="shrink-0 text-base text-muted-foreground">
              {new Date(joined).toLocaleDateString([], { day: "numeric", month: "long", year: "numeric" })}
            </span>
          </Line>
        )}
      </Group>
      <div className="-mx-3 mt-4">
        <Row to="/change-password" icon={KeyRound} label="Change password" />
      </div>
      {changing && <ChangeEmail onClose={() => setChanging(false)} />}
    </PageFrame>
  );
}

function ChangeEmail({ onClose }: { onClose: () => void }) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const submit = async () => {
    setBusy(true);
    setError("");
    try {
      if ((await authService.confirmPassword(password)) === "wrong") return setError("That password is wrong.");
      const { error } = await authService.changeEmail(email.trim(), `${window.location.origin}/auth`);
      if (error) return setError(error.message);
      toast.success("Check your email", { description: "Open the link we sent to finish the change." });
      onClose();
    } catch {
      setError("Couldn't reach the server. Try again.");
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog onClose={onClose}>
      <DialogHeader title="Change email" onClose={onClose} />
      <form
        className="grid gap-4 px-5 pb-6 pt-2"
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        <Field id="new-email" label="New email" type="email" required autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} />
        <Field id="email-password" label="Your password" type="password" required autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} />
        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}
        <Button type="submit" loading={busy} className="justify-self-end">
          Send link
        </Button>
      </form>
    </Dialog>
  );
}
