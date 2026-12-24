import { useCallback, useLayoutEffect, useRef } from "react";

/**
 * A callback that never changes identity but always runs the latest version, so passing it down
 * doesn't re-render a memoised child. For event handlers only: don't call it while rendering.
 */
export function useEvent<A extends unknown[], R>(handler: (...args: A) => R): (...args: A) => R {
  const latest = useRef(handler);
  useLayoutEffect(() => {
    latest.current = handler;
  });
  return useCallback((...args: A) => latest.current(...args), []);
}
