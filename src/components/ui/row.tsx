import type { ReactNode } from "react";
import { Link, type LinkProps } from "@tanstack/react-router";
import { ChevronRight, type LucideIcon } from "lucide-react";

/** Icon, label and hint: the inside of every settings-style row. */
export function RowBody({
  icon: Icon,
  label,
  hint,
  danger = false,
  end,
}: {
  icon: LucideIcon;
  label: string;
  hint?: ReactNode;
  danger?: boolean;
  end?: ReactNode;
}) {
  return (
    <>
      <Icon
        className={`h-[22px] w-[22px] shrink-0 ${danger ? "" : "text-foreground/60"}`}
        strokeWidth={1.75}
        aria-hidden
      />
      <span className="min-w-0 flex-1">
        <span className="block text-base">{label}</span>
        {hint && <span className="mt-0.5 block text-sm text-muted-foreground">{hint}</span>}
      </span>
      {end}
    </>
  );
}

const ROW = "flex w-full items-center gap-4 rounded-xl px-3 py-3 text-left";

/** Goes somewhere (`to`) or does something (`onClick`). */
export function Row({
  to,
  onClick,
  danger = false,
  ...body
}: { to?: LinkProps["to"]; onClick?: () => void; danger?: boolean } & Omit<Parameters<typeof RowBody>[0], "end">) {
  const className = `${ROW} ${danger ? "text-destructive hover:bg-destructive/10" : "hover:bg-foreground/5"}`;
  const inside = (
    <RowBody
      danger={danger}
      {...body}
      end={danger ? undefined : <ChevronRight className="h-5 w-5 shrink-0 text-muted-foreground" aria-hidden />}
    />
  );
  return to ? (
    // Marked while its page is open beside the list.
    <Link to={to} className={`${className} lg:data-[status=active]:bg-foreground/10`}>
      {inside}
    </Link>
  ) : (
    <button type="button" onClick={onClick} className={className}>
      {inside}
    </button>
  );
}
