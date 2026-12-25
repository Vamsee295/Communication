import { useState, useSyncExternalStore } from "react";
import { useNavigate } from "@tanstack/react-router";
import { KeyRound, ShieldAlert } from "lucide-react";
import { Notice } from "@/components/chat/safety-code";
import { Button } from "@/components/ui/button";
import { useMyEncryption } from "@/hooks/use-my-encryption";
import { personOf, watchPeople } from "@/lib/e2ee/people";

const LATER = "ghostline.encryption-later";
const WEEK_MS = 7 * 86_400_000;

/** The one thing about my own encryption that most needs doing, above the chat list. */
export function EncryptionNotice({ meId }: { meId: string }) {
  const navigate = useNavigate();
  const { data } = useMyEncryption();
  const news = useSyncExternalStore(watchPeople, () => JSON.stringify(personOf(meId, meId)?.keys ?? {}), () => "{}");
  const [later, setLater] = useState(() => Number(localStorage.getItem(LATER) ?? 0));
  if (!data?.on || !data.self) return null;
  const keys = JSON.parse(news) as Record<string, string>;
  const stranger = data.others.find((d) => keys[d.signing_key] === "new");
  const open = () => void navigate({ to: "/encryption" });

  if (stranger)
    return (
      <Notice icon={ShieldAlert} urgent>
        <span className="min-w-0 flex-1">New sign-in on your account: {stranger.name ?? "a device"}. Is it you?</span>
        <Button size="sm" onClick={open}>
          Review
        </Button>
      </Notice>
    );
  if (Date.now() - later < WEEK_MS) return null;
  const waiting = data.locked;
  if (!waiting && data.recovery) return null;
  return (
    <Notice icon={KeyRound}>
      <span className="min-w-0 flex-1">
        {waiting ? "Your older messages are still locked on this device." : "Save a recovery key, or you could lose your messages with this device."}
      </span>
      <Button size="sm" onClick={open}>
        {waiting ? "Unlock" : "Set up"}
      </Button>
      <Button
        size="sm"
        variant="quiet"
        onClick={() => {
          localStorage.setItem(LATER, String(Date.now()));
          setLater(Date.now());
        }}
      >
        Later
      </Button>
    </Notice>
  );
}
