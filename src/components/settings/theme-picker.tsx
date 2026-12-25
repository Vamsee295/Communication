import { setTheme, useTheme, type ThemeMode } from "@/hooks/use-theme";
import { choose } from "@/lib/my-preferences";

const THEME_OPTIONS: { value: ThemeMode; label: string; previews: ("light" | "dark")[] }[] = [
  { value: "light", label: "White", previews: ["light"] },
  { value: "dark", label: "Black", previews: ["dark"] },
  { value: "system", label: "Match device", previews: ["light", "dark"] },
];

/** Each option previews itself: a small chat drawn in that theme's own colours. */
export function ThemePicker() {
  const { theme } = useTheme();
  return (
    <div role="radiogroup" aria-label="Theme" className="grid max-w-md grid-cols-3 gap-4 py-3">
      {THEME_OPTIONS.map((opt) => {
        const active = theme === opt.value;
        return (
          <button
            key={opt.value}
            id={`theme-${opt.value}`}
            role="radio"
            aria-checked={active}
            onClick={() => {
              setTheme(opt.value);
              void choose({ theme: opt.value });
            }}
            className="group text-center text-sm"
          >
            <span
              className={[
                "flex h-24 overflow-hidden rounded-xl border-2 transition-colors",
                active ? "border-primary" : "border-border group-hover:border-border-strong",
              ].join(" ")}
            >
              {opt.previews.map((p) => (
                <span key={p} className={`${p} flex flex-1 flex-col justify-center gap-1.5 bg-background px-2`}>
                  <span className="h-3.5 w-3/5 rounded-md bg-[var(--bubble-in)]" />
                  <span className="h-3.5 w-3/5 self-end rounded-md bg-[var(--bubble-out)]" />
                  <span className="h-3.5 w-2/5 rounded-md bg-[var(--bubble-in)]" />
                </span>
              ))}
            </span>
            <span className={`mt-2 block ${active ? "font-semibold text-foreground" : "text-muted-foreground"}`}>
              {opt.label}
            </span>
          </button>
        );
      })}
    </div>
  );
}
