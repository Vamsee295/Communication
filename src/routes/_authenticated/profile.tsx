import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useState, useRef } from "react";
import { useServerFn } from "@tanstack/react-start";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Camera,
  Check,
  CheckCircle2,
  Loader2,
  LogOut,
  Save,
  XCircle,
} from "lucide-react";
import { toast } from "sonner";
import { makeAvatar } from "@/lib/avatar";
import { ConfirmDialog } from "@/components/chat/conversation/conversation-dialogs";
import { UserAvatar } from "@/components/user-avatar";
import { AppShell, PageFrame } from "@/components/app-shell";
import {
  getMyProfile,
  updateProfile,
  checkUsernameAvailability,
  setMyPhoto,
} from "@/lib/profile.functions";
import { authService } from "@/lib/auth/session";
import { rotateDeviceKey } from "@/lib/device-key";
import { clearMediaCache } from "@/lib/authenticated-media";
import { normalizeUsername, validateUsername } from "@/lib/username";
import type { UsernameAvailabilityResult } from "@/lib/repositories/ports";

export const Route = createFileRoute("/_authenticated/profile")({
  head: () => ({
    meta: [
      { title: "Your profile · Ghostline" },
      {
        name: "description",
        content:
          "Edit your Ghostline display name, bio, and unique @username, and jump into privacy settings.",
      },
      { property: "og:title", content: "Your profile · Ghostline" },
      {
        property: "og:description",
        content: "Edit your Ghostline identity and privacy settings.",
      },
      { property: "og:type", content: "profile" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: ProfilePage,
});

function ProfilePage() {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const fetchProfile = useServerFn(getMyProfile);
  const saveProfile = useServerFn(updateProfile);
  const checkAvailability = useServerFn(checkUsernameAvailability);

  const profile = useQuery({ queryKey: ["me"], queryFn: () => fetchProfile() });

  const [displayName, setDisplayName] = useState("");
  const [bio, setBio] = useState("");
  const [usernameInput, setUsernameInput] = useState("");
  const [checking, setChecking] = useState(false);
  const [availability, setAvailability] = useState<UsernameAvailabilityResult | null>(null);

  const checkDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const loadedFor = useRef<string | null>(null);
  useEffect(() => {
    // Fill the form once; later refreshes (a new photo, say) must not undo what's being typed.
    if (profile.data && loadedFor.current !== profile.data.id) {
      loadedFor.current = profile.data.id;
      setDisplayName(profile.data.display_name ?? "");
      setBio(profile.data.bio ?? "");
      const initialUsername = profile.data.username ?? "";
      setUsernameInput(initialUsername);
      if (initialUsername) {
        setAvailability({
          available: true,
          isCurrent: true,
          username: initialUsername.toLowerCase(),
        });
      }
    }
  }, [profile.data]);

  // Handle username input with debounce and smart availability checking
  const handleUsernameChange = (val: string) => {
    // Strip leading @ and normalize for checking
    const raw = val.replace(/^@+/, "");
    setUsernameInput(raw);

    if (checkDebounceRef.current) {
      clearTimeout(checkDebounceRef.current);
    }

    const normalized = normalizeUsername(raw);
    const currentCanonical = (profile.data?.username ?? "").toLowerCase();

    if (!normalized) {
      setChecking(false);
      setAvailability({
        available: false,
        username: "",
        reason: "invalid",
        error: "Enter a username",
      });
      return;
    }

    // If unchanged from current profile username
    if (normalized === currentCanonical) {
      setChecking(false);
      setAvailability({
        available: true,
        isCurrent: true,
        username: normalized,
      });
      return;
    }

    // Local syntax validation before sending network request
    const localValidation = validateUsername(normalized);
    if (!localValidation.valid) {
      setChecking(false);
      setAvailability({
        available: false,
        username: normalized,
        reason: localValidation.reason === "reserved" ? "reserved" : "invalid",
        error: localValidation.error,
      });
      return;
    }

    setChecking(true);
    setAvailability(null);

    checkDebounceRef.current = setTimeout(async () => {
      try {
        const res = await checkAvailability({ data: { username: normalized } });
        setAvailability(res);
      } catch (err: unknown) {
        setAvailability({
          available: false,
          username: normalized,
          reason: "invalid",
          error: err instanceof Error ? err.message : "Couldn't check availability",
        });
      } finally {
        setChecking(false);
      }
    }, 350);
  };

  const save = useMutation({
    mutationFn: async () => {
      const normalized = normalizeUsername(usernameInput);
      return saveProfile({
        data: {
          display_name: displayName.trim(),
          bio: bio.trim(),
          username: normalized || undefined,
        },
      });
    },
    onSuccess: (updated) => {
      toast.success("Profile saved");
      qc.setQueryData(["me"], updated);
      qc.invalidateQueries({ queryKey: ["me"] });
      if (updated.username) {
        setAvailability({
          available: true,
          isCurrent: true,
          username: updated.username.toLowerCase(),
        });
      }
    },
    onError: (e) => {
      const msg = e instanceof Error ? e.message : "Save failed";
      toast.error(msg);
      // If error is conflict/taken, update availability state to reflect taken
      if (msg.toLowerCase().includes("available") || msg.toLowerCase().includes("taken")) {
        setAvailability({
          available: false,
          username: normalizeUsername(usernameInput),
          reason: "taken",
          error: "Username is no longer available. Please choose another username.",
        });
      }
    },
  });

  const savePhoto = useServerFn(setMyPhoto);
  const photoInput = useRef<HTMLInputElement>(null);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const photo = useMutation({
    mutationFn: async (file: File | null) => {
      let data: string | null = null;
      if (file) {
        try {
          data = await makeAvatar(file);
        } catch {
          throw new Error("That file can't be opened as a photo. Try a JPG or PNG.");
        }
      }
      return savePhoto({ data: { photo: data } });
    },
    onSuccess: (updated, file) => {
      qc.setQueryData(["me"], updated);
      qc.invalidateQueries({ queryKey: ["my-profile"] });
      qc.invalidateQueries({ queryKey: ["conversations"] });
      toast.success(file ? "Photo updated" : "Photo removed");
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Couldn't save your photo"),
  });
  const hasPhoto = !!profile.data?.avatar_url;

  const signOut = async () => {
    clearMediaCache();
    rotateDeviceKey();
    await qc.cancelQueries();
    qc.clear();
    await authService.signOut();
    toast.success("Signed out successfully.");
    navigate({ to: "/auth", replace: true });
  };


  const isSaveDisabled =
    save.isPending ||
    checking ||
    (availability !== null && !availability.available);

  return (
    <AppShell>
      <PageFrame
        title="Profile"
       
        back="/settings"
        actions={
          <button
            onClick={signOut}
            className="grid h-10 w-10 place-items-center rounded-full text-muted-foreground hover:bg-surface-2 hover:text-destructive"
            aria-label="Sign out"
            title="Sign out"
          >
            <LogOut className="h-4 w-4" />
          </button>
        }
      >

        {/* Avatar and current @handle display */}
        <div className="mt-4 flex flex-col items-center">
          <button
            type="button"
            onClick={() => photoInput.current?.click()}
            disabled={photo.isPending || !profile.data}
            aria-label={hasPhoto ? "Change photo" : "Add photo"}
            className="press relative rounded-full"
          >
            <UserAvatar
              avatarUrl={profile.data?.avatar_url}
              name={displayName || profile.data?.username || "?"}
              size="h-28 w-28 text-4xl"
            />
            {photo.isPending && (
              <span className="absolute inset-0 grid place-items-center rounded-full bg-black/50 text-white">
                <Loader2 className="h-7 w-7 animate-spin" />
              </span>
            )}
            <span className="absolute bottom-0 right-0 grid h-9 w-9 place-items-center rounded-full border-2 border-background bg-primary text-primary-foreground">
              <Camera className="h-4 w-4" />
            </span>
          </button>
          <input
            ref={photoInput}
            type="file"
            accept="image/*"
            className="hidden"
            aria-label="Choose a profile photo"
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = "";
              if (file) photo.mutate(file);
            }}
          />
          {hasPhoto && (
            <button
              type="button"
              onClick={() => setConfirmRemove(true)}
              disabled={photo.isPending}
              className="mt-2 px-3 py-1 text-sm font-medium text-destructive hover:underline"
            >
              Remove photo
            </button>
          )}
          <p className="mt-3 text-base text-muted-foreground">
            @{profile.data?.username ?? "…"}
          </p>
        </div>

        {/* Profile Editing Form */}
        <div className="mt-8 grid gap-5">
          {/* Display Name */}
          <div className="grid gap-1.5">
            <label className="text-sm font-medium text-muted-foreground">
              Name
            </label>
            <input
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              maxLength={60}
              placeholder="Your name"
              className="h-12 rounded-xl border border-input bg-card px-4 text-base outline-none focus:border-primary transition"
            />
          </div>

          {/* Username Field with Live Availability */}
          <div className="grid gap-1.5">
            <label className="text-sm font-medium text-muted-foreground">
              Username
            </label>
            <div className="relative flex items-center">
              <span className="absolute left-4 select-none font-semibold text-muted-foreground text-sm">
                @
              </span>
              <input
                value={usernameInput}
                onChange={(e) => handleUsernameChange(e.target.value)}
                maxLength={30}
                placeholder="username"
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck="false"
                className="h-12 w-full rounded-xl border border-input bg-card pl-8 pr-10 text-base lowercase outline-none focus:border-primary focus:ring-2 focus:ring-primary/10 transition"
              />
              <div className="absolute right-3.5 flex items-center">
                {checking && (
                  <Loader2 className="h-4 w-4 animate-spin text-primary" />
                )}
                {!checking && availability?.isCurrent && (
                  <Check className="h-4 w-4 text-primary" />
                )}
                {!checking && availability?.available && !availability.isCurrent && (
                  <CheckCircle2 className="h-4 w-4 text-primary" />
                )}
                {!checking && availability && !availability.available && (
                  <XCircle className="h-4 w-4 text-destructive" />
                )}
              </div>
            </div>

            {/* Live Availability Status */}
            <div className="min-h-[20px] px-1">
              {checking && (
                <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
                  <Loader2 className="h-3 w-3 animate-spin text-primary" />
                  Checking availability…
                </p>
              )}

              {!checking && availability?.isCurrent && (
                <p className="flex items-center gap-1 text-xs text-primary font-medium">
                  <Check className="h-3 w-3" />
                  Current username
                </p>
              )}

              {!checking && availability?.available && !availability.isCurrent && (
                <p className="flex items-center gap-1 text-xs text-primary font-medium">
                  <CheckCircle2 className="h-3 w-3" />
                  @{availability.username} is available
                </p>
              )}

              {!checking && availability && !availability.available && (
                <div className="space-y-2">
                  <p className="flex items-center gap-1 text-xs text-destructive font-medium">
                    <XCircle className="h-3 w-3 shrink-0" />
                    {availability.error ?? "Username is already taken"}
                  </p>

                  {/* Suggestion Chips */}
                  {availability.suggestions &&
                    availability.suggestions.length > 0 && (
                      <div className="pt-1">
                        <p className="text-[11px] font-semibold text-muted-foreground mb-1.5">
                          Available suggestions
                        </p>
                        <div className="flex flex-wrap gap-1.5">
                          {availability.suggestions.map((sug) => (
                            <button
                              key={sug}
                              type="button"
                              onClick={() => handleUsernameChange(sug)}
                              className="rounded-full border border-primary/25 bg-primary/5 hover:bg-primary/15 px-3 py-1 text-xs font-semibold text-primary transition active:scale-95"
                            >
                              @{sug}
                            </button>
                          ))}
                        </div>
                      </div>
                    )}
                </div>
              )}
            </div>
          </div>

          {/* Bio Field */}
          <div className="grid gap-1.5">
            <label className="text-sm font-medium text-muted-foreground">
              Bio
            </label>
            <textarea
              value={bio}
              onChange={(e) => setBio(e.target.value)}
              maxLength={280}
              rows={3}
              placeholder="A brief bio…"
              className="rounded-xl border border-input bg-card px-4 py-3 text-base outline-none focus:border-primary transition resize-none"
            />
          </div>

          {/* Save Button */}
          <button
            onClick={() => save.mutate()}
            disabled={isSaveDisabled}
            className="rounded-full transition active:scale-95 font-semibold mt-1 flex h-12 items-center justify-center gap-2 bg-primary text-base text-primary-foreground disabled:opacity-50 disabled:pointer-events-none active:scale-[0.99]"
          >
            {save.isPending ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" /> Saving…
              </>
            ) : (
              <>
                <Save className="h-4 w-4" /> Save changes
              </>
            )}
          </button>
        </div>

        {confirmRemove && (
          <ConfirmDialog
            title="Remove your photo?"
            body="People will see the first letter of your name instead."
            action="Remove"
            onCancel={() => setConfirmRemove(false)}
            onConfirm={() => {
              setConfirmRemove(false);
              photo.mutate(null);
            }}
          />
        )}
      </PageFrame>
    </AppShell>
  );
}
