import { Link, useRouterState, type LinkProps } from "@tanstack/react-router";
import { ArrowLeft, MessageCircle, Phone, Settings, Users } from "lucide-react";
import { useId, type ReactNode } from "react";
import { CommandPalette } from "@/components/command-palette";

const tabs = [
  { to: "/chats", label: "Chats", icon: MessageCircle },
  { to: "/calls", label: "Calls", icon: Phone },
  { to: "/contacts", label: "People", icon: Users },
  { to: "/settings", label: "Settings", icon: Settings },
] as const;

/** Top-level tab routes show the mobile tab bar; pushed pages show a back button instead. */
const TAB_ROOTS: readonly string[] = tabs.map((t) => t.to);

const SETTINGS_PAGES = ["/profile", "/starred", "/blocked", "/change-password", "/devices", "/muted"];

/** Solid at the top, fading out at the hem. Same path as scripts/make-icons.py. */
export function GhostMark({ className = "h-5 w-5" }: { className?: string }) {
  const id = useId();
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
      <linearGradient id={id} gradientUnits="userSpaceOnUse" x1="0" y1="11" x2="0" y2="22">
        <stop stopColor="currentColor" />
        <stop offset="1" stopColor="currentColor" stopOpacity="0.12" />
      </linearGradient>
      <path
        fill={`url(#${id})`}
        fillRule="evenodd"
        d="M4 10.5a8 8 0 0 1 16 0V21a.9.9 0 0 1-1.5.65L16.7 20a1.2 1.2 0 0 0-1.6 0l-2.3 2a1.2 1.2 0 0 1-1.6 0l-2.3-2a1.2 1.2 0 0 0-1.6 0l-1.8 1.65A.9.9 0 0 1 4 21ZM8.45 10.7a1.25 1.8 0 1 0 2.5 0a1.25 1.8 0 1 0-2.5 0ZM13.85 10.7a1.25 1.8 0 1 0 2.5 0a1.25 1.8 0 1 0-2.5 0Z"
      />
    </svg>
  );
}

export function Wordmark() {
  return (
    <div className="flex items-center gap-2.5">
      <div className="grid h-10 w-10 place-items-center rounded-full bg-primary text-primary-foreground">
        <GhostMark className="h-6 w-6" />
      </div>
      <span className="text-lg font-semibold text-foreground">Ghostline</span>
    </div>
  );
}

function useIsActive() {
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  return {
    pathname,
    isActive: (to: string) =>
      pathname === to || pathname.startsWith(to + "/") || (to === "/settings" && SETTINGS_PAGES.includes(pathname)),
  };
}

/** Slim icon rail (≥1024px). Settings sits at the bottom. */
export function DesktopRail() {
  const { isActive } = useIsActive();
  return (
    <nav
      aria-label="Main"
      className="sticky top-0 hidden h-dvh w-16 shrink-0 flex-col items-center gap-1 py-3 lg:flex"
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
              active ? "text-foreground" : "text-foreground/55 hover:text-foreground",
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
      data-tab-bar
      className="fixed inset-x-0 bottom-0 z-40 fade-bottom pb-[env(safe-area-inset-bottom)] lg:hidden"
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
                  active ? "bg-foreground/10" : "",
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
    <div className="flex min-h-dvh">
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

/** The left panel on desktop. Below `lg` it's the whole page. */
export const SIDE_PANEL =
  "relative min-w-0 flex-1 flex-col bg-background lg:h-dvh lg:max-w-[400px] lg:flex-none lg:basis-[400px] lg:overflow-y-auto lg:border-r lg:border-foreground/10";

/** Desktop: a list on the left, what you picked on the right. Below `lg`: one at a time. */
export function TwoPanels({
  list,
  detail,
  detailOpen = false,
  detailKey,
}: {
  list: ReactNode;
  detail: ReactNode;
  /** Below `lg`, show the detail instead of the list. */
  detailOpen?: boolean;
  /** Changes with what's shown, so each detail starts at its top. */
  detailKey?: string;
}) {
  return (
    <div className="flex w-full lg:h-dvh lg:overflow-hidden">
      <section className={`${SIDE_PANEL} ${detailOpen ? "hidden lg:flex" : "flex"}`}>{list}</section>
      <div
        key={detailKey}
        className={`min-w-0 flex-1 lg:h-dvh lg:overflow-y-auto ${detailOpen ? "" : "hidden lg:block"}`}
      >
        {detail}
      </div>
    </div>
  );
}

/** The right side before anything is picked. */
export function NothingSelected({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <section className="hidden h-full flex-1 flex-col items-center justify-center gap-3 bg-background px-10 text-center lg:flex">
      <GhostMark className="h-20 w-20 text-muted-foreground/50" />
      <h2 className="mt-2 text-xl font-normal text-foreground">{title}</h2>
      {children && <p className="text-base text-muted-foreground">{children}</p>}
    </section>
  );
}

/** The title of a page or panel. */
export function PageTitle({ children }: { children: ReactNode }) {
  return <h1 className="min-w-0 flex-1 truncate text-xl font-semibold tracking-tight text-foreground">{children}</h1>;
}

/**
 * One frame for every non-chat page: same width, same header.
 * `back` shows a back link (pushed pages); top-level tabs omit it. Desktop needs none: the list is beside it.
 */
export function PageFrame({
  title,
  back,
  actions,
  toolbar,
  children,
}: {
  title: ReactNode;
  back?: LinkProps["to"];
  actions?: ReactNode;
  /** Takes the header's place, e.g. while selecting. */
  toolbar?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="mx-auto w-full max-w-2xl px-4 pb-12">
      {toolbar ?? (
      <header className="sticky top-0 z-20 -mx-4 mb-2 flex h-16 items-center gap-2 fade-top px-4">
        {back && (
          <Link
            to={back}
            aria-label="Back"
            className="tap -ml-2 grid h-10 w-10 shrink-0 place-items-center rounded-full hover:bg-surface-2 lg:hidden"
          >
            <ArrowLeft className="h-5 w-5" />
          </Link>
        )}
        <PageTitle>{title}</PageTitle>
        {actions}
      </header>
      )}
      {children}
    </div>
  );
}
