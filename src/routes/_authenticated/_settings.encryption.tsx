import { createFileRoute, Link } from "@tanstack/react-router";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState, type ReactNode } from "react";
import { Copy, Download } from "lucide-react";
import { toast } from "sonner";
import { PageFrame } from "@/components/app-shell";
import { Code } from "@/components/chat/safety-code";
import { Empty } from "@/components/empty";
import { LoadState } from "@/components/load-state";
import { Button } from "@/components/ui/button";
import { Dialog, DialogHeader } from "@/components/ui/dialog";
import { Field } from "@/components/ui/field";
import { useMyEncryption } from "@/hooks/use-my-encryption";
import { newRecoveryKey } from "@/lib/e2ee/recovery";
import { approveDevice, enterRecoveryKey, startUsingRecoveryKey, topUpRecovery, type MyDevice } from "@/lib/my-encryption";

export const Route = createFileRoute("/_authenticated/_settings/encryption")({
  head: () => ({ meta: [{ title: "Encryption · Ghostline" }] }),
  component: EncryptionPage,
});

const Part = ({ title, children }: { title: string; children: ReactNode }) => (
  <section className="mt-8">
    <h2 className="text-base font-semibold">{title}</h2>
    {children}
  </section>
);
const Says = ({ children }: { children: ReactNode }) => <p className="mt-1 max-w-md text-base leading-relaxed text-muted-foreground">{children}</p>;

/** Runs something slow with how far it's got, then loads everything again: old messages can be opened now. */
function useStep<T>(run: (value: T, tell: (n: number) => void) => Promise<void>, done: string, then?: () => void) {
  const qc = useQueryClient();
  const [count, setCount] = useState(0);
  const step = useMutation({
    mutationFn: (value: T) => run(value, setCount),
    onSuccess: () => {
      toast.success(done);
      then?.();
      void qc.invalidateQueries();
    },
    onSettled: () => setCount(0),
  });
  return { ...step, progress: step.isPending && count > 0 ? `${count} messages…` : null };
}

function EncryptionPage() {
  const query = useMyEncryption();
  const [creating, setCreating] = useState(false);
  const { on = false, self = null, recovery = null, others = [], locked = false, waiting = [] } = query.data ?? {};
  const hasRecovery = !!recovery;
  useEffect(() => {
    if (hasRecovery) topUpRecovery().catch((err) => console.warn("[Ghostline] Recovery key not up to date:", err));
  }, [hasRecovery]);

  return (
    <PageFrame title="Encryption" back="/settings">
      <LoadState query={query}>
        {!on ? (
          <Empty title="Not switched on">End-to-end encrypted messages aren't available yet.</Empty>
        ) : !self ? (
          <Empty title="This browser can't do it">Encrypted messages need a newer browser: Chrome 137, Firefox 130 or Safari 17. If yours is, reload the page.</Empty>
        ) : (
          <>
            <Says>Messages are locked on your devices, and only the people in a chat can open them. We can't.</Says>

            {locked && <UnlockOlder self={self} hasRecovery={hasRecovery} hasOthers={others.length > 0} />}

            <Part title="Recovery key">
              {recovery ? (
                <>
                  <Says>
                    Made on {new Date(recovery.created_at).toLocaleDateString([], { day: "numeric", month: "long", year: "numeric" })}. It opens your
                    messages when you sign in on a new device. Lost it? Make a new one, and the old one stops working for new messages.
                  </Says>
                  <Button variant="secondary" className="mt-3" onClick={() => setCreating(true)}>
                    Make a new key
                  </Button>
                </>
              ) : (
                <>
                  <Says>
                    If you lose this device, sign out or clear your browser, a recovery key is the only way back to your messages. We don't have a copy and
                    can't reset it.
                  </Says>
                  <Button className="mt-3" onClick={() => setCreating(true)}>
                    Create recovery key
                  </Button>
                </>
              )}
            </Part>

            {waiting.length > 0 && (
              <Part title="Approve your other devices">
                <Says>
                  They can't open your older messages yet. Approve one only if the code on its own Encryption page is the same.
                </Says>
                <ul className="mt-3 space-y-4">
                  {waiting.map((d) => (
                    <Approve key={d.id} device={d} />
                  ))}
                </ul>
                <p className="mt-4 text-sm text-muted-foreground">
                  Don't recognise one? <Link to="/devices" className="font-semibold text-primary hover:underline">Sign it out</Link>, then change your password.
                </p>
              </Part>
            )}

            {!locked && (
              <Part title="This device">
                <Says>Its code, to compare when another of your devices asks.</Says>
                <Code groups={self.code} className="mt-3 max-w-md sm:grid-cols-6" />
              </Part>
            )}
          </>
        )}
      </LoadState>
      {creating && <CreateKey onClose={() => setCreating(false)} />}
    </PageFrame>
  );
}

