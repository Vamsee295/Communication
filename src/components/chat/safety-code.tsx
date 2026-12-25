import { useMemo, useState, useSyncExternalStore } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ShieldAlert, UserPlus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogHeader } from "@/components/ui/dialog";
import { accept, newsIn, personOf, watchPeople, welcome, type News } from "@/lib/e2ee/people";
import { safetyCode } from "@/lib/e2ee/recovery";
import { devicesIn, lookAgain } from "@/lib/sealed-messages";

/** Groups of digits, spaced so two people can read them out to each other. */
export function Code({ groups, className = "" }: { groups: string[]; className?: string }) {
  return (
    <p className={`grid grid-cols-3 justify-items-center gap-y-2 rounded-2xl bg-foreground/5 px-3 py-4 text-lg font-medium tabular-nums sm:grid-cols-4 ${className}`}>
      {groups.map((g, i) => (
        <span key={i}>{g}</span>
      ))}
    </p>
  );
}

/** The same number on both people's screens, unless someone is in between. */
export function SafetyCodeDialog({
  conversationId,
  meId,
  person,
  onClose,
}: {
  conversationId: string;
  meId: string;
  person: { id: string; name: string };
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const code = useQuery({
    queryKey: ["safety-code", conversationId, person.id],
    queryFn: async () => {
      lookAgain(); // not from a minute ago: they may be comparing right now
      const active = (await devicesIn(conversationId)).filter((d) => d.active);
      if (![meId, person.id].every((who) => active.some((d) => d.user_id === who))) throw new Error("No keys");
      return safetyCode(active, [meId, person.id]);
    },
    staleTime: 0,
    gcTime: 0,
  });
  const checked = !!personOf(meId, person.id)?.checked;
  const settle = (value: boolean) => {
    accept(meId, person.id, value);
    lookAgain();
    void qc.invalidateQueries({ queryKey: ["messages"] });
    onClose();
  };
  return (
    <Dialog onClose={onClose}>
      <DialogHeader title="Safety code" hint={`You and ${person.name}`} onClose={onClose} />
      <div className="overflow-y-auto px-5 pb-6">
        {code.isError ? (
          <p className="py-6 text-base text-muted-foreground">There's no code yet. You both need to open this chat on an up-to-date device first.</p>
        ) : (
          <>
            <Code groups={code.data ?? Array(12).fill("·····")} className="mt-2" />
            <p className="mt-4 text-base leading-relaxed text-muted-foreground">
              Compare it with the code on {person.name}'s phone, in person or on a video call. If it's the same, only the two of you can read
              this. If it isn't, someone may be in between.
            </p>
            <div className="mt-5 flex justify-end gap-2.5">
              {checked && (
                <Button variant="quiet" onClick={() => settle(false)}>
                  Stop checking
                </Button>
              )}
              <Button disabled={!code.data} onClick={() => settle(true)}>
                {checked ? "Still the same" : "It's the same"}
              </Button>
            </div>
          </>
        )}
      </div>
    </Dialog>
  );
}

const NOTHING: News = { changed: [], joined: [] };
const EMPTY = JSON.stringify(NOTHING);

/** Says when someone in an encrypted chat has a new device nobody vouched for, or when someone was added. */
export function ChatNews({ conversationId, meId, nameOf }: { conversationId: string; meId: string; nameOf: (id: string) => string | null | undefined }) {
  const qc = useQueryClient();
  const text = useSyncExternalStore(watchPeople, () => JSON.stringify(newsIn(meId, conversationId)), () => EMPTY);
  const { changed, joined } = useMemo(() => JSON.parse(text) as News, [text]);
  const [comparing, setComparing] = useState<string | null>(null);
  const name = (id: string) => nameOf(id) ?? "Someone";

  const first = changed[0];
  return (
    <>
      {first ? (
        <Notice icon={ShieldAlert} urgent={first.checked}>
          <span className="min-w-0 flex-1">
            {first.checked
              ? `${name(first.who)} is using a new device you haven't checked. Compare safety codes before you write.`
              : `${name(first.who)} is using a new device. Not sure it's them? Compare safety codes.`}
          </span>
          <Button size="sm" variant={first.checked ? "primary" : "secondary"} onClick={() => setComparing(first.who)}>
            Compare
          </Button>
          {!first.checked && (
            <Button
              size="sm"
              variant="quiet"
              onClick={() => {
                accept(meId, first.who);
                void qc.invalidateQueries({ queryKey: ["messages", conversationId] });
              }}
            >
              OK
            </Button>
          )}
        </Notice>
      ) : (
        joined.length > 0 && (
          <Notice icon={UserPlus}>
            <span className="min-w-0 flex-1">
              {joined.map(name).join(", ")} joined and can read messages from now on, not earlier ones.
            </span>
            <Button size="sm" variant="quiet" onClick={() => welcome(meId, conversationId)}>
              OK
            </Button>
          </Notice>
        )
      )}
      {comparing && (
        <SafetyCodeDialog conversationId={conversationId} meId={meId} person={{ id: comparing, name: name(comparing) }} onClose={() => setComparing(null)} />
      )}
    </>
  );
}

export function Notice({ icon: Icon, urgent = false, children }: { icon: typeof ShieldAlert; urgent?: boolean; children: React.ReactNode }) {
  return (
    <div role="status" className="glass relative z-20 mx-3 mt-2 flex shrink-0 flex-wrap items-center gap-x-3 gap-y-2 rounded-2xl px-4 py-3 text-sm">
      <Icon className={`h-5 w-5 shrink-0 ${urgent ? "text-destructive" : "text-foreground/60"}`} strokeWidth={1.75} aria-hidden />
      {children}
    </div>
  );
}
