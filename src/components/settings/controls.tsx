import { useId, type ReactNode } from "react";
import { Check, ChevronDown, Loader2 } from "lucide-react";
import { LinkButton } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { choose, usePreferences, useSaving } from "@/lib/my-preferences";
import type { Preferences } from "@/lib/preferences";

/** A titled group of settings, with thin lines between them. */
export function Group({ title, hint, children }: { title?: string; hint?: ReactNode; children: ReactNode }) {
  return (
    <section className="mt-8 first:mt-4">
      {title && <h2 className="text-base font-semibold">{title}</h2>}
      {hint && <p className="mt-0.5 max-w-lg text-sm text-muted-foreground">{hint}</p>}
      <div className="mt-2 divide-y divide-foreground/[0.07]">{children}</div>
    </section>
  );
}

/** Label and hint on the left, the control on the right. */
export function Line({ label, hint, htmlFor, children }: { label: string; hint?: ReactNode; htmlFor?: string; children?: ReactNode }) {
  return (
    <div className="flex min-h-14 items-center justify-between gap-4 py-3">
      <div className="min-w-0">
        <label htmlFor={htmlFor} className="block text-base">
          {label}
        </label>
        {hint && <p className="mt-0.5 text-sm text-muted-foreground">{hint}</p>}
      </div>
      {children}
    </div>
  );
}

type OnOff = { [K in keyof Preferences]: Preferences[K] extends boolean ? K : never }[keyof Preferences];
export function Toggle({ name, label, hint }: { name: OnOff; label: string; hint?: ReactNode }) {
  const prefs = usePreferences();
  return (
    <Line label={label} hint={hint}>
      <Switch label={label} checked={prefs[name]} onChange={(on) => void choose({ [name]: on })} />
    </Line>
  );
}

/** The phone's own picker on phones, a plain list on computers. */
export function Choice<K extends keyof Preferences>({ name, label, hint, options }: { name: K; label: string; hint?: ReactNode; options: readonly (readonly [Preferences[K] & string, string])[] }) {
  const prefs = usePreferences();
  const id = useId();
  return (
    <Line label={label} hint={hint} htmlFor={id}>
      <span className="relative max-w-[55%] shrink-0">
      <select
        id={id}
        value={String(prefs[name])}
        onChange={(e) => void choose({ [name]: e.target.value } as Partial<Preferences>)}
        className="h-10 w-full cursor-pointer appearance-none truncate rounded-full border border-border bg-background pl-4 pr-10 text-base text-foreground"
      >
        {options.map(([value, text]) => (
          <option key={value} value={value}>
            {text}
          </option>
        ))}
      </select>
        <ChevronDown className="pointer-events-none absolute right-3.5 top-3 h-4 w-4 text-muted-foreground" aria-hidden />
      </span>
    </Line>
  );
}

/** In the page's header. Everything here saves itself, so this is how you know. */
export function SaveStatus() {
  const saving = useSaving();
  return (
    <span role="status" className="ml-auto flex items-center gap-1.5 text-sm text-muted-foreground">
      {saving.is === "saving" && (
        <>
          <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> Saving…
        </>
      )}
      {saving.is === "saved" && (
        <>
          <Check className="h-4 w-4 text-primary" aria-hidden /> Saved
        </>
      )}
      {saving.is === "failed" && (
        <span className="text-destructive" title={saving.why}>
          Not saved. <LinkButton onClick={saving.retry}>Try again</LinkButton>
        </span>
      )}
    </span>
  );
}
