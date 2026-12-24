import type { ButtonHTMLAttributes, ReactNode } from "react";
import { Loader2 } from "lucide-react";

type Native = ButtonHTMLAttributes<HTMLButtonElement>;

const VARIANT = {
  primary: "bg-primary text-primary-foreground hover:bg-primary/90",
  danger: "bg-destructive text-destructive-foreground hover:bg-destructive/90",
  secondary: "bg-foreground/10 text-foreground hover:bg-foreground/15",
  quiet: "text-muted-foreground hover:bg-foreground/5 hover:text-foreground",
  "quiet-danger": "text-destructive hover:bg-destructive/10",
};
const SIZE = {
  sm: "h-9 px-4 text-sm",
  md: "h-10 px-5 text-base",
  lg: "h-12 px-6 text-base",
};

/** Text button. One `primary` per screen or dialog; everything else is quieter. */
export function Button({
  variant = "primary",
  size = "md",
  loading = false,
  disabled,
  className = "",
  children,
  ...props
}: Native & { variant?: keyof typeof VARIANT; size?: keyof typeof SIZE; loading?: boolean }) {
  return (
    <button
      type="button"
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      className={`press tap inline-flex shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-full font-semibold disabled:pointer-events-none disabled:opacity-50 ${SIZE[size]} ${VARIANT[variant]} ${className}`}
      {...props}
    >
      {loading && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}
      {children}
    </button>
  );
}

/** A button that reads as a link, inside or under text. */
export function LinkButton({ className = "", ...props }: Native) {
  return (
    <button
      type="button"
      className={`tap inline-flex items-center gap-1.5 font-semibold text-primary hover:underline disabled:opacity-50 ${className}`}
      {...props}
    />
  );
}

const ICON_SIZE = { sm: "h-8 w-8 pointer-coarse:h-10 pointer-coarse:w-10", md: "h-10 w-10", lg: "h-12 w-12" };
const ICON_TONE = {
  default: "text-foreground/80 hover:bg-foreground/10 hover:text-foreground",
  danger: "text-muted-foreground hover:bg-destructive/10 hover:text-destructive",
  accent: "text-primary hover:bg-accent",
  /** On top of a photo or video, whatever the theme. */
  overlay: "text-white/80 hover:bg-white/15 hover:text-white",
};

/** Icon-only button. `label` is required: it's the only name a screen reader gets. */
export function IconButton({
  label,
  size = "md",
  tone = "default",
  className = "",
  children,
  ...props
}: Native & { label: string; size?: keyof typeof ICON_SIZE; tone?: keyof typeof ICON_TONE; children: ReactNode }) {
  // `grid` gives way when the caller sets its own display, e.g. "hidden sm:grid".
  const display = /(^|\s)hidden(\s|$)/.test(className) ? "" : "grid";
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      className={`tap ${display} shrink-0 place-items-center rounded-full transition-colors disabled:pointer-events-none disabled:opacity-35 ${ICON_SIZE[size]} ${ICON_TONE[tone]} ${className}`}
      {...props}
    >
      {children}
    </button>
  );
}
