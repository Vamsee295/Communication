import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { callTopic, liveTopic } from "@/lib/realtime/live-signal";

/** My own addresses for live signals and calls. Null when changes arrive another way. */
export const getLiveTopic = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => ({ topic: liveTopic(context.userId), calls: callTopic(context.userId) }));
