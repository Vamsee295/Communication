import { LinkButton } from "@/components/ui/button";
import type { ReactNode } from "react";

/** Shows a skeleton while loading and a retry when loading failed, so "empty" only ever means empty. */
export function LoadState({
  query,
  children,
}: {
  query: { isPending: boolean; isError: boolean; data?: unknown; refetch: () => unknown };
  children: ReactNode;
}) {
  if (query.isPending) {
    return (
      <ul aria-label="Loading" className="animate-pulse">
        {[0, 1, 2, 3].map((i) => (
          <li key={i} className="flex items-center gap-3 px-3 py-3">
            <span className="h-12 w-12 rounded-full bg-surface-2" />
            <span className="grid flex-1 gap-2">
              <span className="h-3.5 w-1/3 rounded bg-surface-2" />
              <span className="h-3 w-1/2 rounded bg-surface-2" />
            </span>
          </li>
        ))}
      </ul>
    );
  }
  if (query.isError && query.data === undefined) {
    return (
      <div className="py-14 text-center text-sm text-muted-foreground">
        <p>Couldn't load this. Check your connection.</p>
        <LinkButton onClick={() => query.refetch()} className="mt-2">
          Try again
        </LinkButton>
      </div>
    );
  }
  return <>{children}</>;
}
