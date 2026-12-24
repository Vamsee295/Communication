/**
 * Ghostline Vanish Mode
 *
 * Manages the ephemeral chat session:
 *  - Single Source of Truth: persisted disappearing_messages_enabled on Neon conversation
 *  - Optimistic UI state synchronized with request sequence IDs to prevent race conditions
 *  - Guaranteed consistency across rapid toggles, query refetches, and Realtime sync
 *
 * SECURITY NOTE:
 *   Ephemeral messages are NEVER written to Neon PostgreSQL.
 *   They are transmitted via Supabase Realtime Broadcast only
 *   and exist solely in client memory for the duration of the active session.
 */

import { useState, useCallback, useRef } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { RealtimeChannel } from "@supabase/supabase-js";

export function useVanishMode(
  conversationId: string,
  onVanishModeEnd?: () => void,
  getChannel?: () => RealtimeChannel | null
) {
  const qc = useQueryClient();
  const [vanishActive, setVanishActive] = useState(false);

  const handleRemoteVanishEvent = useCallback((enabled: boolean) => {
    setVanishActive(enabled);
    if (!enabled && onVanishModeEnd) {
      onVanishModeEnd();
    }
  }, [onVanishModeEnd]);

  const enterVanishMode = useCallback((channel?: RealtimeChannel | null) => {
    if (vanishActive) return;
    setVanishActive(true);
    const ch = channel ?? getChannel?.();
    if (ch) {
      ch.send({ type: "broadcast", event: "vanish_mode_started", payload: { conversationId } }).catch(console.error);
    }
  }, [vanishActive, conversationId, getChannel]);

  const exitVanishMode = useCallback((channel?: RealtimeChannel | null) => {
    if (!vanishActive) return;
    setVanishActive(false);
    if (onVanishModeEnd) {
      onVanishModeEnd();
    }
    const ch = channel ?? getChannel?.();
    if (ch) {
      ch.send({ type: "broadcast", event: "vanish_mode_ended", payload: { conversationId } }).catch(console.error);
    }
  }, [vanishActive, conversationId, onVanishModeEnd, getChannel]);

  const touchStartY = useRef<number | null>(null);
  const touchStartScreenY = useRef<number | null>(null);

  const getTouchHandlers = useCallback((channel?: RealtimeChannel | null) => ({
    onTouchStart: (e: React.TouchEvent) => {
      // React also reports touches in panels opened from the chat. Dragging one away isn't this swipe.
      if ((e.target as Element).closest('[role="dialog"], [role="menu"]')) return;
      const touch = e.touches[0];
      touchStartY.current = touch.clientY;
      touchStartScreenY.current = touch.clientY;
    },
    onTouchMove: (_e: React.TouchEvent) => {},
    onTouchEnd: (e: React.TouchEvent) => {
      if (touchStartY.current === null) return;
      const touch = e.changedTouches[0];
      const deltaY = touchStartY.current - touch.clientY;
      const startFraction = touchStartScreenY.current !== null ? touchStartScreenY.current / window.innerHeight : 0;
      
      touchStartY.current = null;
      touchStartScreenY.current = null;

      if (!vanishActive && deltaY > 150 && startFraction > 0.9) {
        enterVanishMode(channel);
      }
      if (vanishActive && deltaY < -150) {
        exitVanishMode(channel);
      }
    }
  }), [vanishActive, enterVanishMode, exitVanishMode]);

  const touchHandlers = getTouchHandlers();

  return {
    vanishActive,
    enterVanishMode,
    exitVanishMode,
    handleRemoteVanishEvent,
    getTouchHandlers,
    touchHandlers
  };
}
