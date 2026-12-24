import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { liveTopic } from "@/lib/realtime/live-signal";

/** My own address for live signals. Null when changes arrive another way. */
export const getLiveTopic = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => ({ topic: liveTopic(context.userId) }));
