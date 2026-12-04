import { createFileRoute, redirect } from "@tanstack/react-router";
import { authService } from "@/lib/auth/session";

// No landing page: the app opens straight to chats, or to sign-in when signed out.
export const Route = createFileRoute("/")({
  ssr: false,
  beforeLoad: async () => {
    const { data } = await authService.getSession();
    throw redirect({ to: data.session ? "/chats" : "/auth", replace: true });
  },
});
