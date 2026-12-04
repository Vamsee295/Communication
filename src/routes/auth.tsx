import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { Loader2, ChevronLeft } from "lucide-react";
import { toast } from "sonner";
import { z } from "zod";
import { authService } from "@/lib/auth/session";
import { getSignupErrorMessage } from "@/lib/auth/auth-error";
import { GhostMark } from "@/components/app-shell";

import { popRevocationReason } from "@/lib/auth/session-revocation";
import { rotateDeviceKey } from "@/lib/device-key";

const searchSchema = z.object({
  mode: z.enum(["signin", "signup"]).optional(),
});

export const Route = createFileRoute("/auth")({
  // Client-only: the page depends on the browser session, and server-rendering it
  // produced a hydration mismatch (server streamed a pending Suspense boundary).
  ssr: false,
  head: () => ({ meta: [{ title: "Sign in · Ghostline" }] }),
  validateSearch: searchSchema,
  component: AuthPage,
});

function AuthPage() {
  const search = Route.useSearch();
  const navigate = useNavigate();
  const [mode, setMode] = useState<"signin" | "signup">(search.mode ?? "signup");
  const [email, setEmail] = useState("");
  const [step, setStep] = useState<"email" | "code">("email");
  const [code, setCode] = useState("");
  const [loading, setLoading] = useState(false);
  const [googleLoading, setGoogleLoading] = useState(false);
  const [githubLoading, setGithubLoading] = useState(false);

  useEffect(() => {
    const reason = popRevocationReason();
    if (reason) {
      toast.warning(reason);
    }

    authService.getSession().then(({ data }) => {
      if (data.session && !reason) navigate({ to: "/chats", replace: true });
    });
  }, [navigate]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedEmail = email.trim().toLowerCase();

    if (step === "email") {
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
        toast.error("Enter a valid email address.");
        return;
      }
      setLoading(true);
      try {
        const { error } = await authService.sendEmailCode(trimmedEmail);
        if (error) {
          toast.error(codeErrorMessage(error));
          return;
        }
        setStep("code");
        setCode("");
        toast.success("Code sent", { description: `Check ${trimmedEmail} for your sign-in code.` });
      } catch (err) {
        const errInfo = getSignupErrorMessage(err);
        toast.error(errInfo.title, { description: errInfo.message });
      } finally {
        setLoading(false);
      }
      return;
    }

    const token = code.replace(/\D/g, "");
    if (token.length < 6) {
      toast.error("Enter the code from your email.");
      return;
    }
    setLoading(true);
    try {
      rotateDeviceKey();
      const { error } = await authService.verifyEmailCode(trimmedEmail, token);
      if (error) {
        toast.error(codeErrorMessage(error));
        return;
      }
      // The /_authenticated guard sends accounts without a username to onboarding.
      navigate({ to: "/chats", replace: true });
    } catch (err) {
      const errInfo = getSignupErrorMessage(err);
      toast.error(errInfo.title, { description: errInfo.message });
    } finally {
      setLoading(false);
    }
  };

  const handleGoogle = async () => {
    rotateDeviceKey();
    setGoogleLoading(true);
    try {
      const { error } = await authService.signInWithGoogle(`${window.location.origin}/auth`);
      if (error) throw error;
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Google sign-in failed");
      setGoogleLoading(false);
    }
  };

  const handleGithub = async () => {
    rotateDeviceKey();
    setGithubLoading(true);
    try {
      const { error } = await authService.signInWithGithub(`${window.location.origin}/auth`);
      if (error) throw error;
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "GitHub sign-in failed");
      setGithubLoading(false);
    }
  };

  return (
    <main className="flex min-h-screen font-sans">
      
      {/* Left Panel - Branding (Hidden on mobile, pristine split-screen on desktop) */}
      <div className="hidden lg:flex w-1/2 flex-col justify-between bg-paper-2 p-12 lg:p-16 border-r-2 border-ink-line relative overflow-hidden isolate">
         
         <div className="relative z-10 inline-flex items-center gap-3">
           <div className="flex h-11 w-11 items-center justify-center rounded-xl border-2 border-ink-line bg-primary text-primary-foreground shadow-ink-sm">
             <GhostMark className="h-[26px] w-[26px]" />
           </div>
           <span className="font-display-title text-[26px] text-foreground">Ghostline</span>
         </div>
         
         <div className="relative z-10 mb-16 max-w-[480px]">
           <p className="font-hand mb-3 text-2xl text-muted-foreground">hi, welcome in ↓</p>
           <h1 className="font-display-title mb-6 text-[64px] text-foreground xl:text-[80px]">
             A quieter place
             <br />
             for talks that <span className="clay-block">matter.</span>
           </h1>
           <p className="text-[17px] text-muted-foreground leading-relaxed">
             Built for real connections. Join Ghostline to connect with the people you care about, privately and securely.
           </p>
         </div>

         {/* Bottom subtle trust indicator */}
         <div className="mono-caps relative z-10 flex items-center gap-2 text-muted-foreground">
           <span>Private by design</span>
           <span>·</span>
           <span>Zero tracking</span>
         </div>
      </div>

      {/* Right Panel - Focused Authentication Screen */}
      <div className="flex w-full lg:w-1/2 flex-col justify-center items-center px-5 sm:px-8 py-8 sm:py-12 relative min-h-screen overflow-y-auto">
         
         {/* Back to the email step (code step only) */}
         {step === "code" && (
           <div className="w-full max-w-[400px] flex items-center justify-between mb-4">
             <button
               id="auth-go-back"
               type="button"
               onClick={() => setStep("email")}
               className="ink-btn flex h-11 w-11 items-center justify-center bg-card text-foreground"
               aria-label="Use a different email"
             >
               <ChevronLeft className="h-5 w-5" />
             </button>
             <div className="h-11 w-11" aria-hidden />
           </div>
         )}

         {/* Form Wrapper */}
         <div className="w-full max-w-[400px] animate-in fade-in slide-in-from-bottom-3 duration-500 ease-out fill-mode-both">
           
           {/* Mobile Centered Ghostline Branding */}
           <div className="lg:hidden flex items-center justify-center mb-6">
             <div className="inline-flex items-center gap-2.5">
               <div className="flex h-11 w-11 items-center justify-center rounded-xl border-2 border-ink-line bg-primary text-primary-foreground shadow-ink-sm">
                 <GhostMark className="h-6 w-6" />
               </div>
               <span className="font-display-title text-[26px] text-foreground">Ghostline</span>
             </div>
           </div>

           {/* Title & Subtitle */}
           <div className="mb-7 text-center lg:text-left">
              <h2 className="font-display-title text-[44px] text-foreground">
                {mode === "signin" ? "Welcome back" : "Create an account"}
              </h2>
              <p className="mt-1.5 text-[14.5px] text-muted-foreground">
                {step === "code"
                  ? `Enter the code we sent to ${email.trim()}.`
                  : mode === "signin"
                    ? "We'll email you a code to sign in. No password needed."
                    : "Start your private conversations today. No password needed."}
              </p>
           </div>

           <form onSubmit={handleSubmit} className="flex flex-col gap-4">
             {step === "email" ? (
               <div>
                 <label htmlFor="auth-email" className="block text-[13.5px] font-medium text-foreground mb-1.5 text-left">
                   Email address
                 </label>
                 <input
                   id="auth-email"
                   type="email"
                   autoComplete="email"
                   inputMode="email"
                   placeholder="name@example.com"
                   value={email}
                   onChange={(e) => setEmail(e.target.value)}
                   className="h-[50px] w-full rounded-xl border-2 border-input bg-card px-4 text-[16px] text-foreground outline-none placeholder:text-muted-foreground transition-all focus:border-ink-line focus:shadow-ink-sm"
                   required
                 />
               </div>
             ) : (
               <div>
                 <label htmlFor="auth-code" className="block text-[13.5px] font-medium text-foreground mb-1.5 text-left">
                   Sign-in code
                 </label>
                 <input
                   id="auth-code"
                   type="text"
                   autoComplete="one-time-code"
                   inputMode="numeric"
                   maxLength={10}
                   placeholder="123456"
                   value={code}
                   onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))}
                   className="h-[50px] w-full rounded-xl border-2 border-input bg-card px-4 font-mono text-[20px] tracking-[0.4em] text-foreground outline-none placeholder:text-muted-foreground placeholder:tracking-[0.4em] transition-all focus:border-ink-line focus:shadow-ink-sm"
                   autoFocus
                   required
                 />
                 <button
                   type="button"
                   disabled={loading}
                   onClick={() => setStep("email")}
                   className="mt-2 py-1 text-[13px] font-medium text-primary hover:underline disabled:opacity-60"
                 >
                   Wrong email or no code? Send a new one
                 </button>
               </div>
             )}

             {/* Submit CTA */}
             <button
               id="auth-submit"
               type="submit"
               disabled={loading}
               className="ink-btn label-caps mt-2 flex h-[52px] w-full items-center justify-center bg-primary text-[17px] text-primary-foreground disabled:opacity-60"
             >
               {loading ? (
                 <span className="flex items-center gap-2">
                   <Loader2 className="h-5 w-5 animate-spin" />
                   {step === "email" ? "Sending code..." : "Checking code..."}
                 </span>
               ) : step === "email" ? (
                 "Email me a code"
               ) : mode === "signup" ? (
                 "Create account"
               ) : (
                 "Sign in"
               )}
             </button>
           </form>

           {/* Mode Toggle Link */}
           <div className="mt-5 text-center">
             <button
               id="auth-toggle-mode"
               type="button"
               onClick={() => {
                 setMode(mode === "signup" ? "signin" : "signup");
               }}
               className="text-[14.5px] text-muted-foreground hover:text-foreground transition-colors py-1"
             >
               {mode === "signup" ? (
                 <>Already have an account? <span className="font-semibold text-primary hover:underline ml-1">Sign in</span></>
               ) : (
                 <>Don't have an account? <span className="font-semibold text-primary hover:underline ml-1">Create an account</span></>
               )}
             </button>
           </div>
           
           {/* OAuth Divider */}
           <div className="mt-7 flex items-center gap-4">
             <div className="h-px flex-1 bg-border" />
             <span className="mono-caps text-[10px] text-muted-foreground">Or continue with</span>
             <div className="h-px flex-1 bg-border" />
           </div>

           {/* OAuth Actions */}
           <div className="mt-6 grid grid-cols-2 gap-3">
             <button
               type="button"
               onClick={handleGoogle}
               disabled={googleLoading || githubLoading || loading}
               className="ink-btn flex h-12 w-full items-center justify-center gap-2 bg-card disabled:opacity-60"
               aria-label="Continue with Google"
             >
               {googleLoading ? (
                 <>
                   <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
                   <span className="text-[14px] font-medium text-foreground">Connecting...</span>
                 </>
               ) : (
                 <>
                   <GoogleIcon />
                   <span className="text-[14px] font-semibold text-foreground">Google</span>
                 </>
               )}
             </button>
             
             <button
               type="button"
               onClick={handleGithub}
               disabled={googleLoading || githubLoading || loading}
               className="ink-btn flex h-12 w-full items-center justify-center gap-2 bg-card disabled:opacity-60"
               aria-label="Continue with GitHub"
             >
               {githubLoading ? (
                 <>
                   <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
                   <span className="text-[14px] font-medium text-foreground">Connecting...</span>
                 </>
               ) : (
                 <>
                   <GithubIcon />
                   <span className="text-[14px] font-semibold text-foreground">GitHub</span>
                 </>
               )}
             </button>
           </div>
         </div>

      </div>
    </main>
  );
}

