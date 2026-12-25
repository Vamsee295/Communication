import { Link, useRouterState, type LinkProps } from "@tanstack/react-router";
import { ArrowLeft, MessageCircle, Phone, Settings, Users } from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useId, useState, type ReactNode } from "react";
import { Aura } from "@/components/aura";
import { CommandPalette } from "@/components/command-palette";
import { getMyProfile } from "@/lib/profile.functions";

const tabs = [
  { to: "/chats", label: "Chats", icon: MessageCircle },
  { to: "/calls", label: "Calls", icon: Phone },
  { to: "/contacts", label: "People", icon: Users },
  { to: "/settings", label: "Settings", icon: Settings },
] as const;

/** Top-level tab routes show the mobile tab bar; pushed pages show a back button instead. */
const TAB_ROOTS: readonly string[] = tabs.map((t) => t.to);

const SETTINGS_PAGES = ["/profile", "/starred", "/blocked", "/change-password", "/devices", "/muted", "/encryption", "/account", "/privacy", "/notifications", "/appearance", "/chat-settings", "/your-data", "/about"];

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

/**
 * Which tab is lit. It moves the moment you tap, not once the page has arrived, and stays on the last
 * tab for pages that have none.
 */
function useTab() {
  const { pathname, isActive } = useIsActive();
  const current = tabs.findIndex((t) => isActive(t.to));
  const [tapped, setTapped] = useState<{ from: string; to: number } | null>(null);
  if (tapped && tapped.from !== pathname) setTapped(null); // it has arrived
  return {
    current,
    lit: tapped?.from === pathname ? tapped.to : Math.max(current, 0),
    tap: (to: number) => setTapped({ from: pathname, to }),
  };
}

/** Icon rail (≥1024px): one light slides to the page you pick. */
export function DesktopRail() {
  const { current, lit, tap } = useTab();
  return (
    <nav
      aria-label="Main"
      className="pane sticky top-2 z-10 my-2 ml-2 hidden h-[calc(100dvh-1rem)] w-16 shrink-0 flex-col items-center rounded-3xl py-4 lg:flex"
    >
      <GhostMark className="mb-5 h-7 w-7 text-foreground" />
      <div className="relative">
        <span
          aria-hidden
          className="absolute left-0 top-0 h-11 w-11 transition-transform duration-[420ms] ease-[var(--ease-drawer)]"
          style={{ transform: `translateY(${lit * 3}rem)` }}
        >
          <span key={lit} className="block size-full animate-tab-pop rounded-full bg-foreground/12" />
        </span>
        {tabs.map((tab, i) => (
          <Link
            key={tab.to}
            to={tab.to}
            title={tab.label}
            aria-label={tab.label}
            aria-current={i === current ? "page" : undefined}
            onClick={() => tap(i)}
            className={`relative mb-1 grid h-11 w-11 place-items-center rounded-full transition-[color,scale] ${
              i === lit ? "text-foreground" : "text-foreground/60 hover:text-foreground"
            }`}
          >
            <tab.icon className="h-[22px] w-[22px]" strokeWidth={i === lit ? 2.4 : 2} />
          </Link>
        ))}
      </div>
    </nav>
  );
}

/** Phones: a floating glass pill on the four top-level tabs. The page shows through it. */
function MobileTabBar() {
  const { current, lit, tap } = useTab();
  return (
    <>
      <div aria-hidden data-tab-fade className="fade-bottom pointer-events-none fixed inset-x-0 bottom-0 z-[39] h-[calc(5.5rem+env(safe-area-inset-bottom))] lg:hidden" />
      <nav
        aria-label="Main"
        data-tab-bar
        className="glass fixed inset-x-5 bottom-[max(0.75rem,env(safe-area-inset-bottom))] z-40 mx-auto h-16 max-w-md rounded-full p-1 lg:hidden"
      >
        <div className="relative grid h-full grid-cols-4">
          <span
            aria-hidden
            className="absolute inset-y-0 left-0 w-1/4 transition-transform duration-[420ms] ease-[var(--ease-drawer)]"
            style={{ transform: `translateX(${lit * 100}%)` }}
          >
            <span key={lit} className="block size-full animate-tab-pop rounded-full bg-foreground/12" />
          </span>
          {tabs.map((tab, i) => (
            <Link
              key={tab.to}
              to={tab.to}
              aria-current={i === current ? "page" : undefined}
              onClick={() => tap(i)}
              className={`relative flex flex-col items-center justify-center gap-0.5 rounded-full text-xs transition-[color,scale] ${
                i === lit ? "font-semibold text-foreground" : "text-foreground/65"
              }`}
            >
              <tab.icon
                className={`h-[22px] w-[22px] transition-transform duration-[420ms] ease-[var(--ease-spring)] ${i === lit ? "scale-110" : ""}`}
                strokeWidth={i === lit ? 2.4 : 2}
              />
              {tab.label}
            </Link>
          ))}
        </div>
      </nav>
    </>
  );
}

/** Around every signed-in page. It stays while pages change, so its light can slide between them. */
export function AppShell({ children }: { children: ReactNode }) {
  const { pathname } = useIsActive();
  const fetchProfile = useServerFn(getMyProfile);
  const me = useQuery({ queryKey: ["me"], queryFn: () => fetchProfile() });
  const showTabBar = TAB_ROOTS.includes(pathname);

  return (
    <div className="isolate flex min-h-dvh">
      <Aura photo={me.data?.avatar_url} className="fixed! -z-10" />
      <CommandPalette />
      <DesktopRail />
      <main
        className={[
          "flex min-w-0 flex-1 flex-col lg:pb-0",
          showTabBar ? "pb-[calc(6rem+env(safe-area-inset-bottom))]" : "",
        ].join(" ")}
      >
        {children}
      </main>
      {showTabBar && <MobileTabBar />}
    </div>
  );
}

/** One sheet of glass on desktop: its own rounded pane. Below `lg` the page is the pane. */
const DESKTOP_PANE = "lg:pane lg:m-2 lg:h-[calc(100dvh-1rem)] lg:rounded-3xl";

/** The left panel on desktop. Below `lg` it's the whole page. */
export const SIDE_PANEL = `relative min-w-0 flex-1 flex-col lg:max-w-[400px] lg:flex-none lg:basis-[400px] lg:overflow-y-auto ${DESKTOP_PANE}`;

/** The right side of the desktop layout. */
export const MAIN_PANE = `min-w-0 flex-1 ${DESKTOP_PANE} lg:ml-0`;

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
        className={`relative max-lg:animate-page-in lg:overflow-y-auto ${MAIN_PANE} ${detailOpen ? "" : "hidden lg:block"}`}
      >
        {detail}
      </div>
    </div>
  );
}

/** The right side before anything is picked. */
export function NothingSelected({ title, framed = false, children }: { title: string; /** Draws its own pane, outside TwoPanels. */ framed?: boolean; children?: ReactNode }) {
  return (
    <section className={`hidden flex-col items-center justify-center gap-3 px-10 text-center lg:flex ${framed ? MAIN_PANE : "h-full"}`}>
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
