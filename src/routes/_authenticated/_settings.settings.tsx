import { createFileRoute, redirect } from "@tanstack/react-router";
import { NothingSelected } from "@/components/app-shell";
import { isDesktop } from "@/hooks/use-is-desktop";

/** /settings itself is only the menu, which the layout draws. With room beside it, start on Profile. */
export const Route = createFileRoute("/_authenticated/_settings/settings")({
  beforeLoad: () => {
    if (isDesktop()) throw redirect({ to: "/profile", replace: true });
  },
  // Only seen after widening the window on this page.
  component: () => <NothingSelected title="Choose a setting" />,
});
