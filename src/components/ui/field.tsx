import { useState, type InputHTMLAttributes, type Ref } from "react";
import { Eye, EyeOff, Search, X } from "lucide-react";
import { IconButton } from "@/components/ui/button";

export const INPUT =
  "w-full rounded-xl border border-border bg-foreground/5 px-4 transition-colors text-base text-foreground outline-none placeholder:text-muted-foreground focus:border-primary focus:ring-1 focus:ring-primary";

/** Labelled input. Password fields get a show/hide button. */
export function Field({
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
          className={`h-12 ${INPUT} ${isPassword ? "pr-12" : ""}`}
          {...props}
        />
        {isPassword && (
          <IconButton
            label={visible ? "Hide password" : "Show password"}
            aria-controls={id}
            onClick={() => setVisible((v) => !v)}
            className="absolute right-1 top-1"
          >
            {visible ? <EyeOff className="h-5 w-5" /> : <Eye className="h-5 w-5" />}
          </IconButton>
        )}
      </div>
    </div>
  );
}

/** Search box with a clear button. The placeholder doubles as its name. */
export function SearchField({
  value,
  onChange,
  placeholder,
  hint,
  className = "",
  ref,
  ...props
}: Omit<InputHTMLAttributes<HTMLInputElement>, "value" | "onChange"> & {
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
  /** Shown at the end while empty, e.g. a shortcut. */
  hint?: string;
  ref?: Ref<HTMLInputElement>;
}) {
  return (
    <div
      className={`flex h-10 items-center gap-3 rounded-full bg-foreground/[0.07] pl-4 pr-1 focus-within:ring-2 focus-within:ring-primary ${className}`}
    >
      <Search className="h-4 w-4 shrink-0 text-muted-foreground" />
      <input
        ref={ref}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        aria-label={placeholder}
        enterKeyHint="search"
        className="h-full min-w-0 flex-1 bg-transparent text-base outline-none placeholder:text-muted-foreground"
        {...props}
      />
      {value ? (
        <IconButton label="Clear search" size="sm" onClick={() => onChange("")}>
          <X className="h-4 w-4" />
        </IconButton>
      ) : (
        hint && <kbd className="hidden shrink-0 pr-3 font-sans text-xs text-muted-foreground lg:block">{hint}</kbd>
      )}
    </div>
  );
}
