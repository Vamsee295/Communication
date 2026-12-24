import { useRef, type ReactNode } from "react";
import * as Radix from "@radix-ui/react-dropdown-menu";
import type { LucideIcon } from "lucide-react";

export type MenuItem = {
  icon: LucideIcon;
  label: string;
  run: () => void;
  danger?: boolean;
  /** Line above this item. */
  divider?: boolean;
};

/** Drop-down menu. Arrow keys, typing to find, Escape and focus come from Radix. */
export function Menu({
  trigger,
  items,
  open,
  onOpenChange,
}: {
  /** A single button element. */
  trigger: ReactNode;
  items: MenuItem[];
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
}) {
  const chosen = useRef<(() => void) | null>(null);
  return (
    <Radix.Root open={open} onOpenChange={onOpenChange}>
      <Radix.Trigger asChild>{trigger}</Radix.Trigger>
      <Radix.Portal>
        <Radix.Content
          align="end"
          sideOffset={6}
          collisionPadding={12}
          onCloseAutoFocus={() => {
            // Focus goes back to the trigger, then the choice runs. Run any sooner, and the closing
            // menu would pull focus away from whatever the choice opened.
            const run = chosen.current;
            chosen.current = null;
            if (run) setTimeout(run);
          }}
          className="glass relative z-[70] min-w-52 origin-(--radix-dropdown-menu-content-transform-origin) animate-scale-in overflow-hidden rounded-xl border border-foreground/10 py-1.5 text-foreground shadow-lg"
        >
          {items.map((item) => (
            <div key={item.label}>
              {item.divider && <Radix.Separator className="my-1.5 h-px bg-foreground/10" />}
              <Radix.Item
                onSelect={() => {
                  chosen.current = item.run;
                }}
                className={`flex cursor-pointer items-center gap-3 px-4 py-2.5 text-sm outline-none pointer-coarse:min-h-12 pointer-coarse:text-base ${
                  item.danger
                    ? "text-destructive data-[highlighted]:bg-destructive/10"
                    : "data-[highlighted]:bg-foreground/10"
                }`}
              >
                <item.icon className={`h-4 w-4 ${item.danger ? "" : "text-muted-foreground"}`} />
                {item.label}
              </Radix.Item>
            </div>
          ))}
        </Radix.Content>
      </Radix.Portal>
    </Radix.Root>
  );
}
