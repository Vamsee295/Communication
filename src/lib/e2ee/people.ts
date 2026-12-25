/**
 * Whose keys this device has seen, kept here so the server can't quietly add one. The first keys seen for
 * someone are taken on trust. Later ones pass silently if a trusted key of theirs vouches for them;
 * otherwise the chat says so. For people whose safety code was compared, writing stops until it's settled.
 *
 * ponytail: per browser. Comparing codes on the phone doesn't mark them as compared on the laptop.
 */
import type { ChatDevice } from "@/lib/e2ee/chat-keys";
import { verifyDeviceKeys, verifyEndorsement } from "@/lib/e2ee/keys";

type Person = { keys: Record<string, "ok" | "new">; checked?: boolean };
type Members = { known: string[]; joined: string[] };

const personAt = (me: string, who: string) => `ghostline.people.${me}.${who}`;
const membersAt = (me: string, chatId: string) => `ghostline.members.${me}.${chatId}`;
const CHANGED = "ghostline:people";

function read<T>(at: string): T | null {
  try {
    return JSON.parse(localStorage.getItem(at) ?? "null") as T | null;
  } catch {
    return null;
  }
}
function write(at: string, value: unknown) {
  const text = JSON.stringify(value);
  if (localStorage.getItem(at) === text) return;
  localStorage.setItem(at, text);
  window.dispatchEvent(new Event(CHANGED));
}

export const personOf = (me: string, who: string) => read<Person>(personAt(me, who));

/** Weighs up everyone's keys. `self`: this browser's own signing key, which needs nobody's word. */
export async function judge(me: string, devices: ChatDevice[], self?: string): Promise<void> {
  for (const who of new Set(devices.map((d) => d.user_id))) {
    const theirs = devices.filter((d) => d.user_id === who);
    const genuine = (await Promise.all(theirs.map(async (d) => ((await verifyDeviceKeys(d)) ? [d] : [])))).flat();
    if (genuine.length === 0) continue;
    const vouchedBy = new Map<string, string>();
    await Promise.all(
      genuine.map(async (d) => {
        const by = d.endorsement && genuine.find((x) => x.id === d.endorsed_by);
        if (by && (await verifyEndorsement(by, d, d.endorsement!))) vouchedBy.set(d.signing_key, by.signing_key);
      }),
    );
    // From here without waiting, so two answers at once can't undo each other's work.
    const known = personOf(me, who);
    const keys = { ...known?.keys };
    if (who === me && self) keys[self] = "ok";
    for (let again = true; again; ) {
      again = false;
      for (const { signing_key: key } of genuine) {
        if (keys[key] === "ok" || (known && keys[vouchedBy.get(key) ?? ""] !== "ok")) continue;
        keys[key] = "ok";
        again = true;
      }
    }
    for (const { signing_key: key } of genuine) keys[key] ??= "new";
    write(personAt(me, who), { ...known, keys });
  }
}

/** Not to be written to or believed until their safety code is compared again. */
export function isHeld(me: string, device: { user_id: string; signing_key: string }): boolean {
  const person = personOf(me, device.user_id);
  return !!person?.checked && person.keys[device.signing_key] !== "ok";
}

/** They've seen it and it's fine. `checked`: because they compared codes, or took that back. */
export function accept(me: string, who: string, checked?: boolean) {
  const person = personOf(me, who);
  if (!person) return;
  write(personAt(me, who), {
    keys: Object.fromEntries(Object.keys(person.keys).map((key) => [key, "ok"])),
    checked: checked ?? person.checked,
  });
}

/** Who's in an encrypted chat, to notice when someone is added. */
export function noteMembers(me: string, chatId: string, members: string[]) {
  const before = read<Members>(membersAt(me, chatId));
  const joined = before ? members.filter((who) => who !== me && (before.joined.includes(who) || !before.known.includes(who))) : [];
  write(membersAt(me, chatId), { known: members.filter((who) => !joined.includes(who)), joined });
}
export function welcome(me: string, chatId: string) {
  const now = read<Members>(membersAt(me, chatId));
  if (now) write(membersAt(me, chatId), { known: [...now.known, ...now.joined], joined: [] });
}

export type News = { changed: { who: string; checked: boolean }[]; joined: string[] };
/** What the people in this chat should be told about each other. */
export function newsIn(me: string, chatId: string): News {
  const { known = [], joined = [] } = read<Members>(membersAt(me, chatId)) ?? {};
  const changed = [...known, ...joined].flatMap((who) => {
    const person = who === me ? null : personOf(me, who);
    return person && Object.values(person.keys).includes("new") ? [{ who, checked: !!person.checked }] : [];
  });
  return { changed, joined };
}

/** For useSyncExternalStore. Other tabs count too. */
export function watchPeople(tell: () => void) {
  window.addEventListener(CHANGED, tell);
  window.addEventListener("storage", tell);
  return () => {
    window.removeEventListener(CHANGED, tell);
    window.removeEventListener("storage", tell);
  };
}
