import { useEffect, useState } from "react";

/**
 * How many pixels at the bottom of the page the on-screen keyboard covers. Only iPhones cover it:
 * on Android the page itself shrinks (interactive-widget in __root.tsx), so this stays 0.
 */
export function useKeyboardInset() {
  const [inset, setInset] = useState(0);

  useEffect(() => {
    const vv = typeof window !== "undefined" ? window.visualViewport : undefined;
    if (!vv) return;

    const update = () => {
      const overlap = window.innerHeight - (vv.height + vv.offsetTop);
      setInset(overlap > 40 ? Math.round(overlap) : 0);
    };

    update();
    vv.addEventListener("resize", update);
    vv.addEventListener("scroll", update);
    return () => {
      vv.removeEventListener("resize", update);
      vv.removeEventListener("scroll", update);
    };
  }, []);

  return inset;
}
