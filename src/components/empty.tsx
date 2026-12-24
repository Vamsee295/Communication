import type { ReactNode } from "react";

/** Nothing here yet. Say what would be here, how to get it, and offer at most one way to do that. */
export function Empty({ title, children, action }: { title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center px-6 py-14 text-center">
      <p className="text-base font-medium text-foreground">{title}</p>
      {children && <p className="mt-1 max-w-xs text-sm text-muted-foreground">{children}</p>}
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}
