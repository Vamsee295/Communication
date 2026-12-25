import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";
import { PageFrame } from "@/components/app-shell";
import { Group, Line } from "@/components/settings/controls";
import { Button } from "@/components/ui/button";
import { Dialog, DialogHeader } from "@/components/ui/dialog";
import { Field } from "@/components/ui/field";
import { authService } from "@/lib/auth/session";
import { clearMediaCache } from "@/lib/authenticated-media";
import { rotateDeviceKey } from "@/lib/device-key";
import type { Message } from "@/lib/domain/types";
import { canDeleteAccount, deleteMyAccount, exportMyData } from "@/lib/preferences.functions";
import { listMyMessages } from "@/lib/sealed-messages";

export const Route = createFileRoute("/_authenticated/_settings/your-data")({
  head: () => ({ meta: [{ title: "Your data · Ghostline" }] }),
  component: YourDataPage,
});

async function buildExport(email: string | null) {
  const about = await exportMyData();
  const messages: object[] = [];
  let after: string | undefined;
  for (;;) {
    const page: Message[] = await listMyMessages(after);
    // Opened here on the device. Some may be from before this device had the keys.
    for (const m of page) messages.push({ chat: m.conversation_id, sent: m.created_at, edited: m.edited_at, text: m.locked ? null : m.body, ...(m.locked ? { note: "Encrypted, and this device can't open it" } : {}) });
    after = page.at(-1)?.id;
    if (page.length < 500) break;
  }
  const file = { made: new Date().toISOString(), email, ...about, messages_i_sent: messages };
  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob([JSON.stringify(file, null, 2)], { type: "application/json" }));
  link.download = `ghostline-${new Date().toISOString().slice(0, 10)}.json`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 10_000);
}

function YourDataPage() {
  const { user } = Route.useRouteContext();
  const can = useQuery({ queryKey: ["can-delete-account"], queryFn: () => canDeleteAccount(), staleTime: Infinity });
  const [deleting, setDeleting] = useState(false);
  const save = useMutation({
    mutationFn: () => buildExport(user.email),
    onError: () => toast.error("Couldn't prepare your data. Try again."),
  });
  return (
    <PageFrame title="Your data" back="/settings">
      <Group>
        <Line label="Download my data" hint="Your profile, settings, friends, chats, calls and every message you sent, as one file. What others wrote isn't in it.">
          <Button size="sm" variant="secondary" loading={save.isPending} onClick={() => save.mutate()}>
            Download
          </Button>
        </Line>
      </Group>
      <Group title="What we keep">
        <Line label="Messages" hint="Kept until you delete them or your account." />
        <Line
          label="Vanish messages"
          hint="Never saved. They go straight to the other people's screens and disappear after 30 seconds, or when vanish mode ends. Someone can still take a screenshot or a photo."
        />
      </Group>
      <Group title="Delete account">
        <Line
          label="Delete my account"
          hint={can.data === false ? "Not available here yet: the server needs its Supabase service key first." : "Removes you and everything you sent, for good."}
        >
          <Button size="sm" variant="quiet-danger" disabled={can.data !== true} onClick={() => setDeleting(true)}>
            Delete
          </Button>
        </Line>
      </Group>
      {deleting && <DeleteAccount onClose={() => setDeleting(false)} />}
    </PageFrame>
  );
}

function DeleteAccount({ onClose }: { onClose: () => void }) {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const [password, setPassword] = useState("");
  const [sure, setSure] = useState(false);
  const erase = useMutation({
    mutationFn: async () => {
      if ((await authService.confirmPassword(password)) === "wrong") throw new Error("That password is wrong.");
      await deleteMyAccount();
      await qc.cancelQueries();
      qc.clear();
      clearMediaCache();
      rotateDeviceKey();
      await authService.forgetSession().catch(() => {});
      toast.success("Your account is deleted");
      void navigate({ to: "/auth", replace: true });
    },
  });
  return (
    <Dialog onClose={onClose}>
      <DialogHeader title="Delete your account?" onClose={onClose} />
      <form
        className="overflow-y-auto px-5 pb-6"
        onSubmit={(e) => {
          e.preventDefault();
          if (sure) erase.mutate();
        }}
      >
        <ul className="list-disc space-y-1.5 pl-5 text-base text-muted-foreground">
          <li>Your profile, settings, friends and devices are removed.</li>
          <li>One-to-one chats disappear for the other person too.</li>
          <li>In groups, your messages and files go. Groups you own pass to an admin or the longest member.</li>
          <li>We keep no copy, so it can't be undone. Backups our database provider makes run out by themselves.</li>
        </ul>
        <div className="mt-5">
          <Field id="delete-password" label="Your password" type="password" required autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} />
        </div>
        <label className="mt-4 flex items-center gap-3 text-base">
          <input type="checkbox" checked={sure} onChange={(e) => setSure(e.target.checked)} className="h-5 w-5 accent-[var(--destructive)]" />
          I understand this is permanent
        </label>
        {erase.isError && (
          <p role="alert" className="mt-3 text-sm text-destructive">
            {erase.error.message}
          </p>
        )}
        <div className="mt-5 flex justify-end gap-2.5">
          <Button variant="secondary" onClick={onClose}>
            Keep my account
          </Button>
          <Button type="submit" variant="danger" loading={erase.isPending} disabled={!sure || !password}>
            Delete for good
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
