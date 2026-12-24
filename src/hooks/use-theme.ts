/**
 * Ghostline theme: Light / Dark / System.
 * Stored in localStorage; applied as `.dark` on <html>.
 * The inline script in __root.tsx (THEME_BOOT_SCRIPT) applies it before paint.
 */

import { useEffect, useState, useCallback } from "react";

export type ThemeMode = "light" | "dark" | "system";

const THEME_KEY = "gl-theme";

/** Older builds stored "blue-dim"; anything unknown falls back to light. */
function normalize(v: string | null): ThemeMode {
  if (v === "dark" || v === "blue-dim") return "dark";
  if (v === "system") return "system";
  return "light";
}

function readTheme(): ThemeMode {
  if (typeof window === "undefined") return "light";
  try {
    return normalize(localStorage.getItem(THEME_KEY));
  } catch {
    return "light";
  }
}

function applyTheme(mode: ThemeMode) {
  const dark =
    mode === "dark" ||
    (mode === "system" && window.matchMedia("(prefers-color-scheme: dark)").matches);
  const html = document.documentElement;
  html.classList.toggle("dark", dark);
  html.style.colorScheme = dark ? "dark" : "light";
  // Phone status bar follows the app theme.
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", dark ? "#000000" : "#ffffff");
  // Clean up attributes from the old accent / blue-dim system.
  html.removeAttribute("data-accent");
  html.removeAttribute("data-theme");
}

/** Runs in <head> before React to avoid a light flash in dark mode. */
export const THEME_BOOT_SCRIPT = `try{var t=localStorage.getItem("${THEME_KEY}");if(t==="dark"||t==="blue-dim"||(t==="system"&&matchMedia("(prefers-color-scheme: dark)").matches)){document.documentElement.classList.add("dark");document.documentElement.style.colorScheme="dark"}}catch(e){}`;

export function useTheme() {
  const [theme, setThemeState] = useState<ThemeMode>(readTheme);

  useEffect(() => {
    applyTheme(theme);
    if (theme !== "system") return;
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const handler = () => applyTheme("system");
    mq.addEventListener("change", handler);
    return () => mq.removeEventListener("change", handler);
  }, [theme]);

  const setTheme = useCallback((mode: ThemeMode) => {
    try {
      localStorage.setItem(THEME_KEY, mode);
    } catch {
      /* private mode: theme just won't persist */
    }
    setThemeState(mode);
  }, []);

  return { theme, setTheme };
}