function UnlockOlder({ self, hasRecovery, hasOthers }: { self: MyDevice; hasRecovery: boolean; hasOthers: boolean }) {
  const [text, setText] = useState("");
  const unlock = useStep(enterRecoveryKey, "Your older messages are unlocked", () => setText(""));
  return (
    <Part title="Unlock your older messages">
      {hasRecovery && (
        <form
          className="mt-3 max-w-md"
          onSubmit={(e) => {
            e.preventDefault();
            unlock.mutate(text);
          }}
        >
          <Field
            id="recovery-key"
            label="Recovery key"
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder="XXXX-XXXX-XXXX-XXXX-XXXX-XXXX-XXXX"
            autoComplete="off"
            autoCapitalize="characters"
            spellCheck={false}
            aria-invalid={unlock.isError || undefined}
          />
          {unlock.isError && (
            <p role="alert" className="mt-2 text-sm text-destructive">
              {unlock.error.message}
            </p>
          )}
          <Button type="submit" className="mt-3" loading={unlock.isPending} disabled={!text.trim()}>
            {unlock.progress ?? "Unlock"}
          </Button>
        </form>
      )}
      {hasOthers && (
        <>
          <Says>
            {hasRecovery ? "Or" : "To unlock them,"} open Settings, then Encryption, on a device you already use. Approve this one there if it shows this
            code:
          </Says>
          <Code groups={self.code} className="mt-3 max-w-md sm:grid-cols-6" />
        </>
      )}
    </Part>
  );
}

function Approve({ device }: { device: MyDevice }) {
  const approve = useStep(approveDevice, `${device.name ?? "Device"} approved`);
  return (
    <li className="max-w-md">
      <div className="flex items-center justify-between gap-3">
        <span className="min-w-0 truncate text-base font-medium">{device.name ?? "Device"}</span>
        <Button size="sm" loading={approve.isPending} onClick={() => approve.mutate(device)} aria-label={`Approve ${device.name ?? "device"}`}>
          {approve.progress ?? "Approve"}
        </Button>
      </div>
      <Code groups={device.code} className="mt-2 sm:grid-cols-6" />
      {approve.isError && (
        <p role="alert" className="mt-2 text-sm text-destructive">
          {approve.error.message}
        </p>
      )}
    </li>
  );
}

/** Shown once. It only starts to count after the person proves they have it. */
function CreateKey({ onClose }: { onClose: () => void }) {
  const [key, setKey] = useState("");
  const [saved, setSaved] = useState(false);
  const [last, setLast] = useState("");
  const start = useStep(startUsingRecoveryKey, "Recovery key ready", onClose);
  useEffect(() => void newRecoveryKey().then(setKey), []);
  const right = last.trim().toUpperCase() === key.slice(-4) && key !== "";

  const download = () => {
    const link = document.createElement("a");
    link.href = URL.createObjectURL(new Blob([`Ghostline recovery key\n\n${key}\n\nKeep it safe and secret. It opens your messages, and nobody can replace it.\n`], { type: "text/plain" }));
    link.download = "ghostline-recovery-key.txt";
    link.click();
    URL.revokeObjectURL(link.href);
  };
  return (
    <Dialog onClose={onClose}>
      <DialogHeader title={saved ? "Check that you have it" : "Your recovery key"} onClose={onClose} />
      <div className="overflow-y-auto px-5 pb-6">
        {!saved ? (
          <>
            <p className="text-base leading-relaxed text-muted-foreground">
              Write it down or keep it in a password manager. It's shown only now, and anyone who has it and your password can read your messages.
            </p>
            <p data-testid="recovery-key" className="mt-4 select-all rounded-2xl bg-foreground/5 px-3 py-4 text-center text-lg font-medium leading-loose tracking-wide">
              {key}
            </p>
            <div className="mt-3 flex gap-2">
              <Button size="sm" variant="secondary" onClick={() => void navigator.clipboard.writeText(key).then(() => toast.success("Copied"), () => toast.error("Couldn't copy it"))}>
                <Copy className="h-4 w-4" /> Copy
              </Button>
              <Button size="sm" variant="secondary" onClick={download}>
                <Download className="h-4 w-4" /> Save as a file
              </Button>
            </div>
            <div className="mt-5 flex justify-end">
              <Button onClick={() => setSaved(true)}>I've saved it</Button>
            </div>
          </>
        ) : (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (right) start.mutate(key);
            }}
          >
            <Field id="last-group" label="Type the last 4 characters of your key" value={last} onChange={(e) => setLast(e.target.value)} maxLength={4} autoComplete="off" autoCapitalize="characters" autoFocus />
            {start.isError && (
              <p role="alert" className="mt-2 text-sm text-destructive">
                {start.error.message}
              </p>
            )}
            <div className="mt-5 flex justify-end gap-2.5">
              <Button variant="quiet" disabled={start.isPending} onClick={() => setSaved(false)}>
                Show it again
              </Button>
              <Button type="submit" disabled={!right} loading={start.isPending}>
                {start.progress ?? "Finish"}
              </Button>
            </div>
          </form>
        )}
      </div>
    </Dialog>
  );
}
