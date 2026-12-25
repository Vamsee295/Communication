import type { CallPeer, CallType } from "@/lib/domain/types";

export const CALL_EVENTS = ["call-offer", "call-answer", "ice-candidate", "call-decline", "call-end"] as const;
export type CallEvent = (typeof CALL_EVENTS)[number];

/** What a device sends. The server adds who it's from. */
export type OutgoingSignal = {
  call_id: string;
  sdp?: { type: "offer" | "answer"; sdp: string };
  candidate?: RTCIceCandidateInit;
  reason?: string;
};

export type SignalPayload = {
  call_id: string;
  from: string;
  conversation_id?: string;
  call_type?: CallType;
  sdp?: RTCSessionDescriptionInit;
  candidate?: RTCIceCandidateInit;
  peer?: CallPeer | null;
  reason?: string;
};

export type CallSignalHandlers = {
  onOffer: (payload: SignalPayload) => void;
  onAnswer: (payload: SignalPayload) => void;
  onIce: (payload: SignalPayload) => void;
  onDecline: (payload: SignalPayload) => void;
  onEnd: (payload: SignalPayload) => void;
};

/** Transport-only. WebRTC media stays in call-provider. */
export interface CallSignaling {
  send(event: CallEvent, signal: OutgoingSignal): Promise<void>;
  /** `topic`: my own private address, from the server. */
  listen(topic: string, handlers: CallSignalHandlers): () => void;
}
