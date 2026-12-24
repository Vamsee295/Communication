import { beforeEach, describe, expect, it, vi } from "vitest";
import { authService, isRecoveryHash } from "@/lib/auth/session";
import { getSigninErrorMessage, isEmailNotConfirmed } from "@/lib/auth/auth-error";
import { supabase } from "@/integrations/supabase/client";

const ok = { data: {}, error: null } as never;

describe("password auth", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  it("passes credentials and redirect URLs to Supabase", async () => {
    const signIn = vi.spyOn(supabase.auth, "signInWithPassword").mockResolvedValue(ok);
    const signUp = vi.spyOn(supabase.auth, "signUp").mockResolvedValue(ok);
    const reset = vi.spyOn(supabase.auth, "resetPasswordForEmail").mockResolvedValue(ok);
    const update = vi.spyOn(supabase.auth, "updateUser").mockResolvedValue(ok);

    await authService.signInWithPassword("a@b.test", "pw");
    await authService.signUpWithPassword("a@b.test", "pw", "https://x.test/auth");
    await authService.resetPasswordForEmail("a@b.test", "https://x.test/reset-password");
    await authService.updateUserPassword("new");

    expect(signIn).toHaveBeenCalledWith({ email: "a@b.test", password: "pw" });
    expect(signUp).toHaveBeenCalledWith({
      email: "a@b.test",
      password: "pw",
      options: { emailRedirectTo: "https://x.test/auth" },
    });
    expect(reset).toHaveBeenCalledWith("a@b.test", { redirectTo: "https://x.test/reset-password" });
    expect(update).toHaveBeenCalledWith({ password: "new" });
  });

  it("only treats a real recovery link as one", () => {
    expect(isRecoveryHash("#access_token=t&refresh_token=r&type=recovery")).toBe(true);
    expect(isRecoveryHash("#access_token=t&type=signup")).toBe(false);
    expect(isRecoveryHash("#type=recovery")).toBe(false);
    expect(isRecoveryHash("#error=access_denied&error_code=otp_expired")).toBe(false);
    expect(isRecoveryHash("")).toBe(false);
  });

  it("explains sign-in failures without leaking details", () => {
    const err = (message: string, code: string) => Object.assign(new Error(message), { code });
    expect(getSigninErrorMessage(err("Invalid login credentials", "invalid_credentials"))).toBe("Wrong email or password");
    expect(getSigninErrorMessage(err("Request rate limit reached", "over_request_rate_limit"))).toMatch(/too many/i);
    expect(isEmailNotConfirmed(err("Email not confirmed", "email_not_confirmed"))).toBe(true);
  });
});
