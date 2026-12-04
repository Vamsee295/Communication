import { createFileRoute, useNavigate, useRouter } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { Ghost, Loader2, CheckCircle2, XCircle } from "lucide-react";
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
    <main className="min-h-screen bg-paper-2">
      <div className="mx-auto flex min-h-screen w-full max-w-md flex-col px-6 pt-16 pb-10">
        <div className="flex items-center gap-2">
          <div className="grid h-10 w-10 place-items-center rounded-xl border-2 border-ink-line bg-primary text-primary-foreground shadow-ink-sm">
            <Ghost className="h-5 w-5" />
          </div>
          <span className="font-black text-foreground">Ghostline</span>
        </div>

        <div className="mt-12 flex-1">
          <h1 className="font-display-title text-[44px] text-foreground">Welcome to Ghostline</h1>
          <p className="mt-2 text-sm text-muted-foreground">
            Create your identity so people can find and connect with you.
          </p>

          <form onSubmit={submit} className="mt-10 grid gap-4">
            <div className="grid gap-2">
              <label className="text-xs uppercase tracking-widest text-muted-foreground font-bold">
                Choose your username
              </label>
              <div className="flex items-center rounded-2xl border-2 border-input bg-card px-4 focus-within:border-primary focus-within:ring-2 focus-within:ring-border transition-all">
                <span className="text-sm font-medium text-muted-foreground">@</span>
                <input
                  autoFocus
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="ghost_rider"
                  className="h-14 w-full bg-transparent px-2 text-sm font-medium text-foreground outline-none placeholder:text-muted-foreground"
                  maxLength={30}
                />
              </div>
              
              <div className="flex items-center gap-1.5 px-1 h-5">
                {validationState === "checking" && <Loader2 className="h-3.5 w-3.5 animate-spin text-muted-foreground" />}
                {validationState === "available" && <CheckCircle2 className="h-3.5 w-3.5 text-green-500" />}
                {validationState === "taken" && <XCircle className="h-3.5 w-3.5 text-red-500" />}
                <span
                  className={[
                    "text-xs font-medium transition-colors",
                    validationState === "empty" ? "text-muted-foreground" : "",
                    validationState === "checking" ? "text-muted-foreground" : "",
                    validationState === "available" ? "text-green-600" : "",
                    validationState === "invalid" ? "text-red-500" : "",
                    validationState === "taken" ? "text-red-500" : "",
                  ].join(" ")}
                >
                  {validationMessage}
                </span>
              </div>
            </div>

            <div className="grid gap-2 mt-4">
              <label className="text-xs uppercase tracking-widest text-muted-foreground font-bold">
                Display name
              </label>
              <input
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                placeholder="Ghost Rider"
                className="h-14 rounded-2xl border-2 border-input bg-card px-4 text-sm font-medium text-foreground outline-none focus:border-primary focus:ring-2 focus:ring-border transition-all placeholder:text-muted-foreground"
                maxLength={60}
              />
            </div>

            <button
              type="submit"
              disabled={saving || validationState !== "available" || !displayName.trim()}
              className="ink-btn label-caps mt-6 flex h-14 items-center justify-center bg-primary text-lg text-primary-foreground disabled:opacity-50"
            >
              {saving ? <Loader2 className="h-5 w-5 animate-spin" /> : "Continue"}
            </button>
          </form>
        </div>
      </div>
    </main>
  );
}
