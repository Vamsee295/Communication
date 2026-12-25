import type { PublicDeviceKeys } from "@/lib/e2ee/keys";

/** `active`: still in use, so new messages must be locked for it. Old keys stay, to check old messages. */
export type ChatDevice = PublicDeviceKeys & { active: boolean };
/** `on`: this chat only takes encrypted messages. */
export type ChatKeys = { on: boolean; devices: ChatDevice[] };

/** The sending device fetches the chat's devices again and retries when it sees this. */
export const DEVICES_CHANGED = "This chat's devices have changed";
