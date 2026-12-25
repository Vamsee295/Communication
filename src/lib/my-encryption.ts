/** My own keys: the recovery key, and letting a new device open what my others can. See docs/e2ee-plan.md. */
import { getMyEncryption, endorseDeviceKeys, listMissingKeys, registerDeviceKeys, saveKeyCopies } from "@/lib/devices.functions";
import type { MyKey } from "@/lib/services/device-key.service";
import { isRecovery } from "@/lib/e2ee/chat-keys";
import { endorse, publicKeysOf, verifyDeviceKeys, verifyEndorsement, type DeviceKeys, type PublicDeviceKeys } from "@/lib/e2ee/keys";
import { copyKey, type Reader } from "@/lib/e2ee/message-crypto";
import { judge, personOf } from "@/lib/e2ee/people";
import { deviceCode, readRecoveryKey, recoveryKeys } from "@/lib/e2ee/recovery";
import { lookAgain, me } from "@/lib/sealed-messages";

export type MyDevice = MyKey & { code: string[]; approved: boolean };
export type MyEncryption = {
  on: boolean;
  /** Null when this browser can't do it, or hasn't registered yet. */
  self: MyDevice | null;
  recovery: MyDevice | null;
  /** My other devices in use. */
  others: MyDevice[];
  /** This one came later and nobody has vouched for it, so older messages stay shut until someone does. */
  locked: boolean;
  /** Those of `others` waiting for me to say they're mine. */
  waiting: MyDevice[];
};

export async function loadMyEncryption(): Promise<MyEncryption> {
  const { on, keys } = await getMyEncryption();
  const mine = on ? await me().catch(() => null) : null;
  if (!on || !mine) return { on, self: null, recovery: null, others: [], locked: false, waiting: [] };
  const genuine = (await Promise.all(keys.map(async (k) => (k.user_id === mine.userId && (await verifyDeviceKeys(k)) ? [k] : [])))).flat();
  await judge(mine.userId, genuine, mine.signingKey);
  const devices = await Promise.all(
    genuine
      .filter((k) => k.active)
      .map(async (k): Promise<MyDevice> => {
        const by = k.endorsement && genuine.find((x) => x.id === k.endorsed_by);
        return { ...k, code: await deviceCode(k), approved: !!by && (await verifyEndorsement(by, k, k.endorsement!)) };
      }),
  );
  const self = devices.find((d) => d.signing_key === mine.signingKey) ?? null;
  const recovery = devices.find(isRecovery) ?? null;
  const others = devices.filter((d) => d !== self && !isRecovery(d));
  const since = (d: MyDevice) => Date.parse(d.created_at);
  const locked = !!self && !self.approved && (!!recovery || others.some((d) => since(d) < since(self)));
  // The server says when a device came. One this browser finds strange is listed whatever it says.
  const strange = personOf(mine.userId, mine.userId)?.keys ?? {};
  const waiting = self && !locked ? others.filter((d) => !d.approved && (since(d) > since(self) || strange[d.signing_key] === "new")) : [];
  return { on, self, recovery, others, locked, waiting };
}

/** Keys of old messages that `target` has no copy of, locked for it by someone who can open them. */
async function copyHistory(from: Reader, target: PublicDeviceKeys, tell?: (done: number) => void) {
  let done = 0;
  let after: string | undefined;
  for (;;) {
    const page = await listMissingKeys({ data: { mine: from.id, target: target.id, after } });
    const copies = await Promise.all(
      page.map(async (m) => {
        try {
          return [{ message_id: m.id, sig: m.sig, copy: await copyKey(m, m.copy, from, target) }];
        } catch {
          return []; // tampered with: no use to the new device either
        }
      }),
    );
    if (copies.flat().length > 0) await saveKeyCopies({ data: { target: target.id, copies: copies.flat() } });
    done += page.length;
    tell?.(done);
    after = page.at(-1)?.id;
    if (page.length < 200) return;
  }
}

const vouch = async (by: Reader, bySigningKey: string, device: PublicDeviceKeys) =>
  endorseDeviceKeys({ data: { id: device.id, endorsed_by: by.id, endorsement: await endorse(by.keys, bySigningKey, device) } });

/** Which recovery key this browser made or was given. The server can't make it copy history to another. */
const trustedAt = (userId: string) => `ghostline.recovery.${userId}`;

async function here() {
  const mine = await me();
  const { self, recovery } = await loadMyEncryption();
  if (!self) throw new Error("This device isn't ready yet. Reload and try again.");
  return { mine, self, recovery, reader: { id: self.id, agreement_key: self.agreement_key, keys: mine.keys } satisfies Reader };
}
const readerOf = (keys: DeviceKeys, known: PublicDeviceKeys): Reader => ({ id: known.id, agreement_key: known.agreement_key, keys });

/** Once the person has it written down. */
export async function startUsingRecoveryKey(text: string, tell?: (done: number) => void) {
  const secret = await readRecoveryKey(text);
  if (!secret) throw new Error("That isn't a recovery key");
  const { mine, self, reader } = await here();
  const keys = await recoveryKeys(secret, mine.userId);
  const claim = await publicKeysOf(keys, mine.userId, mine.userId);
  const { id } = await registerDeviceKeys({ data: claim });
  const recovery: PublicDeviceKeys = { ...claim, id, user_id: mine.userId };
  localStorage.setItem(trustedAt(mine.userId), recovery.signing_key);
  // Each vouches for the other, so people who know one accept both.
  await vouch(reader, mine.signingKey, recovery);
  await vouch(readerOf(keys, recovery), recovery.signing_key, self);
  await copyHistory(reader, recovery, tell);
  lookAgain();
}

/** On a new device: opens the older messages, and vouches for this device. */
export async function enterRecoveryKey(text: string, tell?: (done: number) => void) {
  const secret = await readRecoveryKey(text);
  if (!secret) throw new Error("Check it again: a letter or number is wrong or missing");
  const { mine, self } = await here();
  const keys = await recoveryKeys(secret, mine.userId);
  const claim = await publicKeysOf(keys, mine.userId, mine.userId);
  const known = (await getMyEncryption()).keys.find((k) => isRecovery(k) && k.signing_key === claim.signing_key && k.agreement_key === claim.agreement_key);
  if (!known) throw new Error("That recovery key isn't for this account");
  const reader = readerOf(keys, known);
  await copyHistory(reader, self, tell);
  await vouch(reader, claim.signing_key, self);
  if (known.active) localStorage.setItem(trustedAt(mine.userId), claim.signing_key);
  lookAgain();
}

/** Only after its code was compared. `shown` is the device whose code was on screen, not whatever the server says now. */
export async function approveDevice(shown: PublicDeviceKeys, tell?: (done: number) => void) {
  const { mine, reader } = await here();
  await vouch(reader, mine.signingKey, shown);
  await copyHistory(reader, shown, tell);
  lookAgain();
}

/** In case copying was cut short. Quick when there's nothing to do. */
export async function topUpRecovery() {
  const { mine, recovery, reader } = await here();
  if (recovery && recovery.signing_key === localStorage.getItem(trustedAt(mine.userId))) await copyHistory(reader, recovery);
}
