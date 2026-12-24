import { Link, useRouterState, type LinkProps } from "@tanstack/react-router";
import { ArrowLeft, MessageCircle, Phone, Settings, Users } from "lucide-react";
import type { ReactNode } from "react";
import { CommandPalette } from "@/components/command-palette";

const tabs = [
  { to: "/chats", label: "Chats", icon: MessageCircle },
  { to: "/calls", label: "Calls", icon: Phone },
  { to: "/contacts", label: "People", icon: Users },
  { to: "/settings", label: "Settings", icon: Settings },
] as const;

/** Top-level tab routes show the mobile tab bar; pushed pages show a back button instead. */
const TAB_ROOTS: readonly string[] = tabs.map((t) => t.to);

export function GhostMark({ className = "h-5 w-5" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="none" aria-hidden="true">
      <path
        d="M4 11a8 8 0 1 1 16 0v8.2c0 .9-1 1.4-1.7.9l-1.6-1.2a1.2 1.2 0 0 0-1.5.05l-1.1.9a1.2 1.2 0 0 1-1.6-.03l-1-.9a1.2 1.2 0 0 0-1.5-.04L8.2 20c-.7.5-1.7 0-1.7-.9V11Z"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinejoin="round"
      />
      <path d="M9.5 10.5h5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
      <path d="M9.5 13.8h3" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
    </svg>
  );
}

export function Wordmark() {
  return (
    <div className="flex items-center gap-2.5">
      <div className="grid h-10 w-10 place-items-center rounded-full bg-primary text-primary-foreground">
        <GhostMark className="h-6 w-6" />
      </div>
      <span className="text-xl font-semibold text-foreground">Ghostline</span>
    </div>
  );
}

function useIsActive() {
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  return {
    pathname,
    isActive: (to: string) => pathname === to || pathname.startsWith(to + "/"),
  };
}

/** Slim icon rail (≥1024px). Settings sits at the bottom. */
export function DesktopRail() {
  const { isActive } = useIsActive();
  return (
    <nav
      aria-label="Main"
      className="sticky top-0 hidden h-dvh w-16 shrink-0 flex-col items-center gap-1 border-r border-border bg-background py-3 lg:flex"
    >
      {tabs.map((tab) => {
        const active = isActive(tab.to);
        const Icon = tab.icon;
        return (
          <Link
            key={tab.to}
            to={tab.to}
            title={tab.label}
            aria-label={tab.label}
            aria-current={active ? "page" : undefined}
            className={[
              "grid h-11 w-11 place-items-center rounded-full transition-colors",
              tab.to === "/settings" ? "mt-auto" : "",
              active ? "bg-foreground/10 text-primary" : "text-muted-foreground hover:bg-foreground/5",
            ].join(" ")}
          >
            <Icon className="h-[22px] w-[22px]" strokeWidth={active ? 2.4 : 2} />
          </Link>
        );
      })}
    </nav>
  );
}

/** Mobile bottom tab bar (<1024px). Only rendered on the 4 top-level tabs. */
function MobileTabBar() {
  const { isActive } = useIsActive();
  return (
    <nav
      aria-label="Main"
      className="fixed inset-x-0 bottom-0 z-40 border-t border-border bg-background pb-[env(safe-area-inset-bottom)] lg:hidden"
    >
      <div className="mx-auto flex h-16 max-w-md items-center justify-around">
        {tabs.map((tab) => {
          const active = isActive(tab.to);
          const Icon = tab.icon;
          return (
            <Link
              key={tab.to}
              to={tab.to}
              aria-current={active ? "page" : undefined}
              className={[
                "flex min-w-16 flex-col items-center gap-0.5 text-xs",
                active ? "font-semibold text-foreground" : "text-muted-foreground",
              ].join(" ")}
            >
              <span
                className={[
                  "grid h-8 w-14 place-items-center rounded-full transition-colors",
                  active ? "bg-accent text-accent-foreground" : "",
                ].join(" ")}
              >
                <Icon className="h-[22px] w-[22px]" strokeWidth={active ? 2.4 : 2} />
              </span>
              {tab.label}
            </Link>
          );
        })}
      </div>
    </nav>
  );
}

export function AppShell({ children }: { children: ReactNode }) {
  const { pathname } = useIsActive();
  const showTabBar = TAB_ROOTS.includes(pathname);

  return (
    <div className="flex min-h-screen">
      <CommandPalette />
      <DesktopRail />
      <div
        className={[
          "flex min-w-0 flex-1 flex-col lg:pb-0",
          showTabBar ? "pb-[calc(4.5rem+env(safe-area-inset-bottom))]" : "",
        ].join(" ")}
      >
        {children}
      </div>
      {showTabBar && <MobileTabBar />}
    </div>
  );
}

/**
 * One frame for every non-chat page: same width, same header.
 * `back` shows a back link (pushed pages); top-level tabs omit it.
 */
export function PageFrame({
  title,
  back,
  actions,
  children,
}: {
  title: ReactNode;
  back?: LinkProps["to"];
  actions?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="mx-auto w-full max-w-2xl px-4 pb-12">
      <header className="sticky top-0 z-20 -mx-4 mb-2 flex h-16 items-center gap-2 bg-background px-4">
        {back && (
          <Link
            to={back}
            aria-label="Back"
            className="-ml-2 grid h-10 w-10 shrink-0 place-items-center rounded-full hover:bg-surface-2"
          >
            <ArrowLeft className="h-5 w-5" />
          </Link>
        )}
        <h1 className="min-w-0 flex-1 truncate text-[22px] font-semibold text-foreground">{title}</h1>
        {actions}
      </header>
      {children}
    </div>
  );
}
