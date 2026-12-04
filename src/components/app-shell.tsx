import { Link, useRouterState, type LinkProps } from "@tanstack/react-router";
import { ArrowLeft, Lock, MessageCircle, Phone, Settings, Users } from "lucide-react";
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
      <div className="grid h-9 w-9 place-items-center rounded-xl border-2 border-ink-line bg-primary text-primary-foreground shadow-ink-sm">
        <GhostMark className="h-5 w-5" />
      </div>
      <span className="font-display-title text-[22px] text-foreground">Ghostline</span>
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

/** Desktop navigation rail (≥1024px). Mimo-style: ink pill marks the active item. */
export function DesktopRail() {
  const { isActive } = useIsActive();
  return (
    <aside className="sticky top-0 hidden h-screen w-[240px] shrink-0 flex-col border-r-2 border-ink-line bg-sidebar px-3 py-5 lg:flex">
      <div className="mb-8 px-2">
        <Wordmark />
      </div>

      <p className="mono-caps mb-2 px-3 text-muted-foreground">Menu</p>
      <nav className="grid gap-1" aria-label="Main">
        {tabs.map((tab) => {
          const active = isActive(tab.to);
          const Icon = tab.icon;
          return (
            <Link
              key={tab.to}
              to={tab.to}
              aria-current={active ? "page" : undefined}
              className={[
                "label-caps flex items-center gap-3 rounded-xl px-3 py-2.5 text-[15px] transition-colors duration-150",
                active
                  ? "bg-foreground text-background"
                  : "text-muted-foreground hover:bg-accent hover:text-foreground",
              ].join(" ")}
            >
              <Icon className="h-[18px] w-[18px] shrink-0" strokeWidth={active ? 2.4 : 2} />
              {tab.label}
            </Link>
          );
        })}
      </nav>

      <div className="mt-auto" />
      <div className="flex items-center gap-2 rounded-xl border-2 border-ink-line bg-card px-3 py-2.5 shadow-ink-sm">
        <Lock className="h-3.5 w-3.5 shrink-0 text-teal" />
        <span className="mono-caps text-[10px] text-muted-foreground">Private by design</span>
      </div>
    </aside>
  );
}

/** Mobile bottom tab bar (<1024px). Only rendered on the 4 top-level tabs. */
function MobileTabBar() {
  const { isActive } = useIsActive();
  return (
    <nav className="fixed inset-x-0 bottom-0 z-40 lg:hidden" aria-label="Main">
      <div className="glass border-x-0 border-b-0 border-t-2 !border-t-ink-line">
        <div className="mx-auto flex max-w-md items-center justify-around px-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] pt-1">
          {tabs.map((tab) => {
            const active = isActive(tab.to);
            const Icon = tab.icon;
            return (
              <Link
                key={tab.to}
                to={tab.to}
                aria-current={active ? "page" : undefined}
                className={[
                  "flex h-14 min-w-16 flex-col items-center justify-center gap-1 rounded-xl px-3 transition-transform duration-150 active:scale-95",
                  active ? "text-primary" : "text-muted-foreground",
                ].join(" ")}
              >
                <Icon className="h-[21px] w-[21px] shrink-0" strokeWidth={active ? 2.4 : 2} />
                <span className="label-caps text-[11px]">{tab.label}</span>
              </Link>
            );
          })}
        </div>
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
  eyebrow,
  back,
  actions,
  children,
}: {
  title: ReactNode;
  eyebrow?: string;
  back?: LinkProps["to"];
  actions?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="mx-auto w-full max-w-2xl px-4 pb-24 pt-6 sm:px-6 lg:pt-12">
      <header className="mb-6 flex items-end gap-3">
        {back && (
          <Link
            to={back}
            aria-label="Back"
            className="ink-btn mb-1 grid h-10 w-10 shrink-0 place-items-center bg-card"
          >
            <ArrowLeft className="h-4 w-4" />
          </Link>
        )}
        <div className="min-w-0 flex-1">
          {eyebrow && <p className="mono-caps mb-1 text-muted-foreground">{eyebrow}</p>}
          <h1 className="font-display-title truncate text-[40px] text-foreground sm:text-[48px]">
            {title}
          </h1>
        </div>
        {actions && <div className="mb-1 flex shrink-0 items-center gap-2">{actions}</div>}
      </header>
      {children}
    </div>
  );
}
