import { useCallback, useEffect, useRef, useState } from "react";

/** The one-line notice above the message box. */
export function useNotice() {
  const [notice, setNotice] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);

  const say = useCallback((text: string) => {
    clearTimeout(timer.current);
    setNotice(text);
    timer.current = setTimeout(() => setNotice(null), 1800);
  }, []);

  /** Runs a small server action; says so instead of failing silently. */
  const attempt = useCallback(
    async (run: () => Promise<unknown>, failed: string) => {
      try {
        await run();
      } catch (err) {
        console.error("[Ghostline]", failed, err);
        say(failed);
      }
    },
    [say],
  );

  return { notice, say, attempt };
}

export type Say = ReturnType<typeof useNotice>["say"];
export type Attempt = ReturnType<typeof useNotice>["attempt"];
