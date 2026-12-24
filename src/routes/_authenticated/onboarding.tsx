import { createFileRoute, useNavigate, useRouter } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { Loader2, CheckCircle2, XCircle } from "lucide-react";
import { GhostMark } from "@/components/app-shell";
import { toast } from "sonner";
import { z } from "zod";
import { updateProfile, checkUsernameAvailability } from "@/lib/profile.functions";

export const Route = createFileRoute("/_authenticated/onboarding")({
  head: () => ({ meta: [{ title: "Welcome · Ghostline" }] }),
  component: Onboarding,
});

const usernameSchema = z
  .string()
  .trim()
  .toLowerCase()
  .min(3)
  .max(30)
  .regex(/^[a-z0-9_]+$/, "Use 3–30 lowercase letters, numbers, or underscores.");

type ValidationState = "empty" | "invalid" | "checking" | "available" | "taken";

function Onboarding() {
  const navigate = useNavigate();
  const router = useRouter();
  const save = useServerFn(updateProfile);
  const check = useServerFn(checkUsernameAvailability);

  const [username, setUsername] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [saving, setSaving] = useState(false);

  const [validationState, setValidationState] = useState<ValidationState>("empty");
  const [validationMessage, setValidationMessage] = useState("Choose a username");

  // Handle debounced checking
  useEffect(() => {
    // Strip '@' if user types it
    const normalized = username.replace(/^@/, "").trim().toLowerCase();
    
    if (normalized.length === 0) {
      setValidationState("empty");
      setValidationMessage("Choose a username");
      return;
    }

    const parsed = usernameSchema.safeParse(normalized);
    if (!parsed.success) {
      setValidationState("invalid");
      setValidationMessage("Use 3–30 letters, numbers, or underscores.");
      return;
    }

    setValidationState("checking");
    setValidationMessage("Checking availability...");

    const t = setTimeout(async () => {
      try {
        const isAvailable = await check({ data: { username: normalized } });
        if (isAvailable) {
          setValidationState("available");
          setValidationMessage("✓ Username available");
        } else {
          setValidationState("taken");
          setValidationMessage("✕ Username already taken");
        }
      } catch {
        setValidationState("invalid");
        setValidationMessage("Could not check availability");
      }
    }, 500);

    return () => clearTimeout(t);
  }, [username, check]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (validationState !== "available") return;
    if (!displayName.trim()) {
      toast.error("Add a display name");
      return;
    }

    setSaving(true);
    try {
      const normalized = username.replace(/^@/, "").trim().toLowerCase();
      await save({
        data: {
          username: normalized,
          display_name: displayName.trim(),
        },
      });
      toast.success("Welcome to Ghostline!");
      // Invalidate cache so the route guard sees the new profile
      router.invalidate();
      navigate({ to: "/chats", replace: true });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not save profile");
    } finally {
      setSaving(false);
    }
  };

  return (
    <main className="grid min-h-dvh place-items-center bg-background px-5 py-10 sm:bg-surface-2">
      <div className="w-full max-w-[420px] sm:rounded-2xl sm:bg-card sm:p-8 sm:shadow-sm">
        <div className="mx-auto mb-5 grid h-16 w-16 place-items-center rounded-full bg-primary text-primary-foreground">
          <GhostMark className="h-9 w-9" />
        </div>
        <div>
          <h1 className="text-center text-2xl font-semibold text-foreground">Set up your profile</h1>
          <p className="mt-1.5 text-center text-[15px] text-muted-foreground">
            This is how friends will find you.
          </p>

          <form onSubmit={submit} className="mt-7 grid gap-3">
            <div className="grid gap-2">
              <label className="text-xs text-muted-foreground font-semibold">
                Choose your username
              </label>
              <div className="flex items-center rounded-2xl border border-input bg-card px-4 focus-within:border-primary focus-within:ring-2 focus-within:ring-border transition-all">
                <span className="text-sm font-medium text-muted-foreground">@</span>
                <input
                  autoFocus
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="username"
                  className="h-14 w-full bg-transparent px-2 text-sm font-medium text-foreground outline-none placeholder:text-muted-foreground"
                  maxLength={30}
                />
              </div>
              
              <div className="flex items-center gap-1.5 px-1 h-5">
                {validationState === "checking" && <Loader2 className="h-3.5 w-3.5 animate-spin text-muted-foreground" />}
                {validationState === "available" && <CheckCircle2 className="h-3.5 w-3.5 text-primary" />}
                {validationState === "taken" && <XCircle className="h-3.5 w-3.5 text-destructive" />}
                <span
                  className={[
                    "text-xs font-medium transition-colors",
                    validationState === "empty" ? "text-muted-foreground" : "",
                    validationState === "checking" ? "text-muted-foreground" : "",
                    validationState === "available" ? "text-primary" : "",
                    validationState === "invalid" ? "text-destructive" : "",
                    validationState === "taken" ? "text-destructive" : "",
                  ].join(" ")}
                >
                  {validationMessage}
                </span>
              </div>
            </div>

            <div className="grid gap-2 mt-4">
              <label className="text-xs text-muted-foreground font-semibold">
                Display name
              </label>
              <input
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                placeholder="Your name"
                className="h-14 rounded-2xl border border-input bg-card px-4 text-sm font-medium text-foreground outline-none focus:border-primary focus:ring-2 focus:ring-border transition-all placeholder:text-muted-foreground"
                maxLength={60}
              />
            </div>

            <button
              type="submit"
              disabled={saving || validationState !== "available" || !displayName.trim()}
              className="rounded-full transition active:scale-95 font-semibold mt-6 flex h-14 items-center justify-center bg-primary text-lg text-primary-foreground disabled:opacity-50"
            >
              {saving ? <Loader2 className="h-5 w-5 animate-spin" /> : "Continue"}
            </button>
          </form>
        </div>
      </div>
    </main>
  );
}
