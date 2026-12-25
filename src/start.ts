import { createStart, createMiddleware } from "@tanstack/react-start";

import { errorResponse } from "./lib/error-page";
import { attachSupabaseAuth } from "@/integrations/supabase/auth-attacher";

const errorMiddleware = createMiddleware().server(async ({ next, request }) => {
  try {
    return await next();
  } catch (error) {
    if (error != null && typeof error === "object" && "statusCode" in error) {
      throw error;
    }
    console.error(error);
    return errorResponse(request);
  }
});

/** A request that never answers would leave a screen loading forever. Failing lets it retry or say so. */
const REQUEST_LIMIT_MS = 15_000;
const fetchWithLimit: typeof fetch = (input, init) => {
  const limit = AbortSignal.timeout(REQUEST_LIMIT_MS);
  return fetch(input, { ...init, signal: init?.signal ? AbortSignal.any([init.signal, limit]) : limit });
};

export const startInstance = createStart(() => ({
  serverFns: { fetch: fetchWithLimit },
  functionMiddleware: [attachSupabaseAuth],
  requestMiddleware: [errorMiddleware],
}));
