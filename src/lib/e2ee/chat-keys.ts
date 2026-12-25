import type { PublicDeviceKeys } from "@/lib/e2ee/keys";

/**
 * `active`: still in use, so new messages must be locked for it. Old keys stay, to check old messages.
 * `endorsed_by`, `endorsement`: another of this person's keys that signed for these, and its signature.
 */
export type ChatDevice = PublicDeviceKeys & { active: boolean; endorsed_by: string | null; endorsement: string | null };
/** `on`: this chat only takes encrypted messages. `devices` includes those of people who have left. */
export type ChatKeys = { on: boolean; members: string[]; devices: ChatDevice[] };

/** How the server answers: each person's devices once, however many chats they're in. */
export type KeysAnswer = {
  devices: ChatDevice[];
  /** `past`: people who wrote here and have left. */
  chats: Record<string, { on: boolean; members: string[]; past: string[] }>;
};

export function keysIn(answer: KeysAnswer, chatId: string): ChatKeys | undefined {
  const chat = answer.chats[chatId];
  if (!chat) return undefined;
  const here = new Set(chat.members);
  const everyone = new Set([...chat.members, ...chat.past]);
  return {
    on: chat.on,
    members: chat.members,
    devices: answer.devices.filter((d) => everyone.has(d.user_id)).map((d) => ({ ...d, active: d.active && here.has(d.user_id) })),
  };
}

/** A recovery key is kept like a device of its own, under the person's own id. It's nobody's browser. */
export const isRecovery = (d: { user_id: string; device_id: string }) => d.device_id === d.user_id;

/** The sending device fetches the chat's devices again and retries when it sees this. */
export const DEVICES_CHANGED = "This chat's devices have changed";
