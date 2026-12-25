import { supabase } from "@/integrations/supabase/client";
import { sendCallSignal } from "@/lib/calls.functions";
import type { CallEvent, CallSignalHandlers, CallSignaling, OutgoingSignal, SignalPayload } from "@/lib/ports/signaling";

/**
 * Signals go out through our server, which checks the sender is in the call and says who they are.
 * They come in on an address only this person is given, so nobody else can listen or pretend.
 */
export class SupabaseCallSignaling implements CallSignaling {
  async send(event: CallEvent, signal: OutgoingSignal): Promise<void> {
    await sendCallSignal({ data: { event, ...signal } });
  }

  listen(topic: string, handlers: CallSignalHandlers): () => void {
    const on = (event: CallEvent, handle: (payload: SignalPayload) => void) =>
      [{ event }, ({ payload }: { payload: unknown }) => handle(payload as SignalPayload)] as const;
    const channel = supabase
      .channel(topic, { config: { broadcast: { self: false } } })
      .on("broadcast", ...on("call-offer", handlers.onOffer))
      .on("broadcast", ...on("call-answer", handlers.onAnswer))
      .on("broadcast", ...on("ice-candidate", handlers.onIce))
      .on("broadcast", ...on("call-decline", handlers.onDecline))
      .on("broadcast", ...on("call-end", handlers.onEnd))
      .subscribe();
    return () => void supabase.removeChannel(channel);
  }
}
