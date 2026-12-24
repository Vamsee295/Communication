import { useState, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode } from "react";
import { Eye, EyeOff, Loader2 } from "lucide-react";
import { GhostMark } from "@/components/app-shell";

export const MIN_PASSWORD_LENGTH = 8;

/** Frame shared by sign in, sign up, forgot and reset password. */
export function AuthCard({
  title,
  subtitle,
  children,
}: {
  title: string;
  subtitle: ReactNode;
  children?: ReactNode;
}) {
  return (
    <main className="grid min-h-dvh place-items-center bg-background px-5 py-10">
      <div className="w-full max-w-[420px] relative sm:glass sm:rounded-3xl sm:border sm:border-border sm:p-8">
        <div className="mx-auto mb-5 grid h-16 w-16 place-items-center rounded-full bg-primary text-primary-foreground">
          <GhostMark className="h-9 w-9" />
        </div>
        <div className="mb-7 text-center">
          <h1 className="text-2xl font-semibold text-foreground">{title}</h1>
          <p className="mt-1.5 break-words text-[15px] text-muted-foreground">{subtitle}</p>
        </div>
        {children}
      </div>
    </main>
  );
}

/** Labelled input. Password fields get a show/hide button. */
export function AuthField({
  label,
  id,
  type,
  ...props
}: { label: string; id: string } & InputHTMLAttributes<HTMLInputElement>) {
  const [visible, setVisible] = useState(false);
  const isPassword = type === "password";
  return (
    <div>
      <label htmlFor={id} className="mb-1.5 block text-sm font-medium text-foreground">
        {label}
      </label>
      <div className="relative">
        <input
          id={id}
          type={isPassword && visible ? "text" : type}
          required
          className={[
            "h-12 w-full rounded-xl border border-input bg-card pl-4 text-base text-foreground outline-none placeholder:text-muted-foreground focus:border-primary focus:ring-1 focus:ring-primary",
            isPassword ? "pr-12" : "pr-4",
          ].join(" ")}
          {...props}
        />
        {isPassword && (
          <button
            type="button"
            onClick={() => setVisible((v) => !v)}
            aria-label={visible ? "Hide password" : "Show password"}
            aria-controls={id}
            className="absolute right-1 top-1 grid h-10 w-10 place-items-center rounded-full text-muted-foreground hover:bg-surface-2"
          >
            {visible ? <EyeOff className="h-5 w-5" /> : <Eye className="h-5 w-5" />}
          </button>
        )}
      </div>
    </div>
  );
}

export function AuthSubmit({
  loading,
  children,
  ...props
}: { loading: boolean } & ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button
      type="submit"
      disabled={loading}
      aria-busy={loading}
      className="press flex h-12 w-full items-center justify-center gap-2 rounded-full bg-primary text-base font-semibold text-primary-foreground disabled:opacity-60"
      {...props}
    >
      {loading && <Loader2 className="h-5 w-5 animate-spin" />}
      {children}
    </button>
  );
}