function codeErrorMessage(error: unknown): string {
  console.error("[auth code failure]", error);
  const raw = error instanceof Error ? error.message : String((error as { message?: unknown } | null)?.message ?? "");
  const msg = raw.toLowerCase();
  if (msg.includes("expired") || msg.includes("invalid") || msg.includes("token")) return "That code is wrong or has expired.";
  if (msg.includes("rate") || msg.includes("security purposes") || msg.includes("too many")) return "Too many attempts. Wait a minute and try again.";
  if (msg.includes("fetch") || msg.includes("network")) return "Check your connection and try again.";
  return "Something went wrong. Please try again.";
}

function GoogleIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden>
      <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" />
      <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.99.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" />
      <path fill="#FBBC05" d="M5.84 14.09A6.995 6.995 0 0 1 5.47 12c0-.73.13-1.43.36-2.09V7.07H2.18a11 11 0 0 0 0 9.86l3.66-2.84z" />
      <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84C6.71 7.31 9.14 5.38 12 5.38z" />
    </svg>
  );
}

function GithubIcon() {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" aria-hidden>
      <path fillRule="evenodd" clipRule="evenodd" fill="currentColor" d="M12 2C6.477 2 2 6.477 2 12c0 4.42 2.865 8.166 6.839 9.489.5.092.682-.217.682-.482 0-.237-.008-.866-.013-1.7-2.782.603-3.369-1.34-3.369-1.34-.454-1.156-1.11-1.462-1.11-1.462-.908-.62.069-.608.069-.608 1.003.07 1.531 1.03 1.531 1.03.892 1.529 2.341 1.087 2.91.831.092-.646.35-1.086.636-1.336-2.22-.253-4.555-1.11-4.555-4.943 0-1.091.39-1.984 1.029-2.683-.103-.253-.446-1.27.098-2.647 0 0 .84-.269 2.75 1.025A9.578 9.578 0 0112 6.836c.85.004 1.705.114 2.504.336 1.909-1.294 2.747-1.025 2.747-1.025.546 1.379.203 2.394.1 2.647.64.699 1.028 1.592 1.028 2.683 0 3.842-2.339 4.687-4.566 4.935.359.309.678.919.678 1.852 0 1.336-.012 2.415-.012 2.743 0 .267.18.578.688.48C19.138 20.161 22 16.418 22 12c0-5.523-4.477-10-10-10z" />
    </svg>
  );
}


