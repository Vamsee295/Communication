import { Button } from "@/components/ui/button";
import type { ReactNode } from "react";
import { Field } from "@/components/ui/field";
import { GhostMark } from "@/components/app-shell";
import { Aura } from "@/components/aura";

export const MIN_PASSWORD_LENGTH = 8;

/** Frame shared by sign in, sign up, forgot and reset password. */
export function AuthCard({
  title,
  subtitle,
  children,
}: {
  title: string;
  subtitle: ReactNode;
  children?: ReactNode;
}) {
  return (
    <main className="relative isolate grid min-h-dvh place-items-center px-5 py-10">
      <Aura drift className="-z-10" />
      <div className="relative w-full max-w-[360px] sm:max-w-[424px] sm:rounded-[32px] sm:p-8 sm:pane">
        <GhostMark className="mb-6 h-12 w-12 text-foreground" />
        <div className="mb-7">
          <h1 className="text-xl font-semibold tracking-tight text-foreground">{title}</h1>
          <p className="mt-1.5 break-words text-base text-muted-foreground">{subtitle}</p>
        </div>
        {children}
      </div>
    </main>
  );
}

/** Auth forms ask for nothing optional. */
export function AuthField(props: Parameters<typeof Field>[0]) {
  return <Field required {...props} />;
}

export function AuthSubmit(props: Parameters<typeof Button>[0]) {
  return <Button type="submit" size="lg" className="w-full" {...props} />;
}
